import type { Move } from "chess.js";
import { Grid3x3 } from "lucide-react";
import { useId, useMemo, useRef, useState, type ReactNode } from "react";
import { useDialogStepKeys } from "../game/useStepKeys.ts";
import { boardAtStep, moveTitle, spokenNumberedMove } from "../lib/moves.ts";
import { m } from "../paraglide/messages.js";
import { Board, type Orientation } from "./Board.tsx";
import { Button } from "../ui/Button.tsx";
import { InlineButton } from "../ui/InlineButton.tsx";
import { MoveList, plainReplay } from "./MoveList.tsx";
import { Figurines, Notation, notated } from "./Notation.tsx";
import { Popover, PopoverTrigger } from "../ui/Popover.tsx";
import { Sheet } from "../ui/Sheet.tsx";
import { Stepper } from "./Stepper.tsx";

/**
 * A move inside a sentence that opens a popover with the board before it and the move as an
 * arrow, like a lesson's futures. The title's notation covers what an arrow can't show
 * (castling's rook, a promotion). `children` is the move as the text around it writes it, shown
 * in figurines.
 */
export function MoveButton({
  move,
  orientation,
  children,
}: {
  move: Move;
  orientation: Orientation;
  children: ReactNode;
}) {
  // Read after the visible text, so the name still starts with what's on screen (WCAG 2.5.3).
  const spoken = spokenNumberedMove(move);
  return (
    <PopoverTrigger>
      {/* Not a `Button`, so the text after it stays on its line, as with `LineButton`. */}
      <InlineButton look="move">
        <span className="move">{notated(children)}</span>
        <span className="sr-only select-none"> {spoken}</span>
      </InlineButton>
      <MovePopover move={move} orientation={orientation} />
    </PopoverTrigger>
  );
}

/**
 * A move in the move list, with the same popover as `MoveButton`: a control in a list rather
 * than text in a sentence, so it takes a full target.
 */
export function ListMoveButton({ move, orientation }: { move: Move; orientation: Orientation }) {
  // Read after the visible text, so the name still starts with what's on screen (WCAG 2.5.3).
  const spoken = spokenNumberedMove(move);
  return (
    <PopoverTrigger>
      <Button variant="inline">
        <span className="move">
          <Figurines move={move.san} />
        </span>{" "}
        <span className="sr-only">{spoken}</span>
      </Button>
      <MovePopover move={move} orientation={orientation} />
    </PopoverTrigger>
  );
}

function MovePopover({ move, orientation }: { move: Move; orientation: Orientation }) {
  const id = useId();
  const boardId = id.replace(/[^\w-]/g, "");
  const title = moveTitle(move);
  return (
    <Popover label={title}>
      <p className="m-0 mb-2 font-semibold">
        <Notation text={title} />
      </p>
      <Board
        id={boardId}
        label={m.moves_board_before({ move: title })}
        fen={move.before}
        orientation={orientation}
        focusable={false}
        arrows={[{ from: move.from, to: move.to, kind: "move" }]}
        showNotation={false}
      />
    </Popover>
  );
}

/**
 * A line of moves written out in full ("9...Bxg3 10. dxc6 Bxf2+") as one button. Its popover
 * starts like a single move's, then steps through the line like the futures do. `children` is
 * the line as the text around it writes it.
 */
export function LineButton({
  moves,
  orientation,
  children,
}: {
  moves: [Move, ...Move[]];
  orientation: Orientation;
  children: ReactNode;
}) {
  // Read after the visible text, so the name still starts with what's on screen (WCAG 2.5.3).
  const spoken = moves.map(spokenNumberedMove).join(" ");
  return (
    <PopoverTrigger>
      {/* Not a `Button`, so a long line wraps with the sentence around it. The space before the
          spoken line is inside it: outside, it would be a place to break before the full stop.
          Copying the sentence copies what is on screen. */}
      <InlineButton look="move">
        {notated(children)}
        <span className="sr-only select-none"> {spoken}</span>
      </InlineButton>
      <LinePopover moves={moves} orientation={orientation} />
    </PopoverTrigger>
  );
}

/**
 * A line of moves on a line of its own, not inside a sentence, with `LineButton`'s popover: a
 * control rather than text, so it takes a full target (UX-23), as `ListMoveButton` does.
 */
export function BlockLineButton({
  moves,
  orientation,
  children,
}: {
  moves: [Move, ...Move[]];
  orientation: Orientation;
  children: ReactNode;
}) {
  // Read after the visible text, so the name still starts with what's on screen (WCAG 2.5.3).
  const spoken = moves.map(spokenNumberedMove).join(" ");
  return (
    <PopoverTrigger>
      <Button variant="inline" className="text-start">
        {/* One span, so the button's gap doesn't open around each move. */}
        <span>
          {notated(children)}
          <span className="sr-only select-none"> {spoken}</span>
        </span>
      </Button>
      <LinePopover moves={moves} orientation={orientation} />
    </PopoverTrigger>
  );
}

