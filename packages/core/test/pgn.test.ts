import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  PGN_LIMITS,
  STANDARD_START,
  parsePgn,
  pgnFileName,
  playedAtOf,
  resultOf,
  serviceOf,
  writePgn,
  type PgnExport,
  type PgnGame,
  type PgnHeaders,
} from "../src/index.ts";

const SCHOLARS_UCI = ["e2e4", "e7e5", "f1c4", "b8c6", "d1h5", "g8f6", "h5f7"];

/** The games of a paste that reads, failing the test if it doesn't. */
function gamesOf(text: string): PgnGame[] {
  const parsed = parsePgn(text);
  if (parsed.kind !== "games") throw new Error(`expected games, got ${parsed.kind}`);
  return parsed.games;
}

describe("parsePgn", () => {
  it("reads one game: its moves as UCI from the standard start, its headers and its text", () => {
    const text = `[Event "Club night"]
[Site "https://lichess.org/abcd1234"]
[Date "2026.11.02"]
[White "alice"]
[Black "bob"]
[Result "1-0"]
[WhiteElo "1520"]
[BlackElo "1488"]
[Termination "Normal"]
[ECO "C20"]
[Opening "King's Pawn Game: Wayward Queen Attack"]
[TimeControl "600+0"]

1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6?? 4. Qxf7# 1-0
`;
    const [game] = gamesOf(text);
    expect(game).toEqual({
      ok: true,
      startFen: STANDARD_START,
      moves: SCHOLARS_UCI,
      pgn: text.trim(),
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
        ECO: "C20",
        Opening: "King's Pawn Game: Wayward Queen Attack",
      },
    });
  });

  it("keeps the headers that say when and where it was played, as Lichess and Chess.com write them", () => {
    const [lichess, chesscom] = gamesOf(`[Site "https://lichess.org/abcd1234"]
[UTCDate "2024.03.09"]
[UTCTime "14:02:33"]

1. e4 e5 *

[Site "Chess.com"]
[Date "2024.03.09"]
[StartTime "21:15:00"]
[EndTime "21:40:12"]
[Link "https://www.chess.com/game/live/123"]
[Timezone "UTC"]

1. d4 d5 *
`);
    expect(lichess?.headers).toEqual({
      Site: "https://lichess.org/abcd1234",
      UTCDate: "2024.03.09",
      UTCTime: "14:02:33",
      Result: "*",
    });
    expect(chesscom?.headers).toEqual({
      Site: "Chess.com",
      Date: "2024.03.09",
      StartTime: "21:15:00",
      EndTime: "21:40:12",
      Link: "https://www.chess.com/game/live/123",
      Result: "*",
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
    expect(game).toEqual({
      ok: true,
      startFen: STANDARD_START,
      moves: SCHOLARS_UCI,
      pgn: "1.e4 e5\n2.Bc4 Nc6\n3.Qh5 Nf6 4.Qxf7#",
      headers: {},
    });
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

  it("reads several games, with headers or without, each with its own text, and reports a broken one while the rest still read", () => {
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
        pgn: '[White "a"]\n[Black "b"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1',
        headers: { White: "a", Black: "b", Result: "0-1" },
      },
      {
        ok: false,
        headers: { White: "c", Black: "d", Result: "*" },
        problem: { kind: "illegal_move", moveNumber: 2, colour: "w", san: "Ke3" },
      },
      {
        ok: true,
        startFen: STANDARD_START,
        moves: ["d2d4", "d7d5"],
        pgn: "1. d4 d5 1/2-1/2",
        headers: { Result: "1/2-1/2" },
      },
    ]);
  });

  it("starts a game with no headers at its own first move number, not at a stray number before the last game's result", () => {
    const games = gamesOf("1. e4 e5 2. 1-0\n1. d4 d5");
    expect(games.map((g) => (g.ok ? g.pgn : g.problem.kind))).toEqual(["1. e4 e5 2. 1-0", "1. d4 d5"]);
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

  it("reads a header with quotes left unescaped inside it, from its first quote to its last", () => {
    const [game] = gamesOf(`[Event "He said "hi" twice"]
[White "a"]

1. e4 e5 *
`);
    expect(game).toMatchObject({
      ok: true,
      moves: ["e2e4", "e7e5"],
      headers: { Event: 'He said "hi" twice', White: "a" },
    });
  });

  it("ends a comment at the next game's headers, whether it is never closed or closed only in a later game", () => {
    const neverClosed = gamesOf(`[White "a"]

1. e4 { never closed e5 *

[White "b"]

1. d4 d5 *
`);
    const closedLater = gamesOf(`[White "a"]

1. e4 { closed only later e5 *

[White "b"]

1. d4 d5 } 2. c4 *
`);
    expect(neverClosed).toMatchObject([
      { ok: true, moves: ["e2e4"] },
      { ok: true, moves: ["d2d4", "d7d5"] },
    ]);
    expect(closedLater).toMatchObject([
      { ok: true, moves: ["e2e4"] },
      { ok: true, moves: ["d2d4", "d7d5", "c2c4"] },
    ]);
  });

  it("ends a side line left open at the next game's headers, so the games after it still read", () => {
    const games = gamesOf(`[White "a"]

1. e4 (1. d4 d5 e5 2. Nf3 *

[White "b"]

1. c4 e5 *
`);
    expect(games).toMatchObject([
      { ok: true, moves: ["e2e4"], headers: { White: "a" } },
      { ok: true, moves: ["c2c4", "e7e5"], headers: { White: "b" } },
    ]);
  });

  it("reads a game with no result followed by one with no headers as one game, whose first move that can't follow is reported", () => {
    // Nothing marks where the first game ends: the second's moves read as the first's.
    const games = gamesOf(`[White "a"]

1. e4 e5

1. e4 e5 *
`);
    expect(games).toEqual([
      {
        ok: false,
        headers: { White: "a", Result: "*" },
        problem: { kind: "illegal_move", moveNumber: 2, colour: "w", san: "e4" },
      },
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

describe("when a game was played", () => {
  const NOW = Date.UTC(2026, 11, 5, 12);

  it("is its UTC date and time, as Lichess writes them", () => {
    const headers: PgnHeaders = { Date: "2024.03.08", UTCDate: "2024.03.09", UTCTime: "14:02:33" };
    expect(playedAtOf(headers, NOW)).toEqual({ at: "2024-03-09T14:02:33.000Z", timeKnown: true });
  });

  it("is its date and start time otherwise, as Chess.com writes them, read as UTC", () => {
    const headers: PgnHeaders = { Date: "2024.03.09", StartTime: "21:15:00", EndTime: "21:40:12" };
    expect(playedAtOf(headers, NOW)).toEqual({ at: "2024-03-09T21:15:00.000Z", timeKnown: true });
    expect(playedAtOf({ Date: "2024.03.09", EndTime: "21:40:12" }, NOW)).toEqual({
      at: "2024-03-09T21:40:12.000Z",
      timeKnown: true,
    });
  });

  it("is only its day, at midnight UTC, when no time goes with the date", () => {
    for (const headers of [
      { Date: "2024.03.09" },
      { UTCDate: "2024.03.09" },
      { UTCDate: "2024.03.09", UTCTime: "??:??:??" },
      { Date: "2024.03.09", StartTime: "25:00:00" },
      { Date: "2024.03.09", UTCTime: "14:02:33" },
    ] satisfies PgnHeaders[]) {
      expect(playedAtOf(headers, NOW), JSON.stringify(headers)).toEqual({
        at: "2024-03-09T00:00:00.000Z",
        timeKnown: false,
      });
    }
  });

  it("reads a date written with spaces around it, and a time without seconds", () => {
    expect(playedAtOf({ UTCDate: " 2024.03.09 ", UTCTime: "14:02" }, NOW)).toEqual({
      at: "2024-03-09T14:02:00.000Z",
      timeKnown: true,
    });
  });

  it("is unknown when the date is unknown, partly unknown, not a day there is, or not a date", () => {
    for (const date of [
      "????.??.??",
      "2024.??.??",
      "2024.03.??",
      "2024",
      "2024-03-09",
      "2024.02.30",
      "2024.13.01",
      "0999.12.31",
      "yesterday",
      "",
    ]) {
      expect(playedAtOf({ Date: date, StartTime: "12:00:00" }, NOW), date).toBeNull();
      expect(playedAtOf({ UTCDate: date, UTCTime: "12:00:00" }, NOW), date).toBeNull();
    }
    expect(playedAtOf({}, NOW)).toBeNull();
  });

  it("is a leap day when there is one", () => {
    expect(playedAtOf({ Date: "2024.02.29" }, NOW)?.at).toBe("2024-02-29T00:00:00.000Z");
    expect(playedAtOf({ Date: "2023.02.29" }, NOW)).toBeNull();
  });

  it("is unknown when more than a day ahead of now", () => {
    expect(playedAtOf({ UTCDate: "2026.12.06", UTCTime: "12:00:00" }, NOW)?.at).toBe(
      "2026-12-06T12:00:00.000Z",
    );
    expect(playedAtOf({ UTCDate: "2026.12.06", UTCTime: "12:00:01" }, NOW)).toBeNull();
    expect(playedAtOf({ Date: "2026.12.06" }, NOW)?.timeKnown).toBe(false);
    expect(playedAtOf({ Date: "2026.12.07" }, NOW)).toBeNull();
  });
});

describe("the site a game was played on", () => {
  it("is Lichess or Chess.com when its Site or Link says so, whatever the case", () => {
    expect(serviceOf({ Site: "https://lichess.org/abcd1234" })).toBe("lichess");
    expect(serviceOf({ Site: "https://LiChess.org/abcd1234" })).toBe("lichess");
    expect(serviceOf({ Site: "Chess.com" })).toBe("chesscom");
    expect(serviceOf({ Site: "?", Link: "https://www.chess.com/game/live/123" })).toBe("chesscom");
    expect(serviceOf({ Link: "https://lichess.org/study/xyz" })).toBe("lichess");
  });

  it("is another site when neither says, or there is neither", () => {
    expect(serviceOf({ Site: "London ENG" })).toBe("other");
    expect(serviceOf({ Site: "?" })).toBe("other");
    expect(serviceOf({})).toBe("other");
  });
});

/** A real game, as the site exported it (fixtures/real-games/README.md). */
const realGame = (file: string) =>
  readFileSync(join(import.meta.dirname, "fixtures", "real-games", file), "utf8");

describe("real games, as Lichess and Chess.com export them", () => {
  const AFTER = Date.parse("2026-12-06T00:00:00Z");
  const cases = [
    ["lichess-normal.pgn", 31, "2026-11-25T19:51:54.000Z", "lichess", "1-0", "Normal"],
    ["lichess-time-forfeit.pgn", 15, "2026-12-05T11:46:10.000Z", "lichess", "1-0", "Time forfeit"],
    ["lichess-draw.pgn", 30, "2026-12-05T11:10:46.000Z", "lichess", "1/2-1/2", "Normal"],
    [
      "chesscom-resignation.pgn",
      57,
      "2026-12-03T16:00:00.000Z",
      "chesscom",
      "1-0",
      "MagnusCarlsen won by resignation",
    ],
    ["chesscom-on-time.pgn", 89, "2026-12-01T18:56:32.000Z", "chesscom", "1-0", "Tenergy19 won on time"],
  ] as const;

  it.each(cases)(
    "reads %s: its moves, when and where it was played, and how it ended",
    (file, plies, at, service, result, termination) => {
      const [game, ...rest] = gamesOf(realGame(file));
      expect(rest).toEqual([]);
      if (!game?.ok) throw new Error(`expected ${file} to read`);
      expect(game.moves).toHaveLength(plies);
      expect(game.startFen).toBe(STANDARD_START);
      expect(playedAtOf(game.headers, AFTER)).toEqual({ at, timeKnown: true });
      expect(serviceOf(game.headers)).toBe(service);
      expect(game.headers).toMatchObject({ Result: result, Termination: termination });
    },
  );

  it("say how each ended for either player, as their Result says", () => {
    const results = cases.map(([file]) => {
      const [game] = gamesOf(realGame(file));
      if (!game) throw new Error(`expected ${file} to read`);
      return [resultOf(game.headers, "w"), resultOf(game.headers, "b")];
    });
    expect(results).toEqual([
      ["won", "lost"],
      ["won", "lost"],
      ["drawn", "drawn"],
      ["won", "lost"],
      ["won", "lost"],
    ]);
  });

  it("refuses a game abandoned before its first move, keeping its headers", () => {
    expect(gamesOf(realGame("lichess-abandoned.pgn"))).toEqual([
      {
        ok: false,
        problem: { kind: "no_moves" },
        headers: expect.objectContaining({
          Result: "0-1",
          Termination: "Abandoned",
          UTCDate: "2026.12.05",
          UTCTime: "11:54:04",
        }),
      },
    ]);
  });

  it("reads them all pasted together, each game on its own, with its own text", () => {
    const files = [...cases.map(([file]) => file), "lichess-abandoned.pgn"];
    const games = gamesOf(files.map(realGame).join("\n"));
    expect(games.map((g) => (g.ok ? g.moves.length : g.problem.kind))).toEqual([
      31,
      15,
      30,
      57,
      89,
      "no_moves",
    ]);
    expect(games.flatMap((g) => (g.ok ? [g.pgn] : []))).toEqual(
      cases.map(([file]) => realGame(file).replace(/\r\n?/g, "\n").trim()),
    );
  });
});

describe("how a game ended for the player", () => {
  it("is what its Result says, from their side", () => {
    expect(resultOf({ Result: "0-1" }, "b")).toBe("won");
    expect(resultOf({ Result: " 0-1 " }, "w")).toBe("lost");
    expect(resultOf({ Result: "1/2-1/2" }, "w")).toBe("drawn");
  });

  it("is unknown when the Result is unknown (*), missing or not a result", () => {
    for (const headers of [{ Result: "*" }, {}, { Result: "1-1" }]) expect(resultOf(headers, "w")).toBeNull();
  });
});

describe("writing a game as PGN", () => {
  const game = (fields: Partial<PgnExport> & { state?: Partial<PgnExport["state"]> } = {}): PgnExport => ({
    event: "Chess Teacher game",
    site: "https://chess.example",
    date: "2026-11-02",
    players: { user: "You", opponent: "Opponent" },
    opponentRating: 1500,
    opening: null,
    finished: true,
    ...fields,
    state: {
      startFen: STANDARD_START,
      moves: SCHOLARS_UCI,
      userColour: "w",
      resigned: false,
      ...fields.state,
    },
  });
  /** The one game the text reads as, failing the test if it doesn't read. */
  const readBack = (text: string) => {
    const [read] = gamesOf(text);
    if (!read?.ok) throw new Error(`expected a game that reads, got ${JSON.stringify(read)}`);
    return read;
  };

  it("writes the headers and the moves, which read back as the same game", () => {
    const text = writePgn(game({ opening: 'King\'s Pawn Game: Wayward Queen Attack "Parham"' }));
    expect(text).toBe(
      [
        '[Event "Chess Teacher game"]',
        '[Site "https://chess.example"]',
        '[Date "2026.11.02"]',
        '[Round "-"]',
        '[White "You"]',
        '[Black "Opponent"]',
        '[Result "1-0"]',
        '[BlackElo "1500"]',
        '[Opening "King\'s Pawn Game: Wayward Queen Attack \\"Parham\\""]',
        "",
        "1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0",
        "",
      ].join("\n"),
    );
    const read = readBack(text);
    expect(read).toMatchObject({ startFen: STANDARD_START, moves: SCHOLARS_UCI });
    expect(read.headers).toMatchObject({ White: "You", Black: "Opponent", Result: "1-0", BlackElo: "1500" });
  });

  it("puts the player on their side, the opponent's rating with the opponent, and leaves out a rating or date not known", () => {
    const text = writePgn(game({ state: { userColour: "b" }, opponentRating: null, date: null }));
    expect(readBack(text).headers).toEqual({
      Event: "Chess Teacher game",
      Site: "https://chess.example",
      Date: "????.??.??",
      White: "Opponent",
      Black: "You",
      Result: "1-0",
    });
  });

  it("writes how the game ended for the player as the Result, from White's side", () => {
    const resigned = ["e2e4", "e7e5"];
    const cases: [Partial<PgnExport["state"]>, boolean, string][] = [
      [{ userColour: "w" }, true, "1-0"],
      [{ userColour: "b" }, true, "1-0"],
      [{ userColour: "w", moves: resigned, resigned: true }, true, "0-1"],
      [{ userColour: "b", moves: resigned, resigned: true }, true, "1-0"],
      [{ userColour: "b", moves: resigned, result: "won" }, true, "0-1"],
      [{ moves: resigned, result: "drawn" }, true, "1/2-1/2"],
      // Stopped early, with no record of how it ended.
      [{ moves: resigned }, true, "*"],
      // Still being played.
      [{ moves: resigned }, false, "*"],
    ];
    for (const [state, finished, result] of cases) {
      const text = writePgn(game({ state, finished }));
      expect({ state, finished, result: readBack(text).headers.Result }).toEqual({ state, finished, result });
      expect(text.trimEnd().endsWith(` ${result}`)).toBe(true);
    }
  });

  it("writes a game set up from a position with its [SetUp] and [FEN], from the side and move number it starts at", () => {
    const startFen = "4k3/8/8/8/8/8/4P3/4K3 b - - 0 10";
    const moves = ["e8d7", "e2e4", "d7e6"];
    const text = writePgn(game({ state: { startFen, moves }, finished: false }));
    expect(text).toContain(`[SetUp "1"]\n[FEN "${startFen}"]`);
    expect(text).toContain("10... Kd7 11. e4 Ke6 *");
    expect(readBack(text)).toMatchObject({ startFen, moves });
  });

  it("writes no [SetUp] or [FEN] for a game from the standard start", () => {
    expect(writePgn(game())).not.toMatch(/SetUp|FEN/);
  });

  it("wraps the moves to lines of at most 79 characters, never splitting a move from its number", () => {
    // Knights out and back, after pawn moves that make its second line 80 characters if let.
    const shuffle = ["g1f3", "g8f6", "f3g1", "f6g8"];
    const pawns = ["e2e3", "e7e6", "a2a3", "a7a6", "h2h3", "h7h6", "b2b3", "b7b6"];
    const moves = [
      ...pawns,
      ...Array.from({ length: 6 }, () => shuffle)
        .flat()
        .slice(0, 21),
    ];
    const text = writePgn(game({ state: { moves }, finished: false }));
    const movetext = text.split("\n\n")[1]!.trimEnd().split("\n");
    expect(movetext.length).toBeGreaterThan(1);
    for (const line of movetext) {
      expect(line.length).toBeLessThanOrEqual(79);
      expect(line).not.toMatch(/\.$/);
    }
    expect(readBack(text).moves).toEqual(moves);
  });

  it("keeps each header on its own line when a name holds a line break", () => {
    const text = writePgn(game({ players: { user: 'You\r\n[Result "0-1"]', opponent: "Opp\nonent" } }));
    expect(readBack(text).headers).toMatchObject({
      White: 'You[Result "0-1"]',
      Black: "Opponent",
      Result: "1-0",
    });
  });

  it("writes a game with no moves as its result alone", () => {
    expect(writePgn(game({ state: { moves: [] }, finished: false })).split("\n\n")[1]).toBe("*\n");
  });
});

describe("a PGN file's name", () => {
  it("says the day and the opponent, in lower case, with nothing a file name can't hold", () => {
    expect(pgnFileName("2026-11-02", "Opponent (1500)")).toBe(
      "chess-teacher-2026-11-02-vs-opponent-1500.pgn",
    );
    expect(pgnFileName("2026-11-02", 'Gegner/"Ø" ')).toBe("chess-teacher-2026-11-02-vs-gegner-ø.pgn");
    expect(pgnFileName(null, "...")).toBe("chess-teacher-vs-opponent.pgn");
  });
});
