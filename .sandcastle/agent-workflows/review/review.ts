import { execFileSync } from "node:child_process";
import * as path from "node:path";
import * as sandcastle from "@ai-hero/sandcastle";
import { noSandbox } from "@ai-hero/sandcastle/sandboxes/no-sandbox";
import type { z } from "zod/v4";
import { claudeAgent, outputDir, required, writeJson } from "../shared/common";
import { extractionPrompt } from "../shared/extraction-prompt";
import { runWithExtraction } from "../shared/run-with-extraction";
import { diffLines } from "./diff-lines";
import { specSchema, standardsSchema } from "./findings-schema";
import { reviewSchema } from "./review-schema";

const BASE_REF = required("BASE_REF");

const promptFile = (name: string) => path.join(import.meta.dirname, name);

const shared = {
  agent: claudeAgent(),
  sandbox: noSandbox(),
  logging: { type: "stdout" as const },
  promptArgs: {
    PR_NUMBER: required("PR_NUMBER"),
    BRANCH: required("BRANCH"),
    BASE_REF,
  },
};

// The two axes of .agents/skills/code-review/SKILL.md, as two read-only
// runs. Their contexts stay separate because they are separate runs: neither
// sees how the other read the diff, and the fixer below never sees either
// session — only their reports.
const standards = await runWithExtraction({
  ...shared,
  name: "review (standards)",
  promptFile: promptFile("standards-prompt.md"),
  output: sandcastle.Output.object({
    tag: "findings",
    schema: standardsSchema,
  }),
  extractionPrompt: extractionPrompt("findings", standardsSchema),
});

const spec = await runWithExtraction({
  ...shared,
  name: "review (spec)",
  promptFile: promptFile("spec-prompt.md"),
  output: sandcastle.Output.object({ tag: "findings", schema: specSchema }),
  extractionPrompt: extractionPrompt("findings", specSchema),
});

const standardsReport = path.join(outputDir(), "standards-findings.json");
const specReport = path.join(outputDir(), "spec-findings.json");
writeJson("standards-findings.json", standards.output);
writeJson("spec-findings.json", spec.output);

// The fixer verifies the findings against the code, commits the fixes,
// writes the verdict file, and hands back the findings it left. The workflow
// pushes the commits, posts the verdict and the inline comments, and marks
// the PR ready.
const result = await runWithExtraction({
  ...shared,
  name: "review",
  promptFile: promptFile("prompt.md"),
  promptArgs: {
    ...shared.promptArgs,
    STANDARDS_REPORT: standardsReport,
    SPEC_REPORT: specReport,
  },
  output: sandcastle.Output.object({ tag: "comments", schema: reviewSchema }),
  extractionPrompt: extractionPrompt("comments", reviewSchema),
});

const git = (...args: string[]): string =>
  execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

// The diff after the agent's commits: the comments land on that.
const hunks = diffLines(git("diff", `origin/${BASE_REF}...HEAD`));
const { comments: found }: z.infer<typeof reviewSchema> = result.output;
const comments = found.filter(({ path: file, line }) => {
  if (hunks.get(file)?.has(line)) return true;
  console.error(`Dropping the comment on ${file}:${line}: not in the diff.`);
  return false;
});

// The request body for POST /repos/{owner}/{repo}/pulls/{n}/reviews.
writeJson("review-comments.json", {
  commit_id: git("rev-parse", "HEAD").trim(),
  event: "COMMENT",
  body: "The findings this review left for you, on their lines. The verdict is in its own comment.",
  comments: comments.map((comment) => ({ ...comment, side: "RIGHT" })),
});
