/**
 * Practice (docs/lesson-core-design.md §4.6): the player's own mistakes come back as exercises.
 * From the position before a mistake they look for a better move than the one they played. The
 * engine on the device measures the answer (`evaluatePractice`), `gradePractice` judges it, and
 * `schedulePractice` says when the position comes back. All plain data, as the session is.
 */

import type { Engine } from "./engine.ts";
import { Game, plyOf } from "./game.ts";
import { DEFAULT_CONFIG, scoreAfter, type Lesson } from "./lessons.ts";
import type { FiredRule, RuleJudge } from "./rules.ts";
import { lineOf, type SessionState } from "./session.ts";

/**
 * How far below the better move an answer may score and still count as finding it: the margin
 * within which the teaching opponent treats a move as near-best.
 */
export const PRACTICE_MARGIN = DEFAULT_CONFIG.opponentMargin;

/** Positions in one practice session. */
export const PRACTICE_SESSION_SIZE = 5;

/**
 * When a position comes back: after `firstDays` once solved at the first try, each further
 * first-try solve multiplying the wait by `growth` up to `maxDays`. Any miss starts it over,
 * due again after `againMs`, so it isn't asked twice in one session.
 */
export const PRACTICE_INTERVAL = { firstDays: 1, growth: 2.5, maxDays: 90, againMs: 10 * 60 * 1000 } as const;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * How an answer is judged: by the engine, or, for a rule that ignores the engine, by whether
 * the rule still fires. Such a rule teaches its own advice (castle early), which the engine's
 * better move needn't follow, as `showsBetterLine` says.
 */
const practiceJudging = (l: Lesson): "engine" | "rule" =>
  l.source === "rule" && l.engine === "ignored" ? "rule" : "engine";

/**
 * Whether a lesson makes an exercise: one the review shows, with a better move to find, or a
 * rule to stop breaking.
 */
export const isPractisable = (l: Lesson): boolean =>
  l.status !== "rewound" && (practiceJudging(l) === "rule" || l.bestMove !== l.userMove);

/** The game's moves up to a lesson's position: what a rule reads to judge an answer there. */
export interface PracticeHistory {
  start: string;
  moves: string[];
}

/**
 * The moves before a lesson's mistake, on the line it was played on. Null when they don't lead
 * to its position (a malformed save), so a rule is asked about the position alone.
 */
export function practiceHistory(s: SessionState, lesson: Lesson): PracticeHistory | null {
  try {
    const moves = lineOf(s, lesson.line).moves.slice(0, lesson.ply - plyOf(s.startFen));
    return new Game(s.startFen, moves).fen === lesson.fenBefore ? { start: s.startFen, moves } : null;
  } catch {
    return null;
  }
}

/** What the engine (and a rule) made of an answer, in centipawns from the player's side. */
export interface PracticeEvaluation {
  /** The best move in the position. */
  best: number;
  /** The answer. */
  move: number;
  /** The move played in the game. */
  original: number;
  /** For a lesson judged by its rule: whether the rule fires on the answer. Null otherwise. */
  ruleFires: boolean | null;
}

/** Why an answer isn't a better move. */
export type PracticeMiss =
  /** It is the move played in the game. */
  | "same_move"
  /** It is no better than the move played. */
  | "worse"
  /** It beats the move played, but is still clearly worse than the better move. */
  | "short"
  /** It breaks the lesson's rule again. */
  | "rule";

export type PracticeVerdict = { pass: true } | { pass: false; why: PracticeMiss };

/**
 * Judges an answer. Judged by the engine, it passes within `PRACTICE_MARGIN` of the better move
 * and no worse than the move played. Judged by a rule, it passes once the rule no longer fires,
 * unless it costs clearly more than the move played: dropping a piece to avoid an early queen
 * move isn't the lesson.
 */
export function gradePractice(lesson: Lesson, move: string, e: PracticeEvaluation): PracticeVerdict {
  if (move === lesson.userMove) return { pass: false, why: "same_move" };
  if (practiceJudging(lesson) === "rule" && e.ruleFires !== null) {
    if (e.ruleFires) return { pass: false, why: "rule" };
    if (e.move < e.original - PRACTICE_MARGIN) return { pass: false, why: "worse" };
    return { pass: true };
  }
  if (e.move < e.original) return { pass: false, why: "worse" };
  if (e.best - e.move > PRACTICE_MARGIN) return { pass: false, why: "short" };
  return { pass: true };
}

/**
 * Measures an answer with the engine, and, for a lesson judged by its rule, asks the rule about
 * it as a move in its game (`history`; the position alone when null). Also gives the engine's
 * expected reply to it, and the rule as it fired, so a miss can be explained.
 */
