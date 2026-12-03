import * as sandcastle from "@ai-hero/sandcastle";
import { noSandbox } from "@ai-hero/sandcastle/sandboxes/no-sandbox";
import * as fs from "node:fs";
import * as path from "node:path";
import type { z } from "zod/v4";
import { claudeAgent, outputDir, writeJson } from "../shared/common";
import { extractionPrompt } from "../shared/extraction-prompt";
import { runWithExtraction } from "../shared/run-with-extraction";
import { groupSchema } from "./group-schema";
import { explorePlanSchema } from "./plan-schema";

// Three phases, one orchestrator. The Pi agent cannot start subagents from
// inside a run, so the runs are started from here instead — the same shape
// review.ts uses for its two review axes:
//
//   group     one cheap run. Reads every ticket, clusters the related ones,
//             suspects duplicates from greps. No browser, no dev server.
//   explore   one run per group, CONCURRENCY at a time. Verifies its group's
//             claims live, drafts one comment per issue. Its structured
//             output is the plan's issues array, reused unchanged.
//   assemble  no agent. The per-group outputs concat into the same plan.json
//             the apply job has always read.
type Group = z.infer<typeof groupSchema>["groups"][number];
type PlanIssue = z.infer<typeof explorePlanSchema>["issues"][number];

const ISSUES_FILE = "/tmp/explore/issues.json";
const CONCURRENCY = 4;

const shared = {
  agent: claudeAgent(),
  sandbox: noSandbox(),
};

type Issue = { number: number };
const issues: Issue[] = JSON.parse(fs.readFileSync(ISSUES_FILE, "utf8"));
const batch: number[] = issues.map(({ number }) => number);

// Nothing to explore, nothing to write. The workflow does not call us for an
// empty batch, but an empty plan is the honest answer if it ever does.
if (batch.length === 0) {
  writeJson("plan.json", { issues: [] });
  process.exit(0);
}

// --- Phase 1: group ---------------------------------------------------------

const grouped = await runWithExtraction({
  ...shared,
  name: "explore (group)",
  logging: { type: "stdout" },
  promptFile: path.join(import.meta.dirname, "group-prompt.md"),
  promptArgs: { ISSUES_FILE },
  output: sandcastle.Output.object({ tag: "groups", schema: groupSchema }),
  extractionPrompt: extractionPrompt("groups", groupSchema),
});

const groups = grouped.output.groups;

// Everything below leans on this: the groups are disjoint and together they
// are the whole batch. A grouper that double-books or drops a ticket ends the
// run here, red, instead of as a plan the apply job has to police.
const claimed = new Map<number, string>();
for (const group of groups) {
  for (const number of group.issues) {
    if (claimed.has(number)) {
      console.error(
        `#${number} is claimed by both ${claimed.get(number)} and ${group.id}.`
      );
      process.exit(1);
    }
    claimed.set(number, group.id);
  }
}

const dropped = batch.filter((n) => !claimed.has(n));
if (dropped.length > 0) {
  console.error(`No group claimed #${dropped.join(", #")}.`);
  process.exit(1);
}

// One file per group, so an explore run reads only its own tickets.
for (const group of groups) {
  const own = issues.filter((issue) => group.issues.includes(issue.number));
  fs.writeFileSync(
    path.join(outputDir(), `group-${group.id}.json`),
    JSON.stringify(own, null, 2)
  );
}

// --- Phase 2: explore each group, CONCURRENCY at a time ----------------------

// Parallel runs on one stdout would interleave into noise, so each run logs
// to its own file. The workflow uploads them next to the screenshots.
const exploreGroup = (group: Group) =>
  runWithExtraction({
    ...shared,
    name: `explore (${group.id})`,
    logging: {
      type: "file",
      path: path.join(outputDir(), `explore-${group.id}.log`),
    },
    promptFile: path.join(import.meta.dirname, "explore-prompt.md"),
    promptArgs: {
      ISSUES_FILE: path.join(outputDir(), `group-${group.id}.json`),
      GROUP_JSON: JSON.stringify(group),
      SESSION: group.id.toLowerCase(),
    },
    output: sandcastle.Output.object({
      tag: "issues",
      schema: explorePlanSchema,
    }),
    extractionPrompt: extractionPrompt("issues", explorePlanSchema),
  });

// A plain Promise.all would put every group on the runner at once: a browser
// each, an agent each. The pool caps it.
const pool = async <T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> => {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;
        results[index] = await fn(items[index]);
      }
    })
  );
  return results;
};

console.error(`Exploring ${groups.length} group(s), ${CONCURRENCY} at a time.`);

const results = await pool<Group, { output: { issues: PlanIssue[] } }>(
  groups,
  CONCURRENCY,
  async (group) => {
    console.error(
      `[${group.id}] start: ${group.issues.map((n) => `#${n}`).join(" ")}`
    );
    const result = await exploreGroup(group);
    console.error(`[${group.id}] done.`);
    return result;
  }
);

// --- Phase 3: assemble -------------------------------------------------------

const plannedIssues = results
  .flatMap((result) => result.output.issues)
  .sort((a, b) => a.number - b.number);

// The same invariant again, now on the plan itself: every ticket of the
// batch, exactly once. A plan that fails it is refused whole — the workflow
// marks the batch `agent:blocked`, and the tickets go round again.
const planned = new Set<number>();
for (const issue of plannedIssues) {
  if (planned.has(issue.number)) {
    console.error(`The plan has two entries for #${issue.number}.`);
    process.exit(1);
  }
  planned.add(issue.number);
}

const missing = batch.filter((n) => !planned.has(n));
if (missing.length > 0) {
  console.error(`The plan has no entry for #${missing.join(", #")}.`);
  process.exit(1);
}

writeJson("plan.json", { issues: plannedIssues });