/** A line's popover: the board before its first move, then a stepper through the line. */
function LinePopover({ moves, orientation }: { moves: [Move, ...Move[]]; orientation: Orientation }) {
  const first = moves[0];
  const last = moves.at(-1) ?? first;
  return (
    <Popover label={m.moves_line({ first: moveTitle(first), last: moveTitle(last) })} size="large">
      <LineSteps moves={moves} orientation={orientation} openAt={0} listed={false} />
    </Popover>
  );
}

/**
 * Words in a page's text bound to a line of moves (an opening's), as one button: the words as
 * they are, then a small board after them as the cue, as touch has no hover (UX-23). Its
 * sheet opens on the board where the line ends, the position the words describe, with the
 * line's moves under it to step back through how it got there. `moves` is the line from its
 * start; `children` is the words.
 */
export function LineSpan({
  moves,
  orientation,
  children,
}: {
  moves: [Move, ...Move[]];
  orientation: Orientation;
  children: string;
}) {
  const first = moves[0];
  const last = moves.at(-1) ?? first;
  // The icon goes with the last word, so it never wraps onto a line alone.
  const space = children.search(/\s\S*$/) + 1;
  return (
    <PopoverTrigger>
      <InlineButton look="words">
        {children.slice(0, space)}
        <span className="whitespace-nowrap">
          {children.slice(space)}
          {/* On a touch screen its target grows to 44px around it, past the line's height
              without stretching it (UX-23): the words before it are the rest of the target. */}
          <span className="relative ms-1 inline-block align-[-0.125em] pointer-coarse:after:absolute pointer-coarse:after:top-1/2 pointer-coarse:after:left-1/2 pointer-coarse:after:size-11 pointer-coarse:after:-translate-1/2 pointer-coarse:after:content-['']">
            <Grid3x3 aria-hidden data-cue="board" className="block size-[1em] text-fg-muted" />
          </span>
        </span>
        <span className="sr-only select-none"> {m.moves_show_on_board()}</span>
      </InlineButton>
      {/* A sheet, not a popover: the board, its stepper and the moves under it need more room
          than a popover gets on one side of the words. */}
      <Sheet label={m.moves_line({ first: moveTitle(first), last: moveTitle(last) })}>
        <LineSteps moves={moves} orientation={orientation} openAt={moves.length} listed />
      </Sheet>
    </PopoverTrigger>
  );
}

/**
 * Inside the popover or sheet, so each opening starts again on `openAt` (0 is before the first move).
 * `listed` lists the line's moves under the board, each a step to go to.
 */
function LineSteps({
  moves,
  orientation,
  openAt,
  listed,
}: {
  moves: [Move, ...Move[]];
  orientation: Orientation;
  openAt: number;
  listed: boolean;
}) {
  const id = useId();
  const boardId = id.replace(/[^\w-]/g, "");
  // 0 is before the first move; n is after the nth.
  const [step, setStep] = useState(openAt);
  const inside = useRef<HTMLDivElement>(null);
  useDialogStepKeys(inside, step, moves.length, setStep);
  const first = moves[0];
  const { fen, lastMove, arrow } = boardAtStep(first.before, moves, step);
  const title = moveTitle(lastMove ?? first);
  const uci = useMemo(() => moves.map((mv) => mv.lan), [moves]);
  return (
    // A column, so in a `Sheet` the board gives up room to what's under it: the stepper and the
    // list stay whole, and the board shrinks to fit, down to a size still worth reading.
    <div ref={inside} className="flex min-h-0 flex-col">
      <p className="m-0 mb-2 shrink-0 font-semibold">
        <Notation text={title} />
      </p>
      <div className="aspect-square max-h-84 min-h-50 [container-type:size]">
        <div className="mx-auto w-[100cqmin]">
          <Board
            id={boardId}
            label={step === 0 ? m.moves_board_before({ move: title }) : m.moves_board_after({ move: title })}
            fen={fen}
            orientation={orientation}
            focusable={false}
            lastMove={lastMove}
            arrows={arrow ? [{ from: arrow.from, to: arrow.to, kind: "move" }] : []}
            showNotation={false}
          />
        </div>
      </div>
      <div className="mt-2 shrink-0">
        <Stepper
          label={m.moves_line_stepper()}
          step={step}
          total={moves.length}
          position={step === 0 ? m.stepper_before() : m.stepper_step({ step, total: moves.length })}
          onStep={setStep}
          shortcuts
        />
      </div>
      {/* A long line scrolls its list, short enough to leave the board its room. */}
      {listed && (
        <div className="mt-2 shrink-0 [&_.moves]:max-h-64">
          <MoveList
            startFen={first.before}
            moves={uci}
            orientation={orientation}
            replay={plainReplay(step, setStep)}
          />
        </div>
      )}
    </div>
  );
}

/**
 * Markup for a Paraglide message (`{#move}…{/move}`): its text becomes a MoveButton, in
 * figurines.
 */
export const moveMarkup = (move: Move | null | undefined, orientation: Orientation) =>
  function MoveMarkup({ children }: { children?: ReactNode }) {
    return move ? (
      <MoveButton move={move} orientation={orientation}>
        {children}
      </MoveButton>
    ) : (
      <>{notated(children)}</>
    );
  };
