/** Mistake detection, lessons, and the checks that trigger them. */

import { Position, material, neg, opposite, squareName, type Colour, type PieceType } from "./board.ts";
import { MATE_SCORE, type Candidate } from "./engine.ts";
import {
  FEATURES,
  FEATURES_BY_NAME,
  hanging,
  measureAll,
  type FeatureName,
  type Measurements,
} from "./features.ts";
import { Game, cleanLine, fullmoveOf, plyOf, sanOf, uciParts } from "./game.ts";
import type { Claim } from "./claims.ts";
import type { ConceptId, MistakeKind } from "./concepts.ts";
import type { PrincipleId } from "./principles.ts";
import type { FiredRule, RuleFact, RuleText } from "./rules.ts";
import type { Detail, MoveRef, PieceCount, Trigger } from "./text.ts";

/** The user's move makes something measurably worse. */
export const CONSEQUENCE = "consequence";
/** The user's move is fine, but the best move would have gained something. */
export const MISSED_CHANCE = "missed_chance";
export const MATE_FEATURE = "mate";
/** Opponent weaknesses are opportunities: losing one is a missed chance, not a consequence. */
const OPPORTUNITY_FEATURES = new Set<string>(["their_pawns"]);

/**
 * Before this move, the engine's small preferences between normal opening moves aren't
 * lessons, so strategic lessons need the full threshold.
 */
const LOWER_BAR_FROM_MOVE = 3;

export type LessonKind = typeof CONSEQUENCE | typeof MISSED_CHANCE;
export type LessonFeature = FeatureName | typeof MATE_FEATURE;
export type LessonStatus = "pending" | "triggered" | "fixed" | "expired" | "superseded" | "rewound";

export interface TeachingConfig {
  /** Minimum eval gap (centipawns) before we consider teaching. */
  threshold: number;
  /**
   * Minimum eval gap for strategic lessons once the opening is under way. Strategic mistakes
   * cost little per move, so they rarely reach `threshold`. Only `detectMistake` reads it, and
   * live play no longer calls that (it makes diagnosed lessons); in `tools/sim` the classical
   * check (`verifyLesson`, not the gap) is what keeps these lessons honest. Missing in games
   * saved before it existed, which keep `threshold`.
   */
  strategicThreshold?: number;
  /** Don't nitpick moves that leave the user clearly winning. */
  stillWinning: number;
  /** Don't teach in positions that were already lost. */
  hopeless: number;
  /** How far to play the two futures forward (plies). */
  linePlies: number;
  /** A pending lesson expires after this many opponent moves. */
  expiryMoves: number;
  /** The teaching opponent exploits pending lessons. */
  levelUp: boolean;
  /** Warn when the opponent has spotted something. */
  easy: boolean;
  /** Analysis depth for the full-strength engine. */
  analysisDepth: number;
  /** Candidate moves considered before each user move. */
  analysisMultipv: number;
  /** Opponent: thinking time in normal mode. */
  opponentMovetimeMs: number;
  /** Opponent: candidate moves considered when levelled up. */
  opponentMultipv: number;
  /** Opponent: how much eval it will give up to make an exploit clearer (centipawns). */
  opponentMargin: number;
  /** Opponent: plies of each candidate's line checked for lesson progress. */
  opponentLookahead: number;
  /**
   * How many lessons one pack rule may give in a game, unless the rule says (`maxPerGame`).
   * A rule keeps nothing between moves, so "still hasn't castled" would otherwise be said on
   * every move it is true.
   */
  lessonsPerRule: number;
  /**
   * The lessons that teach nothing in this game: rules, by their full id
   * (`chess-teacher/opening/early_queen`), and diagnosed concepts, by theirs (`fork`, never with a
   * `/`). The player's choice when the game started, kept with it so changing it later leaves the
   * game as it began. Disabled, not enabled, so a lesson added later is on.
   */
  disabledLessons: string[];
}

