import { CONSEQUENCE, MISSED_CHANCE, turnOf, type LessonKind } from "@chess-teacher/core";
import { useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import { lineMoves, spokenNumberedMove } from "../lib/moves.ts";
import { m } from "../paraglide/messages.js";
import { Button } from "../ui/Button.tsx";
import { Popover, PopoverTrigger } from "../ui/Popover.tsx";
import type { Orientation } from "./Board.tsx";
import { MoveButton } from "./MoveButton.tsx";

/**
 * Marks a move the opponent played at full strength: a ring, a different shape from a lesson's
 * dot (UX-36). Its meaning is said in words beside it.
 */
export const FullStrengthMark = () => (
  <span aria-hidden className="size-2.5 shrink-0 rounded-full border-2 border-warning" />
);

/** Marks a lesson's move: a dot, not just a colour (UX-36); its colour says which kind. */
export const LessonMark = ({ kind }: { kind: LessonKind }) => (
  <span
    aria-hidden
    className={`size-2 shrink-0 rounded-full ${kind === MISSED_CHANCE ? "bg-chance" : "bg-warning"}`}
  />
);

/** Which kinds of mark a review's move list shows. */
export interface MarkKinds {
  mistake: boolean;
  chance: boolean;
  fullStrength: boolean;
}

export function markKinds({ lessons, levelled }: Pick<MoveListReplay, "lessons" | "levelled">): MarkKinds {
  const kinds = new Set(lessons.values());
  return {
    mistake: kinds.has(CONSEQUENCE),
    chance: kinds.has(MISSED_CHANCE),
    fullStrength: levelled.size > 0,
  };
}

/**
 * What each mark in the review's move list means, with the same marks beside the words, so the
 * two can't drift apart. Only the kinds of mark the game has.
 */
export function MoveMarksLegend({ mistake, chance, fullStrength }: MarkKinds) {
  // A box one text line high, so each mark sits centred on its label's first line.
  const item = (mark: ReactNode, label: string) => (
    <li className="flex gap-2">
      <span className="flex h-5 w-2.5 shrink-0 items-center justify-center">{mark}</span>
      <span>{label}</span>
    </li>
  );
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0 text-sm">
      {mistake && item(<LessonMark kind={CONSEQUENCE} />, m.moves_mark_mistake())}
      {chance && item(<LessonMark kind={MISSED_CHANCE} />, m.moves_mark_chance())}
      {fullStrength && item(<FullStrengthMark />, m.moves_mark_full_strength())}
    </ul>
  );
}

/** The moves of a finished game, as the review's replay steps through them. */
export interface MoveListReplay {
  /** Moves played on the board: the one before it is marked as being shown. */
  step: number;
  onStep: (step: number) => void;
  /** Where each lesson's mistake is in the moves, and what kind it is. */
  lessons: ReadonlyMap<number, LessonKind>;
  /** Where the opponent played at full strength, to punish a lesson's mistake. */
  levelled: ReadonlySet<number>;
}

/**
 * The game's moves in pairs. In play each move previews its board, and the list keeps the
 * latest in view; in the review (`replay`) each move puts the replay's board there.
 */
export function MoveList({
  startFen,
  moves,
  orientation,
  replay,
}: {
  startFen: string;
  moves: string[];
  orientation: Orientation;
  replay: MoveListReplay | null;
}) {
  const played = useMemo(() => lineMoves(startFen, moves), [startFen, moves]);
  const black = turnOf(startFen) === "b";
  const rows: [number, number | null, number | null][] = [];
  const all: (number | null)[] = black ? [null, ...played.keys()] : [...played.keys()];
  for (let i = 0; i < all.length; i += 2) rows.push([i / 2 + 1, all[i] ?? null, all[i + 1] ?? null]);
  const list = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  // Braces matter: newer browsers return a Promise from scrollIntoView, and React would
  // try to call it as the effect's cleanup.
  useEffect(() => {
    if (!replay) end.current?.scrollIntoView({ block: "nearest" });
  }, [moves.length, replay]);

  // Keep the move being shown in view by scrolling the list alone: scrollIntoView would also
  // scroll the panel around it, away from a lesson being read, with every step.
  const step = replay?.step;
  useLayoutEffect(() => {
    const box = list.current;
    const current = box?.querySelector('[aria-current="true"]');
    if (!box || !current) return;
    const item = current.getBoundingClientRect();
    const view = box.getBoundingClientRect();
    if (item.top < view.top) box.scrollTop -= view.top - item.top;
    else if (item.bottom > view.bottom) box.scrollTop += item.bottom - view.bottom;
  }, [step]);

  // In a list rather than a sentence, so it can take a full 44px target (UX-23).
  const size = "pointer-coarse:min-h-11 pointer-coarse:min-w-11";

  /** `empty` stands in for White's move when the game started with Black to move. */
  const cell = (i: number | null, empty: string) => {
    const move = i === null ? undefined : played[i];
    if (!move || i === null) return <span>{empty}</span>;
    if (!replay) {
      return (
        <span>
          <MoveButton move={move} orientation={orientation} className={size}>
            {move.san}
          </MoveButton>
        </span>
      );
    }
    const lesson = replay.lessons.get(i);
    const levelled = replay.levelled.has(i);
    // Read after the visible text, so the name still starts with what's on screen (WCAG 2.5.3).
    const spoken = spokenNumberedMove(move);
    return (
      <span className="flex items-center gap-1">
        <Button
          variant="item"
          className={size}
          aria-current={i === replay.step - 1 ? "true" : undefined}
          onPress={() => replay.onStep(i + 1)}
        >
          <span className="move">{move.san}</span> <span className="sr-only">{spoken}</span>
          {lesson && (
            <span className="sr-only">
              {" "}
              {lesson === MISSED_CHANCE ? m.moves_lesson_chance() : m.moves_lesson_mistake()}
            </span>
          )}
          {levelled && <span className="sr-only"> {m.moves_full_strength()}</span>}
        </Button>
        {lesson && <LessonMark kind={lesson} />}
        {levelled && <FullStrengthMark />}
      </span>
    );
  };

  const marks = replay && markKinds(replay);

  return (
    <>
      {/* Press to open, not a hover tooltip, so touch can read it too (UX-23). Outside the
          scrolling list, so it stays at its head. On its own line, so it takes a full 44px
          target too. */}
      {marks && (marks.mistake || marks.chance || marks.fullStrength) && (
        <p className="m-0 mb-1">
          <PopoverTrigger>
            <Button variant="link" className={size}>
              {m.moves_marks_about()}
            </Button>
            <Popover label={m.moves_marks_label()}>
              <p className="m-0 mb-2 font-semibold">{m.moves_marks_label()}</p>
              <MoveMarksLegend {...marks} />
            </Popover>
          </PopoverTrigger>
        </p>
      )}
      {/* In the review the list scrolls on its own, so stepping never scrolls a lesson being read. */}
      <div
        ref={list}
        className={replay ? "moves max-h-80 overflow-y-auto overscroll-contain" : "moves"}
        aria-label={m.panel_moves()}
      >
        {rows.length === 0 && <p className="muted">{m.moves_empty()}</p>}
        <ol>
          {rows.map(([n, w, b]) => (
            <li key={n}>
              <span className="n">{n}.</span>
              {cell(w, "…")}
              {cell(b, "")}
            </li>
          ))}
        </ol>
        <div ref={end} />
      </div>
    </>
  );
}
