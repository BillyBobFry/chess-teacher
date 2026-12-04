/**
 * The post-game review as a tree: the line the game ended on, with each line the player left
 * behind (`SessionState.branches`) hanging off it where they went back, and every lesson on
 * the line where its mistake was played.
 */

import { Game, fullmoveOf, plyOf, sanOf, turnOf } from "./game.ts";
import { CONSEQUENCE, lessonGap, type Lesson, type LessonStatus } from "./lessons.ts";
import type { Branch, SessionState } from "./session.ts";
import type { MoveRef } from "./text.ts";

export interface ReviewLine {
  /** The line's id (`SessionState.line`, `Branch.id`). */
  id: number;
  /** Index in its moves where it leaves the line it hangs off; 0 for the line the game ended on. */
  from: number;
  /** Its first move of its own: where it leaves the line it hangs off. Null for the game's line. */
  firstMove: MoveRef | null;
  /** Its lessons, and the lines hanging off it, in the order they happen along it. */
  items: ReviewItem[];
}

export type ReviewItem = { kind: "lesson"; lesson: Lesson } | { kind: "line"; line: ReviewLine };

/** Where two lines of moves part: the index of the first move they differ on, or where the shorter ends. */
export const whereLinesPart = (a: readonly string[], b: readonly string[]): number => {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
};

/** A lesson's index in its line's moves: the moves before its mistake, from the start position. */
export const lessonIndex = (s: Pick<SessionState, "startFen">, lesson: Pick<Lesson, "ply">): number =>
  lesson.ply - plyOf(s.startFen);

/** Lessons the player can review: all but those whose moves were undone before they counted. */
export const reviewLessons = <L extends { status: LessonStatus }>(s: { lessons: L[] }): L[] =>
  s.lessons.filter((l) => l.status !== "rewound");

export function reviewTree(s: SessionState): ReviewLine {
  const start = plyOf(s.startFen);
  const lines = [{ id: s.line, moves: s.moves }, ...s.branches];

  // A line hangs off the later line it shares most moves with: the one the player went on to
  // play from where they went back. Later lines have larger ids, so this can't loop. On a tie,
  // the latest, so two tries from the same move sit side by side.
  const parent = new Map<number, { id: number; from: number }>();
  for (const b of s.branches) {
    let best: { id: number; from: number } | null = null;
    for (const other of lines) {
      if (other.id <= b.id) continue;
      const from = whereLinesPart(b.moves, other.moves);
      if (!best || from > best.from || (from === best.from && other.id > best.id)) {
        best = { id: other.id, from };
      }
    }
    // Only a malformed save has no later line: hang it off the game's line, so nothing is lost.
    parent.set(b.id, best ?? { id: s.line, from: whereLinesPart(b.moves, s.moves) });
  }

  const nodes = new Map<number, ReviewLine>();
  for (const l of lines) {
    const from = parent.get(l.id)?.from ?? 0;
    const own = l.moves[from];
    const fen = new Game(s.startFen, l.moves.slice(0, from)).fen;
    nodes.set(l.id, {
      id: l.id,
      from,
      firstMove:
        l.id === s.line || own === undefined
          ? null
          : { moveNumber: fullmoveOf(fen), colour: turnOf(fen), san: sanOf(fen, own) },
      items: [],
    });
  }
  const node = (id: number) => {
    const n = nodes.get(id);
    if (!n) throw new Error(`No line ${id}`);
    return n;
  };

  // Items carry their position along the line, for ordering.
  const placed = new Map<number, { at: number; order: number; item: ReviewItem }[]>();
  const place = (lineId: number, at: number, order: number, item: ReviewItem) => {
    const list = placed.get(lineId) ?? [];
    list.push({ at, order, item });
    placed.set(lineId, list);
  };

  // A lesson sits where its mistake was played: on a shared stretch of moves, that's the line
  // nearest the game's own.
  for (const lesson of reviewLessons(s)) {
    const at = lesson.ply - start;
    let lineId = nodes.has(lesson.line) ? lesson.line : s.line;
    for (let p = parent.get(lineId); p && at < p.from; p = parent.get(lineId)) lineId = p.id;
    // After a line hanging off at the same move: that one was played first.
    place(lineId, at, 1, { kind: "lesson", lesson });
  }

  // Lines with no lessons of their own anywhere down them have nothing to review.
  const build = (id: number): boolean => {
    let any = (placed.get(id) ?? []).length > 0;
    for (const b of s.branches) {
      if (parent.get(b.id)?.id !== id) continue;
      if (build(b.id)) {
        const child = node(b.id);
        place(id, child.from, 0, { kind: "line", line: child });
        any = true;
      }
    }
    node(id).items = (placed.get(id) ?? [])
      .sort((a, b) => a.at - b.at || a.order - b.order || idOf(a.item) - idOf(b.item))
      .map((p) => p.item);
    return any;
  };
  build(s.line);

  return node(s.line);
}

