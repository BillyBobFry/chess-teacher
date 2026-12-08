import { Fragment, type ReactNode } from "react";
import { figurines, splitMoves } from "../lib/notation.ts";

/**
 * A move as the player sees it, in figurines ("♘f3"). A screen reader reads the letters ("Nf3")
 * rather than a symbol's name, which would also give the wrong colour for Black's moves; copying
 * copies the figurines.
 */
export function Figurines({ move }: { move: string }) {
  const shown = figurines(move);
  if (shown === move) return <>{move}</>;
  return (
    <>
      <span aria-hidden>{shown}</span>
      <span className="sr-only select-none">{move}</span>
    </>
  );
}

/**
 * Text with each chess move in it shown in figurines (`Figurines`), the rest as it is. One span, so
 * a flex parent (a button with an icon) lays it out as one item, not a gap around each move.
 */
export function Notation({ text }: { text: string }) {
  return (
    <span>
      {splitMoves(text).map((seg, i) =>
        seg.move ? <Figurines key={i} move={seg.text} /> : <Fragment key={i}>{seg.text}</Fragment>,
      )}
    </span>
  );
}

/** `children` with its moves in figurines when it is plain text, otherwise as it is. */
export const notated = (children: ReactNode): ReactNode =>
  typeof children === "string" ? <Notation text={children} /> : children;
