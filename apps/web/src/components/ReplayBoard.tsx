import {
  lessonMove,
  reviewTree,
  whereLinesPart,
  type Lesson,
  type ReviewLine,
  type SessionState,
} from "@chess-teacher/core";
import { lessonTitle, moveText } from "@chess-teacher/lesson-text";
import { ParaglideMessage } from "@inlang/paraglide-js-react";
import { useEffect, useMemo, useRef } from "react";
import type { Replay } from "../game/useReplay.ts";
import { useStepKeys } from "../game/useStepKeys.ts";
import { moveTitle } from "../lib/moves.ts";
import type { NamedBookExit } from "../lib/openings.ts";
import { replayArrows, replayArrowsCaption } from "../lib/replay.ts";
import { m } from "../paraglide/messages.js";
import { getLocale } from "../paraglide/runtime.js";
import { Button } from "../ui/Button.tsx";
import type { Key } from "../ui/Disclosure.tsx";
import { Kbd } from "../ui/Kbd.tsx";
import { BalanceGraph } from "./BalanceGraph.tsx";
import { Board, orientationOf } from "./Board.tsx";
import { BookExitText, BookMark, FullStrengthMark } from "./MoveList.tsx";
import { lessonRowId } from "./Review.tsx";
import { Stepper } from "./Stepper.tsx";
import { Notation, notated } from "./Notation.tsx";

const findLine = (line: ReviewLine, id: number): ReviewLine | null => {
  if (line.id === id) return line;
  for (const item of line.items) {
    const found = item.kind === "line" ? findLine(item.line, id) : null;
    if (found) return found;
  }
  return null;
};

/**
 * A finished game's board, stepped through move by move. Under it, the lesson whose mistake is
 * the move about to be played (drawn as an arrow, with the better move's) or just played, and
 * which earlier try the board is on when it isn't the game's own line.
 */
