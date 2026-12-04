import { describe, expect, it } from "vitest";
import { PGN_LIMITS, STANDARD_START, parsePgn, type PgnGame } from "../src/index.ts";

const SCHOLARS_UCI = ["e2e4", "e7e5", "f1c4", "b8c6", "d1h5", "g8f6", "h5f7"];

/** The games of a paste that reads, failing the test if it doesn't. */
function gamesOf(text: string): PgnGame[] {
  const parsed = parsePgn(text);
  if (parsed.kind !== "games") throw new Error(`expected games, got ${parsed.kind}`);
  return parsed.games;
}

describe("parsePgn", () => {
  it("reads one game: its moves as UCI from the standard start, and its headers", () => {
    const [game] = gamesOf(`[Event "Club night"]
[Site "https://lichess.org/abcd1234"]
[Date "2026.11.02"]
[White "alice"]
[Black "bob"]
[Result "1-0"]
[WhiteElo "1520"]
[BlackElo "1488"]
[Termination "Normal"]
[ECO "C20"]

1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6?? 4. Qxf7# 1-0
`);
    expect(game).toEqual({
      ok: true,
      startFen: STANDARD_START,
      moves: SCHOLARS_UCI,
      headers: {
        Event: "Club night",
        Site: "https://lichess.org/abcd1234",
        Date: "2026.11.02",
        White: "alice",
        Black: "bob",
        Result: "1-0",
        WhiteElo: "1520",
        BlackElo: "1488",
        Termination: "Normal",
      },
    });
  });

  it("drops comments, clock annotations, NAGs, annotation marks and variations, nested or not", () => {
    const [game] = gamesOf(
      `1. e4 { [%clk 0:05:00] } 1... e5 $1 {A classical reply} 2. Bc4!? (2. Nf3 Nc6 (2... d6 3. d4) 3. Bb5) 2... Nc6 ; the knight
3. Qh5 Nf6?! $4 4. Qxf7# 1-0`,
    );
    expect(game).toMatchObject({ ok: true, moves: SCHOLARS_UCI, headers: { Result: "1-0" } });
  });

  it("reads Windows line endings, a game with no headers and moves written without spaces", () => {
    const [game] = gamesOf("1.e4 e5\r\n2.Bc4 Nc6\r\n3.Qh5 Nf6 4.Qxf7#\r\n");
    expect(game).toEqual({ ok: true, startFen: STANDARD_START, moves: SCHOLARS_UCI, headers: {} });
  });

  it("starts from a [FEN] position, with or without [SetUp]", () => {
    const fen = "4k3/8/8/8/8/8/4P3/4K3 w - - 0 40";
    for (const setUp of ['[SetUp "1"]\n', ""]) {
      const [game] = gamesOf(`${setUp}[FEN "${fen}"]\n\n40. e4 Kd7 41. e5 *`);
      expect(game).toMatchObject({ ok: true, startFen: fen, moves: ["e2e4", "e8d7", "e4e5"] });
    }
  });

  it("reads castling written with zeros and promotions", () => {
    const fen = "r3k3/7P/8/8/8/8/8/R3K2R w KQq - 0 1";
    const [game] = gamesOf(`[FEN "${fen}"]\n1. 0-0 0-0-0 2. h8=Q *`);
    expect(game).toMatchObject({ ok: true, moves: ["e1g1", "e8c8", "h7h8q"] });
  });

  it("reads several games, with headers or without, and reports a broken one while the rest still read", () => {
    const games = gamesOf(`[White "a"]
[Black "b"]
[Result "0-1"]

1. f3 e5 2. g4 Qh4# 0-1

[White "c"]
[Black "d"]

1. e4 e5 2. Ke3 *

1. d4 d5 1/2-1/2
`);
    expect(games).toEqual([
      {
        ok: true,
        startFen: STANDARD_START,
        moves: ["f2f3", "e7e5", "g2g4", "d8h4"],
        headers: { White: "a", Black: "b", Result: "0-1" },
      },
      {
        ok: false,
        headers: { White: "c", Black: "d", Result: "*" },
        problem: { kind: "illegal_move", moveNumber: 2, colour: "w", san: "Ke3" },
      },
      { ok: true, startFen: STANDARD_START, moves: ["d2d4", "d7d5"], headers: { Result: "1/2-1/2" } },
    ]);
  });

  it("reads what real exports hold: a byte order mark, escaped quotes, % lines, e.p., marks on castling and promotion, no blank line between games", () => {
    const games = gamesOf(`\uFEFF% exported by a tool
[Event "The \\"Open\\""]
[FEN "4k3/8/8/8/3p4/8/4P3/4K3 w - - 0 1"]
1. e4 dxe3 e.p. *
[FEN "r3k3/8/8/8/8/8/8/3K4 b q - 0 1"]
1... O-O-O+ *
[FEN "k7/4P3/1K6/8/8/8/8/8 w - - 0 1"]
1. e8=Q# 1-0
% the end
`);
    expect(games).toMatchObject([
      { ok: true, moves: ["e2e4", "d4e3"], headers: { Event: 'The "Open"' } },
      { ok: true, moves: ["e8c8"] },
      { ok: true, moves: ["e7e8q"], headers: { Result: "1-0" } },
    ]);
  });

  it("ends a comment left open at the next game's headers, so the games after it still read", () => {
    const games = gamesOf(`[White "a"]

1. e4 { left open e5 2. Nf3 *

[White "b"]

1. d4 { closed } d5 *
`);
    expect(games).toMatchObject([
      { ok: true, moves: ["e2e4"], headers: { White: "a" } },
      { ok: true, moves: ["d2d4", "d7d5"], headers: { White: "b" } },
    ]);
  });

  it("takes the result from the moves when there is no Result header", () => {
    const [game] = gamesOf("1. e4 e5 0-1");
    expect(game).toMatchObject({ ok: true, headers: { Result: "0-1" } });
  });

  it("reports a game with an illegal start position, a chess variant or no moves", () => {
    const games = gamesOf(`[FEN "8/8/8/8/8/8/8/8 w - - 0 1"]

1. e4 *

[Variant "Chess960"]
[FEN "bbqnnrkr/pppppppp/8/8/8/8/PPPPPPPP/BBQNNRKR w HFhf - 0 1"]

1. e4 *

[White "a"]
[Black "b"]
[Result "1-0"]

1-0
`);
    expect(games.map((g) => (g.ok ? "ok" : g.problem))).toEqual([
      { kind: "bad_start" },
      { kind: "variant", variant: "Chess960" },
      { kind: "no_moves" },
    ]);
  });

  it("reads a paste with nothing to read as empty", () => {
    expect(parsePgn("  \n\n ")).toEqual({ kind: "empty" });
    expect(parsePgn("{just a comment}")).toEqual({ kind: "empty" });
  });

  it(`refuses a paste of more than ${PGN_LIMITS.games} games, or more than ${PGN_LIMITS.characters} characters`, () => {
    const many = Array.from({ length: PGN_LIMITS.games + 1 }, () => "1. e4 e5 *").join("\n\n");
    expect(parsePgn(many)).toEqual({ kind: "too_many", count: PGN_LIMITS.games + 1 });
    expect(gamesOf(many.slice(0, many.lastIndexOf("1. e4")))).toHaveLength(PGN_LIMITS.games);
    expect(parsePgn(`1. e4 e5 {${"x".repeat(PGN_LIMITS.characters)}} *`)).toEqual({ kind: "too_long" });
  });
});