export const DEFAULT_CONFIG: TeachingConfig = {
  threshold: 70,
  strategicThreshold: 35,
  stillWinning: 300,
  hopeless: -500,
  linePlies: 8,
  expiryMoves: 8,
  levelUp: true,
  easy: false,
  analysisDepth: 12,
  analysisMultipv: 3,
  opponentMovetimeMs: 50,
  opponentMultipv: 5,
  opponentMargin: 60,
  opponentLookahead: 4,
  lessonsPerRule: 2,
  disabledLessons: [],
};

/** What every lesson has, however it was diagnosed. Plain data, so a game in progress can be saved and resumed anywhere. */
interface LessonCommon {
  id: number;
  /**
   * The line of play the mistake was made on: the game's current line (`SessionState.line`)
   * or one it left behind (`SessionState.branches`). What really happened after the mistake
   * is in that line's moves.
   */
  line: number;
  ply: number;
  userColour: Colour;
  fenBefore: string;
  userMove: string;
  bestMove: string;
  bestScore: number;
  userScore: number;
  kind: LessonKind;
  /** The move, then the engine's predicted reply and continuation. */
  userLine: string[];
  /** The better move and its continuation. */
  bestLine: string[];
  status: LessonStatus;
  resolvedPly: number | null;
  /** What happened when the lesson was triggered (null until then). */
  trigger: Trigger | null;
  /** Triggered at the same time as another lesson; shown in the review instead. */
  deferred: boolean;
  /** Shown to the player in a reveal during the game. */
  revealed: boolean;
  chanceMove: string | null;
}

/** A lesson from comparing measured features along two lines: games saved before diagnosis. */
export interface FeatureLesson extends LessonCommon {
  source: "features";
  feature: LessonFeature;
  principle: PrincipleId;
  baseline: number;
  /** Feature value at the end of the user's line. */
  predicted: number;
  /** Feature value at the end of the best line. */
  bestValue: number;
  /** A consequence lands when the real value is <= this. */
  triggerAt: number;
  userValues: number[];
  bestValues: number[];
  divergence: number;
  baselineDetail: Detail;
  userDetail: Detail;
  bestDetail: Detail;
  /** User pieces left hanging after the move (squares, h8 → a1 order). */
  hangingAfter: string[];
  /** Why the classical evaluation agreed with this strategic lesson (if it was checked). */
  verification?: string;
}

/**
 * The event a diagnosed lesson waits for before it is revealed: what the opponent does that
 * shows the mistake. The teaching opponent steers towards it.
 */
export type Awaited =
  | { kind: "mate" }
  /** The user's material, once exchanges settle, falls to this balance (pawns) or below. */
  | { kind: "material"; balance: number }
  /** The opponent plays the threat the user's move left unanswered. */
  | { kind: "move"; move: string; why: "threat" }
  /** The opponent plays the move that attacks the user's piece on `target`. */
  | { kind: "move"; move: string; why: "chase"; target: string }
  /** The opponent checks the user's king. */
  | { kind: "check" }
  /** The opponent's passed pawn on this square moves on. */
  | { kind: "pawn_moves"; from: string }
  /** The opponent's rook stands on this square. */
  | { kind: "rook_on"; square: string }
  /** Nothing to wait for: the opponent's reply is the moment to look. */
  | { kind: "reply" }
  /** A missed chance: revealed once the chance has gone. */
  | { kind: "chance" };

/** A lesson from `diagnose`: verified claims, the concepts they support, and the event it awaits. */
export interface DiagnosedLesson extends LessonCommon {
  source: "diagnosis";
  mistake: MistakeKind;
  claims: Claim[];
  concept: ConceptId | null;
  secondary: ConceptId | null;
  awaits: Awaited;
  /** Winning chances (%) for the user with the better move and after the move. */
  winBefore: number;
  winAfter: number;
}

/**
 * A lesson from a pack's rule: the move broke it. It waits for the opponent's reply and is
 * taught with the rule's own text, which it keeps, so a saved game reads as it was taught
 * whether or not the app still has the rule's pack.
 */
