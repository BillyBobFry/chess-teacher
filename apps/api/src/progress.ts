/**
 * The player's progress: lessons counted by the principle or concept they teach, across their
 * recent games, and the lessons behind each count. Games are read as saved; only the games a
 * principle's page lists are brought up to date, as that page sends their lessons whole, and the
 * trend's, whose lessons say whether they were shown only once brought up to date.
 */

import {
  isRuleId,
  type GameOutcome,
  type GameSummary,
  type PrincipleDetailResponse,
  type PrincipleGame,
  type PrincipleGameCount,
  type PrincipleLesson,
  type PrincipleProgress,
  type PrincipleSource,
  type ProgressResponse,
  type TrendGame,
} from "@chess-teacher/contract";
import {
  gameLoss,
  gameLossWithUndone,
  gameOutcome,
  isConceptId,
  isPrincipleId,
  playedLine,
  reviewLessons,
  reviewTree,
  rewindsOf,
  undoneOf,
  upgradeSession,
  type Lesson,
  type ReviewLine,
  type SavedSessionState,
} from "@chess-teacher/core";
import type { GameRow } from "./db/schema.ts";

/** The lessons a saved game has, as any version saved them. */
export const savedLessons = (row: GameRow): Lesson[] => (row.state as { lessons?: Lesson[] }).lessons ?? [];

/**
 * The principle a lesson teaches, or null when this version of the core doesn't know it. A
 * rule is its own principle, whether or not the app still has its pack (ADR 0002).
 */
export function principleOf(l: Lesson): { source: PrincipleSource; id: string } | null {
  switch (l.source) {
    case "diagnosis":
      return l.concept && isConceptId(l.concept) ? { source: "diagnosis", id: l.concept } : null;
    case "rule":
      return isRuleId(l.rule) ? { source: "rule", id: l.rule } : null;
    // A lesson saved before diagnosis has no `source`: it's a feature lesson.
    default:
      return isPrincipleId(l.principle) ? { source: "features", id: l.principle } : null;
  }
}

/** Whether a principle page can show this source and id: one the core knows, or a rule's. */
export const isPrinciple = (source: string, id: string): source is PrincipleSource =>
  (source === "diagnosis" && isConceptId(id)) ||
  (source === "features" && isPrincipleId(id)) ||
  (source === "rule" && isRuleId(id));

/** A rule lesson's title in each locale its pack wrote one for. */
const titlesOf = (l: Lesson): Record<string, string> | undefined =>
  l.source === "rule"
    ? Object.fromEntries(Object.entries(l.text).map(([locale, copy]) => [locale, copy.title]))
    : undefined;

/**
 * How a finished game ended (core's `gameOutcome`), or null while it is being played. A save
 * from before resigning was recorded reads as not resigned.
 */
export const outcomeOf = (
  s: Omit<Parameters<typeof gameOutcome>[0], "resigned"> & { resigned?: boolean },
  finished: boolean,
): GameOutcome | null => (finished ? gameOutcome({ ...s, resigned: s.resigned ?? false }) : null);

/**
 * How a saved game ended, or null while it is being played: as stored, so a list narrowed by
 * outcome shows the outcome it was narrowed by, or worked out for a game finished before
 * outcomes were kept.
 */
const savedOutcome = (row: GameRow): GameOutcome | null =>
  row.outcome ?? outcomeOf(row.state as SavedSessionState, row.finished);

/** A game for a list: read as saved, as only its count of rewinds differs between versions. */
export function summaryOf(row: GameRow): GameSummary {
  const s = row.state as SavedSessionState;
  return {
    id: row.id,
    source: row.source,
    mode: row.mode,
    userColour: s.userColour,
    moves: s.moves.length,
    finished: row.finished,
    outcome: savedOutcome(row),
    opponentRating: row.opponentRating,
    lessons: reviewLessons(s).length,
    rewinds: rewindsOf(s),
    updatedAt: row.updatedAt.toISOString(),
    playedAt: row.playedAt?.toISOString() ?? null,
    playedTimeKnown: row.playedTimeKnown,
    opening: row.opening,
  };
}

/** A game's date, as its list orders it (`gameDate`). */
const dateOf = (row: GameRow): string => (row.playedAt ?? row.updatedAt).toISOString();

/**
 * Lessons counted by what they teach, most common first, and the finished games' average loss
 * per move, oldest first. Counted as the review lists them: lessons in an earlier try count,
 * but not those taken back before they were shown. `rows` are the player's games, newest first.
 */
