import { z } from "zod/v4";

// What the grouping run hands back: one entry per group of related issues,
// plus the duplicates it suspects. Nothing here is final — each group's
// explore run verifies the hypothesis and every duplicate pair from the
// code, and can reject what this run guessed.
export const groupSchema = z.strictObject({
  groups: z
    .array(
      z.strictObject({
        id: z
          .string()
          .describe(
            "Short group id, G1, G2, ... Used as the run's name, log file and browser session."
          ),
        issues: z
          .array(z.number().int())
          .describe("The issue numbers in this group, oldest first."),
        duplicates: z
          .array(
            z.strictObject({
              duplicate: z
                .number()
                .int()
                .describe("The issue that looks like the same bug."),
              duplicate_of: z
                .number()
                .int()
                .describe(
                  "The OLDEST (lowest number) issue it duplicates. That one survives."
                ),
            })
          )
          .describe(
            "Pairs where `duplicate` looks like the same bug, root cause or request as the older `duplicate_of`. A duplicate and the issue it duplicates always sit in the same group."
          ),
        hypothesis: z
          .string()
          .describe(
            "The suspected shared root cause, in one or two sentences, with the files that suggest it."
          ),
      })
    )
    .describe("Every issue in the batch in exactly one group."),
});
