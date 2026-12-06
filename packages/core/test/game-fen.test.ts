/** isGameFen: the gate that refuses a start position before a game, an analysis or the API uses it. */

import { describe, expect, it } from "vitest";
import { STANDARD_START, isGameFen } from "../src/index.ts";

const START_BOARD = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR";

describe("isGameFen", () => {
  it.each([
    ["the standard start", STANDARD_START],
    ["a mid-game position", "r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4"],
    [
      "an en passant square and partial castling rights",
      "rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w Kq f6 0 3",
    ],
    ["black to move after 1. e4", "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1"],
    ["a bare-kings endgame", "8/8/4k3/8/8/4K3/8/8 w - - 0 1"],
    [
      "a Chess960-style setup without castling rights",
      "bqnb1rkr/pppppppp/5n2/8/8/5N2/PPPPPPPP/BQNB1RKR w - - 2 2",
    ],
  ])("accepts %s", (_name, fen) => {
    expect(isGameFen(fen)).toBe(true);
  });

  it.each([
    ["an empty string", ""],
    ["garbage text", "hello world"],
    ["the board only", START_BOARD],
    ["four fields", `${START_BOARD} w KQkq -`],
    ["seven fields", `${STANDARD_START} 0`],
    ["seven ranks", "rnbqkbnr/pppppppp/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"],
    ["a rank of nine squares", "rnbqkbnr/pppppppp/8/8/p8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"],
    ["a rank of seven squares", "rnbqkbnr/pppppppp/8/8/7/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"],
    ["an unknown piece letter", "rnbqkbnr/pppppppp/8/8/4X3/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"],
    ["no white king", "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQQBNR w kq - 0 1"],
    ["two white kings", "rnbqkbnr/pppppppp/8/8/4K3/8/PPPPPPPP/RNBQKBNR w kq - 0 1"],
    ["no black king", "rnbqqbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQ - 0 1"],
    ["a pawn on the 8th rank", "P3k3/8/8/8/8/8/8/4K3 w - - 0 1"],
    ["a pawn on the 1st rank", "4k3/8/8/8/8/8/8/p3K3 w - - 0 1"],
    ["a side to move that isn't w or b", `${START_BOARD} x KQkq - 0 1`],
    ["an unknown castling letter", `${START_BOARD} w KQxq - 0 1`],
    ["castling rights out of order", `${START_BOARD} w qkQK - 0 1`],
    ["Shredder-FEN castling files", "bqnb1rkr/pppppppp/5n2/8/8/5N2/PPPPPPPP/BQNB1RKR w HFhf - 2 2"],
    ["an en passant square off the board", `${START_BOARD} w KQkq e9 0 1`],
    ["an en passant square on the wrong rank", `${START_BOARD} w KQkq e4 0 1`],
    ["a non-numeric halfmove clock", `${START_BOARD} w KQkq - x 1`],
    ["a negative halfmove clock", `${START_BOARD} w KQkq - -1 1`],
    ["a non-numeric fullmove number", `${START_BOARD} w KQkq - 0 x`],
    ["a fullmove number of 0", `${START_BOARD} w KQkq - 0 0`],
    ["a leading space", ` ${STANDARD_START}`],
    ["a trailing space", `${STANDARD_START} `],
    ["a trailing newline", `${STANDARD_START}\n`],
    ["a double space between fields", `${START_BOARD}  w KQkq - 0 1`],
    ["a tab between fields", `${START_BOARD}\tw KQkq - 0 1`],
  ])("refuses %s", (_name, fen) => {
    expect(isGameFen(fen)).toBe(false);
  });
});
