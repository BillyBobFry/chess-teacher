/**
 * What a pack may cost its host (docs/spec/rules.md, Limits). A pack can come from an author
 * we don't trust (a coach, a club, an LLM), and its rules run on every move the player makes,
 * so its size and the work its expressions can do are bounded before any game sees it.
 */

/**
 * Size limits: a pack over any of them is refused when it loads (`invalid_pack`). Each is
 * several times what our own packs need.
 */
export const PACK_LIMITS = {
  /** The pack's source, in bytes of UTF-8. */
  bytes: 64 * 1024,
  /** Characters in a pack's id; with a rule's id, its full id stays within what the API stores. */
  packId: 120,
  /** Characters in a def's, feature's or rule's id. */
  id: 64,
  defs: 64,
  features: 32,
  rules: 32,
  /** Characters in one expression: a def's body, a measure, `when`, `squares`, a fact. */
  expression: 1000,
  /** Facts per rule. */
  facts: 8,
  /** Locales per rule. */
  locales: 16,
  /** Characters in a rule's title, and in its text. */
  title: 80,
  text: 600,
  /** Examples per feature or rule. */
  examples: 32,
  /** Moves in one rule example. */
  exampleMoves: 64,
} as const;

/** Limits CEL itself enforces when it parses an expression. */
export const CEL_LIMITS = {
  maxAstNodes: 400,
  maxDepth: 32,
  maxListElements: 64,
  maxMapEntries: 16,
  maxCallArguments: 8,
};

/**
 * The most a rule's expressions may cost on one move, in the units `estimateCost` counts
 * (about one step of a comprehension or one simple primitive call each; 30 to 130 ns a unit
 * on a desktop, so the limit is tens of milliseconds at worst). A rule estimated above it is
 * skipped: the pack loads without it, and the loader says why. Our costliest rule,
 * `hanging_piece`, is estimated at about 79,000.
 */
export const RULE_COST_LIMIT = 500_000;
