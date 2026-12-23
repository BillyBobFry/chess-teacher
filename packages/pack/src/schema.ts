/**
 * The shape of a principle pack (docs/spec/packs.md, and docs/spec/rules.md for its rules).
 * Expressions are only strings here; the evaluator type-checks them against the primitives
 * when the pack loads.
 */

import { z } from "zod";
import { PACK_LIMITS } from "./limits.ts";

/** The version of docs/spec/primitives.md a pack is written against. */
export const PRIMITIVES_VERSION = "chess-teacher/primitives@8";
/**
 * The versions a pack may be written against. Each only adds, so an older pack still loads
 * and means what it did (docs/spec/rules.md, Versioning and reversibility).
 */
export const PRIMITIVES_VERSIONS = [
  "chess-teacher/primitives@3",
  "chess-teacher/primitives@4",
  "chess-teacher/primitives@5",
  "chess-teacher/primitives@6",
  "chess-teacher/primitives@7",
  PRIMITIVES_VERSION,
] as const;
export type PrimitivesVersion = (typeof PRIMITIVES_VERSIONS)[number];

/** Whether a pack written against `version` has what `since` added. */
export const hasVersion = (version: PrimitivesVersion, since: PrimitivesVersion): boolean =>
  PRIMITIVES_VERSIONS.indexOf(version) >= PRIMITIVES_VERSIONS.indexOf(since);

const identifier = z
  .string()
  .max(PACK_LIMITS.id)
  .regex(/^[a-z][a-z0-9_]*$/, "lower_snake_case identifier");

/** A CEL expression, no longer than PACK_LIMITS allows. */
const expression = z.string().min(1).max(PACK_LIMITS.expression);

/** A refinement: a record with at most `max` entries. */
const atMost = (max: number, what: string) =>
  [
    (r: Record<string, unknown>) => Object.keys(r).length <= max,
    { message: `at most ${max} ${what}` },
  ] as const;

/**
 * Types a def may take or return. `side`, `square` and `piece_type` are strings in CEL; the
 * evaluator checks their values whenever a def is called. A def taking a `position` reads
 * that position instead of the implicit `pos`, so a rule can call it on `before` and `after`.
 */
export const DEF_TYPES = [
  "position",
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
  /** A def returns a value a pack can compare or name, never a position. */
  returns: DefType.exclude(["position"]),
  body: expression,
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
  measure: expression,
  examples: z.array(Example).min(1).max(PACK_LIMITS.examples),
});

/** The types a rule's fact may have: what the lesson text can name. */
export const FactType = DefType.exclude(["position", "list<string>", "list<int>"]);
export type FactType = z.infer<typeof FactType>;

const uci = z.string().regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/, "a move in UCI, such as e2e4 or e7e8q");

/** What the host's engine said, from the mover's side, in centipawns (docs/spec/rules.md). */
const EvalInput = z.strictObject({
  /** The best move's score in the position before the move. */
  before: z.number().int(),
  /** The score after the move that was played. */
  after: z.number().int(),
  /** The engine's best move in the position before. */
  best: uci,
  /**
   * Version 5: the engine's expected reply to the move played, the first move of its line in
   * the position after. Left out when it has none (the move ended the game).
   */
  reply: uci.optional(),
});

/** The outcomes of evaluating a rule on a move (docs/spec/rules.md, Output). */
export const RULE_OUTCOMES = ["fires", "quiet", "vetoed", "skipped"] as const;
export type RuleOutcome = (typeof RULE_OUTCOMES)[number];

const RuleExample = z
  .strictObject({
    /** The game's start position; the standard one when left out. */
    start: z.string().optional(),
    /** The game's moves from `start`. The last is the move judged; the others are its history. */
    moves: z.array(uci).min(1).max(PACK_LIMITS.exampleMoves),
    /** The engine's facts, when the example has an engine. */
    eval: EvalInput.optional(),
    expect: z.enum(RULE_OUTCOMES),
    /** When it fires: the squares it must point at, in order. */
    squares: z.array(z.string()).optional(),
    /** When it fires: the facts it must give (all of them). */
    facts: z.record(identifier, z.union([z.string(), z.number(), z.boolean()])).optional(),
    note: z.string().optional(),
  })
  .refine((ex) => ex.expect === "fires" || (ex.squares === undefined && ex.facts === undefined), {
    message: "only an example that fires gives squares or facts",
  });

