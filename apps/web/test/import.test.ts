import {
  IMPORTED_CHECK_LIMIT,
  IMPORTED_PGN_MAX,
  isImportedGame,
  type CreateGameBody,
  type FetchService,
  type LessonId,
  type PlayerName,
} from "@chess-teacher/contract";
import {
  PGN_LIMITS,
  analyseGame,
  gameOutcome,
  parsePgn,
  type PgnGame,
  type PgnHeaders,
} from "@chess-teacher/core";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { HttpError } from "../src/api/client.ts";
import { errorText } from "../src/api/errors.ts";
import {
  importGames,
  importIdOf,
  importSourceOf,
  importedBefore,
  importSummary,
  opponentRatingOf,
  outcomeText,
  suggestedSide,
  type ImportChoice,
  type ImportProgress,
} from "../src/lib/import.ts";
import { SCHOLARS, at, scholarsEngines } from "./scholars.ts";

function readable(pgn: string): Extract<PgnGame, { ok: true }> {
  const parsed = parsePgn(pgn);
  const [game] = parsed.kind === "games" ? parsed.games : [];
  if (!game?.ok) throw new Error("expected a game that reads");
  return game;
}

const SCHOLARS_PGN = (headers: string) => `${headers}\n\n1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0`;

describe("an imported game's id", () => {
  it("is the same for the same moves from the same start, whatever the headers say", async () => {
    const a = readable(SCHOLARS_PGN('[Site "https://lichess.org/abc"]\n[White "a"]'));
    const b = readable(SCHOLARS_PGN('[Site "Chess.com"]\n[White "A"]\n[Date "2026.01.01"]'));
    const id = await importIdOf(a);
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(await importIdOf(b)).toBe(id);
  });

  it("differs for different moves or a different start", async () => {
    const game = readable(SCHOLARS_PGN(""));
    const id = await importIdOf(game);
    expect(await importIdOf({ ...game, moves: game.moves.slice(0, -1) })).not.toBe(id);
    expect(await importIdOf({ ...game, startFen: at(["e2e4"]) })).not.toBe(id);
  });

  it("is the same without crypto.subtle, as on plain http other than localhost", async () => {
    const scholars = readable(SCHOLARS_PGN(""));
    // Knights out and back, 200 plies: a long game.
    const shuffle = ["g1f3", "g8f6", "f3g1", "f6g8"];
    const games = [
      { ...scholars, moves: [] },
      scholars,
      { ...scholars, moves: Array.from({ length: 200 }, (_, i) => shuffle[i % 4] ?? "") },
    ];
    const ids = await Promise.all(games.map(importIdOf));
    vi.stubGlobal("crypto", {});
    try {
      expect(await Promise.all(games.map(importIdOf))).toEqual(ids);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("games imported before", () => {
  const scholars = readable(SCHOLARS_PGN(""));
  const other = readable("1. d4 d5 *");

  it("are the ones the server knows, each with the game it was imported as, asked about once", async () => {
    const asked: string[][] = [];
    const known = await importedBefore([scholars, other, scholars], async (externalIds) => {
      asked.push(externalIds);
      return { existing: [{ externalId: await importIdOf(scholars), gameId: "game-1" }] };
    });
    expect(known).toEqual(["game-1", null, "game-1"]);
    expect(asked).toEqual([[await importIdOf(scholars), await importIdOf(other)]]);
  });

  it("are none when the server can't be asked, or the digest fails", async () => {
    const failing = () => Promise.reject(new TypeError("Failed to fetch"));
    expect(await importedBefore([scholars, other], failing)).toEqual([null, null]);
    const digest = vi.spyOn(crypto.subtle, "digest").mockRejectedValue(new Error("digest failed"));
    try {
      const check = vi.fn(() => Promise.resolve({ existing: [] }));
      expect(await importedBefore([scholars], check)).toEqual([null]);
      expect(check).not.toHaveBeenCalled();
    } finally {
      digest.mockRestore();
    }
  });

  it("can be asked about all at once, for as many games as a paste holds", () => {
    // Asking about more than the server takes is refused, and every game would then count as new.
    expect(IMPORTED_CHECK_LIMIT).toBe(PGN_LIMITS.games);
  });

  it("are not asked about when there are no games", async () => {
    const check = vi.fn(() => Promise.resolve({ existing: [] }));
    expect(await importedBefore([], check)).toEqual([]);
    expect(check).not.toHaveBeenCalled();
  });
});

describe("the side the player played", () => {
  const headers: PgnHeaders = { White: "Alice", Black: "bob" };

  it("is suggested when exactly one side's name is the player's, whatever its case", () => {
    expect(suggestedSide(headers, "alice", [])).toBe("w");
    expect(suggestedSide(headers, " Bob ", [])).toBe("b");
  });

  it("is not suggested when neither or both names match, or either is missing", () => {
    expect(suggestedSide(headers, "Carol", [])).toBeNull();
    expect(suggestedSide({ White: "Sam", Black: "sam" }, "Sam", [])).toBeNull();
    expect(suggestedSide({ Black: "bob" }, "bob", [])).toBe("b");
    expect(suggestedSide({}, "bob", [])).toBeNull();
    expect(suggestedSide(headers, "", [])).toBeNull();
  });

  it("is suggested by a name remembered for the game's site, whatever its case or spaces", () => {
    const lichess: PgnHeaders = { ...headers, Site: "https://lichess.org/abcd1234" };
    const remembered: PlayerName[] = [{ service: "lichess", name: " BOB " }];
    expect(suggestedSide(lichess, "Carol", remembered)).toBe("b");
    expect(suggestedSide(lichess, "", remembered)).toBe("b");
  });

  it("is not suggested by a name remembered for another site", () => {
    const chesscom: PgnHeaders = { ...headers, Site: "Chess.com" };
    expect(suggestedSide(chesscom, "Carol", [{ service: "lichess", name: "bob" }])).toBeNull();
    expect(suggestedSide(chesscom, "Carol", [{ service: "other", name: "bob" }])).toBeNull();
  });

  it("is suggested by a name remembered for any site, in a game from a site with none", () => {
    expect(suggestedSide(headers, "Carol", [{ service: "chesscom", name: "bob" }])).toBe("b");
    expect(suggestedSide(headers, "Carol", [{ service: "other", name: "alice" }])).toBe("w");
  });

  it("is not suggested when the names known match both sides", () => {
    const remembered: PlayerName[] = [
      { service: "other", name: "alice" },
      { service: "other", name: "bob" },
    ];
    expect(suggestedSide(headers, "Carol", remembered)).toBeNull();
    expect(suggestedSide(headers, "alice", [{ service: "other", name: "bob" }])).toBeNull();
  });
});

describe("where an imported game came from", () => {
  it("is the site it was fetched from", () => {
    expect(importSourceOf({ Site: "?" }, "lichess")).toBe("lichess");
    expect(importSourceOf({ Site: "https://lichess.org/abcd1234" }, "chesscom")).toBe("chesscom");
  });

  it("is the site a pasted game's Site or Link says it was played on", () => {
    expect(importSourceOf({ Site: "https://lichess.org/abcd1234" }, null)).toBe("lichess");
    expect(importSourceOf({ Site: "Chess.com" }, null)).toBe("chesscom");
    expect(importSourceOf({ Site: "?", Link: "https://www.chess.com/game/live/1" }, null)).toBe("chesscom");
  });

  it("is PGN for a pasted game from another site, or one that doesn't say", () => {
    expect(importSourceOf({ Site: "London ENG" }, null)).toBe("pgn");
    expect(importSourceOf({}, null)).toBe("pgn");
  });
});

describe("the opponent's rating", () => {
  it("is the other side's Elo, when it is a whole number from 0 to 4000", () => {
    const headers: PgnHeaders = { WhiteElo: "1520", BlackElo: "1488" };
    expect(opponentRatingOf(headers, "w")).toBe(1488);
    expect(opponentRatingOf(headers, "b")).toBe(1520);
    expect(opponentRatingOf({ WhiteElo: "0" }, "b")).toBe(0);
    expect(opponentRatingOf({ WhiteElo: "4000" }, "b")).toBe(4000);
  });

  it("is unknown when missing or not a rating", () => {
    for (const elo of [undefined, "?", "", "-", "4001", "1500.5", "-3", "1500 (prov)"]) {
      expect(opponentRatingOf(elo === undefined ? {} : { BlackElo: elo }, "w")).toBeNull();
    }
  });
});

interface Fake {
  bodies: CreateGameBody[];
  remembered: PlayerName[];
  log: string[];
  progress: ImportProgress[];
}

/**
 * Imports `choices` with `scholarsEngines`, saving to a fake server that refuses ids in
 * `known` as already imported. `onAnalysed(n)` runs as the nth game's analysis ends.
 */
async function run(
  choices: ImportChoice[],
  {
    known = new Map<string, string>(),
    failSave = new Set<number>(),
    failAnalysis = new Set<number>(),
    controller = new AbortController(),
    onAnalysed = (_n: number) => {},
    failRemember = false,
    fetchedFrom = null as FetchService | null,
    disabledLessons = [] as LessonId[],
  } = {},
) {
  const fake: Fake = { bodies: [], remembered: [], log: [], progress: [] };
  let analysed = 0;
  const outcomes = await importGames(choices, {
    analyse: async (played, lessonsOff, onProgress, signal) => {
      fake.log.push(`analyse ${analysed + 1}`);
      if (failAnalysis.has(analysed + 1)) {
        analysed += 1;
        throw new Error("the engine didn't load");
      }
      const state = await analyseGame(
        played,
        scholarsEngines,
        { disabledLessons: lessonsOff },
        { onProgress, signal },
      );
      analysed += 1;
      onAnalysed(analysed);
      return state;
    },
    create: (body) => {
      fake.bodies.push(body);
      fake.log.push(`save ${fake.bodies.length}`);
      if (failSave.has(fake.bodies.length)) return Promise.reject(new TypeError("Failed to fetch"));
      const id = isImportedGame(body) && body.externalId ? known.get(body.externalId) : undefined;
      if (id) return Promise.reject(new HttpError(409, { error: "already_imported", gameId: id }));
      return Promise.resolve({ id: `game-${fake.bodies.length}` });
    },
    remember: (name) => {
      if (failRemember) throw new Error("the server is down");
      fake.remembered.push(name);
    },
    signal: controller.signal,
    onProgress: (p) => fake.progress.push(p),
    fetchedFrom,
    disabledLessons,
  });
  return { outcomes, ...fake };
}

const choice = (headers: string, userColour: "w" | "b", moves = SCHOLARS_PGN): ImportChoice => ({
  game: readable(moves(headers)),
  userColour,
});

describe("importing games", () => {
  it("saves each game as soon as it is analysed, finished, with its source's rating and id", async () => {
    const games = [
      choice('[WhiteElo "1500"]\n[BlackElo "1400"]', "b"),
      choice("", "w", () => "1. d4 d5 2. c4 *"),
    ];
    const { outcomes, bodies, log } = await run(games);
    expect(log).toEqual(["analyse 1", "save 1", "analyse 2", "save 2"]);
    expect(outcomes).toEqual([
      { kind: "imported", gameId: "game-1" },
      { kind: "imported", gameId: "game-2" },
    ]);
    expect(bodies[0]).toMatchObject({
      source: "pgn",
      opponentRating: 1500,
      externalId: await importIdOf(games[0]!.game),
      state: { moves: SCHOLARS, userColour: "b", resigned: false },
    });
    expect(bodies[1]).toMatchObject({ opponentRating: null, state: { userColour: "w" } });
  });

  it("analyses each game with the lessons the player has turned off, and saves it with them", async () => {
    const disabledLessons: LessonId[] = ["chess-teacher/opening/early_queen", "fork"];
    const { bodies } = await run([choice("", "w"), choice("", "b")], { disabledLessons });
    expect(bodies.map((body) => body.state.config.disabledLessons)).toEqual([
      disabledLessons,
      disabledLessons,
    ]);
  });

  it("saves each game as from the site it was fetched from, whatever its headers say", async () => {
    for (const fetchedFrom of ["lichess", "chesscom"] as const) {
      const { bodies } = await run([choice("", "b"), choice('[Site "https://lichess.org/x"]', "w")], {
        fetchedFrom,
      });
      expect(bodies.map((b) => b.source)).toEqual([fetchedFrom, fetchedFrom]);
    }
  });

  it("saves each pasted game as from the site its PGN says it was played on, or from PGN", async () => {
    const paste = [
      '[Site "https://lichess.org/abcd1234"]',
      '[Site "Chess.com"]\n[Link "https://www.chess.com/game/live/1"]',
      '[Site "London ENG"]',
      "",
    ]
      .map(SCHOLARS_PGN)
      .join("\n\n");
    const parsed = parsePgn(paste);
    const games = parsed.kind === "games" ? parsed.games.flatMap((g) => (g.ok ? [g] : [])) : [];
    const { bodies } = await run(games.map((game) => ({ game, userColour: "b" })));
    expect(bodies.map((b) => b.source)).toEqual(["lichess", "chesscom", "pgn", "pgn"]);
  });

  it("sends each game's own PGN, not the whole paste", async () => {
    const first = SCHOLARS_PGN('[White "alice"]');
    const second = '[White "carol"]\n\n1. d4 d5 2. c4 *';
    const parsed = parsePgn(`${first}\n\n${second}\n`);
    const games = parsed.kind === "games" ? parsed.games.flatMap((g) => (g.ok ? [g] : [])) : [];
    const { bodies } = await run(games.map((game) => ({ game, userColour: "w" })));
    expect(bodies.map((b) => (isImportedGame(b) ? b.pgn : b))).toEqual([first, second]);
  });

  it("sends no PGN for a game too long to keep", async () => {
    const long = choice(`[Event "${"x".repeat(IMPORTED_PGN_MAX)}"]`, "b");
    const { bodies } = await run([long]);
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).not.toHaveProperty("pgn");
  });

  it("sends when the PGN says the game was played, or that it doesn't say", async () => {
    const { bodies } = await run([
      choice('[UTCDate "2024.03.09"]\n[UTCTime "14:02:33"]', "b"),
      choice('[Date "2024.03.09"]', "b"),
      choice('[Date "????.??.??"]', "b"),
      choice("", "b"),
    ]);
    const played = bodies.map((b) =>
      isImportedGame(b) ? { playedAt: b.playedAt, playedTimeKnown: b.playedTimeKnown } : b,
    );
    expect(played).toEqual([
      { playedAt: "2024-03-09T14:02:33.000Z", playedTimeKnown: true },
      { playedAt: "2024-03-09T00:00:00.000Z", playedTimeKnown: false },
      { playedAt: null, playedTimeKnown: false },
      { playedAt: null, playedTimeKnown: false },
    ]);
  });

  it("remembers the name the player played under, for the game's site, once the game is saved", async () => {
    const lichess = '[Site "https://lichess.org/abcd1234"]\n[White "alice"]\n[Black "bob"]';
    const chesscom = '[Site "Chess.com"]\n[White "carol"]\n[Black "Alice"]';
    const { remembered } = await run([choice(lichess, "w"), choice(chesscom, "b")]);
    expect(remembered).toEqual([
      { service: "lichess", name: "alice" },
      { service: "chesscom", name: "Alice" },
    ]);
  });

  it("remembers the name in a game imported before, as in one imported now", async () => {
    const game = choice('[White "alice"]\n[Black "bob"]', "b");
    const known = new Map([[await importIdOf(game.game), "earlier"]]);
    const { remembered } = await run([game], { known });
    expect(remembered).toEqual([{ service: "other", name: "bob" }]);
  });

  it("remembers each name once, whatever its case, and none for a side with no name", async () => {
    const { remembered } = await run([
      choice('[White "alice"]\n[Black "bob"]', "w", (h) => `${h}\n\n1. e4 e5 *`),
      choice('[White "bob"]\n[Black "ALICE"]', "b", (h) => `${h}\n\n1. d4 d5 *`),
      choice('[White "?"]\n[Black "bob"]', "w", (h) => `${h}\n\n1. c4 c5 *`),
      choice('[Black "bob"]', "w", (h) => `${h}\n\n1. Nf3 Nf6 *`),
    ]);
    expect(remembered).toEqual([{ service: "other", name: "alice" }]);
  });

  it("remembers no name for a game that wasn't saved", async () => {
    const game = (file: string) => choice(`[White "${file}"]`, "w", (h) => `${h}\n\n1. ${file}3 ${file}6 *`);
    const controller = new AbortController();
    const { remembered } = await run([game("a"), game("b"), game("c")], {
      failSave: new Set([1]),
      failAnalysis: new Set([2]),
      controller,
      onAnalysed: (n) => {
        if (n === 3) controller.abort();
      },
    });
    // The third was saved: its analysis had finished when the import was stopped.
    expect(remembered).toEqual([{ service: "other", name: "c" }]);
  });

  it("imports the games all the same when a name can't be remembered", async () => {
    const { outcomes } = await run([choice('[White "alice"]', "w"), choice('[White "bob"]', "w")], {
      failRemember: true,
    });
    expect(outcomes).toEqual([
      { kind: "imported", gameId: "game-1" },
      { kind: "imported", gameId: "game-2" },
    ]);
  });

  it("reports its progress by game and by move", async () => {
    const { progress } = await run([choice("", "b"), choice("", "w", () => "1. d4 d5 *")]);
    expect(progress.at(0)).toEqual({ game: 1, games: 2, ply: 0, plies: 7 });
    expect(progress).toContainEqual({ game: 1, games: 2, ply: 7, plies: 7 });
    expect(progress.at(-1)).toEqual({ game: 2, games: 2, ply: 2, plies: 2 });
  });

  it("links a game imported before to the game it was imported as", async () => {
    const game = choice("", "b");
    const known = new Map([[await importIdOf(game.game), "earlier"]]);
    const { outcomes } = await run([game], { known });
    expect(outcomes).toEqual([{ kind: "already", gameId: "earlier" }]);
  });

  it("goes on to the next game when one isn't saved, and says why", async () => {
    const { outcomes } = await run([choice("", "b"), choice("", "w")], { failSave: new Set([1]) });
    expect(outcomes[0]).toMatchObject({ kind: "failed" });
    expect(outcomes[0]?.kind === "failed" && errorText(outcomes[0].error)).toBe(
      errorText(new TypeError("Failed to fetch")),
    );
    expect(outcomes[1]).toEqual({ kind: "imported", gameId: "game-2" });
  });

  it("says a game whose analysis failed wasn't analysed, not that it wasn't saved, and goes on", async () => {
    const { outcomes, log } = await run([choice("", "b"), choice("", "w")], { failAnalysis: new Set([1]) });
    expect(log).toEqual(["analyse 1", "analyse 2", "save 1"]);
    expect(outcomes[0]).toMatchObject({ kind: "unanalysed" });
    expect(outcomes[1]).toEqual({ kind: "imported", gameId: "game-1" });
  });

  it("goes on to the next game when one's id can't be worked out", async () => {
    const digest = vi
      .spyOn(crypto.subtle, "digest")
      .mockImplementationOnce(() => Promise.reject(new Error("digest failed")));
    try {
      const { outcomes } = await run([choice("", "b"), choice("", "w")]);
      expect(outcomes[0]).toMatchObject({ kind: "failed" });
      expect(outcomes[1]).toEqual({ kind: "imported", gameId: "game-1" });
    } finally {
      digest.mockRestore();
    }
  });

  it("keeps the games already saved when cancelled, and analyses no more", async () => {
    const controller = new AbortController();
    const { outcomes, log } = await run([choice("", "b"), choice("", "w"), choice("", "b")], {
      controller,
      onAnalysed: (n) => {
        if (n === 1) controller.abort();
      },
    });
    // The game whose analysis had finished is still saved.
    expect(log).toEqual(["analyse 1", "save 1"]);
    expect(outcomes).toEqual([
      { kind: "imported", gameId: "game-1" },
      { kind: "cancelled" },
      { kind: "cancelled" },
    ]);
  });

  it("records how the game ended for the player, as its Result says, when the board didn't decide it", async () => {
    // The moves stop before mate: 1. e4 e5 2. Bc4.
    const short = (h: string) => `${h}\n\n1. e4 e5 2. Bc4`;
    const cases: [string, "w" | "b", string | undefined][] = [
      ['[Result "0-1"]\n[Termination "Time forfeit"]', "w", "lost"],
      ['[Result "0-1"]\n[Termination "bob won by resignation"]', "b", "won"],
      ['[Result "1/2-1/2"]', "w", "drawn"],
      ['[Result "*"]', "w", undefined],
      ["", "w", undefined],
    ];
    const { bodies } = await run(cases.map(([headers, side]) => choice(headers, side, short)));
    expect(bodies.map((b) => b.state.result)).toEqual(cases.map(([, , result]) => result));
    // Resigning is a live game's: the PGN's Result says who won, not that anyone resigned.
    expect(bodies.every((b) => b.state.resigned === false)).toBe(true);
  });

  it("records no result for a game that ended on the board, whatever the headers say", async () => {
    // Black was mated: the board's result stands.
    const { bodies } = await run([choice('[Result "0-1"]', "b")]);
    expect(bodies[0]?.state).not.toHaveProperty("result");
  });

  it("records how real games ended: lost on time, won by resignation, drawn, and checkmate on the board", async () => {
    const real = (file: string) =>
      readFileSync(
        join(import.meta.dirname, "../../../packages/core/test/fixtures/real-games", file),
        "utf8",
      );
    const games: [string, "w" | "b"][] = [
      ["lichess-time-forfeit.pgn", "b"],
      ["chesscom-on-time.pgn", "b"],
      ["chesscom-resignation.pgn", "w"],
      ["lichess-draw.pgn", "w"],
      ["lichess-normal.pgn", "b"],
    ];
    const { bodies } = await run(
      games.map(([file, side]) => ({ game: readable(real(file)), userColour: side })),
    );
    expect(
      bodies.map((b) => [b.state.result, gameOutcome({ ...b.state, resigned: b.state.resigned ?? false })]),
    ).toEqual([
      ["lost", "lost"],
      ["lost", "lost"],
      ["won", "won"],
      ["drawn", "drawn"],
      [undefined, "lost"],
    ]);
  });
});

describe("an import refused as already imported", () => {
  it("says so, rather than that something went wrong", () => {
    const text = errorText(new HttpError(409, { error: "already_imported", gameId: "g" }));
    expect(text).toMatch(/already imported/i);
  });
});

describe("the results of an import", () => {
  it("say a game whose analysis failed wasn't analysed, not that it wasn't saved", () => {
    const outcome = { kind: "unanalysed", error: new Error("the engine didn't load") } as const;
    expect(outcomeText(outcome)).toBe(
      "Couldn't be analysed on this device. Reload the page, then try again.",
    );
    expect(importSummary([outcome, outcome], 0)).toEqual(["2 games couldn't be analysed on this device."]);
    expect(importSummary([outcome, { kind: "failed", error: new Error() }], 1)).toEqual([
      "1 game couldn't be read.",
      "1 game couldn't be analysed on this device.",
      "1 game wasn't saved.",
    ]);
  });
});
