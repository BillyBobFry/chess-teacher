// Chess notation in text, with no catalogue or locale: the smoke test reads it too.

/** Chess moves in running text, e.g. "Nd2", "11...Nh5", "12. Bc7", "exd4", "O-O", "e8=Q+". */
const MOVE =
  /(\d+\.(?:\.\.)?\s?)?(O-O(?:-O)?|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8]|[a-h][1-8])(=[QRBN])?[+#]?/g;

export type Segment = { text: string; move: boolean };

/** Split text into plain segments and chess moves (whole tokens only). */
export function splitMoves(text: string): Segment[] {
  const out: Segment[] = [];
  let last = 0;
  for (const match of text.matchAll(MOVE)) {
    const i = match.index;
    const before = text[i - 1];
    const after = text[i + match[0].length];
    if ((before && /[A-Za-z0-9]/.test(before)) || (after && /[A-Za-z0-9]/.test(after))) continue;
    if (i > last) out.push({ text: text.slice(last, i), move: false });
    out.push({ text: match[0], move: true });
    last = i + match[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), move: false });
  return out;
}

const FIGURINE: Record<string, string> = { K: "♔", Q: "♕", R: "♖", B: "♗", N: "♘" };

/**
 * A move, or a token from `splitMoves`, with figurines for its pieces as a chess book prints
 * them: "12. ♘f3", "e8=♕", the same in every language (UX-106). The same figurine stands for
 * either colour. Pawn moves and castling are unchanged.
 */
export const figurines = (move: string): string =>
  move
    .replace(/=([QRBN])/, (_, piece: string) => `=${FIGURINE[piece] ?? piece}`)
    .replace(/(?<![A-Za-z])[KQRBN]/, (piece) => FIGURINE[piece] ?? piece);