export interface RuleLesson extends LessonCommon {
  source: "rule";
  /** The rule's full id (`pack/id`), which is the principle it teaches. */
  rule: string;
  packVersion: number;
  squares: string[];
  facts: Record<string, RuleFact>;
  /** Title and text by locale, as the pack had them; `en-GB` is always there. */
  text: Record<string, RuleText>;
  /** The rule's `engine`: only a rule that asks the engine shows a better line (`showsBetterLine`). */
  engine: FiredRule["engine"];
}

export type Lesson = FeatureLesson | DiagnosedLesson | RuleLesson;

export const lessonGap = (l: Lesson): number => l.bestScore - l.userScore;
/**
 * Whether the lesson sets its better line beside what happened. A rule that ignores the engine
 * has no line the engine vouches for, so it shows none. A rule that advises a move (castle)
 * shows that move's line, never another the engine prefers: it is taught only when the engine
 * rates the advice within the rule's margin of its best move (`FiredRule.advice`). A rule that
 * advises no move of its own (don't bring the queen out) shows the engine's best move, offered
 * as a better move, not as the rule's advice: the player's move cost at least the rule's
 * `min_drop` against it.
 */
export const showsBetterLine = (l: Lesson): boolean => l.source !== "rule" || l.engine === "required";
/**
 * Whether the lesson is about material the player missed: a diagnosis of `misses_material`.
 * A feature lesson (saved games only) names material whether it was missed or lost, so every
 * feature lesson on material counts.
 */
export const missesMaterial = (l: Lesson): boolean =>
  l.source === "features"
    ? l.feature === "material"
    : l.source === "diagnosis" && l.mistake === "misses_material";
/** Whether the lesson is about a forced checkmate the player missed: a diagnosis of `misses_mate`. */
export const missesMate = (l: Lesson): boolean => l.source === "diagnosis" && l.mistake === "misses_mate";
export const lessonMoveNumber = (l: Lesson): number => fullmoveOf(l.fenBefore);
export const lessonUserSan = (l: Lesson): string => sanOf(l.fenBefore, l.userMove);
export const lessonBestSan = (l: Lesson): string => sanOf(l.fenBefore, l.bestMove);
/** The user's mistake, as a move to show ("12. Nf3"). */
export const lessonMove = (l: Lesson): MoveRef => ({
  moveNumber: lessonMoveNumber(l),
  colour: l.userColour,
  san: lessonUserSan(l),
});

// --------------------------------------------------------------------------- detection

/** Eval (centipawns, user's point of view) of the position after the user's move. */
export function scoreAfter(gameAfter: Game, after: Candidate[], userColour: Colour): number {
  if (gameAfter.isCheckmate()) return gameAfter.turn !== userColour ? MATE_SCORE : -MATE_SCORE;
  if (gameAfter.isGameOver()) return 0;
  return after.length ? neg(after[0]!.score) : 0;
}

/** Queens of both colours left on the board after a line. */
function queensAfter(fen: string, line: string[]): number {
  const game = new Game(fen);
  for (const m of line) game.push(m);
  const pos = new Position(game.fen);
  return pos.pieces("q", "w").length + pos.pieces("q", "b").length;
}

function lineValues(fen: string, line: string[], color: Colour): Measurements[] {
  const game = new Game(fen);
  return line.map((m) => {
    game.push(m);
    return measureAll(new Position(game.fen), color);
  });
}

