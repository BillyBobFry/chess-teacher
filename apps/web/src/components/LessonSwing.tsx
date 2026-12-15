import { lessonLoss, type Lesson } from "@chess-teacher/core";
import { useId } from "react";
import { lessonMoves, spokenMove } from "../lib/moves.ts";
import { m } from "../paraglide/messages.js";
import { orientationOf } from "./Board.tsx";
import { ListMoveButton } from "./MoveButton.tsx";
import { Notation } from "./Notation.tsx";

/**
 * How much the lesson's move lost (UX-125): the winning chances after it and with the better
 * move, from the lesson's own deeper search (UX-117), and the points between them. Nothing for a
 * loss under the threshold or a lesson with no diagnosed figures, as a pack's rule has none.
 */
export function LessonSwing({ lesson }: { lesson: Lesson }) {
  const id = useId();
  const loss = lessonLoss(lesson);
  const { yours, better } = lessonMoves(lesson);
  if (!loss || !yours || !better) return null;
  const orientation = orientationOf(lesson.userColour);
  const row = "col-span-full m-0 grid grid-cols-subgrid items-baseline";
  return (
    <section aria-labelledby={id} className="mb-4">
      <h3 id={id} className="m-0 text-sm font-semibold text-fg-muted">
        {m.reveal_swing()}
      </h3>
      {/* The columns line up across the rows, the percentages under each other (subgrid). */}
      <div className="grid grid-cols-[auto_auto_auto] justify-start gap-x-3 tabular-nums">
        {/* Shown in columns, heard as a sentence, with the move in words (UX-106). */}
        <p className={row}>
          <span aria-hidden className="contents">
            <span>{m.reveal_swing_yours()}</span>
            <span className="move">
              <Notation text={yours.san} />
            </span>
            <span className="text-end">{m.reveal_swing_percent({ percent: loss.after })}</span>
          </span>
          <span className="sr-only">
            {m.reveal_swing_yours_label({ move: spokenMove(yours), percent: loss.after })}
          </span>
        </p>
        <p className={row}>
          <span>{m.reveal_swing_better()}</span>
          <span>
            <ListMoveButton move={better} orientation={orientation} />
          </span>
          <span aria-hidden className="text-end">
            {m.reveal_swing_percent({ percent: loss.before })}
          </span>
          <span className="sr-only">{m.reveal_swing_better_label({ percent: loss.before })}</span>
        </p>
        <p className={`${row} font-semibold`}>
          <span className="col-span-full">{m.reveal_swing_lost({ points: loss.points })}</span>
        </p>
      </div>
    </section>
  );
}