const idOf = (item: ReviewItem): number => (item.kind === "lesson" ? item.lesson.id : item.line.id);

/**
 * The reviewable lessons whose mistake was played on `line` (`SessionState.line` or a
 * `Branch.id`), in the order played. A mistake on moves two lines share belongs to both,
 * whichever line recorded it.
 */
export function lessonsOnLine(s: SessionState, line: number): Lesson[] {
  const lines = new Map([[s.line, s.moves], ...s.branches.map((b): [number, string[]] => [b.id, b.moves])]);
  const moves = lines.get(line);
  if (!moves) return [];
  const start = plyOf(s.startFen);
  return reviewLessons(s)
    .filter((l) => {
      const at = l.ply - start;
      const own = lines.get(l.line) ?? s.moves;
      return at < moves.length && whereLinesPart(own, moves) > at;
    })
    .sort((a, b) => a.ply - b.ply || a.id - b.id);
}

/**
 * The moves on `line` that the opponent played at full strength (`OpponentMode` "levelled"),
 * by index in its moves, each with the lesson it was pursuing: the biggest consequence still
 * pending and not bound for the review (`activeLesson` in session.ts). Empty for saves before
 * version 9, which didn't record it by move.
 *
 * The lesson is null where the save can't tell. It keeps only how each lesson ended, on the
 * line it ended on, and whether it is bound for the review now, not when the move was played.
 * So a lesson is named only when it is the one pending candidate, or the biggest one, known
 * to be pending on these moves and never bound for the review.
 */
export function levelledMoves(s: SessionState, line: number): Map<number, Lesson | null> {
  const lines = new Map<number, Omit<Branch, "id">>([
    [s.line, s],
    ...s.branches.map((b): [number, Branch] => [b.id, b]),
  ]);
  const levelled = new Map<number, Lesson | null>();
  const own = lines.get(line);
  if (!own) return levelled;
  const start = plyOf(s.startFen);
  // A lesson recorded on a line the save no longer has sits on the game's own line.
  const shared = (l: Lesson) => whereLinesPart((lines.get(l.line) ?? s).moves, own.moves);
  own.modes.forEach((mode, at) => {
    if (mode !== "levelled" || at >= own.moves.length) return;
    // Every consequence whose mistake came before this move on this line, unless the moves its
    // line shares with this one show it had ended by then.
    const candidates = s.lessons.filter((l) => {
      const from = l.ply - start;
      if (l.kind !== CONSEQUENCE || from >= at || shared(l) <= from) return false;
      const ended = l.resolvedPly === null ? null : l.resolvedPly - start;
      return l.status === "pending" || ended === null || ended > at || shared(l) < ended;
    });
    const [biggest] = [...candidates].sort((a, b) => lessonGap(b) - lessonGap(a) || a.id - b.id);
    // Its line shares this move, and it ended after it. Bound for the review now, it may not
    // have been yet.
    const known = (l: Lesson) =>
      l.status !== "rewound" &&
      (l.resolvedPly === null || l.resolvedPly - start > at) &&
      shared(l) > at &&
      !l.deferred;
    levelled.set(at, biggest && (candidates.length === 1 || known(biggest)) ? biggest : null);
  });
  return levelled;
}

/** How many of the opponent's moves pursued a lesson, and the first and last move numbers. */
export interface LevelledStretch {
  count: number;
  first: number;
  last: number;
}

/**
 * The opponent's moves played at full strength in pursuit of `lesson`, on the line it was
 * played out on. Null when there were none, or when the save can't tell which lesson one of
 * the moves in its time was pursuing (`levelledMoves`), so a count is never short.
 */
export function levelledStretch(s: SessionState, lesson: Lesson): LevelledStretch | null {
  const line = lesson.line === s.line || s.branches.some((b) => b.id === lesson.line) ? lesson.line : s.line;
  const start = plyOf(s.startFen);
  const from = lesson.ply - start;
  const ended = lesson.resolvedPly === null ? Infinity : lesson.resolvedPly - start;
  const pursuing: number[] = [];
  for (const [at, pursued] of levelledMoves(s, line)) {
    if (at <= from || at >= ended) continue;
    if (pursued === null) return null;
    if (pursued.id === lesson.id) pursuing.push(at);
  }
  const first = pursuing[0];
  const last = pursuing.at(-1);
  if (first === undefined || last === undefined) return null;
  const moveNumber = (at: number) => Math.floor((start + at) / 2) + 1;
  return { count: pursuing.length, first: moveNumber(first), last: moveNumber(last) };
}
