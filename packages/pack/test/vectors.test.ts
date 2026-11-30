/**
 * The primitives' conformance vectors (docs/spec/primitives.vectors.yaml): each is a CEL bool
 * that must be true, or must raise the error it names. Each runs as the measure of a pack of
 * its own, so the evaluator is tested exactly as a pack uses it.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { expect, it } from "vitest";
import { PRIMITIVES_VERSION, PackError, loadPack } from "../src/index.ts";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const FILE = join(import.meta.dirname, "..", "..", "..", "docs", "spec", "primitives.vectors.yaml");

const Vectors = z.strictObject({
  vectors: z.array(
    z.strictObject({
      expr: z.string(),
      fen: z.string().optional(),
      side: z.enum(["w", "b"]).optional(),
      error: z.enum(["invalid_fen", "eval_error"]).optional(),
      note: z.string().optional(),
    }),
  ),
});

const { vectors } = Vectors.parse(parse(readFileSync(FILE, "utf8")));

it.each(vectors)("$expr", ({ expr, fen = START, side = "w", error }) => {
  const [feature] = loadPack(
    JSON.stringify({
      pack: "test/vector",
      version: 1,
      primitives: PRIMITIVES_VERSION,
      features: [
        {
          id: "vector",
          principle: "vector",
          unit: 1,
          measure: `(${expr}) ? 1 : 0`,
          examples: [{ fen, side, expect: 1 }],
        },
      ],
    }),
  ).features;
  if (!feature) throw new Error("no feature");
  if (!error) {
    expect(feature.measure(fen, side)).toBe(1);
    return;
  }
  try {
    feature.measure(fen, side);
    expect.unreachable(`expected ${error}`);
  } catch (err) {
    if (!(err instanceof PackError)) throw err;
    expect(err.code).toBe(error);
  }
});
