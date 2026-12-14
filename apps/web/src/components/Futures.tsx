import { showsBetterLine, type Colour, type Lesson } from "@chess-teacher/core";
import type { Move } from "chess.js";
import { useMemo, useState } from "react";
import { boardAtStep, lineMoves } from "../lib/moves.ts";
import { Board, orientationOf, type ArrowKind } from "./Board.tsx";
import { MoveButton } from "./MoveButton.tsx";
import { Notation } from "./Notation.tsx";
import { m } from "../paraglide/messages.js";
import { Stepper } from "./Stepper.tsx";

/** Two lines from one position, the player's beside the better move's. */
export interface FuturesLines {
  /** Unique on the page: the boards' ids are made from it. */
  id: string;
  fenBefore: string;
  userColour: Colour;
  /** The player's move and what followed it (UCI). */
  yours: string[];
  /** `yours` are the game's own moves, not the engine's prediction. */
  real: boolean;
  /** The better move and how it could have gone (UCI); null when there's none to set beside it. */
  better: string[] | null;
}

/** What the futures say about their lines: a note over them, and each board's label. */
export interface FuturesText {
  note: string | null;
  yours: string;
  better: string;
}

/**
 * A lesson's futures: what actually happened after the mistake (`played`, starting with the
 * mistake), or without it (e.g. nothing played yet) the engine's prediction, beside how the
 * better move could have gone. A rule that ignores the engine gets no better move beside it
 * (`showsBetterLine`).
 */
export function lessonFutures(lesson: Lesson, played: string[]): { lines: FuturesLines; text: FuturesText } {
  const real = played.length > 0;
  const withBetter = showsBetterLine(lesson);
  return {
    lines: {
      id: String(lesson.id),
      fenBefore: lesson.fenBefore,
      userColour: lesson.userColour,
      yours: real ? played : lesson.userLine,
      real,
      better: withBetter ? lesson.bestLine : null,
    },
    text: {
      note:
        withBetter || !real
          ? !withBetter
            ? m.futures_note_predicted_yours()
            : real
              ? m.futures_note_real()
              : m.futures_note_predicted()
          : null,
      yours: real ? m.futures_what_happened() : m.futures_your_move(),
      better: m.futures_better(),
    },
  };
}

/**
 * Two lines stepped through together, each on its own board, with one stepper (UX-58). `end`, if
 * any, is said once both lines have been stepped to their end, in a line held from the start so
 * nothing moves when it appears (UX-27).
 */
export function Futures({
  lines,
  text,
  end,
}: {
  lines: FuturesLines;
  text: FuturesText;
  end: string | null;
}) {
  const { id, fenBefore, yours, better } = lines;
  const mine = useMemo(() => lineMoves(fenBefore, yours), [fenBefore, yours]);
  const theirs = useMemo(() => (better ? lineMoves(fenBefore, better) : []), [fenBefore, better]);
  const plies = Math.max(mine.length, theirs.length);
  const [step, setStep] = useState(0);
  const orientation = orientationOf(lines.userColour);

  const view = (line: Move[], kind: ArrowKind) => {
    const { fen, lastMove, arrow } = boardAtStep(fenBefore, line, step);
    return { fen, lastMove, arrows: arrow ? [{ from: arrow.from, to: arrow.to, kind }] : [] };
  };
  const a = view(mine, "yours");
  const b = view(theirs, "better");

  const sanLine = (moves: Move[]) => (
    <ol className="line">
      {moves.map((mv, i) => (
        <li key={i} className={i < step ? "played" : i === step ? "next" : ""}>
          <MoveButton move={mv} orientation={orientation}>
            {mv.san}
          </MoveButton>
        </li>
      ))}
    </ol>
  );

  return (
    <div className="futures">
      {text.note && <p className="futures-note muted small">{text.note}</p>}
      <div className="futures-boards">
        <figure>
          <figcaption>{text.yours}</figcaption>
          <Board
            id={`yours-${id}`}
            label={text.yours}
            fen={a.fen}
            orientation={orientation}
            focusable={false}
            lastMove={a.lastMove}
            arrows={a.arrows}
            showNotation={false}
          />
          {sanLine(mine)}
        </figure>
        {better && (
          <figure>
            <figcaption>{text.better}</figcaption>
            <Board
              id={`better-${id}`}
              label={text.better}
              fen={b.fen}
              orientation={orientation}
              focusable={false}
              lastMove={b.lastMove}
              arrows={b.arrows}
              showNotation={false}
            />
            {sanLine(theirs)}
          </figure>
        )}
      </div>
      <div className="my-3">
        <Stepper
          label={better ? m.futures_stepper() : m.futures_stepper_yours()}
          step={step}
          total={plies}
          position={step === 0 ? m.stepper_before() : m.stepper_step({ step, total: plies })}
          onStep={setStep}
          shortcuts={false}
        />
      </div>
      {end !== null && (
        // Hidden, not absent, until the end: its line is kept from the start.
        <p className={`m-0 ${step === plies ? "" : "invisible"}`}>
          <Notation text={end} />
        </p>
      )}
    </div>
  );
}