/** A key of text by locale: BCP 47, a language and an optional region. */
export const Locale = z.string().regex(/^[a-z]{2,3}(-[A-Z]{2})?$/, "a locale such as en-GB");

const Text = z.strictObject({
  title: z.string().min(1).max(PACK_LIMITS.title),
  text: z.string().min(1).max(PACK_LIMITS.text),
});

/**
 * Moves a rule may advise instead of the one played (docs/spec/rules.md, `advice`): `castle`,
 * any castling move legal for the mover.
 */
const ADVICE = ["castle"] as const;

/** Capabilities a rule may need from its host beyond the board (docs/spec/rules.md). */
export const CAPABILITIES = ["engine_eval"] as const;

const RuleCommon = {
  id: identifier,
  doc: z.string().optional(),
  /** What happens when it fires. Only `lesson` so far: adding a value is cheap, removing one isn't. */
  severity: z.enum(["lesson"]),
  /** Host capabilities its expressions read: `engine_eval` binds `eval`. */
  requires: z.array(z.enum(CAPABILITIES)).default([]),
  /** CEL over before, after, move, history, me, opp (and eval): a bool, true when the move breaks the rule. */
  when: expression,
  /** CEL: the squares to point at when it fires (list<string>); none when left out. */
  squares: expression.optional(),
  /** Named values for the text, each a CEL expression of its declared type. */
  facts: z
    .record(identifier, z.strictObject({ type: FactType, value: expression }))
    .refine(...atMost(PACK_LIMITS.facts, "facts"))
    .default({}),
  /** Title and teaching text by locale; en-GB, the app's source locale, is required. */
  text: z
    .record(Locale, Text)
    .refine((t) => "en-GB" in t, { message: "text needs en-GB, the source locale" })
    .refine(...atMost(PACK_LIMITS.locales, "locales")),
  examples: z.array(RuleExample).min(2).max(PACK_LIMITS.examples),
  /**
   * How many lessons it may give in one game, if not the host's number (rules.md, How often a
   * rule fires). The host keeps the count; a pack keeps nothing between moves.
   */
  max_per_game: z.number().int().positive().optional(),
};

/**
 * `engine` has no default on purpose: every rule, an LLM's included, says whether the
 * engine must agree before it fires, so a default can still be chosen later.
 */
const Rule = z.discriminatedUnion("engine", [
  z.strictObject({ ...RuleCommon, engine: z.literal("ignored") }),
  z.strictObject({
    ...RuleCommon,
    engine: z.literal("required"),
    /** It fires only if the move loses at least this much (centipawns) against the best move. */
    min_drop: z.number().int().positive(),
    /**
     * Version 7: the move the rule tells the player to play instead. The host teaches the rule
     * only if the engine rates that move at most `min_drop` below its best, and the move played
     * at least `min_drop` below it, and shows it as the better move. It needs the engine, so a
     * rule that ignores the engine can't give it.
     */
    advice: z.enum(ADVICE).optional(),
  }),
]);

export const PackSchema = z
  .strictObject({
    pack: z
      .string()
      .max(PACK_LIMITS.packId)
      .regex(/^[a-z0-9-]+(\/[a-z0-9-]+)*$/),
    version: z.number().int().positive(),
    primitives: z.enum(PRIMITIVES_VERSIONS),
    doc: z.string().optional(),
    /** Parameterised helper expressions. A def may call only the defs written above it. */
    defs: z
      .record(identifier, Def)
      .refine(...atMost(PACK_LIMITS.defs, "defs"))
      .default({}),
    features: z.array(Feature).max(PACK_LIMITS.features).default([]),
    /** Checked against each move as it is played (docs/spec/rules.md). */
    rules: z.array(Rule).max(PACK_LIMITS.rules).default([]),
  })
  .refine((p) => p.features.length + p.rules.length > 0, { message: "a pack needs a feature or a rule" });

export type PackSource = z.infer<typeof PackSchema>;
export type Example = z.infer<typeof Example>;
export type RuleSource = z.infer<typeof Rule>;
export type RuleExample = z.infer<typeof RuleExample>;
export type EvalInput = z.infer<typeof EvalInput>;
