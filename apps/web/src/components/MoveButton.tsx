import type { Move } from "chess.js";
import { useId, useState, type ReactNode } from "react";
import { boardAtStep, moveTitle, spokenNumberedMove } from "../lib/moves.ts";
import { m } from "../paraglide/messages.js";
import { Board, type Orientation } from "./Board.tsx";
import { Button } from "../ui/Button.tsx";
import { InlineButton } from "../ui/InlineButton.tsx";
import { Figurines, Notation, notated } from "./Notation.tsx";
import { Popover, PopoverTrigger } from "../ui/Popover.tsx";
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
      <InlineButton>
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
  const first = moves[0];
  const last = moves.at(-1) ?? first;
  // Read after the visible text, so the name still starts with what's on screen (WCAG 2.5.3).
  const spoken = moves.map(spokenNumberedMove).join(" ");
  return (
    <PopoverTrigger>
      {/* Not a `Button`, so a long line wraps with the sentence around it. The space before the
          spoken line is inside it: outside, it would be a place to break before the full stop.
          Copying the sentence copies what is on screen. */}
      <InlineButton>
        {notated(children)}
        <span className="sr-only select-none"> {spoken}</span>
      </InlineButton>
      <Popover label={m.moves_line({ first: moveTitle(first), last: moveTitle(last) })} size="large">
        <LineSteps moves={moves} orientation={orientation} />
      </Popover>
    </PopoverTrigger>
  );
}

/** Inside the popover, so each opening starts again from before the first move. */
function LineSteps({ moves, orientation }: { moves: [Move, ...Move[]]; orientation: Orientation }) {
  const id = useId();
  const boardId = id.replace(/[^\w-]/g, "");
  // 0 is before the first move; n is after the nth.
  const [step, setStep] = useState(0);
  const first = moves[0];
  const { fen, lastMove, arrow } = boardAtStep(first.before, moves, step);
  const title = moveTitle(lastMove ?? first);
  return (
    <>
      <p className="m-0 mb-2 font-semibold">
        <Notation text={title} />
      </p>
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
      <div className="mt-2">
        <Stepper
          label={m.moves_line_stepper()}
          step={step}
          total={moves.length}
          position={step === 0 ? m.stepper_before() : m.stepper_step({ step, total: moves.length })}
          onStep={setStep}
          shortcuts={false}
        />
      </div>
    </>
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
