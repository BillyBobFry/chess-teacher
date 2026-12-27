import { CreateGameBody, type MeResponse, type SaveGameBody } from "@chess-teacher/contract";
import { newSession, SESSION_STATE_VERSION, type SavedSessionState } from "@chess-teacher/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HttpError } from "../src/api/client.ts";
import {
  finishedGamesQuery,
  meQuery,
  openingFamiliesQuery,
  principleQuery,
  progressQuery,
  queryClient,
} from "../src/api/queries.ts";
import {
  ConflictError,
  createGame,
  importGame,
  loadActiveGame,
  Saver,
  type SavedGame,
} from "../src/game/storage.ts";
import { m } from "../src/paraglide/messages.js";

interface Call {
  method: string;
  url: string;
  body: unknown;
}

/** A fake API: answers each request with `answer(method, url)`, a body or an error status. */
function serve(answer: (method: string, url: string) => unknown) {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    calls.push({ method, url, body: typeof init.body === "string" ? JSON.parse(init.body) : undefined });
    const a = answer(method, url);
    return typeof a === "number" ? Response.json({ error: "failed" }, { status: a }) : Response.json(a);
  });
  return calls;
}

const state = newSession({ userColour: "w" });

const game: SavedGame = {
  version: 1,
  id: "g1",
  stateVersion: 3,
  state,
  opponentRating: 1200,
  reveal: null,
  finished: false,
};

const me: MeResponse = {
  user: { id: "u", name: "U", email: "u@example.com" },
  coachedGames: { enabled: false, used: 0, limit: 0, remaining: 0 },
  hasLessons: false,
  isAdmin: false,
  canDebug: false,
};

/** A saver starting from `version`, collecting what it saved and the errors it reported. */
function saver(version: number) {
  const saved: SavedGame[] = [];
  const errors: Error[] = [];
  const s = new Saver(
    version,
    (g) => saved.push(g),
    (e) => errors.push(e),
  );
  return { s, saved, errors };
}

beforeEach(() => queryClient.clear());
afterEach(() => vi.unstubAllGlobals());

describe("loading the game in progress", () => {
  it("is null when the player has no game in progress", async () => {
    serve(() => []);
    expect(await loadActiveGame()).toBeNull();
  });

  it("loads the latest game in progress, brought up to date", async () => {
    // A version 2 save, from before evaluations and resigning were saved.
    const old: SavedSessionState = { ...state, version: 2 };
    delete old.scores;
    delete old.resigned;
    const record = {
      id: "g2",
      source: "played",
      state: old,
      stateVersion: 7,
      opponentRating: 1500,
      reveal: null,
      finished: false,
      createdAt: "2026-12-01T00:00:00Z",
      updatedAt: "2026-12-01T00:00:00Z",
      playedAt: null,
      playedTimeKnown: false,
      opening: null,
    };
    const summaries = [{ id: "g2" }, { id: "g1" }];
    const calls = serve((_, url) => (url === "/api/games/g2" ? record : summaries));

    const loaded = await loadActiveGame();

    expect(calls.map((c) => c.url)).toEqual(["/api/games?status=active", "/api/games/g2"]);
    expect(loaded).toEqual({
      version: 1,
      id: "g2",
      source: "played",
      stateVersion: 7,
      state: {
        ...state,
        version: SESSION_STATE_VERSION,
        scores: [],
        resigned: false,
        takebacks: null,
        undone: null,
      },
      opponentRating: 1500,
      reveal: null,
      finished: false,
      // What a date and a PGN are made from.
      updatedAt: "2026-12-01T00:00:00Z",
      playedAt: null,
      playedTimeKnown: false,
      opening: null,
    });
  });

  it("is null when the latest game has no opponent's rating, as only an imported game can", async () => {
    serve((_, url) =>
      url === "/api/games/g1" ? { ...game, source: "pgn", opponentRating: null } : [{ id: "g1" }],
    );
    expect(await loadActiveGame()).toBeNull();
  });

  it("asks the server again each time, not a cached copy", async () => {
    let stateVersion = 1;
    const calls = serve((_, url) =>
      url === "/api/games/g1" ? { ...game, stateVersion: stateVersion++ } : [{ id: "g1" }],
    );
    await loadActiveGame();
    const second = await loadActiveGame();
    expect(calls).toHaveLength(4);
    expect(second?.stateVersion).toBe(2);
  });
});

describe("creating a game", () => {
  it("sends the game and returns it as the server keeps it, with its id, version and the lessons turned off", async () => {
    const kept = {
      ...state,
      config: { ...state.config, disabledLessons: ["chess-teacher/opening/early_queen"] },
    };
    const calls = serve(() => ({ id: "new", stateVersion: 0, state: kept }));
    const created = await createGame({ state, opponentRating: 1100, reveal: null, finished: false });

    expect(calls).toEqual([
      {
        method: "POST",
        url: "/api/games",
        body: { source: "played", state, opponentRating: 1100, reveal: null, finished: false },
      },
    ]);
    expect(created).toEqual({
      version: 1,
      id: "new",
      stateVersion: 0,
      state: kept,
      opponentRating: 1100,
      reveal: null,
      finished: false,
    });
  });

  it("fails without trying again when the server fails", async () => {
    const calls = serve(() => 500);
    await expect(createGame({ state, opponentRating: 1100, reveal: null, finished: false })).rejects.toThrow(
      HttpError,
    );
    expect(calls).toHaveLength(1);
  });
});