export function detectMistake(
  lessonId: number,
  /** The line of play the move was made on (`SessionState.line`). */
  line: number,
  fenBefore: string,
  userMove: string,
  gameAfter: Game,
  candsBefore: Candidate[],
  after: Candidate[],
  cfg: TeachingConfig,
): FeatureLesson | null {
  const best = candsBefore[0];
  if (!best) return null;
  const userColour = new Position(fenBefore).turn;
  if (best.move === userMove) return null;

  const userScore = scoreAfter(gameAfter, after, userColour);
  const gap = best.score - userScore;
  const lowestBar = Math.min(cfg.threshold, cfg.strategicThreshold ?? cfg.threshold);
  if (gap < lowestBar || userScore >= cfg.stillWinning || best.score <= cfg.hopeless) return null;

  const tail = after.length ? after[0]!.pv : [];
  let userLine = [userMove, ...cleanLine(gameAfter.fen, tail, cfg.linePlies - 1)];
  let bestLine = cleanLine(fenBefore, best.pv, cfg.linePlies);
  const n = Math.min(userLine.length, bestLine.length);
  userLine = userLine.slice(0, n);
  bestLine = bestLine.slice(0, n);

  const posAfter = new Position(gameAfter.fen);
  const hangingAfter = hanging(posAfter, userColour).map(squareName);
  const baseline = measureAll(new Position(fenBefore), userColour);

  const base = {
    source: "features" as const,
    id: lessonId,
    line,
    ply: plyOf(fenBefore),
    userColour,
    fenBefore,
    userMove,
    bestMove: best.move,
    bestScore: best.score,
    userScore,
    userLine,
    bestLine,
    hangingAfter,
    status: "pending" as LessonStatus,
    resolvedPly: null,
    trigger: null,
    deferred: false,
    revealed: false,
    chanceMove: null,
  };

  // Getting mated is its own lesson: there's no slow strategic consequence to wait for.
  if (userScore <= -(MATE_SCORE - 300)) {
    return {
      ...base,
      feature: MATE_FEATURE,
      principle: "safety",
      kind: CONSEQUENCE,
      baseline: 0,
      predicted: -1,
      bestValue: 0,
      triggerAt: -1,
      userValues: [],
      bestValues: [],
      divergence: n - 1,
      baselineDetail: { kind: "none" },
      userDetail: { kind: "checkmated" },
      bestDetail: { kind: "no_mate" },
    };
  }

  if (n === 0) return null;
  const userVals = lineValues(fenBefore, userLine, userColour);
  const bestVals = lineValues(fenBefore, bestLine, userColour);
  const end = n - 1;

  const normGap = (name: FeatureName, i: number): number =>
    (bestVals[i]![name][0] - userVals[i]![name][0]) / FEATURES_BY_NAME[name].unit;
  // The gap must hold for the last two plies, so a snapshot taken with one side to move
  // (or mid-manoeuvre) can't create a lesson on its own.
  const persistentGap = (name: FeatureName): number =>
    end >= 1 ? Math.min(normGap(name, end), normGap(name, end - 1)) : normGap(name, end);

  // A queen has more moves than any other piece, so a line that trades queens off looks like
  // a big loss of activity even when the pieces left are just as active.
  const queensDiffer = queensAfter(fenBefore, userLine) !== queensAfter(fenBefore, bestLine);

  // Material is the most concrete lesson, so it wins whenever it explains the gap.
  let chosen: FeatureName | null = null;
  if (normGap("material", end) >= 1) {
    chosen = "material";
  } else {
    let top: [number, FeatureName] | null = null;
    for (const f of FEATURES) {
      if (f.name === "material" || (f.name === "mobility" && queensDiffer)) continue;
      const v = persistentGap(f.name);
      // Same tie-break as Python's max() over (value, name) tuples.
      if (!top || v > top[0] || (v === top[0] && f.name > top[1])) top = [v, f.name];
    }
    if (top && top[0] >= 1) chosen = top[1];
  }
  if (chosen === null) return null; // the engine prefers another move, but nothing we measure explains why
  // Strategic lessons get the lower bar, except where it can't be trusted: in the first few
  // moves, and for king activity, which the classical check can't verify.
  const lowerBar =
    chosen !== "material" && chosen !== "king_activity" && fullmoveOf(fenBefore) >= LOWER_BAR_FROM_MOVE;
  if (gap < (lowerBar ? lowestBar : cfg.threshold)) return null;

  const feat = FEATURES_BY_NAME[chosen];
  const [baseV, baseD] = baseline[chosen];
  const [userV, userD] = userVals[end]![chosen];
  const [bestV, bestD] = bestVals[end]![chosen];
  const finalGap = normGap(chosen, end);
  let divergence = end;
  for (let i = 0; i < n; i++) {
    if (normGap(chosen, i) >= 0.5 * finalGap) {
      divergence = i;
      break;
    }
  }

  let kind: LessonKind;
  let triggerAt: number;
  if (!OPPORTUNITY_FEATURES.has(chosen) && (baseV - userV) / feat.unit >= 0.9) {
    kind = CONSEQUENCE;
    triggerAt = baseV - 0.75 * (baseV - userV);
  } else {
    kind = MISSED_CHANCE;
    triggerAt = userV;
  }

  let principle: PrincipleId = feat.principle;
  if (chosen === "material") {
    const balance = (pos: Position) => material(pos, userColour) - material(pos, opposite(userColour));
    // Measured after the user's move, so a capture they just made counts as theirs.
    const afterMove = balance(posAfter);
    // The engine's line may lose material and win it back later with a trick the user would
    // also have to find, so judge the line by the lowest balance it holds for two plies.
    const held = userVals.map((v, i) => Math.max(v.material[0], (userVals[i + 1] ?? v).material[0]));
    const lowest = Math.min(userV, ...held);
    if (lowest >= afterMove - 0.5) {
      // The user's line loses nothing of their own: the better move would have won material.
      // That's a chance they missed, not a blunder.
      kind = MISSED_CHANCE;
      triggerAt = userV;
      // The settled balance before the move already counts captures that were on offer.
      principle = baseV > balance(new Position(fenBefore)) + 0.5 ? "free_material" : "forcing_moves";
    } else {
      if ((baseV - lowest) / feat.unit >= 0.9) {
        kind = CONSEQUENCE;
        triggerAt = baseV - 0.75 * (baseV - lowest);
      }
      const oppReply = userLine[1];
      principle =
        oppReply !== undefined && hangingAfter.includes(uciParts(oppReply).to) ? "hanging" : "safety";
    }
  }

  return {
    ...base,
    feature: chosen,
    principle,
    kind,
    baseline: baseV,
    predicted: userV,
    bestValue: bestV,
    triggerAt,
    userValues: userVals.map((v) => v[chosen][0]),
    bestValues: bestVals.map((v) => v[chosen][0]),
    divergence,
    baselineDetail: baseD,
    userDetail: userD,
    bestDetail: bestD,
  };
}

