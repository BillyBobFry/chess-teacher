import { CONSEQUENCE, COSTLY_THRESHOLD, MISSED_CHANCE, turnOf, type LessonKind } from "@chess-teacher/core";
import { ParaglideMessage } from "@inlang/paraglide-js-react";
import {
  ArrowDown,
  BookOpen,
  GraduationCap,
  MessageSquareText,
  Search,
  Star,
  Swords,
  Zap,
} from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import { lineMoves, spokenNumberedMove } from "../lib/moves.ts";
import { bookMovesText, type NamedBookExit } from "../lib/openings.ts";
import type { VerdictMark } from "../lib/verdict-marks.ts";
import { m } from "../paraglide/messages.js";
import { Button } from "../ui/Button.tsx";
import { Popover, PopoverTrigger } from "../ui/Popover.tsx";
import type { Orientation } from "./Board.tsx";
import { ListMoveButton } from "./MoveButton.tsx";
import { Figurines, Notation, notated } from "./Notation.tsx";
import { OpeningPageLink } from "./OpeningPageLink.tsx";

// In a list rather than a sentence, so it can take a full 44px target (UX-23).
const TARGET = "pointer-coarse:min-h-11 pointer-coarse:min-w-11";

/**
 * A mark's size, and an outline pictogram's stroke: at 16px with a 2.5 stroke (1.7px drawn) each
 * reads at a glance beside a move and tells from the others; at lucide's default 2 a 12px one
 * drew a 1px line that faded into the text (UX-123). Still under a row's line height, so a mark
 * never makes its row taller.
 */
const MARK = "size-4 shrink-0";
const STROKE = 2.5;

/**
 * Marks a move the opponent played at full strength: a lightning bolt, filled, for the strength
 * it played with (UX-123), a shape no other mark has (UX-36). Its meaning is said in words beside
 * it.
 */
export const FullStrengthMark = () => (
  <Zap aria-hidden data-mark="full-strength" className={`${MARK} fill-current text-warning`} />
);

/**
 * Marks a move with a coach's note: a speech bubble with lines of text, for what the coach says
 * (UX-123), a shape no other mark has (UX-36), in the coach's colour (success). Its meaning is
 * said in words beside it.
 */
export const NoteMark = () => (
  <MessageSquareText aria-hidden data-mark="note" strokeWidth={STROKE} className={`${MARK} text-success`} />
);

/**
 * Marks the move that left the opening book: a book, a shape no other mark has (UX-36), in the
 * muted text colour, as leaving the book is neither good nor bad. Its meaning is said in words
 * beside it.
 */
export const BookMark = () => (
  <BookOpen aria-hidden data-mark="book-exit" strokeWidth={STROKE} className={`${MARK} text-fg-muted`} />
);

/**
 * Marks a move of the player's that was the engine's own choice (UX-120): a star, as a chess book
 * marks a good move, in the coach's colour (success). Its meaning is said in words beside it.
 */
export const BestMark = () => (
  <Star aria-hidden data-mark="best" className={`${MARK} fill-current text-success`} />
);

/**
 * Marks a costly move of the player's (UX-120): an arrow pointing down, as the player's winning
 * chances went, in the colour of a mistake's consequences. Its meaning is said in words beside it.
 */
export const CostlyMark = () => (
  <ArrowDown aria-hidden data-mark="costly" strokeWidth={STROKE} className={`${MARK} text-warning`} />
);

/**
 * Marks a move of a game saved before best lines that may be costly (UX-120): a magnifying glass,
 * as the engine's search is what tells, in the muted text colour, as nothing is known yet. Its
 * meaning is said in words beside it.
 */
export const CandidateMark = () => (
  <Search aria-hidden data-mark="candidate" strokeWidth={STROKE} className={`${MARK} text-fg-muted`} />
);

/** The mark for a verdict (`VerdictMark`). */
export const VerdictMarkIcon = ({ mark }: { mark: VerdictMark }) =>
  mark === "best" ? <BestMark /> : mark === "costly" ? <CostlyMark /> : <CandidateMark />;

/**
 * Marks a lesson: a graduation cap on its move, for what it teaches, and crossed swords on the
 * move that punished it (took a missed chance away), once that happened, for the opponent's
 * blow (UX-123). A shape for each, not just a colour (UX-36); the colour says which kind of lesson.
 */
export const LessonMark = ({ kind, mark }: { kind: LessonKind; mark: "mistake" | "punished" }) => {
  const colour = kind === MISSED_CHANCE ? "text-chance" : "text-warning";
  const Icon = mark === "mistake" ? GraduationCap : Swords;
  return <Icon aria-hidden data-mark={mark} strokeWidth={STROKE} className={`${MARK} ${colour}`} />;
};