export function ReplayBoard({
  id,
  state,
  replay,
  balance,
  onShowLesson,
}: {
  id: string;
  state: SessionState;
  replay: Replay;
  /** Show the balance of power: the line has evaluations to draw (saves before version 3 don't). */
  balance: boolean;
  /** "Show lesson" was pressed: the review must be in view (a phone's drawer opened). */
  onShowLesson: () => void;
}) {
  const locale = getLocale();
  const { step, moves, go } = replay;
  const last = moves[step - 1] ?? null;
  const total = moves.length;
  const lessons = replay.lessons.filter(({ at }) => at === step || at === step - 1);
  const arrows = useMemo(
    () => replayArrows(replay.lessons, step, moves[step]),
    [replay.lessons, step, moves],
  );
  const caption = useMemo(
    () => replayArrowsCaption(replay.lessons, step, moves[step]),
    [replay.lessons, step, moves],
  );
  // The move just played, if the opponent played it at full strength: undefined if it didn't.
  const pursued = replay.levelled.get(step - 1);
  // The move just played, if it left the opening book.
  const leftBook = replay.bookExit?.ply === step - 1 ? replay.bookExit : null;

  useStepKeys(step, total, go);

  // Where an earlier try leaves the line it hangs off in the review, as the review says it.
  const tree = useMemo(() => reviewTree(state), [state]);
  const earlierTry = useMemo(() => {
    if (replay.line === state.line) return null;
    const from =
      findLine(tree, replay.line)?.from ??
      whereLinesPart(
        moves.map((mv) => mv.lan),
        state.moves,
      );
    const first = moves[from];
    return first ? moveTitle(first) : null;
  }, [tree, replay.line, state, moves]);

  // "Show lesson" opens it in the review and takes focus there, which on a phone is in the
  // drawer.
  const showing = useRef<Key | null>(null);
  useEffect(() => {
    if (showing.current === null || replay.open !== showing.current) return;
    const row = document.getElementById(lessonRowId(showing.current));
    showing.current = null;
    // Instant, as when a link opens a lesson, so nothing moves under reduced motion (UX-26).
    row?.scrollIntoView({ block: "start" });
    row?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
  }, [replay.open]);
  const showLesson = (lessonId: Key) => {
    showing.current = lessonId;
    replay.openLesson(lessonId);
    onShowLesson();
  };

  return (
    <>
      <Board
        id={id}
        label={m.board_game()}
        fen={last?.after ?? state.startFen}
        orientation={orientationOf(state.userColour)}
        // A replay to look at, not a board to play on: not a tab stop (keys step it instead).
        focusable={false}
        lastMove={last}
        arrows={arrows}
        animate={replay.stepped}
      />
      {balance && <BalanceGraph state={state} replay={replay} />}
      <Stepper
        label={m.replay_stepper()}
        step={step}
        total={total}
        position={last ? moveTitle(last) : m.replay_start()}
        onStep={go}
        shortcuts
      />
      {/* Room for the notes held open, so stepping on and off a lesson doesn't move the page
          (UX-27): a line's note (full strength, or leaving the book) and a lesson's note (two
          lines), a gap between. Both one-line notes on one move, with a lesson, is rare. */}
      <div className="grid min-h-19 content-start gap-1">
        {earlierTry && (
          <p className="m-0 flex flex-wrap items-baseline gap-x-3">
            <span className="text-sm font-semibold text-fg-muted">
              <Notation text={m.review_branch({ move: earlierTry })} />
            </span>
            <Button variant="link" onPress={replay.backToGame}>
              {m.replay_back_to_game()}
            </Button>
          </p>
        )}
        {/* Read out as the replay steps onto a lesson, like the board reads the move. */}
        <div aria-live="polite" className="grid gap-1">
          {pursued !== undefined && <FullStrengthNote lesson={pursued} />}
          {leftBook && <BookExitNote exit={leftBook} />}
          {lessons.map(({ lesson }) => (
            <p key={lesson.id} className="m-0 flex flex-wrap items-baseline gap-x-3">
              <span className="font-semibold">
                <Notation text={moveText(lessonMove(lesson), locale)} />
              </span>
              <span>
                <Notation text={lessonTitle(lesson, locale)} />
              </span>
              {replay.open !== lesson.id && (
                <Button variant="link" onPress={() => showLesson(lesson.id)}>
                  {m.replay_show_lesson()}
                </Button>
              )}
            </p>
          ))}
        </div>
      </div>
      {/* The arrows' caption (UX-101) takes the key hint's line while there are arrows. Both keep
          their place, and touch, with no hint, keeps the line, so nothing moves (UX-27). Under a
          board narrower than the caption (a phone's), it runs past both edges, on one line, which its
          words are few enough to fit on a 320px screen. */}
      <div className="grid grid-cols-1 pointer-coarse:min-h-5">
        {caption && (
          <p className="col-start-1 row-start-1 m-0 w-max max-w-[calc(100cqi-2rem)] min-w-full justify-self-center text-sm text-fg-muted">
            <Notation text={caption} />
          </p>
        )}
        <div className={`col-start-1 row-start-1 ${caption ? "invisible" : ""}`}>
          <StepKeysHint />
        </div>
      </div>
    </>
  );
}

/** How the keys step a replay (`useStepKeys`). Touch screens have no keys to press. */
export function StepKeysHint() {
  return (
    <p className="m-0 text-sm text-fg-muted pointer-coarse:hidden">
      <ParaglideMessage
        message={m.replay_keyboard_hint}
        inputs={{}}
        markup={{ kbd: ({ children }) => <Kbd>{children}</Kbd> }}
      />
    </p>
  );
}

/**
 * Under the opponent's move played at full strength: the mistake it was punishing, when the
 * save can tell (`levelledMoves`). One quiet line, with no way to the lesson of its own: the
 * lesson's row in the review names the same move, and its note shares this space before it.
 */
export function FullStrengthNote({ lesson }: { lesson: Lesson | null }) {
  return (
    <p className="m-0 flex items-baseline gap-2">
      <FullStrengthMark />
      <span>
        {lesson ? (
          <ParaglideMessage
            message={m.replay_full_strength}
            inputs={{ move: moveText(lessonMove(lesson), getLocale()) }}
            // "7… Bd7" is one thing to read: it doesn't break across lines.
            markup={{
              move: ({ children }) => <span className="whitespace-nowrap">{notated(children)}</span>,
            }}
          />
        ) : (
          m.replay_full_strength_unknown()
        )}
      </span>
    </p>
  );
}

/** Under the move that left the opening book: that it did, and the book's moves there instead. */
export function BookExitNote({ exit }: { exit: NamedBookExit }) {
  return (
    <p className="m-0 flex items-baseline gap-2">
      <BookMark />
      <BookExitText exit={exit} />
    </p>
  );
}