export function progressOf(rows: GameRow[]): ProgressResponse {
  return { games: rows.length, ...lessonsOf(rows), trend: { games: trendOf(rows) } };
}

/**
 * The finished games with an average loss (core's `gameLoss`), oldest first, each with how it
 * ended, how the player went back in it and the lessons it showed, so a low loss reached by undoing moves reads
 * as that.
 */
function trendOf(rows: GameRow[]): TrendGame[] {
  return [...rows].reverse().flatMap((row): TrendGame[] => {
    const s = row.state as SavedSessionState;
    const loss = row.finished ? gameLoss(s) : null;
    if (!loss) return [];
    // Brought up to date for its lessons alone: before version 14 they said whether they were shown otherwise.
    const lessons = reviewLessons(upgradeSession(s));
    return [
      {
        id: row.id,
        source: row.source,
        date: dateOf(row),
        outcome: savedOutcome(row),
        opponentRating: row.opponentRating,
        loss: loss.loss,
        rewinds: rewindsOf(s),
        takebacks: undoneOf(s).takebacks,
        lessons: lessons.filter((l) => l.revealed).length,
        lessonsFixed: lessons.filter((l) => l.status === "fixed").length,
        lossWithUndone: gameLossWithUndone(s)?.loss ?? null,
      },
    ];
  });
}

/** The lessons in `rows` (newest first), and by what they teach, most common first. */
function lessonsOf(rows: GameRow[]): Pick<ProgressResponse, "lessons" | "principles"> {
  const byPrinciple = new Map<string, PrincipleProgress>();
  let lessons = 0;
  rows.forEach((row, gameIndex) => {
    const seenInGame = new Set<string>();
    for (const l of reviewLessons({ lessons: savedLessons(row) })) {
      const principle = principleOf(l);
      if (!principle) continue;
      const key = `${principle.source}:${principle.id}`;
      lessons += 1;
      // Games come newest first, so a rule is titled as its newest lesson was taught.
      const title = titlesOf(l);
      const p =
        byPrinciple.get(key) ??
        ({
          ...principle,
          ...(title ? { title } : {}),
          lessons: 0,
          fixed: 0,
          recentGames: 0,
        } satisfies PrincipleProgress);
      p.lessons += 1;
      if (l.status === "fixed") p.fixed += 1;
      if (gameIndex < 5 && !seenInGame.has(key)) {
        p.recentGames += 1;
        seenInGame.add(key);
      }
      byPrinciple.set(key, p);
    }
  });
  return { lessons, principles: [...byPrinciple.values()].sort((a, b) => b.lessons - a.lessons) };
}

/** A line's lessons in the review's order, each with whether it's on the line the game ended on. */
function* treeLessons(
  line: ReviewLine,
  onGameLine: boolean,
): Generator<{ lesson: Lesson; onGameLine: boolean }> {
  for (const item of line.items) {
    if (item.kind === "lesson") yield { lesson: item.lesson, onGameLine };
    else yield* treeLessons(item.line, false);
  }
}

/**
 * One principle or concept: its counts, as on the progress page, every lesson behind them,
 * grouped by game (newest first) in the order the game's review lists them, and how many each
 * game has and how it ended (oldest first).
 */
export function principleDetailOf(
  rows: GameRow[],
  source: PrincipleSource,
  id: string,
): PrincipleDetailResponse {
  const matches = (l: Lesson) => {
    const principle = principleOf(l);
    return principle?.source === source && principle.id === id;
  };
  const occurrences: PrincipleGame[] = [];
  const perGame: PrincipleGameCount[] = [];
  for (const row of rows) {
    const count = reviewLessons({ lessons: savedLessons(row) }).filter(matches).length;
    perGame.unshift({ id: row.id, date: dateOf(row), outcome: savedOutcome(row), count });
    if (count === 0) continue;
    const state = upgradeSession(row.state as SavedSessionState);
    const lessons: PrincipleLesson[] = [];
    for (const { lesson, onGameLine } of treeLessons(reviewTree(state), true)) {
      if (matches(lesson)) lessons.push({ lesson, played: playedLine(state, lesson), onGameLine });
    }
    occurrences.push({ game: summaryOf(row), lessons, disabledLessons: state.config.disabledLessons });
  }
  return {
    games: rows.length,
    progress: lessonsOf(rows).principles.find((p) => p.source === source && p.id === id) ?? null,
    occurrences,
    perGame,
  };
}