describe("importing a game", () => {
  const imported = CreateGameBody.parse({
    source: "pgn",
    state,
    opponentRating: null,
    externalId: null,
    playedAt: null,
    playedTimeKnown: false,
  });

  it("sends the game and refreshes the lists of games, the openings played, the progress page and the account", async () => {
    const calls = serve(() => ({ id: "imported", stateVersion: 0 }));
    // A filtered list too: the unfiltered key is its prefix.
    const filtered = finishedGamesQuery({ outcome: "won" }).queryKey;
    queryClient.setQueryData(finishedGamesQuery({}).queryKey, []);
    queryClient.setQueryData(filtered, []);
    queryClient.setQueryData(progressQuery().queryKey, {
      games: 0,
      lessons: 0,
      principles: [],
      trend: { games: [] },
    });
    // Every zoom of the progress page and of a principle's.
    queryClient.setQueryData(progressQuery(200).queryKey, {
      games: 0,
      lessons: 0,
      principles: [],
      trend: { games: [] },
    });
    queryClient.setQueryData(principleQuery("diagnosis", "fork", 10).queryKey, {
      games: 0,
      progress: null,
      occurrences: [],
      perGame: [],
    });
    queryClient.setQueryData(meQuery.queryKey, me);
    queryClient.setQueryData(openingFamiliesQuery.queryKey, { openings: [] });
    const keys = [
      finishedGamesQuery({}).queryKey,
      filtered,
      progressQuery().queryKey,
      progressQuery(200).queryKey,
      principleQuery("diagnosis", "fork", 10).queryKey,
      meQuery.queryKey,
      openingFamiliesQuery.queryKey,
    ];

    expect(await importGame(imported)).toEqual({ id: "imported", stateVersion: 0 });
    expect(calls).toEqual([{ method: "POST", url: "/api/games", body: imported }]);
    expect(keys.map((queryKey) => queryClient.getQueryState(queryKey)?.isInvalidated)).toEqual(
      keys.map(() => true),
    );
  });

  it("refreshes nothing when the server refuses it", async () => {
    serve(() => 409);
    queryClient.setQueryData(meQuery.queryKey, me);
    await expect(importGame(imported)).rejects.toThrow(HttpError);
    expect(queryClient.getQueryState(meQuery.queryKey)?.isInvalidated).toBe(false);
  });
});

describe("saving a game", () => {
  it("saves only the latest snapshot, each save based on the version the last one returned", async () => {
    let version = 3;
    const calls = serve(() => ({ stateVersion: ++version }));
    const { s, saved, errors } = saver(3);

    s.save(game);
    s.save({ ...game, opponentRating: 1300 });
    s.save({ ...game, opponentRating: 1400 });
    await s.flush();

    const bodies = calls.map((c) => c.body as SaveGameBody);
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(["PUT /api/games/g1", "PUT /api/games/g1"]);
    expect(bodies.map((b) => [b.opponentRating, b.expectedVersion])).toEqual([
      [1200, 3],
      [1400, 4],
    ]);
    expect(saved.map((g) => [g.opponentRating, g.stateVersion])).toEqual([
      [1200, 4],
      [1400, 5],
    ]);
    expect(errors).toEqual([]);
  });

  it("refreshes the account when a finished game is saved", async () => {
    serve(() => ({ stateVersion: 4 }));
    queryClient.setQueryData(meQuery.queryKey, me);
    const { s } = saver(3);

    s.save(game);
    await s.flush();
    expect(queryClient.getQueryState(meQuery.queryKey)?.isInvalidated).toBe(false);

    s.save({ ...game, finished: true });
    await s.flush();
    expect(queryClient.getQueryState(meQuery.queryKey)?.isInvalidated).toBe(true);
  });

  it("reports a conflict when the game changed elsewhere, and stops", async () => {
    const calls = serve(() => 409);
    const { s, saved, errors } = saver(3);

    s.save(game);
    await s.flush();

    expect(calls).toHaveLength(1);
    expect(saved).toEqual([]);
    expect(errors).toEqual([expect.any(ConflictError)]);
    expect(errors[0]?.message).toBe(m.error_conflict());
  });

  it("reports a failed save without trying again", async () => {
    const calls = serve(() => 500);
    const { s, errors } = saver(3);

    s.save(game);
    await s.flush();

    expect(calls).toHaveLength(1);
    expect(errors).toEqual([expect.any(HttpError)]);
  });
});
