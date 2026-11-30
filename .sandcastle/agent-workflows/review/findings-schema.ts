import { z } from "zod/v4";

// The two read-only reviewers report here, one per axis of
// .agents/skills/code-review/SKILL.md. Each run's context holds only its own
// axis. The fixer reads both reports and decides what to fix; anything it
// leaves becomes an inline comment (see review-schema.ts).

export const standardsSchema = z.strictObject({
  findings: z
    .array(
      z.strictObject({
        kind: z
          .enum(["violation", "smell"])
          .describe(
            "violation: a documented standard is broken, hard. smell: a baseline smell, always a judgement call; a documented repo standard overrides it."
          ),
        rule: z
          .string()
          .min(1)
          .describe(
            "The rule's heading in CODING_STANDARDS.md, or the smell's name from the baseline."
          ),
        file: z
          .string()
          .min(1)
          .describe("The file, relative to the repository root."),
        line: z
          .number()
          .int()
          .positive()
          .describe(
            "A line in the file as it is now, inside a hunk of the diff against the base."
          ),
        reasoning: z
          .string()
          .min(1)
          .describe(
            "What the hunk does and why it breaks the rule, or why it smells."
          ),
        fix: z.string().min(1).describe("What to do instead."),
      })
    )
    .describe("Every violation and smell the diff introduces. Empty is fine."),
});

export const specSchema = z.strictObject({
  findings: z
    .array(
      z.strictObject({
        kind: z
          .enum(["missing", "partial", "scope-creep", "wrong"])
          .describe(
            "missing: the spec asked, the diff does not. partial: asked, half-done. scope-creep: in the diff, not asked. wrong: looks implemented but does not do what the spec says."
          ),
        specQuote: z
          .string()
          .min(1)
          .describe("The line of the spec the finding is about."),
        file: z
          .string()
          .min(1)
          .describe(
            "The file, relative to the repository root. For scope creep, the file that holds the unasked behaviour."
          ),
        line: z
          .number()
          .int()
          .positive()
          .describe(
            "A line in the file as it is now, inside a hunk of the diff against the base."
          ),
        reasoning: z.string().min(1),
      })
    )
    .describe(
      "Every gap, overreach and suspect implementation the diff has against the spec. Empty is fine."
    ),
});
