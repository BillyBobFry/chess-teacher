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

/**
 * What an entry of the opening registry may hold (docs/spec/openings.md, Limits): an opening's
 * page is meant to stay short, so its text is bounded where it is written.
 */
export const OPENING_LIMITS = {
  /** The entry's source, in bytes of UTF-8. */
  bytes: 32 * 1024,
  /** Characters in its id. */
  id: 64,
  /** Characters in its name, a match prefix, and its title in a locale. */
  name: 120,
  /** Prefixes it matches. */
  match: 8,
  /** Moves (plies) in its line. */
  moves: 24,
  /** Lines its text may be bound to, besides its own moves, and moves (plies) in each. */
  lines: 12,
  linePlies: 30,
  /**
   * Characters in its idea, and in the line on why a principle applies. Text bound to a line
   * counts what a reader sees, not its markup.
   */
  line: 160,
  /**
   * Characters (code points) in one section: a paragraph, or a list's items together, counting
   * what a reader sees, not its markup.
   */
  section: 600,
  /** Items in a section written as a list. */
  items: 8,
  /** Locales of its text. */
  locales: 16,
  principles: 8,
  related: 16,
  sources: 12,
  /** Characters in a source's title or author, and in its URL. */
  sourceField: 300,
  /** Claims listed as not backed by a source, and characters in each. */
  unverified: 32,
  claim: 300,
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
 * `hanging_piece`, is estimated at about 337,000 (the `hanging` def four times).
 */
export const RULE_COST_LIMIT = 500_000;