// --------------------------------------------------------------------------- triggers

export function consequenceLanded(lesson: FeatureLesson, game: Game): boolean {
  if (lesson.feature === MATE_FEATURE) return game.isCheckmate() && game.turn === lesson.userColour;
  const [value] = FEATURES_BY_NAME[lesson.feature].measure(new Position(game.fen), lesson.userColour);
  return value <= lesson.triggerAt;
}

/**
 * The material lost since `fenBefore`: pieces lost and taken, the net loss, and whether more
 * will fall (the settled balance is below `settledBefore` by more than the net loss so far).
 */
export function lostMaterial(fenBefore: string, c: Colour, game: Game, settledBefore: number): Trigger {
  const now = new Position(game.fen);
  const before = new Position(fenBefore);
  const changes = (color: Colour): PieceCount[] => {
    const out: PieceCount[] = [];
    for (const piece of ["q", "r", "b", "n", "p"] as PieceType[]) {
      const count = before.pieces(piece, color).length - now.pieces(piece, color).length;
      if (count > 0) out.push({ piece, count });
    }
    return out;
  };
  const balance = (p: Position) => material(p, c) - material(p, opposite(c));
  const net = balance(before) - balance(now);
  if (net <= 0) return { kind: "losing_material" };
  const [settled] = FEATURES_BY_NAME.material.measure(now, c);
  return {
    kind: "lost_material",
    lost: changes(c),
    taken: changes(opposite(c)),
    net,
    more: settledBefore - settled > net,
  };
}

export function describeConsequence(lesson: FeatureLesson, game: Game): Trigger {
  const c = lesson.userColour;
  if (lesson.feature === MATE_FEATURE) return { kind: "checkmated" };
  const now = new Position(game.fen);
  if (lesson.feature === "material") return lostMaterial(lesson.fenBefore, c, game, lesson.baseline);
  const [, detail] = FEATURES_BY_NAME[lesson.feature].measure(now, c);
  return { kind: "feature", feature: lesson.feature, detail };
}
