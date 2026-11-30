/**
 * The rule inputs' conformance vectors (docs/spec/rules.vectors.yaml): each is a CEL bool
 * over the rule variables that must be true for its game, or a game the evaluator must
 * refuse. Each runs as the `when` of a rule of its own, so the inputs are tested exactly as a
 * rule sees them.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { expect, it } from "vitest";
import { PRIMITIVES_VERSION, PackError, STANDARD_START, loadPack, moveFacts } from "../src/index.ts";

const FILE = join(import.meta.dirname, "..", "..", "..", "docs", "spec", "rules.vectors.yaml");

const Vectors = z.strictObject({
  vectors: z.array(
    z.strictObject({
      start: z.string().optional(),
      moves: z.array(z.string()),
      eval: z
        .strictObject({
          before: z.number(),
          after: z.number(),
          best: z.string(),
          reply: z.string().optional(),
        })
        .optional(),
      expr: z.string(),
      error: z.enum(["invalid_fen", "invalid_input"]).optional(),
      note: z.string().optional(),
    }),
  ),
});

const { vectors } = Vectors.parse(parse(readFileSync(FILE, "utf8")));

/** Every rule needs a move it is quiet on; the vectors' rule is quiet on this one. */
const QUIET = { start: "7k/8/8/8/8/8/8/K7 w - - 0 1", moves: ["a1a2"] };

it.each(vectors)("$expr", ({ start = STANDARD_START, moves, eval: verdict, expr, error }) => {
  if (error) {
    try {
      moveFacts({ start, moves, eval: verdict ?? null });
      expect.unreachable(`expected ${error}`);
    } catch (err) {
      if (!(err instanceof PackError)) throw err;
      expect(err.code).toBe(error);
    }
    return;
  }
  // Loading the pack runs the rule's examples, so this throws if the vector is false.
  const quiet = verdict ? { ...QUIET, eval: { before: 0, after: 0, best: "a1b1" } } : QUIET;
  const pack = loadPack(
    JSON.stringify({
      pack: "test/vector",
      version: 1,
      primitives: PRIMITIVES_VERSION,
      rules: [
        {
          id: "vector",
          severity: "lesson",
          engine: "ignored",
          requires: verdict ? ["engine_eval"] : [],
          when: `move.uci != 'a1a2' && (${expr})`,
          squares: "[move.to]",
          text: { "en-GB": { title: "t", text: "t" } },
          examples: [
            { start, moves, eval: verdict, expect: "fires" },
            { ...quiet, expect: "quiet" },
          ],
        },
      ],
    }),
  );
  expect(pack.rules).toHaveLength(1);
});
