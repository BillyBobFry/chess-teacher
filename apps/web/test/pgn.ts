import { parsePgn, type PgnGame } from "@chess-teacher/core";

/** The first game of a PGN that holds at least one, read or not. */
export function game(pgn: string): PgnGame {
  const parsed = parsePgn(pgn);
  const [first] = parsed.kind === "games" ? parsed.games : [];
  if (!first) throw new Error("expected a game");
  return first;
}

/** The scholar's mate (`SCHOLARS` in scholars.ts) as a PGN, `white` against bob. */
export const scholarsPgn = (white: string) =>
  `[White "${white}"]\n[Black "bob"]\n\n1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0`;

/** A game that doesn't read: White's king can't reach e3 on move two. */
export const ILLEGAL = '[White "carol"]\n[Black "dave"]\n\n1. e4 e5 2. Ke3 *';
/** Another game that reads, for a second row. */
export const OTHER = '[White "erin"]\n[Black "bob"]\n\n1. d4 d5 *';