/** Which kinds of mark a review's move list shows. */
export interface MarkKinds {
  mistake: boolean;
  /** A move that punished a mistake. */
  punished: boolean;
  chance: boolean;
  /** A move that took a missed chance away. */
  chanceGone: boolean;
  fullStrength: boolean;
  /** A move with a coach's note. */
  note: boolean;
  /** The move that left the opening book. */
  bookExit: boolean;
  /** A move of the player's that was the engine's own choice, with no lesson. */
  best: boolean;
  /** A costly move of the player's with no lesson. */
  costly: boolean;
  /** A move of the player's that may be costly, in a game saved before best lines. */
  candidate: boolean;
}

export function markKinds({
  lessons,
  punished,
  levelled,
  notes,
  bookExit,
  verdicts,
}: Pick<MoveListReplay, "lessons" | "punished" | "levelled" | "notes" | "bookExit" | "verdicts">): MarkKinds {
  const kinds = new Set(lessons.values());
  const punishments = new Set(punished.values());
  return {
    mistake: kinds.has(CONSEQUENCE),
    punished: punishments.has(CONSEQUENCE),
    chance: kinds.has(MISSED_CHANCE),
    chanceGone: punishments.has(MISSED_CHANCE),
    fullStrength: levelled.size > 0,
    note: notes.size > 0,
    bookExit: bookExit !== null,
    // A lesson's move shows the lesson's mark, not its verdict's (UX-118).
    ...verdictKinds(lessons, verdicts),
  };
}

function verdictKinds(lessons: ReadonlyMap<number, LessonKind>, verdicts: ReadonlyMap<number, VerdictMark>) {
  const shown = new Set([...verdicts].flatMap(([i, mark]) => (lessons.has(i) ? [] : [mark])));
  return { best: shown.has("best"), costly: shown.has("costly"), candidate: shown.has("candidate") };
}

/**
 * What each mark in the review's move list means, with the same marks beside the words, so the
 * two can't drift apart. Only the kinds of mark the game has.
 */
export function MoveMarksLegend({
  mistake,
  punished,
  chance,
  chanceGone,
  fullStrength,
  note,
  bookExit,
  best,
  costly,
  candidate,
}: MarkKinds) {
  // A box one text line high, so each mark sits centred on its label's first line.
  const item = (mark: ReactNode, label: string) => (
    <li className="flex gap-2">
      <span className="flex h-5 w-4 shrink-0 items-center justify-center">{mark}</span>
      <span>{label}</span>
    </li>
  );
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0 text-sm">
      {mistake && item(<LessonMark kind={CONSEQUENCE} mark="mistake" />, m.moves_mark_mistake())}
      {punished && item(<LessonMark kind={CONSEQUENCE} mark="punished" />, m.moves_mark_punished())}
      {chance && item(<LessonMark kind={MISSED_CHANCE} mark="mistake" />, m.moves_mark_chance())}
      {chanceGone && item(<LessonMark kind={MISSED_CHANCE} mark="punished" />, m.moves_mark_chance_gone())}
      {fullStrength && item(<FullStrengthMark />, m.moves_mark_full_strength())}
      {note && item(<NoteMark />, m.moves_mark_note())}
      {bookExit && item(<BookMark />, m.moves_mark_book_exit())}
      {best && item(<BestMark />, m.moves_mark_best())}
      {costly && item(<CostlyMark />, m.moves_mark_costly({ threshold: COSTLY_THRESHOLD }))}
      {candidate && item(<CandidateMark />, m.moves_mark_candidate())}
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
  /** The opponent's moves that punished a lesson's mistake or took its chance away, and its kind. */
  punished: ReadonlyMap<number, LessonKind>;
  /** Where the opponent played at full strength, to punish a lesson's mistake. */
  levelled: ReadonlySet<number>;
  /** The moves with a coach's note (a game's explanation, D18). */
  notes: ReadonlySet<number>;
  /** Where the game first left the opening book, or null. */
  bookExit: NamedBookExit | null;
  /** The verdict mark on each of the player's moves that has one, by index (UX-120). */
  verdicts: ReadonlyMap<number, VerdictMark>;
}

const NONE = new Map<number, never>();

/** What a verdict's mark says, after the move, for screen readers. */
const VERDICT_SPOKEN: Record<VerdictMark, () => string> = {
  best: m.moves_best,
  costly: m.moves_costly,
  candidate: m.moves_candidate,
};
const NOTHING = new Set<number>();

