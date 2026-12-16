/**
 * Rules from principle packs, as the session sees them (docs/spec/rules.md). The core never
 * evaluates a pack: it asks a `RuleJudge`, which the app implements with `@chess-teacher/pack`,
 * the way it asks an `Engine` to analyse. So the core carries no CEL, YAML or Zod, and a rule
 * is data the core stores and hands on, never code it runs.
 */

/** A rule's named value, with its type so the app can word it (a `piece_type` as a piece's name). */
export interface RuleFact {
  type: "int" | "double" | "bool" | "string" | "side" | "square" | "piece_type";
  value: string | number | boolean;
}

/**
 * A rule's title and teaching text in one locale, from its pack. Plain text, never markup:
 * `{move}` is the move in SAN and `{name}` the fact `name`.
 */
export interface RuleText {
  title: string;
  text: string;
}

/** What the session asks about the player's move. */
export interface RuleQuestion {
  /** The game's start position (FEN). */
  start: string;
  /** The game's moves from `start` in UCI; the last is the player's move being judged. */
  moves: readonly string[];
  /**
   * The engine's verdict from the player's side, in centipawns: the best move's score before
   * the move, the score after it, the best move, and the engine's expected reply (the first
   * move of its line after the move; none when the move ended the game). Null without one.
   */
  eval: { before: number; after: number; best: string; reply?: string } | null;
}

/** The pack a rule's full id (`chess-teacher/opening/early_queen`) belongs to: `chess-teacher/opening`. */
export const packOf = (rule: string): string => rule.slice(0, Math.max(0, rule.lastIndexOf("/")));

/** A rule the move broke. */
export interface FiredRule {
  /** The rule's full id, `pack/id` (`chess-teacher/opening/early_queen`): the principle it teaches. */
  rule: string;
  /** Its pack's version, so a lesson says which wording of the rule it was taught with. */
  packVersion: number;
  /** What to point at, in the rule's order. */
  squares: string[];
  facts: Record<string, RuleFact>;
  /** Title and text by locale; `en-GB`, the source locale, is always there. */
  text: Record<string, RuleText>;
  /** Whether the rule fires only when the engine agrees the move cost something. */
  engine: "required" | "ignored";
  /** How many lessons the rule may give a game, or null for the host's number (`TeachingConfig`). */
  maxPerGame: number | null;
  /**
   * What the rule tells the player to play instead, for a rule that advises a move (castle):
   * the advised moves legal before the move, in UCI, and how far below the engine's best move
   * (centipawns, the rule's `min_drop`) the engine may rate them for the advice to stand. The
   * session asks the engine about them and teaches the rule only if one is that good. Null for
   * a rule that advises no move of its own.
   */
  advice: { moves: string[]; margin: number } | null;
}

export interface RuleJudge {
  /**
   * The rules the move breaks, in the order of their packs and of the rules in each. A rule
   * that can't be evaluated is left out, never thrown: the judge reports it its own way.
   */
  judge(question: RuleQuestion): FiredRule[];
}
