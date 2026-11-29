/**
 * The shape of a principle pack (docs/spec/packs.md). Expressions are only strings here;
 * the evaluator type-checks them against the primitives when the pack loads.
 */

import { z } from "zod";

/** The version of docs/spec/primitives.md a pack is written against. */
export const PRIMITIVES_VERSION = "chess-teacher/primitives@1";

const identifier = z.string().regex(/^[a-z][a-z0-9_]*$/, "lower_snake_case identifier");

/**
 * Types a def may take or return. `side`, `square` and `piece_type` are strings in CEL; the
 * evaluator checks their values whenever a def is called.
 */
export const DEF_TYPES = [
  "int",
  "double",
  "bool",
  "string",
  "side",
  "square",
  "piece_type",
  "list<string>",
  "list<int>",
] as const;
export const DefType = z.enum(DEF_TYPES);
export type DefType = z.infer<typeof DefType>;

const Param = z.strictObject({ name: identifier, type: DefType });

const Def = z.strictObject({
  doc: z.string().optional(),
  params: z.array(Param),
  returns: DefType,
  body: z.string().min(1),
});

const Example = z.strictObject({
  fen: z.string(),
  side: z.enum(["w", "b"]),
  /** The value the measure must give, or the error the evaluator must raise. */
  expect: z.union([z.number(), z.strictObject({ error: z.enum(["invalid_fen", "eval_error"]) })]),
  note: z.string().optional(),
});

const Feature = z.strictObject({
  id: identifier,
  doc: z.string().optional(),
  principle: identifier,
  /** How big a change in the measure counts as one significant step. */
  unit: z.number().positive(),
  /** A CEL expression over `pos`, `me` and `opp`: HIGHER IS BETTER for `me`. */
  measure: z.string().min(1),
  examples: z.array(Example).min(1),
});

export const PackSchema = z.strictObject({
  pack: z.string().regex(/^[a-z0-9-]+(\/[a-z0-9-]+)*$/),
  version: z.number().int().positive(),
  primitives: z.literal(PRIMITIVES_VERSION),
  doc: z.string().optional(),
  /** Parameterised helper expressions. A def may call only the defs written above it. */
  defs: z.record(identifier, Def).default({}),
  features: z.array(Feature).min(1),
});

export type PackSource = z.infer<typeof PackSchema>;
export type Example = z.infer<typeof Example>;