/** A replay with nothing to mark: a line of moves to step through, on `step`. */
export const plainReplay = (step: number, onStep: (step: number) => void): MoveListReplay => ({
  step,
  onStep,
  lessons: NONE,
  punished: NONE,
  levelled: NOTHING,
  notes: NOTHING,
  bookExit: null,
  verdicts: NONE,
});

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

  /** `empty` stands in for White's move when the game started with Black to move. */
  const cell = (i: number | null, empty: string) => {
    const move = i === null ? undefined : played[i];
    if (!move || i === null) return <span>{empty}</span>;
    if (!replay) {
      return (
        <span>
          <ListMoveButton move={move} orientation={orientation} />
        </span>
      );
    }
    const lesson = replay.lessons.get(i);
    const punished = replay.punished.get(i);
    const levelled = replay.levelled.has(i);
    const noted = replay.notes.has(i);
    const leftBook = replay.bookExit?.ply === i ? replay.bookExit : null;
    // A lesson's move shows its lesson's mark, not its verdict's (UX-118).
    const verdict = lesson ? undefined : replay.verdicts.get(i);
    // Read after the visible text, so the name still starts with what's on screen (WCAG 2.5.3).
    const spoken = spokenNumberedMove(move);
    const current = i === replay.step - 1;
    const marked =
      lesson !== undefined || verdict !== undefined || punished !== undefined || levelled || noted;
    return (
      // 8px between the move's target and the book's (UX-23).
      <span className="flex items-center gap-2">
        <Button
          variant="item"
          className={`${TARGET} gap-1`}
          aria-current={current ? "true" : undefined}
          onPress={() => replay.onStep(i + 1)}
        >
          <span className="move">
            <Figurines move={move.san} />
          </span>{" "}
          <span className="sr-only">{spoken}</span>
          {lesson && (
            <span className="sr-only">
              {" "}
              {lesson === MISSED_CHANCE ? m.moves_lesson_chance() : m.moves_lesson_mistake()}
            </span>
          )}
          {punished && (
            <span className="sr-only">
              {" "}
              {punished === MISSED_CHANCE ? m.moves_chance_gone() : m.moves_punished()}
            </span>
          )}
          {levelled && <span className="sr-only"> {m.moves_full_strength()}</span>}
          {noted && <span className="sr-only"> {m.moves_note()}</span>}
          {verdict && <span className="sr-only"> {VERDICT_SPOKEN[verdict]()}</span>}
          {/* Inside the move's target, so a tap on a mark steps to its move (UX-120). On the
              move being shown, on the surface: no mark's colour keeps 3:1 on the primary. */}
          {marked && (
            <span
              className={`flex items-center gap-0.5 rounded-inline${current ? " bg-surface px-0.5" : ""}`}
            >
              {lesson && <LessonMark kind={lesson} mark="mistake" />}
              {verdict && <VerdictMarkIcon mark={verdict} />}
              {punished && <LessonMark kind={punished} mark="punished" />}
              {levelled && <FullStrengthMark />}
              {noted && <NoteMark />}
            </span>
          )}
        </Button>
        {leftBook && <BookExitButton exit={leftBook} />}
      </span>
    );
  };

  const marks = replay && markKinds(replay);

  return (
    <>
      {/* Press to open, not a hover tooltip, so touch can read it too (UX-23). Outside the
          scrolling list, so it stays at its head. On its own line, so it takes a full 44px
          target too. */}
      {marks && Object.values(marks).some(Boolean) && (
        <p className="m-0 mb-1">
          <PopoverTrigger>
            <Button variant="link" className={TARGET}>
              {m.moves_marks_about()}
            </Button>
            <Popover label={m.moves_marks_label()}>
              <p className="m-0 mb-2 font-semibold">{m.moves_marks_label()}</p>
              <MoveMarksLegend {...marks} />
            </Popover>
          </PopoverTrigger>
        </p>
      )}
      {/* In the review the list scrolls on its own, so stepping never scrolls a lesson being read.
          Positioned, so the moves' words for screen readers (absolute) are clipped with the rows
          scrolled out of it: else they'd lengthen the review under it with empty space. */}
      <div
        ref={list}
        className={replay ? "moves relative max-h-80 overflow-y-auto overscroll-contain" : "moves"}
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

/**
 * The mark on the move that left the opening book, pressed to say so and which moves the book
 * has there instead: they're only on this move, so the legend can't say them (UX-107).
 * Not an `IconButton`: it's a mark explained on press, never by a hover tooltip (UX-107), the
 * same mark as in the legend, not an action's icon that must read alone (UX-24).
 */
function BookExitButton({ exit }: { exit: NamedBookExit }) {
  return (
    <PopoverTrigger>
      <Button variant="item" className={TARGET} aria-label={m.moves_book_exit_label()}>
        <BookMark />
      </Button>
      <Popover label={m.moves_book_exit_label()}>
        <p className="m-0">
          <BookExitText exit={exit} />
        </p>
      </Popover>
    </PopoverTrigger>
  );
}

/**
 * That a line left the opening book, and the book's moves there instead: in one line, naming the
 * opening it had reached, linked to its page when there is one.
 */
export function BookExitText({ exit }: { exit: NamedBookExit }) {
  const moves = bookMovesText(exit);
  if (exit.opening === null) return <Notation text={m.moves_book_exit({ moves })} />;
  const opening = exit.opening;
  return (
    <span>
      <ParaglideMessage
        message={m.moves_book_exit_named}
        inputs={{ opening, moves }}
        markup={{
          opening: ({ children }) => <OpeningPageLink name={opening}>{children}</OpeningPageLink>,
          moves: ({ children }) => notated(children),
        }}
      />
    </span>
  );
}