export async function evaluatePractice(
  lesson: Lesson,
  history: PracticeHistory | null,
  move: string,
  using: { engine: Engine; depth: number; rules: RuleJudge | null },
): Promise<PracticeEvaluation & { reply: string | null; fired: FiredRule | null }> {
  const opts = { depth: using.depth, multipv: 1 };
  const after = async (m: string) => {
    const game = new Game(lesson.fenBefore, [m]);
    const cands = game.isGameOver() ? [] : await using.engine.analyse(game.fen, opts);
    return { score: scoreAfter(game, cands, lesson.userColour), reply: cands[0]?.pv[0] ?? null };
  };
  const [[top], answer, original] = await Promise.all([
    using.engine.analyse(lesson.fenBefore, opts),
    after(move),
    after(lesson.userMove),
  ]);
  // Without an analysis of the position, the better of the two moves stands in for the best.
  const best = top?.score ?? Math.max(answer.score, original.score);
  // `source` again only to narrow: judged by a rule is always a rule's lesson.
  const rule = practiceJudging(lesson) === "rule" && lesson.source === "rule" ? lesson.rule : null;
  const { start, moves } = history ?? { start: lesson.fenBefore, moves: [] };
  const fired =
    rule === null || !using.rules
      ? null
      : (using.rules
          .judge({
            start,
            moves: [...moves, move],
            eval: {
              before: best,
              after: answer.score,
              best: top?.move ?? move,
              ...(answer.reply ? { reply: answer.reply } : {}),
            },
          })
          .find((r) => r.rule === rule) ?? null);
  return {
    best,
    move: answer.score,
    original: original.score,
    ruleFires: rule === null || !using.rules ? null : fired !== null,
    reply: answer.reply,
    fired,
  };
}

/** How an exercise went: solved at the first try, at the second, or not at all. */
export type PracticeResult = "first_try" | "second_try" | "missed";

export interface PracticeSchedule {
  intervalDays: number;
  /** When it is next due (milliseconds since the epoch). */
  dueAt: number;
}

/** When a position comes back, from its current interval and how it just went (`PRACTICE_INTERVAL`). */
export function schedulePractice(
  intervalDays: number,
  result: PracticeResult,
  now: number,
): PracticeSchedule {
  if (result !== "first_try") return { intervalDays: 0, dueAt: now + PRACTICE_INTERVAL.againMs };
  const next =
    intervalDays <= 0
      ? PRACTICE_INTERVAL.firstDays
      : Math.min(PRACTICE_INTERVAL.maxDays, Math.round(intervalDays * PRACTICE_INTERVAL.growth));
  return { intervalDays: next, dueAt: now + next * DAY_MS };
}

/** Whether a position is due at `now` (milliseconds since the epoch). */
export const isDue = (item: { dueAt: number }, now: number): boolean => item.dueAt <= now;

/**
 * A session's positions: those due (`isDue`). Ones practised before come first, longest waiting first:
 * they are the reviews the schedule is for. Then the new ones (`attempts` 0), all as if due
 * together, since a lesson is only given a time when it is first offered: one left over from an
 * earlier game hasn't waited for anything. Positions due together come in a random order spread
 * across games: the game least used so far in the session, then not the last one's game, so a
 * session isn't one game's first mistakes in move order. Never two on the same principle in a
 * row while another principle is due; that wins over reviews first, so a new position can come
 * ahead of reviews that would repeat the last principle. Mixed, so neither the game nor the
 * principle is a clue to the answer. While five or more reviews are due, no new position is
 * offered: a missed one is due again in ten minutes, so a player who keeps missing sees new ones
 * later, on purpose. `random` is there for tests.
 */
export function practiceBatch<
  T extends { principle: string; gameId: string; dueAt: number; attempts: number },
>(items: readonly T[], now: number, size: number, random: () => number = Math.random): T[] {
  // Reviews by due time, then the new ones, all tied.
  const waited = (a: T, b: T) =>
    a.attempts === 0 ? (b.attempts === 0 ? 0 : 1) : b.attempts === 0 ? -1 : a.dueAt - b.dueAt;
  const due = items.filter((item) => isDue(item, now)).map((item) => ({ item, key: random() }));
  const uses = new Map<string, number>();
  const batch: T[] = [];
  while (batch.length < size && due.length > 0) {
    const last = batch.at(-1);
    const used = (item: T) => uses.get(item.gameId) ?? 0;
    const repeats = (item: T, of: keyof T) => (last !== undefined && item[of] === last[of] ? 1 : 0);
    due.sort(
      (a, b) =>
        waited(a.item, b.item) ||
        used(a.item) - used(b.item) ||
        repeats(a.item, "gameId") - repeats(b.item, "gameId") ||
        repeats(a.item, "principle") - repeats(b.item, "principle") ||
        a.key - b.key,
    );
    const [first] = due;
    if (first === undefined) break;
    // The first spreads games but repeats the principle: take the next in order that changes
    // it, which may spread games less, or come later in order when none tied with it does.
    const next = repeats(first.item, "principle")
      ? Math.max(
          0,
          due.findIndex(({ item }) => !repeats(item, "principle")),
        )
      : 0;
    for (const { item } of due.splice(next, 1)) {
      batch.push(item);
      uses.set(item.gameId, used(item) + 1);
    }
  }
  return batch;
}
