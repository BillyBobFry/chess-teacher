/**
 * API integration tests: real Hono app, real Better Auth, real Postgres (PGlite in memory),
 * fake LLM client. Game states with real lessons come from a recorded game (tools/sim/games).
 */

import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from "node:http";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  ApiErrorSchema,
  CheckImportedResponseSchema,
  ConfigResponseSchema,
  ExplanationResponseSchema,
  FetchGamesResponseSchema,
  GameDebugResponseSchema,
  GameExplanationResponseSchema,
  GameRecordSchema,
  GameSummarySchema,
  IMPORTED_PGN_MAX,
  LESSON_CONCEPTS,
  MeResponseSchema,
  OkResponseSchema,
  OpeningFamiliesResponseSchema,
  OPPONENT_RATING,
  PlayerNamesResponseSchema,
  PlayerSettingsSchema,
  PracticeResponseSchema,
  PracticeResultResponseSchema,
  PracticeSummaryResponseSchema,
  PrincipleDetailResponseSchema,
  PROGRESS_GAMES,
  ProgressResponseSchema,
  RememberPlayerNameResponseSchema,
  SaveGameResponseSchema,
} from "@chess-teacher/contract";
import { API_ROUTES } from "@chess-teacher/contract/openapi";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import {
  CONCEPT_IDS,
  DEFAULT_CONFIG,
  Game,
  MATE_SCORE,
  Position,
  STANDARD_START,
  analyseGame,
  detectMistake,
  diagnosisFacts,
  gameLoss,
  rewindsOf,
  isPractisable,
  loadOpeningBook,
  newSession,
  opponentMove,
  playedLine,
  plyOf,
  PRACTICE_SESSION_SIZE,
  practiceHistory,
  squareName,
  userMove,
  type DiagnosedLesson,
  type Engine,
  type RuleJudge,
  type FeatureLesson,
  type Lesson,
  type OpeningBook,
  type SessionState,
} from "@chess-teacher/core";
import { enginesFor, loadGame, startOf, step } from "../../../tools/sim/test/games.ts";
import { games, instanceSettings, llmCalls, user } from "../src/db/schema.ts";
import { readEnv } from "../src/env.ts";
import type { LlmClient, LlmRequest } from "../src/llm-provider.ts";
import { createServer } from "../src/server.ts";
import { openSignUps } from "./open-sign-ups.ts";

const ORIGIN = "http://localhost:5173";
const EN_GB = { locale: "en-GB" };

/** A game state with several lessons, from a recorded game. */
async function stateWithLessons(): Promise<SessionState> {
  const game = loadGame("game-01.json");
  const engines = enginesFor(game);
  let s = startOf(game);
  for (const st of game.steps) s = (await step(s, st, engines)).state;
  return s;
}
const recorded = await stateWithLessons();

/**
 * An imported game, as the core analyses one: 1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6?? 4. Qxf7#, played
 * as Black, with an analyst that sees 3... g6 hold and level positions everywhere else.
 */
async function importedState(): Promise<SessionState> {
  const moves = ["e2e4", "e7e5", "f1c4", "b8c6", "d1h5", "g8f6", "h5f7"];
  const at = (n: number) => new Game(STANDARD_START, moves.slice(0, n)).fen;
  const lines: Record<string, { move: string; score: number; pv: string[] }[]> = {
    // Not 2... Nc6, which the analyst would otherwise pick as its choice: a move that was the
    // engine's own choice is never noted, and the note tests below need 2... Nc6 to be noted.
    [at(3)]: [{ move: "g8f6", score: 0, pv: ["g8f6"] }],
    [at(5)]: [{ move: "g7g6", score: -30, pv: ["g7g6", "h5f3", "g8f6"] }],
    [at(6)]: [{ move: "h5f7", score: MATE_SCORE - 1, pv: ["h5f7"] }],
  };
  const analyst: Engine = {
    analyse: (fen) => {
      const [move] = new Game(fen).chess.moves({ verbose: true });
      return Promise.resolve(lines[fen] ?? (move ? [{ move: move.lan, score: 0, pv: [move.lan] }] : []));
    },
    play: () => Promise.reject(new Error("the analyst doesn't play")),
  };
  return analyseGame({ startFen: STANDARD_START, moves, userColour: "b" }, { analyst });
}
const imported = await importedState();

/** Recorded games come from `diagnose`, so every lesson in them is a diagnosed lesson. */
function diagnosed(l: Lesson): DiagnosedLesson {
  if (l.source !== "diagnosis") throw new Error(`lesson ${l.id} is not a diagnosed lesson`);
  return l;
}

/** Squares of the first recorded lesson's position, with or without a piece on them. */
function squaresOfFirstLesson(occupied: boolean): string[] {
  const l = diagnosed(recorded.lessons[0]!);
  const pos = new Position(l.fenBefore);
  const out: string[] = [];
  for (let s = 0; s < 64; s++) if ((pos.pieceAt(s) !== null) === occupied) out.push(squareName(s));
  return out;
}

const occupiedSquare = (): string => squaresOfFirstLesson(true)[0]!;

/** An empty square the first recorded lesson's facts never mention. */
function squareNobodyMentions(): string {
  const said = JSON.stringify(diagnosisFacts(diagnosed(recorded.lessons[0]!)));
  const square = squaresOfFirstLesson(false).find((s) => !said.includes(s));
  if (!square) throw new Error("every empty square is mentioned");
  return square;
}

/** A lesson as games saved before diagnosis made them: 1. e4 e5 2. Ba6, and the knight takes. */
function featureLesson(): FeatureLesson {
  const before = new Game(STANDARD_START, ["e2e4", "e7e5"]);
  const l = detectMistake(
    1,
    0,
    before.fen,
    "f1a6",
    new Game(STANDARD_START, ["e2e4", "e7e5", "f1a6"]),
    [{ move: "g1f3", score: 40, pv: ["g1f3", "b8c6", "f1c4"] }],
    [{ move: "b8a6", score: 320, pv: ["b8a6", "g1f3", "d7d6"] }],
    DEFAULT_CONFIG,
  );
  if (!l) throw new Error("expected a lesson for 2. Ba6");
  return l;
}

/** Whether a request to the model asks for a coach's note, by the structure it asks for. */
const asksForNote = (req?: LlmRequest): boolean => JSON.stringify(req?.schema ?? {}).includes('"note"');

/**
 * The concepts a request for a diagnosed lesson's explanation lets the coach choose from: the
 * answer's (`schema`) and the prompt's list of them, or null for any other request.
 */
function conceptsOffered(req: LlmRequest): { answer: unknown; prompt: unknown } | null {
  const schema = req.schema as { properties?: { concept?: { enum?: unknown } } };
  if (!schema.properties || !("concept" in schema.properties)) return null;
  const facts = JSON.parse(req.user.slice(req.user.indexOf("\n") + 1)) as { concepts: { id: string }[] };
  return { answer: schema.properties.concept?.enum, prompt: facts.concepts.map((c) => c.id) };
}

/** Every concept but those the player turned off, in core's order. */
const conceptsBut = (off: readonly string[]) => CONCEPT_IDS.filter((id) => !off.includes(id));

/** Records each request made of `llm`. */
function recording(llm: ReturnType<typeof fakeLlm>): LlmRequest[] {
  const requests: LlmRequest[] = [];
  const create = llm.complete;
  llm.complete = async (req?: LlmRequest) => {
    if (req) requests.push(req);
    return create(req);
  };
  return requests;
}

/** A fake LLM that answers with whatever text the test sets: `note` for a coach's note, `parts` otherwise. */
function fakeLlm() {
  const fake = {
    calls: 0,
    parts: {
      headline: "Your move left a weakness",
      what_it_allowed: "It let your opponent improve.",
      why_better: "The better move kept things solid.",
    },
    note: { headline: "This move gave a lot away", note: "Your winning chances dropped after it." },
    /** Answered as it is instead, when set: a reply that isn't the JSON asked for. */
    raw: null as string | null,
    complete: async (req?: LlmRequest) => {
      fake.calls += 1;
      return {
        text: fake.raw ?? JSON.stringify(asksForNote(req) ? fake.note : fake.parts),
        stop: "end" as const,
        model: "claude-opus-5-5",
        inputTokens: 400,
        outputTokens: 150,
      };
    },
  };
  return fake;
}

/** What each route answers when it succeeds, as the contract has it. */
const RESPONSES: [method: string, path: RegExp, schema: z.ZodType][] = [
  ["GET", /^\/api\/health$/, OkResponseSchema],
  ["GET", /^\/api\/config$/, ConfigResponseSchema],
  ["GET", /^\/api\/me$/, MeResponseSchema],
  ["GET", /^\/api\/me\/progress$/, ProgressResponseSchema],
  ["GET", /^\/api\/me\/progress\/[^/]+\/[^/]+$/, PrincipleDetailResponseSchema],
  ["GET", /^\/api\/me\/player-names$/, PlayerNamesResponseSchema],
  ["POST", /^\/api\/me\/player-names$/, RememberPlayerNameResponseSchema],
  ["DELETE", /^\/api\/me\/player-names$/, OkResponseSchema],
  ["GET", /^\/api\/me\/settings$/, PlayerSettingsSchema],
  ["PUT", /^\/api\/me\/settings$/, PlayerSettingsSchema],
  ["GET", /^\/api\/me\/practice\/next$/, PracticeResponseSchema],
  ["GET", /^\/api\/me\/practice\/summary$/, PracticeSummaryResponseSchema],
  ["POST", /^\/api\/me\/practice\/[^/]+\/result$/, PracticeResultResponseSchema],
  ["GET", /^\/api\/games$/, z.array(GameSummarySchema)],
  ["GET", /^\/api\/games\/openings$/, OpeningFamiliesResponseSchema],
  ["POST", /^\/api\/games$/, GameRecordSchema],
  ["POST", /^\/api\/games\/imported\/check$/, CheckImportedResponseSchema],
  ["POST", /^\/api\/import\/fetch$/, FetchGamesResponseSchema],
  ["GET", /^\/api\/games\/[^/]+$/, GameRecordSchema],
  ["PUT", /^\/api\/games\/[^/]+$/, SaveGameResponseSchema],
  ["DELETE", /^\/api\/games\/[^/]+$/, OkResponseSchema],
  ["GET", /^\/api\/games\/[^/]+\/lessons\/[^/]+\/explanation$/, ExplanationResponseSchema],
  ["POST", /^\/api\/games\/[^/]+\/lessons\/[^/]+\/explanation$/, ExplanationResponseSchema],
  ["PUT", /^\/api\/games\/[^/]+\/lessons\/[^/]+\/feedback$/, OkResponseSchema],
  ["GET", /^\/api\/games\/[^/]+\/explanation$/, GameExplanationResponseSchema],
  ["POST", /^\/api\/games\/[^/]+\/explanation$/, GameExplanationResponseSchema],
  ["GET", /^\/api\/games\/[^/]+\/debug$/, GameDebugResponseSchema],
];

/**
 * Every answer of ours the tests get is as the contract says: a route's own response when it
 * succeeds, an `ApiError` when it fails. Better Auth's answers are its own.
 */
async function expectContract(method: string, path: string, res: Response): Promise<void> {
  const { pathname } = new URL(path, "http://localhost");
  if (pathname.startsWith("/api/auth/")) return;
  const body: unknown = await res
    .clone()
    .json()
    .catch(() => {
      throw new Error(`${method} ${pathname} answered ${res.status} with a body that isn't JSON`);
    });
  if (!res.ok) {
    const { error } = ApiErrorSchema.parse(body);
    // An error the spec doesn't list for the route is one a client isn't told to expect.
    const documented = documentedRoute(method, pathname);
    if (documented && res.status !== 401 && res.status !== 500)
      expect({ route: documented.operationId, status: res.status, error }).toEqual({
        route: documented.operationId,
        status: res.status,
        error: documented.errors[res.status as keyof typeof documented.errors]?.find((e) => e === error),
      });
    return;
  }
  const route = RESPONSES.find(([m, p]) => m === method && p.test(pathname));
  if (!route) throw new Error(`no response schema for ${method} ${pathname}`);
  const parsed: unknown = route[2].parse(body);
  // Parsing drops a field the schema doesn't name, so a field the API sends undocumented shows
  // as a key lost (the spec says these objects have no other fields).
  const sent = Array.isArray(body) ? body : [body];
  const kept = Array.isArray(parsed) ? parsed : [parsed];
  sent.forEach((item, i) => {
    const after: unknown = kept[i];
    if (isObject(item) && isObject(after))
      expect(Object.keys(after).sort()).toEqual(Object.keys(item).sort());
  });
}

/** The spec's row for a request, the one with the fewest path parameters when more than one matches. */
function documentedRoute(method: string, pathname: string) {
  const path = pathname.replace(/^\/api/, "");
  const params = (p: string) => (p.match(/\{/g) ?? []).length;
  return API_ROUTES.filter(
    (r) =>
      r.method.toUpperCase() === method && new RegExp(`^${r.path.replace(/\{\w+\}/g, "[^/]+")}$`).test(path),
  ).sort((a, b) => params(a.path) - params(b.path))[0];
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

async function setup(
  opts: {
    llm?: LlmClient | null;
    perMonth?: number;
    now?: () => Date;
    /** More environment variables, e.g. where the sites games are fetched from are. */
    vars?: Record<string, string>;
    fetchLimits?: { requestMs: number; totalMs: number };
    openingBook?: () => Promise<OpeningBook>;
  } = {},
) {
  const env = {
    ...readEnv(opts.vars ?? {}),
    publicUrl: ORIGIN,
    trustedOrigins: [ORIGIN],
  };
  const server = await createServer({
    env,
    llm: opts.llm === undefined ? fakeLlm() : opts.llm,
    migrate: true,
    ...(opts.now ? { now: opts.now } : {}),
    ...(opts.fetchLimits ? { fetchLimits: opts.fetchLimits } : {}),
    ...(opts.openingBook ? { openingBook: opts.openingBook } : {}),
  });
  await openSignUps(server.db);
  // The allowance is the instance's setting (D23): 30 unless the test sets another.
  if (opts.perMonth !== undefined)
    await server.db.update(instanceSettings).set({ coachedGamesPerMonth: opts.perMonth });
  const call = async (path: string, init: RequestInit & { cookie?: string; json?: unknown } = {}) => {
    const headers = new Headers(init.headers);
    headers.set("origin", ORIGIN);
    if (init.cookie) headers.set("cookie", init.cookie);
    if (init.json !== undefined) headers.set("content-type", "application/json");
    const res = await server.app.request(`http://localhost${path}`, {
      ...init,
      headers,
      body: init.json !== undefined ? JSON.stringify(init.json) : init.body,
    });
    await expectContract(init.method ?? "GET", path, res);
    return res;
  };
  const signUp = async (email: string) => {
    const res = await call("/api/auth/sign-up/email", {
      method: "POST",
      json: { email, password: "correct horse battery", name: email.split("@")[0] },
    });
    expect(res.status).toBe(200);
    return res.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");
  };
  return { server, call, signUp };
}

const newGameBody = (state: SessionState = newSession({ userColour: "w" })) => ({
  source: "played" as const,
  state,
  opponentRating: 1100,
  reveal: null,
  finished: false,
});

/** A game imported from a PGN: the server keeps it finished, as it was played. */
const importBody = (
  fields: {
    state?: SessionState;
    opponentRating?: number | null;
    externalId?: string | null;
    playedAt?: unknown;
    playedTimeKnown?: unknown;
    pgn?: unknown;
  } = {},
) => ({
  source: "pgn" as const,
  state: imported,
  opponentRating: 1500,
  externalId: "pgn:scholars",
  playedAt: null,
  playedTimeKnown: false,
  ...fields,
});

describe("auth", () => {
  it("rejects requests without a session", async () => {
    const { call } = await setup();
    expect((await call("/api/me")).status).toBe(401);
    expect((await call("/api/games")).status).toBe(401);
  });

  it("signs up with email and password, and reports the allowance", async () => {
    const { call, signUp } = await setup();
    const cookie = await signUp("ada@example.com");
    const me = await (await call("/api/me", { cookie })).json();
    expect(me.user.email).toBe("ada@example.com");
    expect(me.coachedGames).toEqual({ enabled: true, used: 0, limit: 30, remaining: 30 });
  });

  it("signs in again with the same password", async () => {
    const { call, signUp } = await setup();
    await signUp("bob@example.com");
    const res = await call("/api/auth/sign-in/email", {
      method: "POST",
      json: { email: "bob@example.com", password: "correct horse battery" },
    });
    expect(res.status).toBe(200);
    const bad = await call("/api/auth/sign-in/email", {
      method: "POST",
      json: { email: "bob@example.com", password: "wrong password!" },
    });
    expect(bad.status).toBe(401);
  });

  it("answers the health check without a session", async () => {
    const { call } = await setup();
    expect(await (await call("/api/health")).json()).toEqual({ ok: true });
  });

  it("reports whether Google and AI explanations are available, and who may sign up", async () => {
    const { call } = await setup({ llm: null });
    expect(await (await call("/api/config")).json()).toEqual({
      googleEnabled: false,
      llmEnabled: false,
      signupMode: "open",
    });
  });
});

describe("games", () => {
  it("creates, loads, lists and saves a game with version checks", async () => {
    const { call, signUp } = await setup();
    const cookie = await signUp("cara@example.com");
    const created = await (await call("/api/games", { method: "POST", cookie, json: newGameBody() })).json();
    expect(created.stateVersion).toBe(1);

    const state = { ...created.state, moves: ["e2e4"] };
    const saved = await call(`/api/games/${created.id}`, {
      method: "PUT",
      cookie,
      json: { ...newGameBody(state), expectedVersion: 1 },
    });
    expect(await saved.json()).toEqual({ stateVersion: 2 });

    // A save based on the old version is refused: another device got there first.
    const stale = await call(`/api/games/${created.id}`, {
      method: "PUT",
      cookie,
      json: { ...newGameBody(state), expectedVersion: 1 },
    });
    expect(stale.status).toBe(409);
    expect((await stale.json()).stateVersion).toBe(2);

    // Hex and dashes of a UUID's length, but not a UUID: the database would refuse to read it.
    const notAnId = `/api/games/${"a".repeat(36)}`;
    expect((await call(notAnId, { cookie })).status).toBe(404);
    const put = { method: "PUT", cookie, json: { ...newGameBody(state), expectedVersion: 2 } };
    expect((await call(notAnId, put)).status).toBe(404);

    const loaded = await (await call(`/api/games/${created.id}`, { cookie })).json();
    expect(loaded.state.moves).toEqual(["e2e4"]);
    const list = await (await call("/api/games?status=active", { cookie })).json();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: created.id, moves: 1, finished: false });
  });

  it("rejects games with illegal moves", async () => {
    const { call, signUp } = await setup();
    const cookie = await signUp("dan@example.com");
    const state = { ...newSession({ userColour: "w" }), moves: ["e2e5"] };
    expect((await call("/api/games", { method: "POST", cookie, json: newGameBody(state) })).status).toBe(400);
  });

  it("rejects games with malformed scores or resignation", async () => {
    const { call, signUp } = await setup();
    const cookie = await signUp("erin@example.com");
    for (const bad of [{ resigned: "yes" }, { scores: ["x"] }]) {
      const json = { ...newGameBody(), state: { ...newSession({ userColour: "w" }), ...bad } };
      expect((await call("/api/games", { method: "POST", cookie, json })).status).toBe(400);
    }
  });

  it("rejects malformed mating lines, and accepts a save that has none", async () => {
    const { call, signUp } = await setup();
    const cookie = await signUp("ezra@example.com");
    const post = (state: object) =>
      call("/api/games", { method: "POST", cookie, json: newGameBody(state as SessionState) });
    const base = { ...newSession({ userColour: "w" }), moves: ["e2e4"] };
    const tooLong = Array.from({ length: 65 }, () => "e2e4");
    for (const mateLines of [[["Qxf7#"]], [tooLong], ["e2e4"]]) {
      expect((await post({ ...base, mateLines })).status).toBe(400);
    }
    const branches = [{ id: 0, moves: ["d2d4"], mateLines: [["not a move"]] }];
    expect((await post({ ...base, line: 1, branches })).status).toBe(400);
    const older: Partial<SessionState> = { ...base, version: 6 };
    delete older.mateLines;
    expect((await post(older)).status).toBe(201);
  });

  it("rejects malformed best lines, and accepts a version 11 save that has none", async () => {
    const { call, signUp } = await setup();
    const cookie = await signUp("bea@example.com");
    const post = (state: object) =>
      call("/api/games", { method: "POST", cookie, json: newGameBody(state as SessionState) });
    const base = { ...newSession({ userColour: "w" }), moves: ["e2e4"] };
    const best = { move: "d2d4", line: ["d2d4", "d7d5"], score: 20 };
    expect((await post({ ...base, bestLines: [best] })).status).toBe(201);
    const mate = { move: "d1h5", line: ["d1h5", "g8f6", "h5f7"], score: MATE_SCORE - 3 };
    const promotion = { move: "e7e8q", line: ["e7e8q", "h8h7"], score: 900 };
    for (const ok of [mate, promotion]) expect((await post({ ...base, bestLines: [ok] })).status).toBe(201);
    const sevenPlies = ["d2d4", "d7d5", "c2c4", "e7e6", "b1c3", "g8f6", "c1g5"];
    for (const bad of [
      { ...best, move: "Nf3" },
      { ...best, line: sevenPlies },
      { ...best, line: [] },
      { ...best, line: ["e2e4"] },
      { ...best, score: 20.5 },
      "d2d4",
    ]) {
      expect((await post({ ...base, bestLines: [bad] })).status).toBe(400);
    }
    const branches = [{ id: 0, moves: ["d2d4"], bestLines: [{ ...best, line: sevenPlies }] }];
    expect((await post({ ...base, line: 1, branches })).status).toBe(400);
    const older: Partial<SessionState> = { ...base, version: 11 };
    delete older.bestLines;
    expect((await post(older)).status).toBe(201);
  });

  it("rejects malformed opponent's modes, and accepts a version 8 save that has none", async () => {
    const { call, signUp } = await setup();
    const cookie = await signUp("mo@example.com");
    const post = (state: object) =>
      call("/api/games", { method: "POST", cookie, json: newGameBody(state as SessionState) });
    const base = { ...newSession({ userColour: "w" }), moves: ["e2e4", "e7e5"] };
    expect((await post({ ...base, modes: [null, "levelled"] })).status).toBe(201);
    const tooMany = Array.from({ length: 1201 }, () => null);
    for (const modes of [["fast"], "levelled", [null, 1], tooMany]) {
      expect((await post({ ...base, modes })).status).toBe(400);
    }
    const branches = [{ id: 0, moves: ["d2d4"], modes: ["sometimes"] }];
    expect((await post({ ...base, line: 1, branches })).status).toBe(400);
    const v8: Partial<SessionState> = { ...base, version: 8 };
    delete v8.modes;
    const left = [{ id: 0, moves: ["d2d4"] }];
    expect((await post({ ...v8, opponentModes: ["normal"], line: 1, branches: left })).status).toBe(201);
  });

  it("checks the moves of every line left behind, and that each lesson is on a line", async () => {
    const { call, signUp } = await setup();
    const cookie = await signUp("fay@example.com");
    const base = { ...newSession({ userColour: "w" }), line: 1, moves: ["d2d4"] };
    const post = (state: object) =>
      call("/api/games", { method: "POST", cookie, json: newGameBody(state as SessionState) });
    expect((await post({ ...base, branches: [{ id: 0, moves: ["e2e4", "e7e5"] }] })).status).toBe(201);
    expect(await (await post({ ...base, branches: [{ id: 0, moves: ["e2e5"] }] })).json()).toEqual({
      error: "illegal_move",
    });
    // Two lines with one id, a line left behind after the one being played, and a lesson on a
    // line the game doesn't have.
    expect((await post({ ...base, branches: [{ id: 1, moves: ["e2e4"] }] })).status).toBe(400);
    expect((await post({ ...base, branches: [{ id: 2, moves: ["e2e4"] }] })).status).toBe(400);
    const lesson = { ...recorded.lessons[0], line: 7 };
    expect((await post({ ...base, lessons: [lesson] })).status).toBe(400);
  });

  it("rejects a game whose lesson or analysed position isn't a FEN", async () => {
    const { call, signUp } = await setup();
    const cookie = await signUp("fen@example.com");
    const post = (state: object) =>
      call("/api/games", { method: "POST", cookie, json: newGameBody(state as SessionState) });
    // Nine squares on the first rank, two kings, and castling rights out of order (which
    // chess.js accepts and the board refuses): positions no game can be in.
    const fens = [
      "4k3/8/8/8/8/8/8/R3K2RR w - - 0 1",
      "4k3/8/8/8/8/8/8/K3K3 w - - 0 1",
      "r3k3/8/8/8/8/8/8/R3K3 w qK - 0 1",
    ];
    for (const fen of fens) {
      const lessons = [{ ...recorded.lessons[0], fenBefore: fen }];
      expect(await (await post({ ...recorded, lessons })).json()).toEqual({ error: "invalid_request" });
      const analysis = { fen, candidates: [] };
      expect(await (await post({ ...newSession({ userColour: "w" }), analysis })).json()).toEqual({
        error: "invalid_request",
      });
    }
  });

  it("still reads a stored game whose lesson position can't be read", async () => {
    const { server, call, signUp } = await setup();
    const cookie = await signUp("old@example.com");
    // Saved before the server checked positions: a version 1 lesson with nine squares on a rank.
    const { trigger, ...lesson } = featureLesson();
    const v1 = {
      ...newSession({ userColour: "w" }),
      moves: ["e2e4", "e7e5", "f1a6", "b8a6"],
      version: 1,
      lessons: [
        {
          ...lesson,
          source: undefined,
          baselineDetail: "material balance +0",
          userDetail: "material balance -3",
          bestDetail: "material balance +0",
          triggerText: trigger ? "You've lost a bishop." : "",
        },
      ],
    };
    const game = await (
      await call("/api/games", { method: "POST", cookie, json: newGameBody(v1 as never) })
    ).json();
    const { games } = await import("../src/db/schema.ts");
    const bad = { ...v1, lessons: [{ ...v1.lessons[0], fenBefore: "4k3/8/8/8/8/8/8/R3K2RR w - - 0 1" }] };
    await server.db.update(games).set({ state: bad });

    const url = `/api/games/${game.id}/lessons/${lesson.id}/explanation`;
    expect((await call(url, { cookie })).status).toBe(200);
    expect(await (await call(url, { method: "POST", cookie, json: EN_GB })).json()).toEqual({
      error: "malformed_lesson",
    });
    for (const path of ["/api/games", `/api/games/${game.id}`, "/api/me/progress"]) {
      expect((await call(path, { cookie })).status).toBe(200);
    }
    const principle = `/api/me/progress/features/${lesson.principle}`;
    expect((await call(principle, { cookie })).status).toBe(200);
  });

  it("lists finished games with their outcome, opponent rating, lessons and rewinds", async () => {
    const { call, signUp } = await setup();
    const cookie = await signUp("gus@example.com");
    await call("/api/games", { method: "POST", cookie, json: newGameBody() });
    const finished = {
      ...newGameBody({ ...recorded, resigned: true, rewinds: 2 }),
      opponentRating: 1400,
      finished: true,
    };
    const done = await (await call("/api/games", { method: "POST", cookie, json: finished })).json();
    const list = await (await call("/api/games?status=finished", { cookie })).json();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      id: done.id,
      source: "played",
      finished: true,
      outcome: "lost",
      opponentRating: 1400,
      lessons: recorded.lessons.filter((l) => l.status !== "rewound").length,
      rewinds: 2,
    });
  });

  it("lists only the games that match every filter: where they came from, outcome and colour", async () => {
    const { call, signUp } = await setup();
    const cookie = await signUp("fil@example.com");
    const post = async (json: object): Promise<string> =>
      (await (await call("/api/games", { method: "POST", cookie, json })).json()).id;
    const early = (userColour: "w" | "b") => ({ ...newSession({ userColour }), moves: ["e2e4", "e7e5"] });
    // White is mated: Black, the player here, won.
    const foolsMate = { ...newSession({ userColour: "b" }), moves: ["f2f3", "e7e5", "g2g4", "d8h4"] };
    const resigned = await post({ ...newGameBody({ ...early("w"), resigned: true }), finished: true });
    const mated = await post({ ...newGameBody(foolsMate), finished: true });
    const drawn = await post(importBody({ state: { ...early("w"), result: "drawn" }, externalId: "pgn:d" }));
    const won = await post(importBody({ state: { ...early("b"), result: "won" }, externalId: "pgn:w" }));
    await post(newGameBody({ ...early("w"), resigned: true }));

    const listed = async (query: string) =>
      ((await (await call(`/api/games?${query}`, { cookie })).json()) as { id: string }[])
        .map((g) => g.id)
        .sort();
    const expected = (...ids: string[]) => ids.sort();
    expect(await listed("status=finished&source=played")).toEqual(expected(resigned, mated));
    expect(await listed("status=finished&source=imported")).toEqual(expected(drawn, won));
    expect(await listed("status=finished&outcome=won")).toEqual(expected(mated, won));
    expect(await listed("status=finished&outcome=won&source=imported")).toEqual([won]);
    expect(await listed("status=finished&colour=b")).toEqual(expected(mated, won));
    // A game still being played has no outcome, however it stands.
    expect(await listed("outcome=lost")).toEqual([resigned]);
  });

  it("keeps a game's outcome as its last save left it", async () => {
    const { call, signUp } = await setup();
    const cookie = await signUp("sav@example.com");
    const state = { ...newSession({ userColour: "w" }), moves: ["e2e4", "e7e5"] };
    const { id } = await (
      await call("/api/games", { method: "POST", cookie, json: newGameBody(state) })
    ).json();
    const save = (json: object) => call(`/api/games/${id}`, { method: "PUT", cookie, json });
    const lost = async () =>
      ((await (await call("/api/games?outcome=lost", { cookie })).json()) as { id: string }[]).map(
        (g) => g.id,
      );

    await save({ ...newGameBody({ ...state, resigned: true }), finished: true, expectedVersion: 1 });
    expect(await lost()).toEqual([id]);
    // Going back into a finished game leaves it unfinished again.
    await save({ ...newGameBody(state), expectedVersion: 2 });
    expect(await lost()).toEqual([]);
  });

  it("finds the outcome of games finished before outcomes were kept", async () => {
    const { server, call, signUp } = await setup();
    const cookie = await signUp("old@example.com");
    const post = async (state: SessionState): Promise<string> =>
      (
        await (
          await call("/api/games", {
            method: "POST",
            cookie,
            json: { ...newGameBody(state), finished: true },
          })
        ).json()
      ).id;
    const lost = await post({ ...newSession({ userColour: "w" }), moves: ["e2e4", "e7e5"], resigned: true });
    // White is mated: Black, the player here, won.
    const won = await post({ ...newSession({ userColour: "b" }), moves: ["f2f3", "e7e5", "g2g4", "d8h4"] });
    const { games } = await import("../src/db/schema.ts");
    await server.db.update(games).set({ outcome: null });

    expect(await (await call("/api/games?outcome=lost", { cookie })).json()).toMatchObject([{ id: lost }]);
    expect(await (await call("/api/games?outcome=won", { cookie })).json()).toMatchObject([{ id: won }]);
  });

  it("refuses a filter it doesn't know", async () => {
    const { call, signUp } = await setup();
    const cookie = await signUp("unk@example.com");
    for (const query of ["status=all", "source=pgn", "outcome=ended", "colour=white", "family="])
      expect((await call(`/api/games?${query}`, { cookie })).status).toBe(400);
  });

  it("keeps the opening a game played, worked out again from its moves on every save", async () => {
    const { call, signUp } = await setup();
    const cookie = await signUp("ita@example.com");
    const italian = { ...newSession({ userColour: "w" }), moves: ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4"] };
    const { id } = await (
      await call("/api/games", { method: "POST", cookie, json: newGameBody(italian) })
    ).json();
    const opening = async () =>
      (
        (await (await call("/api/games", { cookie })).json()) as { id: string; opening: string | null }[]
      ).find((g) => g.id === id)?.opening;
    expect(await opening()).toBe("Italian Game");
    // The game's own record names it too, as a PGN of it does.
    expect((await (await call(`/api/games/${id}`, { cookie })).json()).opening).toBe("Italian Game");

    const save = (moves: string[], expectedVersion: number) =>
      call(`/api/games/${id}`, {
        method: "PUT",
        cookie,
        json: { ...newGameBody({ ...italian, moves }), expectedVersion },
      });
    await save([...italian.moves, "f8c5"], 1);
    expect(await opening()).toBe("Italian Game: Giuoco Piano");
    // Rewound to before the opening was reached, the game names what it played up to there.
    await save(["e2e4", "e7e5"], 2);
    expect(await opening()).toBe("King's Pawn Game");
  });

  it("keeps no opening for a game the table names none for, or set up from a position", async () => {
    const { call, signUp } = await setup();
    const cookie = await signUp("non@example.com");
    // White to play with a king and rook against a king: no opening ever starts here.
    const setUp = {
      ...newSession({ userColour: "w", startFen: "4k3/8/8/8/8/8/8/R3K3 w - - 0 1" }),
      moves: ["a1a8"],
    };
    await call("/api/games", { method: "POST", cookie, json: newGameBody(setUp) });
    await call("/api/games", { method: "POST", cookie, json: newGameBody() });
    const list = (await (await call("/api/games", { cookie })).json()) as { opening: string | null }[];
    expect(list.map((g) => g.opening)).toEqual([null, null]);
  });

  it("keeps an imported game's opening, from the moves it was sent with", async () => {
    const { call, signUp } = await setup();
    const cookie = await signUp("imo@example.com");
    await call("/api/games", { method: "POST", cookie, json: importBody() });
    expect(await (await call("/api/games?status=finished", { cookie })).json()).toMatchObject([
      { opening: "Bishop's Opening" },
    ]);
  });

  it("still keeps a game when the opening table doesn't load, with no opening, and names it on the next save", async () => {
    let loads = 0;
    const { call, signUp } = await setup({
      openingBook: () => {
        loads += 1;
        return loads === 1 ? Promise.reject(new Error("the table didn't load")) : loadOpeningBook();
      },
    });
    const cookie = await signUp("nob@example.com");
    const sicilian = { ...newSession({ userColour: "b" }), moves: ["e2e4", "c7c5"] };
    const created = await call("/api/games", { method: "POST", cookie, json: newGameBody(sicilian) });
    expect(created.status).toBe(201);
    const { id } = await created.json();
    expect(await (await call("/api/games", { cookie })).json()).toMatchObject([{ id, opening: null }]);

    const saved = await call(`/api/games/${id}`, {
      method: "PUT",
      cookie,
      json: { ...newGameBody(sicilian), expectedVersion: 1 },
    });
    expect(saved.status).toBe(200);
    expect(await (await call("/api/games", { cookie })).json()).toMatchObject([
      { id, opening: "Sicilian Defense" },
    ]);
  });

  it("lists only an opening family's games, in any of its variations", async () => {
    const { call, signUp } = await setup();
    const cookie = await signUp("fam@example.com");
    const post = async (moves: string[]): Promise<string> =>
      (
        await (
          await call("/api/games", {
            method: "POST",
            cookie,
            json: {
              ...newGameBody({ ...newSession({ userColour: "b" }), moves, resigned: true }),
              finished: true,
            },
          })
        ).json()
      ).id;
    const sicilian = await post(["e2e4", "c7c5"]);
    const najdorf = await post([
      "e2e4",
      "c7c5",
      "g1f3",
      "d7d6",
      "d2d4",
      "c5d4",
      "f3d4",
      "g8f6",
      "b1c3",
      "a7a6",
    ]);
    await post(["e2e4", "e7e6"]);

    const listed = async (family: string) =>
      (
        (await (await call(`/api/games?${new URLSearchParams({ family })}`, { cookie })).json()) as {
          id: string;
        }[]
      )
        .map((g) => g.id)
        .sort();
    expect(await listed("Sicilian Defense")).toEqual([sicilian, najdorf].sort());
    // A family is matched whole: neither part of its name nor a variation's name is one.
    expect(await listed("Sicilian")).toEqual([]);
    expect(await listed("Sicilian Defense: Najdorf Variation")).toEqual([]);
    expect(await listed("Sicilian%")).toEqual([]);
    expect(await listed("Queen's Gambit Declined")).toEqual([]);
  });

  it("says which opening families the player's finished games played, most played first", async () => {
    const { call, signUp } = await setup();
    const cookie = await signUp("opn@example.com");
    const other = await signUp("oth@example.com");
    const post = (moves: string[], finished: boolean, as = cookie) =>
      call("/api/games", {
        method: "POST",
        cookie: as,
        json: { ...newGameBody({ ...newSession({ userColour: "w" }), moves, resigned: finished }), finished },
      });
    await post(["e2e4", "c7c5"], true);
    await post(["e2e4", "c7c5", "g1f3", "d7d6", "d2d4", "c5d4", "f3d4", "g8f6", "b1c3", "a7a6"], true);
    await post(["e2e4", "e7e6"], true);
    await post(["e2e4", "e7e5", "g1f3", "b8c6", "f1c4"], true);
    // Not counted: a game still being played, one with no opening, and another player's.
    await post(["d2d4", "d7d5"], false);
    await post([], true);
    await post(["d2d4", "d7d5"], true, other);

    const res = await call("/api/games/openings", { cookie });
    expect(await res.json()).toEqual({
      openings: [
        { family: "Sicilian Defense", games: 2 },
        { family: "French Defense", games: 1 },
        { family: "Italian Game", games: 1 },
      ],
    });
    expect((await call("/api/games/openings")).status).toBe(401);
  });

  it("counts each line a version 9 save left behind as a rewind, in the list", async () => {
    const { call, signUp } = await setup();
    const cookie = await signUp("ivy@example.com");
    const v9: Partial<SessionState> = {
      ...newSession({ userColour: "w" }),
      version: 9,
      moves: ["d2d4"],
      line: 1,
      branches: [{ id: 0, moves: ["e2e4"], scores: [], mateLines: [], modes: [], bestLines: [] }],
    };
    delete v9.rewinds;
    await call("/api/games", {
      method: "POST",
      cookie,
      json: { ...newGameBody(v9 as SessionState), finished: true },
    });
    const list = await (await call("/api/games?status=finished", { cookie })).json();
    expect(list[0]).toMatchObject({ opponentRating: 1100, rewinds: 1 });
  });

  it("rejects a rewind count that isn't a count", async () => {
    const { call, signUp } = await setup();
    const cookie = await signUp("rex@example.com");
    const post = (state: object) =>
      call("/api/games", { method: "POST", cookie, json: newGameBody(state as SessionState) });
    for (const rewinds of [-1, 1.5, "2", 401]) {
      expect((await post({ ...newSession({ userColour: "w" }), rewinds })).status).toBe(400);
    }
  });

  it("takes a played game's opponent rating only as the new-game slider offers it, and needs one", async () => {
    const { call, signUp } = await setup();
    const cookie = await signUp("ray@example.com");
    const post = (opponentRating: unknown) =>
      call("/api/games", { method: "POST", cookie, json: { ...newGameBody(), opponentRating } });
    let id = "";
    for (const rating of [OPPONENT_RATING.min, 1300, OPPONENT_RATING.max]) {
      const res = await post(rating);
      expect(res.status).toBe(201);
      const game = await res.json();
      expect(game).toMatchObject({ source: "played", externalId: null, opponentRating: rating });
      id = game.id;
    }
    const outside = [
      0,
      4000,
      OPPONENT_RATING.min - OPPONENT_RATING.step,
      OPPONENT_RATING.max + OPPONENT_RATING.step,
    ];
    const bad = [...outside, 1350, 1500.5, null];
    for (const rating of bad) expect((await post(rating)).status).toBe(400);
    const put = (opponentRating: unknown) =>
      call(`/api/games/${id}`, {
        method: "PUT",
        cookie,
        json: { ...newGameBody(), opponentRating, expectedVersion: 1 },
      });
    for (const rating of bad) expect((await put(rating)).status).toBe(400);
    expect((await put(1300)).status).toBe(200);
  });

  it("keeps each user's games private", async () => {
    const { call, signUp } = await setup();
    const alice = await signUp("alice@example.com");
    const eve = await signUp("eve@example.com");
    const created = await (
      await call("/api/games", { method: "POST", cookie: alice, json: newGameBody() })
    ).json();
    expect((await call(`/api/games/${created.id}`, { cookie: eve })).status).toBe(404);
    expect(
      (
        await call(`/api/games/${created.id}`, {
          method: "PUT",
          cookie: eve,
          json: { ...newGameBody(), expectedVersion: 1 },
        })
      ).status,
    ).toBe(404);
  });
});

describe("deleting a game", () => {
  const finished = { ...newGameBody({ ...recorded, resigned: true }), finished: true };

  it("deletes the player's own game with its explanations, practice items and feedback, but not its coached month", async () => {
    const { server, call, signUp } = await setup();
    const cookie = await signUp("dora@example.com");
    const game = await (await call("/api/games", { method: "POST", cookie, json: finished })).json();
    const lessonId = recorded.lessons[0]!.id;
    await call(`/api/games/${game.id}/lessons/${lessonId}/explanation`, {
      method: "POST",
      cookie,
      json: EN_GB,
    });
    await call(`/api/games/${game.id}/lessons/${lessonId}/feedback`, {
      method: "PUT",
      cookie,
      json: { rating: 1 },
    });
    await call("/api/me/practice/next", { cookie });
    const { games, explanations, practiceItems, lessonFeedback, coachedGames } =
      await import("../src/db/schema.ts");
    for (const table of [explanations, practiceItems, lessonFeedback])
      expect((await server.db.select().from(table)).length).toBeGreaterThan(0);

    const res = await call(`/api/games/${game.id}`, { method: "DELETE", cookie });
    expect(res.status).toBe(200);
    expect((await call(`/api/games/${game.id}`, { cookie })).status).toBe(404);
    for (const table of [games, explanations, practiceItems, lessonFeedback])
      expect(await server.db.select().from(table)).toEqual([]);
    // The allowance a game used this month stays used.
    expect(await server.db.select().from(coachedGames)).toMatchObject([{ gameId: game.id }]);
    expect((await (await call("/api/me", { cookie })).json()).coachedGames).toMatchObject({ used: 1 });
  });

  it("deletes a game still being played, and an imported game", async () => {
    const { call, signUp } = await setup({ llm: null });
    const cookie = await signUp("ian@example.com");
    for (const json of [newGameBody(), importBody()]) {
      const game = await (await call("/api/games", { method: "POST", cookie, json })).json();
      expect((await call(`/api/games/${game.id}`, { method: "DELETE", cookie })).status).toBe(200);
      expect((await call(`/api/games/${game.id}`, { cookie })).status).toBe(404);
    }
  });

  it("finds no game that is another player's, that isn't there, or whose id isn't one, and deletes nothing", async () => {
    const { call, signUp } = await setup({ llm: null });
    const alice = await signUp("alma@example.com");
    const eve = await signUp("evan@example.com");
    const game = await (await call("/api/games", { method: "POST", cookie: alice, json: finished })).json();
    for (const id of [game.id, "00000000-0000-4000-8000-000000000000", "not-a-uuid"])
      expect((await call(`/api/games/${id}`, { method: "DELETE", cookie: eve })).status).toBe(404);
    expect((await call(`/api/games/${game.id}`, { cookie: alice })).status).toBe(200);
    expect((await call(`/api/games/${game.id}`, { method: "DELETE" })).status).toBe(401);
  });
});

describe("test games", () => {
  const finishedTest = () => ({
    ...newGameBody({ ...recorded, resigned: true, mode: "test" }),
    finished: true,
  });
  const finishedStandard = () => ({ ...newGameBody({ ...recorded, resigned: true }), finished: true });

  it("lists a game with how it was played, a test game or a standard one, and narrows a list to either", async () => {
    const { call, signUp } = await setup();
    const cookie = await signUp("tes@example.com");
    const post = async (json: object): Promise<string> =>
      (await (await call("/api/games", { method: "POST", cookie, json })).json()).id;
    const test = await post(finishedTest());
    const standard = await post(finishedStandard());
    // A save from before test games says nothing of how it is played: a standard game.
    const active = await post(newGameBody());

    const list = (await (await call("/api/games", { cookie })).json()) as { id: string; mode: string }[];
    expect(Object.fromEntries(list.map((g) => [g.id, g.mode]))).toEqual({
      [test]: "test",
      [standard]: "standard",
      [active]: "standard",
    });
    const listed = async (query: string) =>
      ((await (await call(`/api/games?${query}`, { cookie })).json()) as { id: string }[])
        .map((g) => g.id)
        .sort();
    expect(await listed("mode=test")).toEqual([test]);
    expect(await listed("mode=standard")).toEqual([standard, active].sort());
    expect(await listed("mode=test&status=active")).toEqual([]);
    expect((await call("/api/games?mode=casual", { cookie })).status).toBe(400);
  });

  it("counts towards neither progress nor practice, whatever the player's other games", async () => {
    const { call, signUp } = await setup();
    const cookie = await signUp("tep@example.com");
    await call("/api/games", { method: "POST", cookie, json: finishedTest() });
    expect((await (await call("/api/me", { cookie })).json()).hasLessons).toBe(false);
    expect(await (await call("/api/me/progress", { cookie })).json()).toMatchObject({ games: 0, lessons: 0 });
    expect(await (await call("/api/me/practice/next", { cookie })).json()).toMatchObject({
      items: [],
      positions: 0,
    });

    // A standard game with the same lessons counts as ever, beside it, and alone.
    const standard = await (
      await call("/api/games", { method: "POST", cookie, json: finishedStandard() })
    ).json();
    expect((await (await call("/api/me", { cookie })).json()).hasLessons).toBe(true);
    const progress = await (await call("/api/me/progress", { cookie })).json();
    expect(progress.games).toBe(1);
    const [principle] = progress.principles;
    if (!principle) throw new Error("expected a principle");
    const detail = await (
      await call(`/api/me/progress/${principle.source}/${principle.id}`, { cookie })
    ).json();
    expect(detail.games).toBe(1);
    expect(detail.occurrences.map((o: { game: { id: string } }) => o.game.id)).toEqual([standard.id]);
    const session = await (await call("/api/me/practice/next", { cookie })).json();
    expect(session.items.every((i: { gameId: string }) => i.gameId === standard.id)).toBe(true);
    expect(session.positions).toBeGreaterThan(0);
  });

  it("stays as it started: a save can't make a test game standard, nor a standard game a test", async () => {
    const { call, signUp } = await setup();
    const cookie = await signUp("tem@example.com");
    const save = async (from: object, to: SessionState) => {
      const game = await (await call("/api/games", { method: "POST", cookie, json: from })).json();
      const res = await call(`/api/games/${game.id}`, {
        method: "PUT",
        cookie,
        json: { ...newGameBody(to), expectedVersion: game.stateVersion },
      });
      const after = await (await call(`/api/games/${game.id}`, { cookie })).json();
      return { status: res.status, mode: after.state.mode, version: after.stateVersion };
    };
    const testGame = newSession({ userColour: "w", mode: "test" });
    expect(await save(newGameBody(testGame), newSession({ userColour: "w" }))).toEqual({
      status: 400,
      mode: "test",
      version: 1,
    });
    expect(await save(newGameBody(), testGame)).toEqual({ status: 400, mode: undefined, version: 1 });
    expect((await save(newGameBody(testGame), { ...testGame, moves: ["e2e4"] })).status).toBe(200);
  });

  it("is only ever a game played here: an import can't be one", async () => {
    const { call, signUp } = await setup();
    const cookie = await signUp("tei@example.com");
    const res = await call("/api/games", {
      method: "POST",
      cookie,
      json: importBody({ state: { ...imported, mode: "test" } }),
    });
    expect(res.status).toBe(400);
  });
});

describe("imported games", () => {
  async function importing(email: string) {
    const { call, signUp } = await setup({ llm: null });
    const cookie = await signUp(email);
    const post = (as: string, json: object) => call("/api/games", { method: "POST", cookie: as, json });
    return { call, cookie, post, signUp };
  }

  it("imports a finished game at an opponent rating from 0 to 4000, or none", async () => {
    const { call, cookie, post } = await importing("ima@example.com");
    for (const [i, opponentRating] of [0, 4000, null].entries()) {
      const res = await post(cookie, importBody({ opponentRating, externalId: `pgn:${i}` }));
      expect(res.status).toBe(201);
      const game = await res.json();
      expect(game).toMatchObject({
        source: "pgn",
        externalId: `pgn:${i}`,
        opponentRating,
        reveal: null,
        finished: true,
      });
      expect((await (await call(`/api/games/${game.id}`, { cookie })).json()).state).toEqual(imported);
    }
    for (const opponentRating of [-1, 4001, 1500.5]) {
      expect((await post(cookie, importBody({ opponentRating, externalId: "pgn:bad" }))).status).toBe(400);
    }
  });

  it("keeps how an imported game ended, which its list shows, if the board didn't decide it", async () => {
    const { call, cookie, post } = await importing("res@example.com");
    const early = { ...newSession({ userColour: "w" }), moves: ["e2e4", "e7e5"] };
    for (const [i, result] of (["won", "drawn", "lost"] as const).entries())
      expect(
        (await post(cookie, importBody({ state: { ...early, result }, externalId: `pgn:r${i}` }))).status,
      ).toBe(201);
    const list = await (await call("/api/games?status=finished", { cookie })).json();
    expect(list.map((g: { outcome: string }) => g.outcome).sort()).toEqual(["drawn", "lost", "won"]);

    // Only an import records one, and only for a game the board didn't end; and only a result.
    const mated = { ...newSession({ userColour: "w" }), moves: ["f2f3", "e7e5", "g2g4", "d8h4"] };
    const bad = [
      importBody({ state: { ...mated, result: "won" }, externalId: "pgn:mated" }),
      importBody({ state: { ...early, result: "resigned" } as never, externalId: "pgn:odd" }),
      { ...newGameBody({ ...early, result: "won" }), finished: true },
    ];
    for (const body of bad) expect((await post(cookie, body)).status).toBe(400);
  });

  it("checks an imported game's moves", async () => {
    const { cookie, post } = await importing("ivo@example.com");
    const res = await post(cookie, { ...importBody(), state: { ...imported, moves: ["e2e5"] } });
    expect(await res.json()).toEqual({ error: "illegal_move" });
  });

  it("keeps an imported game finished with no reveal, whatever the request says", async () => {
    const { call, cookie, post } = await importing("fin@example.com");
    const reveal = { lessonId: 0 };
    const game = await (await post(cookie, { ...importBody(), finished: false, reveal })).json();
    const stored = await (await call(`/api/games/${game.id}`, { cookie })).json();
    expect(stored).toMatchObject({ finished: true, reveal: null });
  });

  it("refuses the same game twice, saying which game it already is", async () => {
    const { call, cookie, post, signUp } = await importing("dup@example.com");
    const first = await (await post(cookie, importBody())).json();
    const again = await post(cookie, importBody({ opponentRating: 1200 }));
    expect(again.status).toBe(409);
    expect(await again.json()).toEqual({ error: "already_imported", gameId: first.id });
    expect(await (await call("/api/games", { cookie })).json()).toHaveLength(1);

    // Another player may import the same game, and a game with nothing to know it by is never a repeat.
    expect((await post(await signUp("dup2@example.com"), importBody())).status).toBe(201);
    for (let i = 0; i < 2; i++)
      expect((await post(cookie, importBody({ externalId: null }))).status).toBe(201);
  });

  it("is one game whichever way it came: pasted, then fetched from a site, it is refused as the first", async () => {
    const { call, cookie, post } = await importing("src@example.com");
    const pasted = await (await post(cookie, importBody({ externalId: "same-game" }))).json();
    for (const source of ["lichess", "chesscom"] as const) {
      const again = await post(cookie, { ...importBody({ externalId: "same-game" }), source });
      expect(again.status).toBe(409);
      expect(await again.json()).toEqual({ error: "already_imported", gameId: pasted.id });
    }
    const fetched = await (
      await post(cookie, { ...importBody({ externalId: "from-lichess" }), source: "lichess" })
    ).json();
    expect(fetched).toMatchObject({ source: "lichess", finished: true, reveal: null });
    const pastedAfter = await post(cookie, importBody({ externalId: "from-lichess" }));
    expect(await pastedAfter.json()).toEqual({ error: "already_imported", gameId: fetched.id });
    const check = await call("/api/games/imported/check", {
      method: "POST",
      cookie,
      json: { externalIds: ["same-game", "from-lichess", "new"] },
    });
    expect((await check.json()).existing).toEqual(
      expect.arrayContaining([
        { externalId: "same-game", gameId: pasted.id },
        { externalId: "from-lichess", gameId: fetched.id },
      ]),
    );
    const list = await (await call("/api/games?status=finished", { cookie })).json();
    expect(list.map((g: { source: string }) => g.source).sort()).toEqual(["lichess", "pgn"]);
  });

  it("treats a game fetched from a site as any import: its rating and result its own, never saved over", async () => {
    const { cookie, post, call } = await importing("site@example.com");
    const early = { ...newSession({ userColour: "w" }), moves: ["e2e4", "e7e5"] };
    const game = await (
      await post(cookie, {
        ...importBody({ externalId: "cc:1", opponentRating: 3100, state: { ...early, result: "won" } }),
        source: "chesscom",
      })
    ).json();
    expect(game).toMatchObject({ source: "chesscom", opponentRating: 3100, state: { result: "won" } });
    const save = await call(`/api/games/${game.id}`, {
      method: "PUT",
      cookie,
      json: { ...newGameBody(early), finished: true, expectedVersion: game.stateVersion },
    });
    expect(save.status).toBe(400);
    expect((await post(cookie, { ...importBody({ externalId: "cc:2" }), source: "other" })).status).toBe(400);
  });

  it("says which games the player imported before, and as which game, before they are analysed", async () => {
    const { call, cookie, post, signUp } = await importing("chk@example.com");
    const check = (as: string | undefined, json: unknown) =>
      call("/api/games/imported/check", { method: "POST", ...(as ? { cookie: as } : {}), json });
    const first = await (await post(cookie, importBody({ externalId: "pgn:a" }))).json();
    await post(cookie, newGameBody());
    const res = await check(cookie, { externalIds: ["pgn:a", "pgn:b"] });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ existing: [{ externalId: "pgn:a", gameId: first.id }] });

    // Another player's imports are theirs alone.
    const other = await signUp("chk2@example.com");
    expect(await (await check(other, { externalIds: ["pgn:a"] })).json()).toEqual({ existing: [] });
    expect((await check(undefined, { externalIds: ["pgn:a"] })).status).toBe(401);

    const tooMany = Array.from({ length: 51 }, (_, i) => `pgn:${i}`);
    for (const externalIds of [[], tooMany, [""], ["x".repeat(201)], "pgn:a"])
      expect((await check(cookie, { externalIds })).status).toBe(400);
    expect((await check(cookie, { externalIds: tooMany.slice(0, 50) })).status).toBe(200);
    // As big a body as a game's, and no bigger.
    const huge = await check(cookie, { externalIds: ["x".repeat(600 * 1024)] });
    expect(huge.status).toBe(413);
  });

  it("keeps an imported game's PGN as it was sent, sending it back in no game or list", async () => {
    const { server, call, signUp } = await setup({ llm: null });
    const cookie = await signUp("pgn@example.com");
    const post = (json: object) => call("/api/games", { method: "POST", cookie, json });
    const pgn = '[Site "https://lichess.org/abcd1234"]\n\n1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0';
    const withPgn = await (
      await post({ ...importBody({ externalId: "pgn:kept", pgn }), source: "lichess" })
    ).json();
    // An import from before PGNs were kept, and a game played here, have none.
    const without = await (await post(importBody({ externalId: "pgn:none" }))).json();
    const played = await (await post({ ...newGameBody(recorded), finished: true, pgn })).json();
    const { games } = await import("../src/db/schema.ts");
    const stored = new Map((await server.db.select().from(games)).map((row) => [row.id, row.pgn]));
    expect([withPgn.id, without.id, played.id].map((id) => stored.get(id))).toEqual([pgn, null, null]);

    expect(withPgn).not.toHaveProperty("pgn");
    expect(await (await call(`/api/games/${withPgn.id}`, { cookie })).json()).not.toHaveProperty("pgn");
    const list = await (await call("/api/games?status=finished", { cookie })).json();
    expect(list).toHaveLength(3);
    for (const game of list) expect(game).not.toHaveProperty("pgn");

    for (const bad of ["", "x".repeat(IMPORTED_PGN_MAX + 1), 42])
      expect((await post(importBody({ externalId: "pgn:bad", pgn: bad }))).status).toBe(400);
    expect(
      (await post(importBody({ externalId: "pgn:max", pgn: "x".repeat(IMPORTED_PGN_MAX) }))).status,
    ).toBe(201);
  });

  it("lists an imported game with its source, among the finished games", async () => {
    const { call, cookie, post } = await importing("lis@example.com");
    const played = await (await post(cookie, { ...newGameBody(recorded), finished: true })).json();
    const game = await (await post(cookie, importBody({ opponentRating: null }))).json();
    const list = await (await call("/api/games?status=finished", { cookie })).json();
    expect(list).toMatchObject([
      {
        id: game.id,
        source: "pgn",
        userColour: "b",
        moves: imported.moves.length,
        finished: true,
        outcome: "lost",
        opponentRating: null,
        lessons: imported.lessons.length,
      },
      { id: played.id, source: "played", opponentRating: 1100 },
    ]);
    expect(list[0]).not.toHaveProperty("externalId");
    expect(await (await call("/api/games?status=active", { cookie })).json()).toEqual([]);
  });

  it("keeps when it was played, and whether its time is known; a game played here has neither", async () => {
    const { call, cookie, post } = await importing("pla@example.com");
    const timed = await (
      await post(
        cookie,
        importBody({ externalId: "pgn:1", playedAt: "2024-03-09T14:02:33.000Z", playedTimeKnown: true }),
      )
    ).json();
    expect(timed).toMatchObject({ playedAt: "2024-03-09T14:02:33.000Z", playedTimeKnown: true });
    const day = await (
      await post(
        cookie,
        importBody({ externalId: "pgn:2", playedAt: "2024-03-08T00:00:00Z", playedTimeKnown: false }),
      )
    ).json();
    expect(await (await call(`/api/games/${day.id}`, { cookie })).json()).toMatchObject({
      playedAt: "2024-03-08T00:00:00.000Z",
      playedTimeKnown: false,
    });
    // A time can't be known of a date there isn't.
    const none = await (
      await post(cookie, importBody({ externalId: "pgn:3", playedTimeKnown: true }))
    ).json();
    expect(none).toMatchObject({ playedAt: null, playedTimeKnown: false });
    const played = await (await post(cookie, newGameBody())).json();
    expect(played).toMatchObject({ playedAt: null, playedTimeKnown: false });
    expect(played.updatedAt).toEqual(expect.any(String));
  });

  it("takes an import that doesn't say when it was played, as a tab open since before it could, with no date", async () => {
    const { cookie, post } = await importing("old@example.com");
    // JSON leaves out a field that is undefined, so the body has neither.
    const res = await post(cookie, importBody({ playedAt: undefined, playedTimeKnown: undefined }));
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ playedAt: null, playedTimeKnown: false });
  });

  it("refuses a played date that isn't an instant in UTC or is before the year 1000", async () => {
    const at = Date.UTC(2026, 11, 5, 12);
    const { call, signUp } = await setup({ llm: null, now: () => new Date(at) });
    const cookie = await signUp("fut@example.com");
    const post = (playedAt: unknown, playedTimeKnown: unknown = true) =>
      call("/api/games", {
        method: "POST",
        cookie,
        json: importBody({ externalId: `pgn:${String(playedAt)}`, playedAt, playedTimeKnown }),
      });
    for (const playedAt of [
      "2024-03-09",
      "2024-03-09T14:02:33+01:00",
      "9 March 2024",
      "0999-12-31T23:59:59.999Z",
      20240309,
    ]) {
      expect((await post(playedAt)).status, String(playedAt)).toBe(400);
    }
    expect((await post("2024-03-09T14:02:33.000Z", "yes")).status).toBe(400);
    for (const playedAt of ["1000-01-01T00:00:00.000Z", new Date(at + 24 * 60 * 60 * 1000).toISOString()]) {
      const res = await post(playedAt);
      expect(res.status, playedAt).toBe(201);
      expect(await res.json()).toMatchObject({ playedAt, playedTimeKnown: true });
    }
  });

  it("imports a game dated more than a day ahead of the server's clock with no date, as the clocks differ", async () => {
    const at = Date.UTC(2026, 11, 5, 12);
    const { call, signUp } = await setup({ llm: null, now: () => new Date(at) });
    const cookie = await signUp("fut@example.com");
    const res = await call("/api/games", {
      method: "POST",
      cookie,
      json: importBody({
        playedAt: new Date(at + 24 * 60 * 60 * 1000 + 1).toISOString(),
        playedTimeKnown: true,
      }),
    });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ playedAt: null, playedTimeKnown: false });
  });

  it("lists games by when they were played, an imported game's played date before when it was imported", async () => {
    const { call, cookie, post } = await importing("ord@example.com");
    const soon = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const old = await (
      await post(cookie, importBody({ externalId: "pgn:old", playedAt: "2024-03-09T00:00:00.000Z" }))
    ).json();
    const played = await (await post(cookie, { ...newGameBody(recorded), finished: true })).json();
    const unknown = await (await post(cookie, importBody({ externalId: "pgn:unknown" }))).json();
    const later = await (await post(cookie, importBody({ externalId: "pgn:later", playedAt: soon }))).json();
    const older = await (
      await post(cookie, importBody({ externalId: "pgn:older", playedAt: "2023-01-01T00:00:00.000Z" }))
    ).json();
    const list = await (await call("/api/games?status=finished", { cookie })).json();
    expect(list.map((g: { id: string }) => g.id)).toEqual([
      later.id,
      unknown.id,
      played.id,
      old.id,
      older.id,
    ]);
    expect(list[3]).toMatchObject({ playedAt: "2024-03-09T00:00:00.000Z", playedTimeKnown: false });
    expect(list[2]).toMatchObject({ playedAt: null, playedTimeKnown: false });
  });

  it("counts the games most recently played in progress and practice, so importing old games keeps the new ones", async () => {
    const { call, cookie, post } = await importing("win@example.com");
    await post(cookie, { ...newGameBody({ ...recorded, resigned: true }), finished: true });
    // Imported after it, but played long before.
    const quiet = { ...imported, lessons: [] };
    for (let i = 0; i < PROGRESS_GAMES; i++) {
      const playedAt = new Date(Date.UTC(2020, 0, 1 + i)).toISOString();
      const res = await post(cookie, importBody({ state: quiet, externalId: `pgn:${i}`, playedAt }));
      expect(res.status).toBe(201);
    }
    expect((await (await call("/api/me", { cookie })).json()).hasLessons).toBe(true);
    const progress = await (await call("/api/me/progress", { cookie })).json();
    expect(progress).toMatchObject({
      games: PROGRESS_GAMES,
      lessons: recorded.lessons.filter((l) => l.status !== "rewound").length,
    });
  });

  it("counts as many games as the page's zoom asks for, and practice stays on its own", async () => {
    const { call, cookie, post } = await importing("zoe@example.com");
    // The one game with lessons is older than the 50 that practice draws on.
    await post(cookie, importBody({ externalId: "pgn:old", playedAt: "2019-01-01T00:00:00.000Z" }));
    const quiet = { ...imported, lessons: [] };
    for (let i = 0; i < PROGRESS_GAMES + 5; i++) {
      const playedAt = new Date(Date.UTC(2020, 0, 1 + i)).toISOString();
      const res = await post(cookie, importBody({ state: quiet, externalId: `pgn:${i}`, playedAt }));
      expect(res.status).toBe(201);
    }
    const get = async (path: string) => (await call(path, { cookie })).json();
    const counts = async (query: string) => {
      const { games, lessons } = await get(`/api/me/progress${query}`);
      return { games, any: lessons > 0 };
    };
    expect(await counts("")).toEqual({ games: PROGRESS_GAMES, any: false });
    expect(await counts("?games=10")).toEqual({ games: 10, any: false });
    // Fewer than asked for: there are no more.
    expect(await counts("?games=200")).toEqual({ games: PROGRESS_GAMES + 6, any: true });

    const [principle] = (await get("/api/me/progress?games=200")).principles;
    const page = `/api/me/progress/${principle.source}/${encodeURIComponent(principle.id)}`;
    const usual = await get(page);
    expect(usual).toMatchObject({ games: PROGRESS_GAMES, progress: null, occurrences: [] });
    const zoomed = await get(`${page}?games=200`);
    expect(zoomed).toMatchObject({ games: PROGRESS_GAMES + 6, progress: principle });
    expect(zoomed.perGame).toHaveLength(PROGRESS_GAMES + 6);

    expect((await get("/api/me")).hasLessons).toBe(false);
    expect(await get("/api/me/practice/next?games=200")).toEqual({ items: [], positions: 0, nextDue: null });
  });

  it("refuses to count a number of games that isn't one of the zoom's", async () => {
    const { call, cookie } = await importing("zed@example.com");
    for (const path of ["/api/me/progress", "/api/me/progress/diagnosis/fork"])
      for (const games of ["0", "30", "500", "10.5", "-10", "ten", ""]) {
        const res = await call(`${path}?games=${games}`, { cookie });
        expect([games, res.status, await res.json()]).toEqual([games, 400, { error: "invalid_request" }]);
      }
  });

  it("can't be saved over: it stays as it was played", async () => {
    const { call, cookie, post } = await importing("sav@example.com");
    const game = await (await post(cookie, importBody({ opponentRating: null }))).json();
    const res = await call(`/api/games/${game.id}`, {
      method: "PUT",
      cookie,
      json: { ...newGameBody(imported), expectedVersion: game.stateVersion },
    });
    expect(res.status).toBe(400);
    expect(await (await call(`/api/games/${game.id}`, { cookie })).json()).toMatchObject({
      stateVersion: 1,
      opponentRating: null,
      finished: true,
    });
  });

  it("counts towards progress and practice like a played game", async () => {
    const { call, cookie, post } = await importing("pra@example.com");
    const practisable = imported.lessons.filter(isPractisable);
    expect(practisable.length).toBeGreaterThan(0);
    const game = await (await post(cookie, importBody({ opponentRating: null }))).json();

    expect((await (await call("/api/me", { cookie })).json()).hasLessons).toBe(true);
    const progress = await (await call("/api/me/progress", { cookie })).json();
    expect(progress).toMatchObject({ games: 1, lessons: imported.lessons.length });
    const session = await (await call("/api/me/practice/next", { cookie })).json();
    expect(session.positions).toBe(practisable.length);
    expect(session.items).toHaveLength(practisable.length);
    for (const item of session.items) {
      const lesson = practisable.find((l) => l.id === item.lesson.id);
      expect(item.gameId).toBe(game.id);
      expect(item.history).toEqual(lesson && practiceHistory(imported, lesson));
    }
  });
});

/**
 * A stand-in for Lichess or Chess.com on a local port, closed after the test: `answer` answers
 * each request, and every request is recorded.
 */
async function fakeSite(answer: (path: string, res: ServerResponse) => void) {
  const asked: { path: string; headers: IncomingMessage["headers"] }[] = [];
  const site = createHttpServer((req, res) => {
    asked.push({ path: req.url ?? "", headers: req.headers });
    answer(req.url ?? "", res);
  });
  await new Promise<void>((resolve) => site.listen(0, "127.0.0.1", resolve));
  const address = site.address();
  if (address === null || typeof address === "string") throw new Error("the fake site has no port");
  onTestFinished(() => {
    site.closeAllConnections();
    site.close();
  });
  return { url: `http://127.0.0.1:${address.port}`, asked };
}

const SECRET_DETAIL = "upstream-internal-detail-0451";

/** A game as Lichess exports one, with the blank lines it ends each game with. */
const lichessPgn = (n: number, white = "alice", black = "bob") =>
  `[Event "Rated rapid game"]\n[Site "https://lichess.org/game${n}"]\n[Date "2026.11.0${n % 10}"]\n` +
  `[White "${white}"]\n[Black "${black}"]\n[Result "1-0"]\n[UTCDate "2026.11.0${n % 10}"]\n` +
  `[UTCTime "12:00:0${n % 10}"]\n\n1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0\n\n\n`;

/** A Chess.com archive's game; `n` tells them apart, `end_time` orders them. */
const chesscomGame = (n: number, fields: Record<string, unknown> = {}) => ({
  url: `https://www.chess.com/game/live/${n}`,
  pgn: `[Event "Live Chess"]\n[Site "Chess.com"]\n[White "Alice"]\n[Black "carol"]\n[Result "0-1"]\n[Link "https://www.chess.com/game/live/${n}"]\n\n1. d4 d5 ${n}... 0-1`,
  time_class: "rapid",
  rated: true,
  rules: "chess",
  end_time: 1_700_000_000 + n,
  ...fields,
});

describe("fetching a player's games from a site", () => {
  async function fetching(site: { url: string }, fetchLimits?: { requestMs: number; totalMs: number }) {
    const { call, signUp } = await setup({
      llm: null,
      vars: { LICHESS_API_URL: site.url, CHESSCOM_API_URL: site.url },
      ...(fetchLimits ? { fetchLimits } : {}),
    });
    const cookie = await signUp(`f${Math.random().toString(36).slice(2, 10)}@example.com`);
    const fetchGames = (json: unknown, as: string | undefined = cookie) =>
      call("/api/import/fetch", { method: "POST", ...(as ? { cookie: as } : {}), json });
    return { fetchGames, call, cookie };
  }

  const json = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };

  it("fetches a player's latest rated rapid and classical games from Lichess, one PGN per game", async () => {
    const site = await fakeSite((_, res) => {
      res.writeHead(200, { "content-type": "application/x-chess-pgn" });
      res.end(lichessPgn(1) + lichessPgn(2, "bob", "alice"));
    });
    const { fetchGames } = await fetching(site);
    const res = await fetchGames({ service: "lichess", username: " alice_K-9 ", count: 10 });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      games: [lichessPgn(1).trim(), lichessPgn(2, "bob", "alice").trim()],
      more: false,
    });
    expect(site.asked).toHaveLength(1);
    const [asked] = site.asked;
    const url = new URL(asked!.path, site.url);
    expect(url.pathname).toBe("/api/games/user/alice_K-9");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      max: "10",
      rated: "true",
      perfType: "rapid,classical",
      moves: "true",
      tags: "true",
      clocks: "false",
      evals: "false",
      opening: "false",
      literate: "false",
    });
    expect(asked!.headers.accept).toBe("application/x-chess-pgn");
    expect(asked!.headers["user-agent"]).toMatch(/Chess ?Teacher/i);
    expect(asked!.headers.cookie).toBeUndefined();
  });

  it("says there may be more when Lichess gave as many games as were asked for", async () => {
    const site = await fakeSite((_, res) => {
      res.writeHead(200);
      res.end(Array.from({ length: 10 }, (_, i) => lichessPgn(i)).join(""));
    });
    const { fetchGames } = await fetching(site);
    const body = await (await fetchGames({ service: "lichess", username: "alice", count: 10 })).json();
    expect(body.games).toHaveLength(10);
    expect(body.more).toBe(true);
  });

  it("answers no games, not an error, for a player with none", async () => {
    const site = await fakeSite((_, res) => res.end(""));
    const { fetchGames } = await fetching(site);
    const res = await fetchGames({ service: "lichess", username: "alice", count: 25 });
    expect(await res.json()).toEqual({ games: [], more: false });
  });

  it("says a player the site doesn't know isn't found, and passes on how long a busy site asks to wait", async () => {
    let answer: (res: ServerResponse) => void = () => {};
    const site = await fakeSite((_, res) => answer(res));
    const { fetchGames } = await fetching(site);
    const ask = () => fetchGames({ service: "lichess", username: "alice", count: 10 });

    answer = (res) => json(res, 404, { error: SECRET_DETAIL });
    let res = await ask();
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "user_not_found" });

    // Lichess asks for a full minute's wait after a 429.
    answer = (res) => json(res, 429, { error: SECRET_DETAIL });
    res = await ask();
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: "upstream_rate_limited", retryAfterSeconds: 60 });

    answer = (res) => {
      res.writeHead(429, { "retry-after": "120" });
      res.end(SECRET_DETAIL);
    };
    expect(await (await ask()).json()).toEqual({ error: "upstream_rate_limited", retryAfterSeconds: 120 });
  });

  it("passes on a busy site's wait as between a second and an hour, however it's given", async () => {
    let wait = "";
    const site = await fakeSite((_, res) => {
      res.writeHead(429, { "retry-after": wait });
      res.end();
    });
    const { fetchGames } = await fetching(site);
    const waited = async (header: string) => {
      wait = header;
      const res = await fetchGames({ service: "chesscom", username: "alice", count: 10 });
      expect(res.headers.get("retry-after")).not.toBeNull();
      return (await res.json()).retryAfterSeconds;
    };
    expect(await waited("999999")).toBe(3600);
    expect(await waited("0")).toBe(1);
    expect(await waited(new Date(Date.now() - 60_000).toUTCString())).toBe(1);
    expect(await waited(new Date(Date.now() + 86_400_000).toUTCString())).toBe(3600);
  });

  it("refuses a site's redirect, and never asks where it points", async () => {
    const elsewhere = await fakeSite((_, res) => res.end(lichessPgn(1)));
    const site = await fakeSite((_, res) => {
      res.writeHead(302, { location: `${elsewhere.url}/api/games/user/alice` });
      res.end();
    });
    const { fetchGames } = await fetching(site);
    const res = await fetchGames({ service: "lichess", username: "alice", count: 10 });
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "upstream_unavailable" });
    expect(site.asked).toHaveLength(1);
    expect(elsewhere.asked).toHaveLength(0);
  });

  it("answers a failing site with a gateway error that never repeats what the site said", async () => {
    const site = await fakeSite((_, res) => {
      res.writeHead(500, { "content-type": "text/plain" });
      res.end(SECRET_DETAIL);
    });
    const { fetchGames } = await fetching(site);
    const res = await fetchGames({ service: "lichess", username: "alice", count: 10 });
    expect(res.status).toBe(502);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: "upstream_unavailable" });
    expect(text).not.toContain(SECRET_DETAIL);
  });

  it("answers a site whose answer is too large to read with a gateway error", async () => {
    // Past the 16 MB read of one answer, in chunks, as a site streaming without end would.
    const chunk = "x".repeat(1024 * 1024);
    const site = await fakeSite((_, res) => {
      res.writeHead(200, { "content-type": "application/x-chess-pgn" });
      for (let i = 0; i < 17; i++) res.write(chunk);
      res.end();
    });
    const { fetchGames } = await fetching(site);
    const res = await fetchGames({ service: "lichess", username: "alice", count: 10 });
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "upstream_unavailable" });
  });

  it("gives up on a site that doesn't answer in time", async () => {
    const site = await fakeSite(() => {});
    const { fetchGames } = await fetching(site, { requestMs: 200, totalMs: 1000 });
    const res = await fetchGames({ service: "lichess", username: "alice", count: 10 });
    expect(res.status).toBe(504);
    expect(await res.json()).toEqual({ error: "upstream_unavailable" });
  });

  it("answers an unreachable site with a gateway error", async () => {
    const { fetchGames } = await fetching({ url: "http://127.0.0.1:9" });
    const res = await fetchGames({ service: "chesscom", username: "alice", count: 10 });
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "upstream_unavailable" });
  });

  it("walks Chess.com's monthly archives from the newest, taking rated standard rapid games newest first", async () => {
    const months = ["2026/09", "2026/10", "2026/11", "2026/12"];
    const games: Record<string, object[]> = {
      // Oldest first, as Chess.com lists them.
      "2026/12": [
        chesscomGame(1201),
        chesscomGame(1202, { time_class: "blitz" }),
        chesscomGame(1203, { rated: false }),
        chesscomGame(1204, { rules: "chess960" }),
        chesscomGame(1205, { pgn: undefined }),
        chesscomGame(1206),
        chesscomGame(1207, { time_class: "daily" }),
      ],
      "2026/11": Array.from({ length: 12 }, (_, i) => chesscomGame(1101 + i)),
      "2026/10": [chesscomGame(1001)],
      "2026/09": [],
    };
    const site = await fakeSite((path, res) => {
      if (path === "/pub/player/alice/games/archives")
        return json(res, 200, {
          // Absolute URLs on Chess.com's own host: only the months are read from them.
          archives: months.map((m) => `https://api.chess.com/pub/player/alice/games/${m}`),
        });
      const month = /^\/pub\/player\/alice\/games\/(\d{4}\/\d{2})$/.exec(path)?.[1];
      const found = month ? games[month] : undefined;
      if (found) return json(res, 200, { games: found });
      json(res, 404, {});
    });
    const { fetchGames } = await fetching(site);
    const res = await fetchGames({ service: "chesscom", username: "Alice", count: 10 });
    expect(res.status).toBe(200);
    const body = await res.json();
    const ids = body.games.map((pgn: string) => /live\/(\d+)/.exec(pgn)?.[1]);
    expect(ids).toEqual(["1206", "1201", "1112", "1111", "1110", "1109", "1108", "1107", "1106", "1105"]);
    expect(body.more).toBe(true);
    // One at a time, newest first, and no further back than needed.
    expect(site.asked.map((a) => a.path)).toEqual([
      "/pub/player/alice/games/archives",
      "/pub/player/alice/games/2026/12",
      "/pub/player/alice/games/2026/11",
    ]);
    expect(site.asked[0]!.headers["user-agent"]).toMatch(/Chess ?Teacher/i);

    // Asked for more than there are, every archive is read, and there is no more to find.
    const all = await (await fetchGames({ service: "chesscom", username: "alice", count: 25 })).json();
    expect(all.games).toHaveLength(15);
    expect(all.more).toBe(false);
  });

  it("looks back six months at most on Chess.com, saying older months may hold more", async () => {
    const months = Array.from({ length: 8 }, (_, i) => `2026/${String(i + 1).padStart(2, "0")}`);
    const site = await fakeSite((path, res) => {
      if (path.endsWith("/archives"))
        return json(res, 200, {
          archives: months.map((m) => `https://api.chess.com/pub/player/bob/games/${m}`),
        });
      json(res, 200, { games: [chesscomGame(1, { time_class: "blitz" })] });
    });
    const { fetchGames } = await fetching(site);
    const body = await (await fetchGames({ service: "chesscom", username: "bob", count: 10 })).json();
    expect(body).toEqual({ games: [], more: true });
    expect(site.asked.map((a) => a.path.slice(-7))).toEqual([
      "rchives",
      "2026/08",
      "2026/07",
      "2026/06",
      "2026/05",
      "2026/04",
      "2026/03",
    ]);
  });

  it("says a player Chess.com doesn't know isn't found, and a busy Chess.com is busy", async () => {
    let status = 404;
    const site = await fakeSite((_, res) => json(res, status, { message: SECRET_DETAIL }));
    const { fetchGames } = await fetching(site);
    const ask = () => fetchGames({ service: "chesscom", username: "nobody", count: 10 });
    expect(await (await ask()).json()).toEqual({ error: "user_not_found" });
    status = 429;
    const busy = await ask();
    expect(busy.status).toBe(429);
    expect(await busy.json()).toEqual({ error: "upstream_rate_limited" });
    status = 503;
    expect((await ask()).status).toBe(502);
  });

  it("answers a Chess.com archive it can't read as the site failing", async () => {
    const site = await fakeSite((path, res) => {
      if (path.endsWith("/archives")) return json(res, 200, { archives: "not a list" });
      json(res, 200, { games: [] });
    });
    const { fetchGames } = await fetching(site);
    const res = await fetchGames({ service: "chesscom", username: "alice", count: 10 });
    expect(res.status).toBe(502);
  });

  it("refuses a name that isn't one, a count it doesn't offer, a site it doesn't fetch from, and asks no site", async () => {
    const site = await fakeSite((_, res) => res.end(""));
    const { fetchGames } = await fetching(site);
    const bad = [
      { service: "lichess", username: "../../api/account", count: 10 },
      { service: "lichess", username: "alice/../bob", count: 10 },
      { service: "lichess", username: "alice?max=300", count: 10 },
      { service: "lichess", username: "alice%2F", count: 10 },
      { service: "lichess", username: "al ice", count: 10 },
      { service: "lichess", username: "", count: 10 },
      { service: "lichess", username: "   ", count: 10 },
      { service: "lichess", username: "a".repeat(41), count: 10 },
      { service: "lichess", username: "alice", count: 11 },
      { service: "lichess", username: "alice", count: 100 },
      { service: "other", username: "alice", count: 10 },
      { service: "lichess", count: 10 },
    ];
    for (const body of bad) {
      const res = await fetchGames(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(await res.json()).toEqual({ error: "invalid_request" });
    }
    expect((await fetchGames({ service: "lichess", username: "a".repeat(40), count: 50 })).status).toBe(200);
    expect(site.asked).toHaveLength(1);
  });

  it("is for signed-in players only", async () => {
    const site = await fakeSite((_, res) => res.end(""));
    const { fetchGames } = await fetching(site);
    const res = await fetchGames({ service: "lichess", username: "alice", count: 10 }, "");
    expect(res.status).toBe(401);
    expect(site.asked).toHaveLength(0);
  });
});

describe("remembered player names", () => {
  async function naming(email: string) {
    const { call, signUp } = await setup({ llm: null });
    const cookie = await signUp(email);
    const list = async (as = cookie) => (await call("/api/me/player-names", { cookie: as })).json();
    const remember = (json: object, as = cookie) =>
      call("/api/me/player-names", { method: "POST", cookie: as, json });
    const forget = (service: string, name: string, as = cookie) =>
      call(`/api/me/player-names?${new URLSearchParams({ service, name })}`, {
        method: "DELETE",
        cookie: as,
      });
    return { call, cookie, list, remember, forget, signUp };
  }

  it("need the player to be signed in", async () => {
    const { call } = await naming("anon@example.com");
    expect((await call("/api/me/player-names")).status).toBe(401);
    const json = { service: "lichess", name: "alice" };
    expect((await call("/api/me/player-names", { method: "POST", json })).status).toBe(401);
    expect((await call("/api/me/player-names?service=lichess&name=alice", { method: "DELETE" })).status).toBe(
      401,
    );
  });

  it("remembers a name for a site once, trimmed, whatever its case, and many names for each site", async () => {
    const { list, remember } = await naming("ren@example.com");
    expect(await list()).toEqual([]);
    const first = await remember({ service: "lichess", name: " alice " });
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ created: true });
    expect(await (await remember({ service: "lichess", name: "ALICE" })).json()).toEqual({ created: false });
    expect(await (await remember({ service: "chesscom", name: "Alice" })).json()).toEqual({ created: true });
    expect(await (await remember({ service: "lichess", name: "alice_2" })).json()).toEqual({ created: true });
    expect(await list()).toEqual([
      { service: "lichess", name: "alice" },
      { service: "chesscom", name: "Alice" },
      { service: "lichess", name: "alice_2" },
    ]);
  });

  it("refuses a name that is empty, PGN's unknown player, too long, or for a site it doesn't know", async () => {
    const { list, remember } = await naming("ref@example.com");
    for (const body of [
      { service: "lichess", name: "" },
      { service: "lichess", name: "   " },
      { service: "lichess", name: " ? " },
      { service: "lichess", name: "x".repeat(101) },
      { service: "fics", name: "alice" },
      { service: "lichess" },
    ]) {
      expect((await remember(body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await remember({ service: "other", name: "x".repeat(100) })).status).toBe(200);
    expect(await list()).toHaveLength(1);
  });

  it("remembers at most 100 names for a player", async () => {
    const { list, remember } = await naming("cap@example.com");
    for (let i = 0; i < 100; i++) {
      expect(await (await remember({ service: "lichess", name: `alice${i}` })).json()).toEqual({
        created: true,
      });
    }
    expect(await (await remember({ service: "chesscom", name: "bob" })).json()).toEqual({ created: false });
    expect(await list()).toHaveLength(100);
  });

  it("doesn't remember the account's own name", async () => {
    const { list, remember } = await naming("nia@example.com");
    expect(await (await remember({ service: "lichess", name: " NIA " })).json()).toEqual({ created: false });
    expect(await list()).toEqual([]);
  });

  it("forgets a name for its site, whatever its case, and forgetting it again is no error", async () => {
    const { list, remember, forget } = await naming("fog@example.com");
    await remember({ service: "lichess", name: "alice" });
    await remember({ service: "chesscom", name: "alice" });
    const res = await forget("lichess", "ALICE ");
    expect(res.status).toBe(200);
    expect(await list()).toEqual([{ service: "chesscom", name: "alice" }]);
    expect((await forget("lichess", "alice")).status).toBe(200);
    expect((await forget("fics", "alice")).status).toBe(400);
  });

  it("keeps each player's names their own", async () => {
    const { list, remember, forget, signUp } = await naming("own@example.com");
    const eve = await signUp("eve@example.com");
    await remember({ service: "lichess", name: "alice" });
    expect(await (await remember({ service: "lichess", name: "alice" }, eve)).json()).toEqual({
      created: true,
    });
    await remember({ service: "lichess", name: "eve2" }, eve);
    expect(await list()).toEqual([{ service: "lichess", name: "alice" }]);
    await forget("lichess", "alice", eve);
    expect(await list()).toEqual([{ service: "lichess", name: "alice" }]);
    expect(await list(eve)).toEqual([{ service: "lichess", name: "eve2" }]);
  });
});

describe("the player's settings", () => {
  const QUEEN = "chess-teacher/opening/early_queen";
  const HANGING = "chess-teacher/material/hanging_piece";
  const FORK = "fork";
  const save = (call: Awaited<ReturnType<typeof setup>>["call"], cookie: string | undefined, json: unknown) =>
    call("/api/me/settings", { method: "PUT", ...(cookie ? { cookie } : {}), json });

  it("need the player to be signed in", async () => {
    const { call } = await setup({ llm: null });
    expect((await call("/api/me/settings")).status).toBe(401);
    expect((await save(call, undefined, { disabledLessons: [] })).status).toBe(401);
  });

  it("start with every lesson on", async () => {
    const { call, signUp } = await setup({ llm: null });
    const cookie = await signUp("set@example.com");
    expect(await (await call("/api/me/settings", { cookie })).json()).toEqual({ disabledLessons: [] });
  });

  it("keep the lessons turned off, as saved, until changed again", async () => {
    const { call, signUp } = await setup({ llm: null });
    const cookie = await signUp("sea@example.com");
    // A diagnosed lesson's concept and a rule's lesson of the same name are two lessons.
    const lessons = [QUEEN, FORK, HANGING, "hanging_piece"];
    const saved = await save(call, cookie, { disabledLessons: lessons });
    expect(saved.status).toBe(200);
    expect(await saved.json()).toEqual({ disabledLessons: lessons });
    expect(await (await call("/api/me/settings", { cookie })).json()).toEqual({ disabledLessons: lessons });
    await save(call, cookie, { disabledLessons: [] });
    expect(await (await call("/api/me/settings", { cookie })).json()).toEqual({ disabledLessons: [] });
  });

  it("refuse a lesson the app doesn't have, a whole kind, a lesson twice, or no list, and change nothing", async () => {
    const { call, signUp } = await setup({ llm: null });
    const cookie = await signUp("seb@example.com");
    for (const json of [
      { disabledLessons: ["chess-teacher/king/king_safety"] },
      { disabledLessons: ["chess-teacher/opening"] },
      { disabledLessons: ["early_queen"] },
      { disabledLessons: ["chess-teacher/tactics/fork"] },
      { disabledLessons: [QUEEN, QUEEN] },
      { disabledLessons: [FORK, QUEEN, FORK] },
      { disabledRules: [QUEEN] },
      { disabledPacks: ["chess-teacher/opening"] },
      {},
    ]) {
      const res = await save(call, cookie, json);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "invalid_request" });
    }
    expect(await (await call("/api/me/settings", { cookie })).json()).toEqual({ disabledLessons: [] });
  });

  it("are each player's own", async () => {
    const { call, signUp } = await setup({ llm: null });
    const one = await signUp("sec@example.com");
    const two = await signUp("sed@example.com");
    await save(call, one, { disabledLessons: [QUEEN] });
    expect(await (await call("/api/me/settings", { cookie: two })).json()).toEqual({ disabledLessons: [] });
  });

  it("go with each game started after them, whatever the game was sent with, and stay with it", async () => {
    const { call, signUp } = await setup({ llm: null });
    const cookie = await signUp("see@example.com");
    const before = await (await call("/api/games", { method: "POST", cookie, json: newGameBody() })).json();
    expect(before.state.config.disabledLessons).toEqual([]);

    await save(call, cookie, { disabledLessons: [QUEEN, FORK] });
    const sent = newSession({ userColour: "w", config: { disabledLessons: [HANGING] } });
    const after = await (
      await call("/api/games", { method: "POST", cookie, json: newGameBody(sent) })
    ).json();
    expect(after.state.config.disabledLessons).toEqual([QUEEN, FORK]);

    // Changing them again changes neither game.
    await save(call, cookie, { disabledLessons: [] });
    const reload = async (id: string) => (await (await call(`/api/games/${id}`, { cookie })).json()).state;
    expect((await reload(before.id)).config.disabledLessons).toEqual([]);
    expect((await reload(after.id)).config.disabledLessons).toEqual([QUEEN, FORK]);
  });

  it("go with a test game too", async () => {
    const { call, signUp } = await setup({ llm: null });
    const cookie = await signUp("sef@example.com");
    await save(call, cookie, { disabledLessons: [QUEEN] });
    const test = newSession({ userColour: "w", mode: "test" });
    const game = await (await call("/api/games", { method: "POST", cookie, json: newGameBody(test) })).json();
    expect(game.state.config.disabledLessons).toEqual([QUEEN]);
  });

  it("stay with a game as it began, whatever a save of it sends", async () => {
    const { call, signUp } = await setup({ llm: null });
    const cookie = await signUp("seg@example.com");
    await save(call, cookie, { disabledLessons: [QUEEN] });
    const game = await (await call("/api/games", { method: "POST", cookie, json: newGameBody() })).json();
    const state = {
      ...game.state,
      config: { ...game.state.config, disabledLessons: [HANGING] },
    };
    const put = { ...newGameBody(state), expectedVersion: game.stateVersion };
    expect((await call(`/api/games/${game.id}`, { method: "PUT", cookie, json: put })).status).toBe(200);
    const reloaded = await (await call(`/api/games/${game.id}`, { cookie })).json();
    expect(reloaded.state.config.disabledLessons).toEqual([QUEEN]);
  });

  it("stay with a game started with whole kinds of lesson off, as the lessons of those kinds", async () => {
    const { server, call, signUp } = await setup({ llm: null });
    const cookie = await signUp("sej@example.com");
    const game = await (await call("/api/games", { method: "POST", cookie, json: newGameBody() })).json();
    // As a game started before lessons were turned off one by one was kept (session state 14).
    const config = {
      ...game.state.config,
      disabledPacks: ["chess-teacher/pieces", "chess-teacher/material"],
    };
    delete config.disabledLessons;
    const old = { ...game.state, version: 14, config };
    await server.db.update(games).set({ state: old }).where(eq(games.id, game.id));
    const put = { ...newGameBody(game.state), expectedVersion: game.stateVersion };
    expect((await call(`/api/games/${game.id}`, { method: "PUT", cookie, json: put })).status).toBe(200);
    const reloaded = await (await call(`/api/games/${game.id}`, { cookie })).json();
    expect(reloaded.state.config.disabledLessons).toEqual([
      "chess-teacher/pieces/bishop_pair_given_up",
      HANGING,
      "chess-teacher/material/missed_free_piece",
    ]);
  });

  it("stay with a game started with rules off one by one, as those lessons, with every concept on", async () => {
    const { server, call, signUp } = await setup({ llm: null });
    const cookie = await signUp("sek@example.com");
    const game = await (await call("/api/games", { method: "POST", cookie, json: newGameBody() })).json();
    // As a game started before diagnosed lessons could be turned off was kept (session state 15).
    const config = { ...game.state.config, disabledRules: [QUEEN, HANGING] };
    delete config.disabledLessons;
    const old = { ...game.state, version: 15, config };
    await server.db.update(games).set({ state: old }).where(eq(games.id, game.id));
    const put = { ...newGameBody(game.state), expectedVersion: game.stateVersion };
    expect((await call(`/api/games/${game.id}`, { method: "PUT", cookie, json: put })).status).toBe(200);
    const reloaded = await (await call(`/api/games/${game.id}`, { cookie })).json();
    expect(reloaded.state.config.disabledLessons).toEqual([QUEEN, HANGING]);
  });

  it("stay with a game started before lessons could be turned off, with every lesson on", async () => {
    const { server, call, signUp } = await setup({ llm: null });
    const cookie = await signUp("sel@example.com");
    await save(call, cookie, { disabledLessons: [QUEEN] });
    const game = await (await call("/api/games", { method: "POST", cookie, json: newGameBody() })).json();
    // As a game started before whole kinds of lesson could be turned off was kept (session state 12).
    // Stored as JSON, which leaves the undefined key out.
    const config = { ...game.state.config, disabledLessons: undefined };
    const old = { ...game.state, version: 12, config };
    await server.db.update(games).set({ state: old }).where(eq(games.id, game.id));
    const put = { ...newGameBody(game.state), expectedVersion: game.stateVersion };
    expect((await call(`/api/games/${game.id}`, { method: "PUT", cookie, json: put })).status).toBe(200);
    const reloaded = await (await call(`/api/games/${game.id}`, { cookie })).json();
    expect(reloaded.state.config.disabledLessons).toEqual([]);
  });

  it("leave out a lesson the app no longer has, so the settings and new games still work", async () => {
    const { server, call, signUp } = await setup({ llm: null });
    const cookie = await signUp("seh@example.com");
    await server.db
      .update(user)
      .set({
        disabledLessons: sql`array['chess-teacher/opening/retired', ${QUEEN}, 'retired_concept', ${FORK}]`,
      })
      .where(eq(user.email, "seh@example.com"));
    expect(await (await call("/api/me/settings", { cookie })).json()).toEqual({
      disabledLessons: [QUEEN, FORK],
    });
    const game = await (await call("/api/games", { method: "POST", cookie, json: newGameBody() })).json();
    expect(game.state.config.disabledLessons).toEqual([QUEEN, FORK]);
  });

  it("name every concept a diagnosed lesson can teach, so each can be turned off", () => {
    expect([...LESSON_CONCEPTS]).toEqual([...CONCEPT_IDS]);
  });

  it("leave an import with the lessons it was analysed with, as a game keeps those it started with", async () => {
    const { call, signUp } = await setup({ llm: null });
    const cookie = await signUp("sei@example.com");
    await save(call, cookie, { disabledLessons: [QUEEN] });
    const state = { ...imported, config: { ...imported.config, disabledLessons: [QUEEN] } };
    const game = await (
      await call("/api/games", { method: "POST", cookie, json: importBody({ state }) })
    ).json();
    await save(call, cookie, { disabledLessons: [] });
    const reloaded = await (await call(`/api/games/${game.id}`, { cookie })).json();
    expect(reloaded.state.config.disabledLessons).toEqual([QUEEN]);
  });
});

describe("explanations", () => {
  const lessonIds = recorded.lessons.map((l) => l.id);

  it("generates once, caches, and counts against the allowance", async () => {
    const llm = fakeLlm();
    const { call, signUp } = await setup({ llm });
    const cookie = await signUp("eli@example.com");
    const game = await (
      await call("/api/games", { method: "POST", cookie, json: newGameBody(recorded) })
    ).json();
    const url = `/api/games/${game.id}/lessons/${lessonIds[0]}/explanation`;

    expect(await (await call(url, { cookie })).json()).toMatchObject({ status: "pending" });
    const first = await (await call(url, { method: "POST", cookie, json: EN_GB })).json();
    expect(first).toEqual({ status: "ready", parts: llm.parts, coachedGamesRemaining: 29 });
    const again = await (await call(url, { method: "POST", cookie, json: EN_GB })).json();
    expect(again).toEqual({ status: "ready", parts: llm.parts, coachedGamesRemaining: 29 });
    expect(llm.calls).toBe(1);
    expect(await (await call(url, { cookie })).json()).toMatchObject({ status: "ready" });
  });

  it("lets the coach choose only from the concepts the game hadn't turned off", async () => {
    const llm = fakeLlm();
    const requests = recording(llm);
    const { call, signUp } = await setup({ llm });
    const cookie = await signUp("eld@example.com");
    const off = ["fork", "hanging_piece"];
    await call("/api/me/settings", { method: "PUT", cookie, json: { disabledLessons: off } });
    const game = await (
      await call("/api/games", { method: "POST", cookie, json: newGameBody(recorded) })
    ).json();
    // Turned back on since: the game keeps what it started with.
    await call("/api/me/settings", { method: "PUT", cookie, json: { disabledLessons: [] } });
    await call(`/api/games/${game.id}/lessons/${lessonIds[0]}/explanation`, {
      method: "POST",
      cookie,
      json: EN_GB,
    });
    expect(requests.map(conceptsOffered)).toEqual([{ answer: conceptsBut(off), prompt: conceptsBut(off) }]);
  });

  it("rejects explanations that mention squares not in the facts, without charging", async () => {
    const llm = fakeLlm();
    llm.parts = { ...llm.parts, why_better: `The knight on ${squareNobodyMentions()} was the problem.` };
    const { call, signUp } = await setup({ llm });
    const cookie = await signUp("fay@example.com");
    const game = await (
      await call("/api/games", { method: "POST", cookie, json: newGameBody(recorded) })
    ).json();
    const res = await (
      await call(`/api/games/${game.id}/lessons/${lessonIds[0]}/explanation`, {
        method: "POST",
        cookie,
        json: EN_GB,
      })
    ).json();
    expect(res).toEqual({ status: "rejected", coachedGamesRemaining: 30, canRetry: true });
  });

  it("writes a failed explanation again when asked, up to a limit", async () => {
    const llm = fakeLlm();
    const create = llm.complete;
    let failing = true;
    llm.complete = async () => {
      if (!failing) return create();
      llm.calls += 1;
      throw new Error("overloaded");
    };
    const { call, signUp } = await setup({ llm });
    const cookie = await signUp("fin@example.com");
    const game = await (
      await call("/api/games", { method: "POST", cookie, json: newGameBody(recorded) })
    ).json();
    const url = (id: number) => `/api/games/${game.id}/lessons/${id}/explanation`;
    const post = async (id: number) => (await call(url(id), { method: "POST", cookie, json: EN_GB })).json();

    expect(await post(lessonIds[0]!)).toEqual({ status: "error", coachedGamesRemaining: 30, canRetry: true });
    failing = false;
    expect(await post(lessonIds[0]!)).toEqual({
      status: "ready",
      parts: llm.parts,
      coachedGamesRemaining: 29,
    });

    failing = true;
    const answers = [];
    for (let i = 0; i < 8; i++) answers.push(await post(lessonIds[1]!));
    expect(answers.map((a) => a.canRetry)).toEqual([true, true, true, true, true, false, false, false]);
    expect(await (await call(url(lessonIds[1]!), { cookie })).json()).toEqual({
      status: "error",
      coachedGamesRemaining: 29,
      canRetry: false,
    });
    expect(llm.calls).toBe(2 + 6);
  });

  it("lets the coach name a square a piece stands on", async () => {
    const llm = fakeLlm();
    llm.parts = { ...llm.parts, why_better: `The piece on ${occupiedSquare()} was the problem.` };
    const { call, signUp } = await setup({ llm });
    const cookie = await signUp("fen@example.com");
    const game = await (
      await call("/api/games", { method: "POST", cookie, json: newGameBody(recorded) })
    ).json();
    const res = await (
      await call(`/api/games/${game.id}/lessons/${lessonIds[0]}/explanation`, {
        method: "POST",
        cookie,
        json: EN_GB,
      })
    ).json();
    expect(res.status).toBe("ready");
  });

  it("counts each coached game once, and stops new games at the monthly allowance", async () => {
    const llm = fakeLlm();
    const { call, signUp } = await setup({ llm, perMonth: 1 });
    const cookie = await signUp("gus@example.com");
    const newGame = async () =>
      (await (await call("/api/games", { method: "POST", cookie, json: newGameBody(recorded) })).json()).id;
    const post = (gameId: string, id: number) =>
      Promise.resolve(
        call(`/api/games/${gameId}/lessons/${id}/explanation`, { method: "POST", cookie, json: EN_GB }),
      ).then((r) => r.json());
    const first = await newGame();
    expect(await post(first, lessonIds[0]!)).toEqual({
      status: "ready",
      parts: llm.parts,
      coachedGamesRemaining: 0,
    });
    expect(await post(first, lessonIds[1]!)).toEqual({
      status: "ready",
      parts: llm.parts,
      coachedGamesRemaining: 0,
    });
    expect(await post(await newGame(), lessonIds[0]!)).toEqual({ status: "quota", coachedGamesRemaining: 0 });
    const me = await (await call("/api/me", { cookie })).json();
    expect(me.coachedGames).toEqual({ enabled: true, used: 1, limit: 1, remaining: 0 });
  });

  it("says AI explanations are unavailable without an API key", async () => {
    const { call, signUp } = await setup({ llm: null });
    const cookie = await signUp("hal@example.com");
    const game = await (
      await call("/api/games", { method: "POST", cookie, json: newGameBody(recorded) })
    ).json();
    const res = await (
      await call(`/api/games/${game.id}/lessons/${lessonIds[0]}/explanation`, {
        method: "POST",
        cookie,
        json: EN_GB,
      })
    ).json();
    expect(res.status).toBe("unavailable");
  });

  it("404s for lessons that don't exist", async () => {
    const { call, signUp } = await setup();
    const cookie = await signUp("ivy@example.com");
    const game = await (
      await call("/api/games", { method: "POST", cookie, json: newGameBody(recorded) })
    ).json();
    expect(
      (await call(`/api/games/${game.id}/lessons/999/explanation`, { method: "POST", cookie, json: EN_GB }))
        .status,
    ).toBe(404);
  });
});

describe("a game's explanation", () => {
  /**
   * The recorded game, finished, with one of the player's moves that no lesson covers made a big
   * loss: 6. ... (move index 10) from -0.12 to -4.
   */
  const NOTED = 10;
  const playedFinished = (): SessionState => {
    const scores = [...recorded.scores];
    scores[NOTED] = -400;
    return { ...recorded, scores };
  };
  const finishedBody = (state = playedFinished()) => ({ ...newGameBody(state), finished: true });
  /** The imported game, with 2... Nc6 (move index 3) scored as giving 3.5 pawns away. */
  const importedWithLoss = (): SessionState => {
    const scores = [...imported.scores];
    scores[2] = 0;
    scores[3] = -350;
    return { ...imported, scores };
  };

  async function start(opts: Parameters<typeof setup>[0] = {}) {
    const ctx = await setup(opts);
    const cookie = await ctx.signUp(`g${Math.random().toString(36).slice(2, 8)}@example.com`);
    const create = async (body: object) =>
      (await (await ctx.call("/api/games", { method: "POST", cookie, json: body })).json()).id as string;
    const url = (gameId: string) => `/api/games/${gameId}/explanation`;
    const get = async (gameId: string) => (await ctx.call(url(gameId), { cookie })).json();
    const post = async (gameId: string, body: object = {}) =>
      (await ctx.call(url(gameId), { method: "POST", cookie, json: { ...EN_GB, ...body } })).json();
    return { ...ctx, cookie, create, url, get, post };
  }

  /** Makes the model's answers wait, while `holding`, until `release()`. */
  function holdable(llm: ReturnType<typeof fakeLlm>) {
    const create = llm.complete;
    const waiting: (() => void)[] = [];
    let held = 0;
    const hold = {
      holding: false,
      /** Calls that have waited, all told. */
      held: () => held,
      release: () => waiting.splice(0).forEach((go) => go()),
    };
    llm.complete = async (body?: LlmRequest) => {
      if (hold.holding) {
        held += 1;
        await new Promise<void>((go) => waiting.push(go));
      }
      return create(body);
    };
    return hold;
  }

  /** A clock the test moves on, past the time a pending explanation is taken over. */
  const movable = () => {
    const clock = { at: Date.UTC(2026, 11, 2, 9) };
    return { clock, now: () => new Date(clock.at), stall: () => (clock.at += 3 * 60 * 1000) };
  };
  const perRun = recorded.lessons.length + 1;

  it("explains a played game's lessons and notes the bad move no lesson covers, once", async () => {
    const llm = fakeLlm();
    const { create, get, post, call, cookie } = await start({ llm });
    const gameId = await create(finishedBody());
    expect(await get(gameId)).toEqual({
      status: "none",
      lessons: [],
      notes: [],
      coachedGamesRemaining: 30,
      canRegenerate: false,
    });

    const first = await post(gameId);
    expect(first).toEqual({
      status: "ready",
      lessons: recorded.lessons.map((l) => ({ lessonId: l.id, parts: llm.parts })),
      notes: [{ moveIndex: NOTED, move: recorded.moves[NOTED], ...llm.note }],
      coachedGamesRemaining: 29,
      canRegenerate: true,
    });
    expect(llm.calls).toBe(recorded.lessons.length + 1);
    // Reopening it is free: the stored one comes back, from either route.
    expect(await post(gameId)).toEqual(first);
    expect(await get(gameId)).toEqual(first);
    expect(llm.calls).toBe(recorded.lessons.length + 1);
    const me = await (await call("/api/me", { cookie })).json();
    expect(me.coachedGames).toMatchObject({ used: 1, remaining: 29 });
  });

  it("lets the coach choose only from the concepts the game hadn't turned off", async () => {
    const llm = fakeLlm();
    const requests = recording(llm);
    const { create, post, call, cookie } = await start({ llm });
    const off = ["pin", "development"];
    await call("/api/me/settings", { method: "PUT", cookie, json: { disabledLessons: off } });
    const gameId = await create(finishedBody());
    await post(gameId);
    const offered = requests.map(conceptsOffered).filter((c) => c !== null);
    expect(offered).toEqual(
      recorded.lessons.map(() => ({ answer: conceptsBut(off), prompt: conceptsBut(off) })),
    );
  });

  it("explains an imported game's lessons, which were never revealed, on the same path", async () => {
    const llm = fakeLlm();
    const { create, post } = await start({ llm });
    const gameId = await create(importBody({ state: importedWithLoss() }));
    const res = await post(gameId);
    expect(res).toMatchObject({ status: "ready", coachedGamesRemaining: 29 });
    expect(res.lessons.map((l: { lessonId: number }) => l.lessonId)).toEqual(
      imported.lessons.map((l) => l.id),
    );
    expect(res.notes).toEqual([{ moveIndex: 3, move: "b8c6", ...llm.note }]);
  });

  it("doesn't explain a lesson that has its own explanation, nor charge the game twice", async () => {
    const llm = fakeLlm();
    const { create, post, call, cookie } = await start({ llm });
    const gameId = await create(finishedBody());
    const [first, ...rest] = recorded.lessons;
    await call(`/api/games/${gameId}/lessons/${first!.id}/explanation`, {
      method: "POST",
      cookie,
      json: EN_GB,
    });
    const res = await post(gameId);
    expect(res.lessons.map((l: { lessonId: number }) => l.lessonId)).toEqual(rest.map((l) => l.id));
    expect(res.coachedGamesRemaining).toBe(29);
  });

  it("writes it again only when asked to regenerate, up to a limit", async () => {
    const llm = fakeLlm();
    const { create, post } = await start({ llm });
    const gameId = await create(finishedBody());
    const perRun = recorded.lessons.length + 1;
    await post(gameId);
    llm.note = { headline: "A second look", note: "Your chances fell after this move." };
    const again = await post(gameId, { regenerate: true });
    expect(again.notes).toEqual([{ moveIndex: NOTED, move: recorded.moves[NOTED], ...llm.note }]);
    expect(again.coachedGamesRemaining).toBe(29);
    expect(llm.calls).toBe(2 * perRun);
    const last = await post(gameId, { regenerate: true });
    expect(last).toMatchObject({ status: "ready", canRegenerate: false });
    expect(await post(gameId, { regenerate: true })).toEqual(last);
    expect(llm.calls).toBe(3 * perRun);
  });

  it("drops a note that cites a move that isn't legal there, and keeps the rest", async () => {
    const llm = fakeLlm();
    llm.note = { headline: "A missed mate", note: "Qxh7 would have mated at once." };
    const { create, post } = await start({ llm });
    const res = await post(await create(finishedBody()));
    expect(res).toMatchObject({ status: "ready", notes: [], coachedGamesRemaining: 29 });
    expect(res.lessons).toHaveLength(recorded.lessons.length);
  });

  it("charges nothing when the coach fails, and writes it when asked again", async () => {
    const llm = fakeLlm();
    const create0 = llm.complete;
    let failing = true;
    llm.complete = async (body?: LlmRequest) => {
      if (!failing) return create0(body);
      llm.calls += 1;
      throw new Error("overloaded");
    };
    const { create, post, get } = await start({ llm });
    const gameId = await create(finishedBody());
    const failed = {
      status: "failed",
      lessons: [],
      notes: [],
      coachedGamesRemaining: 30,
      canRegenerate: true,
    };
    expect(await post(gameId)).toEqual(failed);
    expect(await get(gameId)).toEqual(failed);
    failing = false;
    expect(await post(gameId)).toMatchObject({ status: "ready", coachedGamesRemaining: 29 });
  });

  it("keeps a ready explanation when writing it again fails, and says so", async () => {
    const llm = fakeLlm();
    const create0 = llm.complete;
    let failing = false;
    llm.complete = async (body?: LlmRequest) => {
      if (!failing) return create0(body);
      llm.calls += 1;
      throw new Error("overloaded");
    };
    const { create, post, get, url, call, cookie } = await start({ llm });
    const gameId = await create(finishedBody());
    const first = await post(gameId);
    expect(first).toMatchObject({ status: "ready", coachedGamesRemaining: 29 });
    failing = true;
    const again = await call(url(gameId), { method: "POST", cookie, json: { ...EN_GB, regenerate: true } });
    expect(again.status).toBe(502);
    expect(await again.json()).toEqual({ error: "coach_failed" });
    expect(await get(gameId)).toEqual(first);
    const me = await (await call("/api/me", { cookie })).json();
    expect(me.coachedGames).toMatchObject({ used: 1, remaining: 29 });
  });

  it("explains the rest of a game when one lesson's saved facts don't read", async () => {
    const llm = fakeLlm();
    const { create, post, server } = await start({ llm });
    const gameId = await create(finishedBody());
    const { games } = await import("../src/db/schema.ts");
    const [first, ...rest] = recorded.lessons;
    if (!first) throw new Error("expected a lesson");
    const state = playedFinished();
    await server.db
      .update(games)
      .set({ state: { ...state, lessons: [{ ...first, fenBefore: "not a position" }, ...rest] } });
    const res = await post(gameId);
    expect(res).toMatchObject({ status: "ready", coachedGamesRemaining: 29 });
    expect(res.lessons.map((l: { lessonId: number }) => l.lessonId)).toEqual(rest.map((l) => l.id));
  });

  it("keeps the explanation of a request that took over a stalled one, whenever the stalled one ends", async () => {
    const llm = fakeLlm();
    const hold = holdable(llm);
    const { now, stall } = movable();
    const { create, post, get, call, cookie } = await start({ llm, now });
    const gameId = await create(finishedBody());
    hold.holding = true;
    const stalled = post(gameId);
    await vi.waitFor(() => expect(hold.held()).toBe(perRun));
    expect(await get(gameId)).toMatchObject({ status: "pending" });
    stall();
    hold.holding = false;
    llm.note = { headline: "Written second", note: "Your chances fell after this move." };
    const taken = await post(gameId);
    expect(taken).toMatchObject({ status: "ready", coachedGamesRemaining: 29 });
    llm.note = { headline: "Written first", note: "Your chances dropped after this move." };
    hold.release();
    expect(await stalled).toEqual(taken);
    expect(await get(gameId)).toEqual(taken);
    const me = await (await call("/api/me", { cookie })).json();
    expect(me.coachedGames).toMatchObject({ used: 1, remaining: 29 });
  });

  it("gives up on an explanation that keeps stalling, after the limit", async () => {
    const llm = fakeLlm();
    const hold = holdable(llm);
    const { now, stall } = movable();
    const { create, post, get, call, cookie } = await start({ llm, now });
    const gameId = await create(finishedBody());
    hold.holding = true;
    const stalled = [];
    for (let attempt = 1; attempt <= 3; attempt++) {
      stalled.push(post(gameId));
      await vi.waitFor(() => expect(hold.held()).toBe(attempt * perRun));
      stall();
    }
    const given = await post(gameId);
    expect(given).toMatchObject({ status: "failed", canRegenerate: false, coachedGamesRemaining: 30 });
    expect(await get(gameId)).toEqual(given);
    expect(hold.held()).toBe(3 * perRun);
    hold.release();
    await Promise.all(stalled);
    expect(await get(gameId)).toMatchObject({ status: "failed", canRegenerate: false });
    const me = await (await call("/api/me", { cookie })).json();
    expect(me.coachedGames).toMatchObject({ used: 0, remaining: 30 });
  });

  it("charges nothing when a request that took over a stalled one fails", async () => {
    const llm = fakeLlm();
    const hold = holdable(llm);
    const held = llm.complete;
    let failing = false;
    llm.complete = async (body?: LlmRequest) => {
      if (!failing) return held(body);
      llm.calls += 1;
      throw new Error("overloaded");
    };
    const { now, stall } = movable();
    const { create, post, get, call, cookie } = await start({ llm, now });
    const gameId = await create(finishedBody());
    hold.holding = true;
    const stalled = post(gameId);
    await vi.waitFor(() => expect(hold.held()).toBe(perRun));
    stall();
    hold.holding = false;
    failing = true;
    expect(await post(gameId)).toMatchObject({ status: "failed", coachedGamesRemaining: 30 });
    failing = false;
    hold.release();
    await stalled;
    expect(await get(gameId)).toMatchObject({ status: "failed", coachedGamesRemaining: 30 });
    const me = await (await call("/api/me", { cookie })).json();
    expect(me.coachedGames).toMatchObject({ used: 0, remaining: 30 });
  });

  it("gives back the place a regeneration took in a new month when it stalls until given up", async () => {
    const llm = fakeLlm();
    const hold = holdable(llm);
    const { clock, now, stall } = movable();
    const { create, post, get, call, cookie } = await start({ llm, now });
    const gameId = await create(finishedBody());
    const first = await post(gameId);
    expect(first).toMatchObject({ status: "ready", coachedGamesRemaining: 29 });
    clock.at = Date.UTC(2027, 0, 5, 9);
    hold.holding = true;
    const stalled = [post(gameId, { regenerate: true })];
    await vi.waitFor(() => expect(hold.held()).toBe(perRun));
    stall();
    stalled.push(post(gameId));
    await vi.waitFor(() => expect(hold.held()).toBe(2 * perRun));
    stall();
    expect(await post(gameId)).toMatchObject({ status: "ready", lessons: first.lessons, notes: first.notes });
    hold.release();
    await Promise.all(stalled);
    expect(await get(gameId)).toMatchObject({ status: "ready", coachedGamesRemaining: 30 });
    const me = await (await call("/api/me", { cookie })).json();
    expect(me.coachedGames).toMatchObject({ used: 0, remaining: 30 });
  });

  it("keeps what it wrote before when every call on writing it again breaks", async () => {
    const llm = fakeLlm();
    const create0 = llm.complete;
    let broken = false;
    llm.complete = async (body?: LlmRequest) => {
      const answer = await create0(body);
      if (!broken) return answer;
      // Reading this answer throws, past where a call's errors are caught.
      return {
        ...answer,
        get inputTokens(): number {
          throw new Error("unreadable answer");
        },
      };
    };
    const { create, post, get, url, call, cookie } = await start({ llm });
    const gameId = await create(finishedBody());
    const first = await post(gameId);
    expect(first).toMatchObject({ status: "ready", coachedGamesRemaining: 29 });
    broken = true;
    const again = await call(url(gameId), { method: "POST", cookie, json: { ...EN_GB, regenerate: true } });
    expect(again.status).toBe(502);
    expect(await again.json()).toEqual({ error: "coach_failed" });
    expect(await get(gameId)).toMatchObject({ lessons: first.lessons, notes: first.notes });
  });

  it("keeps each part a regeneration failed to write again, and the parts it wrote", async () => {
    const llm = fakeLlm();
    const create0 = llm.complete;
    let failLessons = false;
    llm.complete = async (body?: LlmRequest) => {
      if (!failLessons || asksForNote(body)) return create0(body);
      llm.calls += 1;
      throw new Error("overloaded");
    };
    const { create, post, get } = await start({ llm });
    const gameId = await create(finishedBody());
    const first = await post(gameId);
    expect(first.lessons).toHaveLength(recorded.lessons.length);
    failLessons = true;
    llm.note = { headline: "A second look", note: "Your chances fell after this move." };
    const again = await post(gameId, { regenerate: true });
    expect(again).toMatchObject({
      status: "ready",
      lessons: first.lessons,
      notes: [{ moveIndex: NOTED, move: recorded.moves[NOTED], ...llm.note }],
    });
    expect(await get(gameId)).toEqual(again);
  });

  it("keeps no part written in another language when a regeneration in a new one partly fails", async () => {
    const llm = fakeLlm();
    const create0 = llm.complete;
    let failLessons = false;
    llm.complete = async (body?: LlmRequest) => {
      if (!failLessons || asksForNote(body)) return create0(body);
      llm.calls += 1;
      throw new Error("overloaded");
    };
    const { create, post, get } = await start({ llm });
    const gameId = await create(finishedBody());
    expect((await post(gameId)).lessons).toHaveLength(recorded.lessons.length);
    failLessons = true;
    llm.note = { headline: "A second look", note: "Your chances fell after this move." };
    const again = await post(gameId, { locale: "en-US", regenerate: true });
    expect(again).toMatchObject({
      status: "ready",
      lessons: [],
      notes: [{ moveIndex: NOTED, move: recorded.moves[NOTED], ...llm.note }],
    });
    expect(await get(gameId)).toEqual(again);
  });

  it("keeps a ready explanation with nothing in it when writing it again stalls until given up", async () => {
    const llm = fakeLlm();
    const hold = holdable(llm);
    const { now, stall } = movable();
    const { create, post, server } = await start({ llm, now });
    const gameId = await create(finishedBody());
    expect(await post(gameId)).toMatchObject({ status: "ready" });
    // As a game with nothing to explain gets.
    const { gameExplanations } = await import("../src/db/schema.ts");
    await server.db.update(gameExplanations).set({ lessons: [], notes: [] });
    hold.holding = true;
    const stalled = [post(gameId, { regenerate: true })];
    await vi.waitFor(() => expect(hold.held()).toBe(perRun));
    stall();
    stalled.push(post(gameId));
    await vi.waitFor(() => expect(hold.held()).toBe(2 * perRun));
    stall();
    expect(await post(gameId)).toMatchObject({ status: "ready", lessons: [], notes: [] });
    hold.release();
    await Promise.all(stalled);
  });

  it("never explains both of two games asked for at the same moment when one coached game is left", async () => {
    const llm = fakeLlm();
    const { create, post, call, cookie, server } = await start({ llm, perMonth: 1 });
    const [first, second] = [await create(finishedBody()), await create(finishedBody())];
    // Both requests find a place left before either takes one: each waits to take it for the other.
    const { coachedGames } = await import("../src/db/schema.ts");
    const insert = server.db.insert.bind(server.db);
    let arrived = 0;
    let bothArrived = () => {};
    const both = new Promise<void>((go) => (bothArrived = go));
    server.db.insert = ((table: Parameters<typeof insert>[0]) => {
      const query = insert(table);
      if (table !== coachedGames) return query;
      const values = query.values.bind(query);
      query.values = ((...args: Parameters<typeof values>) => {
        const statement = values(...args);
        const returning = statement.returning.bind(statement);
        statement.returning = ((...fields: Parameters<typeof returning>) => {
          arrived += 1;
          if (arrived === 2) bothArrived();
          return both.then(() => returning(...fields));
        }) as typeof returning;
        return statement;
      }) as typeof values;
      return query;
    }) as typeof insert;
    const answers = await Promise.all([post(first), post(second)]);
    // Each may see the other's place and give its own back: both refusing is safe, both writing isn't.
    expect([
      ["quota", "ready"],
      ["quota", "quota"],
    ]).toContainEqual(answers.map((a) => a.status).sort());
    const me = await (await call("/api/me", { cookie })).json();
    expect(me.coachedGames.used).toBeLessThanOrEqual(1);
  });

  it("explains only one of two games when the later place was stamped as taken earlier", async () => {
    const llm = fakeLlm();
    const hold = holdable(llm);
    const { create, post, call, cookie, server } = await start({ llm, perMonth: 1 });
    const [first, second] = [await create(finishedBody()), await create(finishedBody())];
    // Both find a place left; one takes it and starts writing, then the other takes one stamped
    // before it, as a clock or a commit order can make happen.
    const { coachedGames } = await import("../src/db/schema.ts");
    const insert = server.db.insert.bind(server.db);
    let arrived = 0;
    let bothArrived = () => {};
    const both = new Promise<void>((go) => (bothArrived = go));
    server.db.insert = ((table: Parameters<typeof insert>[0]) => {
      const query = insert(table);
      if (table !== coachedGames) return query;
      const values = query.values.bind(query);
      query.values = ((row: typeof coachedGames.$inferInsert) => {
        const n = (arrived += 1);
        if (n === 2) bothArrived();
        const statement = values(n === 2 ? { ...row, createdAt: new Date(Date.UTC(2026, 0, 1)) } : row);
        const returning = statement.returning.bind(statement);
        statement.returning = ((...fields: Parameters<typeof returning>) =>
          both
            .then(async () => {
              if (n !== 2) return;
              await vi.waitFor(() => expect(hold.held()).toBe(perRun));
              hold.holding = false;
            })
            .then(() => returning(...fields))) as typeof returning;
        return statement;
      }) as typeof values;
      return query;
    }) as typeof insert;
    hold.holding = true;
    const writing = [post(first), post(second)];
    const later = await Promise.race(writing);
    expect(later).toMatchObject({ status: "quota" });
    hold.release();
    const answers = await Promise.all(writing);
    expect(answers.map((a) => a.status).sort()).toEqual(["quota", "ready"]);
    const me = await (await call("/api/me", { cookie })).json();
    expect(me.coachedGames).toMatchObject({ used: 1, remaining: 0 });
  });

  it("keeps the game's place when a lesson's explanation counted on it and writing the game's failed", async () => {
    const llm = fakeLlm();
    const { clock, now } = movable();
    const { create, post, call, cookie, server } = await start({ llm, now });
    const gameId = await create(finishedBody());
    // The lesson's explanation is written, then waits to take the game's place until the game's
    // explanation, asked for after, has taken it and is failing.
    const { coachedGames } = await import("../src/db/schema.ts");
    const insert = server.db.insert.bind(server.db);
    let go = () => {};
    const gate = new Promise<void>((resolve) => (go = resolve));
    let arrived = 0;
    server.db.insert = ((table: Parameters<typeof insert>[0]) => {
      const query = insert(table);
      if (table !== coachedGames || (arrived += 1) > 1) return query;
      const values = query.values.bind(query);
      query.values = ((...args: Parameters<typeof values>) => {
        const statement = values(...args);
        const returning = statement.returning.bind(statement);
        statement.returning = ((...fields: Parameters<typeof returning>) =>
          gate.then(() => returning(...fields))) as typeof returning;
        return statement;
      }) as typeof values;
      return query;
    }) as typeof insert;
    const [first] = recorded.lessons;
    if (!first) throw new Error("expected a lesson");
    const lesson = call(`/api/games/${gameId}/lessons/${first.id}/explanation`, {
      method: "POST",
      cookie,
      json: EN_GB,
    });
    await vi.waitFor(() => expect(arrived).toBe(1));
    clock.at += 1000;
    llm.complete = async () => {
      go();
      await lesson;
      llm.calls += 1;
      throw new Error("overloaded");
    };
    expect(await post(gameId)).toMatchObject({ status: "failed" });
    expect(await (await lesson).json()).toMatchObject({ status: "ready" });
    const me = await (await call("/api/me", { cookie })).json();
    expect(me.coachedGames).toMatchObject({ used: 1, remaining: 29 });
  });

  it("explains only one of two games asked for at once when one coached game is left", async () => {
    const llm = fakeLlm();
    const hold = holdable(llm);
    const { create, post, get, call, cookie } = await start({ llm, perMonth: 1 });
    const [first, second] = [await create(finishedBody()), await create(finishedBody())];
    hold.holding = true;
    const writing = post(first);
    await vi.waitFor(() => expect(hold.held()).toBe(perRun));
    hold.holding = false;
    expect(await post(second)).toMatchObject({ status: "quota" });
    hold.release();
    expect(await writing).toMatchObject({ status: "ready", coachedGamesRemaining: 0 });
    expect(llm.calls).toBe(perRun);
    expect(await get(second)).toMatchObject({ status: "quota" });
    const me = await (await call("/api/me", { cookie })).json();
    expect(me.coachedGames).toMatchObject({ used: 1, remaining: 0 });
  });

  it("stops at the monthly allowance before asking the model", async () => {
    const llm = fakeLlm();
    const { create, post, get } = await start({ llm, perMonth: 1 });
    await post(await create(finishedBody()));
    const calls = llm.calls;
    const other = await create(finishedBody());
    const quota = { status: "quota", lessons: [], notes: [], coachedGamesRemaining: 0, canRegenerate: false };
    expect(await get(other)).toEqual(quota);
    expect(await post(other)).toEqual(quota);
    expect(llm.calls).toBe(calls);
  });

  it("is unavailable without an API key", async () => {
    const { create, post, get } = await start({ llm: null });
    const gameId = await create(finishedBody());
    const unavailable = {
      status: "unavailable",
      lessons: [],
      notes: [],
      coachedGamesRemaining: 30,
      canRegenerate: false,
    };
    expect(await get(gameId)).toEqual(unavailable);
    expect(await post(gameId)).toEqual(unavailable);
  });

  it("404s for another player's game", async () => {
    const llm = fakeLlm();
    const { create, url, call, signUp } = await start({ llm });
    const gameId = await create(finishedBody());
    const other = await signUp("not-the-owner@example.com");
    expect((await call(url(gameId), { cookie: other })).status).toBe(404);
    expect((await call(url(gameId), { method: "POST", cookie: other, json: EN_GB })).status).toBe(404);
    expect(llm.calls).toBe(0);
  });

  it("refuses to explain a game still being played", async () => {
    const llm = fakeLlm();
    const { create, url, call, cookie } = await start({ llm });
    const unfinished = await create(newGameBody(playedFinished()));
    expect(await (await call(url(unfinished), { cookie })).json()).toMatchObject({ status: "unavailable" });
    const res = await call(url(unfinished), { method: "POST", cookie, json: EN_GB });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid_request" });
    expect(llm.calls).toBe(0);
  });
});

describe("the debug sheet (DEBUG_USER_IDS)", () => {
  const first = diagnosed(recorded.lessons[0]!);

  /**
   * A server with one user signed up, whose requests these helpers make: `operator` puts them on
   * DEBUG_USER_IDS, or else they are an ordinary player.
   */
  async function start(opts: Parameters<typeof setup>[0] & { operator: boolean }) {
    const ctx = await setup(opts);
    const cookie = await ctx.signUp(`d${Math.random().toString(36).slice(2, 8)}@example.com`);
    if (opts.operator) {
      const me = MeResponseSchema.parse(await (await ctx.call("/api/me", { cookie })).json());
      // The server reads the list on each request.
      ctx.server.env.debugUserIds = ["someone-else", me.user.id];
    }
    const create = async (body: object) =>
      (await (await ctx.call("/api/games", { method: "POST", cookie, json: body })).json()).id as string;
    const explain = (gameId: string, lessonId: number) =>
      ctx.call(`/api/games/${gameId}/lessons/${lessonId}/explanation`, {
        method: "POST",
        cookie,
        json: EN_GB,
      });
    const explainGame = (gameId: string) =>
      ctx.call(`/api/games/${gameId}/explanation`, { method: "POST", cookie, json: EN_GB });
    const debug = (gameId: string) => ctx.call(`/api/games/${gameId}/debug`, { cookie });
    const calls = () => ctx.server.db.select().from(llmCalls);
    return { ...ctx, cookie, create, explain, explainGame, debug, calls };
  }

  /** A finished game with a lesson to explain and a move for a coach's note. */
  const finishedGame = () => {
    const scores = [...recorded.scores];
    scores[10] = -400;
    return { ...newGameBody({ ...recorded, scores }), finished: true };
  };

  it("says canDebug only to a user on DEBUG_USER_IDS, not to the admin", async () => {
    const { call, server, signUp } = await setup();
    // The first to sign up is the admin.
    const cookie = await signUp("admin@example.com");
    expect(await (await call("/api/me", { cookie })).json()).toMatchObject({
      isAdmin: true,
      canDebug: false,
    });
    const other = await signUp("operator@example.com");
    const { user } = MeResponseSchema.parse(await (await call("/api/me", { cookie: other })).json());
    server.env.debugUserIds = [user.id];
    expect(await (await call("/api/me", { cookie: other })).json()).toMatchObject({ canDebug: true });
    expect(await (await call("/api/me", { cookie })).json()).toMatchObject({ canDebug: false });
  });

  it("refuses the sheet to anyone not on DEBUG_USER_IDS, whatever the game, and keeps nothing of their calls", async () => {
    const llm = fakeLlm();
    const { create, explain, debug, calls } = await start({ llm, operator: false });
    const gameId = await create(newGameBody(recorded));
    expect((await explain(gameId, first.id)).status).toBe(200);
    expect(llm.calls).toBe(1);
    expect(await calls()).toEqual([]);
    const refused = await debug(gameId);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ error: "forbidden" });
    expect((await debug("00000000-0000-4000-8000-000000000000")).status).toBe(403);
  });

  it("keeps nothing of a game's explanation written for anyone not on DEBUG_USER_IDS", async () => {
    const llm = fakeLlm();
    const { create, explainGame, calls } = await start({ llm, operator: false });
    const gameId = await create(finishedGame());
    expect(await (await explainGame(gameId)).json()).toMatchObject({ status: "ready" });
    expect(llm.calls).toBeGreaterThan(0);
    expect(await calls()).toEqual([]);
  });

  it("shows an operator their game in progress, with every call to the model, a malformed one's raw reply too", async () => {
    const llm = fakeLlm();
    const { create, explain, debug } = await start({ llm, operator: true });
    const gameId = await create(newGameBody(recorded));
    llm.raw = "Sorry, I can't answer in JSON.";
    expect(await (await explain(gameId, first.id)).json()).toMatchObject({ status: "error" });
    llm.raw = null;
    expect(await (await explain(gameId, first.id)).json()).toMatchObject({ status: "ready" });

    const res = await debug(gameId);
    expect(res.status).toBe(200);
    const sheet = GameDebugResponseSchema.parse(await res.json());
    expect(sheet.game).toMatchObject({
      id: gameId,
      finished: false,
      mode: "standard",
      startFen: recorded.startFen,
    });
    expect(sheet.game.moves).toEqual(recorded.moves);
    expect(sheet.game.san).toHaveLength(recorded.moves.length);
    // The recorded game opens 1. e3.
    expect(sheet.game.san[0]).toBe("e3");
    expect(sheet.lessons).toHaveLength(recorded.lessons.length);
    expect(sheet.lessons[0]).toMatchObject({
      id: first.id,
      ply: first.ply,
      source: "diagnosis",
      mistake: first.mistake,
      concept: first.concept,
      winBefore: first.winBefore,
      winAfter: first.winAfter,
    });
    // The claims the model reads.
    expect(sheet.lessons[0]!.claims).toHaveLength(diagnosisFacts(first).claims.length);
    expect(sheet.lessons[0]!.claims.length).toBeGreaterThan(0);
    expect(sheet.explanations).toEqual([
      expect.objectContaining({ lessonId: first.id, status: "ready", attempts: 2, inputTokens: 400 }),
    ]);
    expect(sheet.gameExplanation).toBeNull();

    const [ready, malformed] = sheet.calls;
    expect(sheet.calls).toHaveLength(2);
    expect(ready).toMatchObject({
      kind: "diagnosis_explanation",
      lessonId: first.id,
      ply: first.ply,
      status: "ready",
      error: null,
      reply: JSON.stringify(llm.parts),
      model: "claude-opus-5-5",
      promptVersion: 6,
      inputTokens: 400,
      outputTokens: 150,
    });
    expect(malformed).toMatchObject({
      status: "error",
      error: "malformed response",
      reply: "Sorry, I can't answer in JSON.",
    });
    expect(malformed!.system).toContain("chess coach");
    expect(malformed!.prompt).toContain("Facts about the mistake");
    expect(malformed!.durationMs).toBeGreaterThanOrEqual(0);
  });

  it("keeps the calls a game's explanation makes: its lessons' and its coach's notes'", async () => {
    const llm = fakeLlm();
    const { create, explainGame, debug } = await start({ llm, operator: true });
    const gameId = await create(finishedGame());
    expect(await (await explainGame(gameId)).json()).toMatchObject({ status: "ready" });

    const sheet = GameDebugResponseSchema.parse(await (await debug(gameId)).json());
    expect(sheet.calls).toHaveLength(llm.calls);
    expect(sheet.calls).toContainEqual(
      expect.objectContaining({ kind: "game_explanation", lessonId: first.id, promptVersion: 6 }),
    );
    expect(sheet.calls).toContainEqual(
      expect.objectContaining({ kind: "coach_note", lessonId: null, ply: plyOf(recorded.startFen) + 10 }),
    );
    expect(sheet.gameExplanation).toMatchObject({ status: "ready", attempts: 1 });
  });

  it("forgets calls older than 30 days", async () => {
    let at = new Date("2026-12-01T12:00:00Z");
    const llm = fakeLlm();
    const { create, explain, calls } = await start({ llm, operator: true, now: () => at });
    const gameId = await create(newGameBody(recorded));
    await explain(gameId, first.id);
    expect(await calls()).toHaveLength(1);
    at = new Date("2027-01-01T12:00:00Z");
    await explain(gameId, recorded.lessons[1]!.id);
    expect((await calls()).map((c) => c.lessonId)).toEqual([recorded.lessons[1]!.id]);
  });

  it("doesn't show a call older than 30 days, though none has been made since", async () => {
    let at = new Date("2026-12-01T12:00:00Z");
    const { create, explain, debug, calls } = await start({ operator: true, now: () => at });
    const gameId = await create(newGameBody(recorded));
    await explain(gameId, first.id);
    at = new Date("2026-12-30T12:00:00Z");
    expect(GameDebugResponseSchema.parse(await (await debug(gameId)).json()).calls).toHaveLength(1);
    at = new Date("2027-01-01T12:00:00Z");
    expect(GameDebugResponseSchema.parse(await (await debug(gameId)).json()).calls).toEqual([]);
    expect(await calls()).toEqual([]);
  });

  it("shows the sheet when forgetting old calls fails", async () => {
    const { server, create, explain, debug } = await start({ operator: true });
    const gameId = await create(newGameBody(recorded));
    await explain(gameId, first.id);
    vi.spyOn(server.db, "delete").mockImplementation(() => {
      throw new Error("the database went away");
    });
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    onTestFinished(() => {
      vi.restoreAllMocks();
    });
    const res = await debug(gameId);
    expect(res.status).toBe(200);
    expect(GameDebugResponseSchema.parse(await res.json()).calls).toHaveLength(1);
    expect(logged).toHaveBeenCalled();
  });

  it("keeps the calls made before the request fails", async () => {
    const llm = fakeLlm();
    const { server, create, explain, explainGame, calls } = await start({ llm, operator: true });
    const answer = llm.complete;
    // The explanation's own write fails once the model has answered.
    llm.complete = async (req?: LlmRequest) => {
      vi.spyOn(server.db, "update").mockImplementation(() => {
        throw new Error("the database went away");
      });
      return answer(req);
    };
    onTestFinished(() => {
      vi.restoreAllMocks();
    });
    const gameId = await create(newGameBody(recorded));
    expect((await explain(gameId, first.id)).status).toBe(500);
    expect(await calls()).toHaveLength(1);

    vi.restoreAllMocks();
    const finished = await create(finishedGame());
    expect((await explainGame(finished)).status).toBe(500);
    expect(await calls()).toHaveLength(llm.calls);
  });

  it("doesn't show an operator another player's game", async () => {
    const { call, signUp, debug } = await start({ operator: true });
    const other = await signUp("not-the-operator@example.com");
    const res = await call("/api/games", { method: "POST", cookie: other, json: newGameBody(recorded) });
    expect((await debug((await res.json()).id)).status).toBe(404);
  });
});

beforeEach(() => {
  expect(recorded.lessons.length).toBeGreaterThan(1);
});

describe("trusted origins", () => {
  const signUpFrom = async (env: ReturnType<typeof readEnv>, origin: string) => {
    const server = await createServer({ env, llm: null, migrate: true });
    const res = await server.app.request("http://localhost:5178/api/auth/sign-up/email", {
      method: "POST",
      // Better Auth checks the origin when cookies are present (CSRF protection), as they are
      // when a browser already has a session cookie for localhost from another port.
      headers: { "content-type": "application/json", origin, cookie: "better-auth.session_token=stale" },
      body: JSON.stringify({ email: "port@example.com", password: "correct horse battery", name: "Port" }),
    });
    return res.status;
  };

  it("locally, accepts the web dev server on any localhost port", async () => {
    expect(await signUpFrom(readEnv({}), "http://localhost:5178")).toBe(200);
    expect(await signUpFrom(readEnv({}), "http://127.0.0.1:4000")).toBe(200);
  });

  it("locally, still rejects other sites", async () => {
    expect(await signUpFrom(readEnv({}), "https://evil.example")).toBe(403);
    expect(await signUpFrom(readEnv({}), "http://localhost.evil.example:5178")).toBe(403);
  });

  it("in production, only trusts the configured URL", async () => {
    const prod = readEnv({
      VERCEL: "1",
      VERCEL_ENV: "production",
      BETTER_AUTH_URL: "https://chess.example.com",
      BETTER_AUTH_SECRET: "a-long-production-secret-for-tests-0123456789",
    });
    expect(prod.local).toBe(false);
    expect(await signUpFrom(prod, "http://localhost:5178")).toBe(403);
  });
});

describe("the fake LLM (FAKE_LLM=1)", () => {
  const llmEnabledIn = async (vars: Record<string, string>) => {
    const server = await createServer({ env: readEnv({ FAKE_LLM: "1", ...vars }), migrate: true });
    onTestFinished(() => server.close());
    return (await server.app.request("http://localhost/api/config")).json();
  };

  it("answers locally", async () => {
    expect(await llmEnabledIn({})).toMatchObject({ llmEnabled: true });
  });

  const secret = "a-long-production-secret-for-tests-0123456789";
  it.each([
    ["in production", { NODE_ENV: "production", BETTER_AUTH_SECRET: secret }],
    ["in production on Vercel", { VERCEL: "1", VERCEL_ENV: "production", BETTER_AUTH_SECRET: secret }],
    ["on a Vercel preview", { VERCEL: "1", VERCEL_ENV: "preview" }],
    [
      "on a host with PUBLIC_URL set",
      { PUBLIC_URL: "https://chess.example.com", BETTER_AUTH_SECRET: secret },
    ],
  ])("is refused %s", async (_where, vars) => {
    expect(await llmEnabledIn(vars)).toMatchObject({ llmEnabled: false });
  });
});

describe("lesson feedback", () => {
  it("records a rating, replaces it on re-rating, and 404s for other users", async () => {
    const { server, call, signUp } = await setup({ llm: null });
    const cookie = await signUp("rita@example.com");
    const other = await signUp("otto@example.com");
    const game = await (
      await call("/api/games", { method: "POST", cookie, json: newGameBody(recorded) })
    ).json();
    const url = `/api/games/${game.id}/lessons/${recorded.lessons[0]!.id}/feedback`;

    expect(
      (await call(url, { method: "PUT", cookie, json: { rating: -1, comment: "unclear" } })).status,
    ).toBe(200);
    expect((await call(url, { method: "PUT", cookie, json: { rating: 1 } })).status).toBe(200);
    expect((await call(url, { method: "PUT", cookie, json: { rating: 5 } })).status).toBe(400);
    expect((await call(url, { method: "PUT", cookie: other, json: { rating: 1 } })).status).toBe(404);

    const { lessonFeedback } = await import("../src/db/schema.ts");
    const rows = await server.db.select().from(lessonFeedback);
    expect(rows).toHaveLength(1);
    const lesson = diagnosed(recorded.lessons[0]!);
    expect(rows[0]).toMatchObject({ rating: 1, comment: null, feature: `diagnosis:${lesson.mistake}` });
  });

  it("files a rating on a diagnosed lesson with no concept under no principle", async () => {
    const { server, call, signUp } = await setup({ llm: null });
    const cookie = await signUp("nina@example.com");
    const state = structuredClone(recorded);
    const lesson = diagnosed(state.lessons[0]!);
    lesson.concept = null;
    const game = await (
      await call("/api/games", { method: "POST", cookie, json: newGameBody(state) })
    ).json();
    const url = `/api/games/${game.id}/lessons/${lesson.id}/feedback`;
    expect((await call(url, { method: "PUT", cookie, json: { rating: 1 } })).status).toBe(200);

    const { lessonFeedback } = await import("../src/db/schema.ts");
    expect(await server.db.select().from(lessonFeedback)).toMatchObject([
      { feature: `diagnosis:${lesson.mistake}`, principle: null },
    ]);
  });
});

describe("progress", () => {
  it("counts lessons by concept across the user's games", async () => {
    const { call, signUp } = await setup({ llm: null });
    const cookie = await signUp("pia@example.com");
    expect(await (await call("/api/me/progress", { cookie })).json()).toEqual({
      games: 0,
      lessons: 0,
      principles: [],
      trend: { games: [] },
    });

    // Lessons with a concept are counted under it.
    const concept = recorded.lessons.map((l) => diagnosed(l).concept).find((c) => c !== null);
    for (let i = 0; i < 2; i++)
      await call("/api/games", { method: "POST", cookie, json: newGameBody(recorded) });

    const progress = await (await call("/api/me/progress", { cookie })).json();
    expect(progress.games).toBe(2);
    const counted = recorded.lessons.filter(
      (l) => l.status !== "rewound" && diagnosed(l).concept !== null,
    ).length;
    expect(progress.lessons).toBe(2 * counted);
    const first = progress.principles.find(
      (p: { source: string; id: string }) => p.source === "diagnosis" && p.id === concept,
    );
    expect(first.recentGames).toBe(2);
    expect((await call("/api/me/progress")).status).toBe(401);
  });
});

describe("a principle's lessons", () => {
  const counted = recorded.lessons.filter((l) => l.status !== "rewound");
  const withConcept = counted.filter((l) => diagnosed(l).concept !== null);
  const first = withConcept[0];
  if (!first) throw new Error("the recorded game has no lesson with a concept");
  const concept = diagnosed(first).concept;
  const onConcept = counted.filter((l) => diagnosed(l).concept === concept);

  it("lists each game's lessons on it, with its counts as on the progress page", async () => {
    const { call, signUp } = await setup({ llm: null });
    const cookie = await signUp("ida@example.com");
    const finished = { ...newGameBody({ ...recorded, resigned: true }), finished: true };
    const game = await (await call("/api/games", { method: "POST", cookie, json: finished })).json();

    const detail = await (await call(`/api/me/progress/diagnosis/${concept}`, { cookie })).json();
    const progress = await (await call("/api/me/progress", { cookie })).json();
    expect(detail.games).toBe(1);
    expect(detail.progress).toEqual(
      progress.principles.find(
        (p: { source: string; id: string }) => p.source === "diagnosis" && p.id === concept,
      ),
    );
    expect(detail.occurrences).toHaveLength(1);
    expect(detail.occurrences[0].game).toMatchObject({ id: game.id, finished: true, outcome: "lost" });
    expect(detail.occurrences[0].lessons).toEqual(
      onConcept.map((l) => ({
        lesson: expect.objectContaining({ id: l.id, concept }),
        played: playedLine(recorded, l),
        onGameLine: true,
      })),
    );
  });

  it("says which lessons each game had turned off, as the game started with them", async () => {
    const { call, signUp } = await setup({ llm: null });
    const cookie = await signUp("idb@example.com");
    const off = ["chess-teacher/opening/early_queen", "pin"];
    await call("/api/me/settings", { method: "PUT", cookie, json: { disabledLessons: off } });
    const finished = { ...newGameBody({ ...recorded, resigned: true }), finished: true };
    await call("/api/games", { method: "POST", cookie, json: finished });
    await call("/api/me/settings", { method: "PUT", cookie, json: { disabledLessons: [] } });

    const detail = await (await call(`/api/me/progress/diagnosis/${concept}`, { cookie })).json();
    expect(detail.occurrences.map((o: { disabledLessons: string[] }) => o.disabledLessons)).toEqual([off]);
  });

  it("marks a lesson in an earlier try", async () => {
    const { call, signUp } = await setup({ llm: null });
    const cookie = await signUp("jo@example.com");
    // The player went back to just before a later lesson on another concept: what they played
    // first, from there on, is an earlier try. Lessons before it are on the line the game ended on.
    const later = withConcept.filter((l) => diagnosed(l).concept !== concept && l.ply > first.ply).at(-1);
    if (!later) throw new Error("the recorded game has no later lesson on another concept");
    const branched: SessionState = {
      ...recorded,
      moves: recorded.moves.slice(0, later.ply - plyOf(recorded.startFen)),
      lessons: recorded.lessons.map((l) => ({ ...l, line: 0 })),
      line: 1,
      branches: [
        {
          id: 0,
          moves: recorded.moves,
          scores: recorded.scores,
          mateLines: recorded.mateLines,
          modes: recorded.modes,
          bestLines: recorded.bestLines,
        },
      ],
    };
    await call("/api/games", { method: "POST", cookie, json: newGameBody(branched) });

    const flags = async (c: string | null) => {
      const detail = await (await call(`/api/me/progress/diagnosis/${c}`, { cookie })).json();
      const lessons: { lesson: { id: number }; onGameLine: boolean }[] = detail.occurrences[0].lessons;
      return lessons.map((l) => [l.lesson.id, l.onGameLine]);
    };
    const expected = (c: string | null) =>
      counted.filter((l) => diagnosed(l).concept === c).map((l) => [l.id, l.ply < later.ply]);
    // `first` is before where they went back, on the game's line; `later` is in the earlier try.
    expect(await flags(concept)).toEqual(expected(concept));
    expect(await flags(diagnosed(later).concept)).toEqual(expected(diagnosed(later).concept));
  });

  it("is only there for a principle or concept the core knows, and only signed in", async () => {
    const { call, signUp } = await setup({ llm: null });
    const cookie = await signUp("kit@example.com");
    expect((await call("/api/me/progress/diagnosis/not_a_concept", { cookie })).status).toBe(404);
    expect((await call(`/api/me/progress/features/${concept}`, { cookie })).status).toBe(404);
    expect((await call(`/api/me/progress/diagnosis/${concept}`)).status).toBe(401);
  });
});

describe("progress over time", () => {
  const counted = recorded.lessons.filter((l) => l.status !== "rewound");
  const concept = counted.map((l) => diagnosed(l).concept).find((c) => c !== null);
  if (!concept) throw new Error("the recorded game has no lesson with a concept");
  const onConcept = (s: SessionState) =>
    s.lessons.filter((l) => l.status !== "rewound" && diagnosed(l).concept === concept).length;
  const loss = gameLoss(recorded)?.loss;
  if (loss === undefined) throw new Error("the recorded game has no move judged");
  // Not from `gameLoss` itself: the recorded game loses something per move, and not a whole
  // winning chance on average.
  if (!(loss > 0 && loss < 100)) throw new Error(`the recorded game's loss is ${loss}`);
  /** The recorded game as version 11 saved it, before best lines. */
  const v11: Partial<SessionState> = { ...recorded, version: 11 };
  delete v11.bestLines;
  /** The recorded game as version 16 saved it, before take-backs were counted. */
  const v16: Partial<SessionState> = { ...recorded, version: 16 };
  delete v16.takebacks;
  delete v16.undone;
  /** The lessons a game showed during play, and those the player fixed, as its review lists them. */
  const shown = (s: SessionState) => s.lessons.filter((l) => l.status !== "rewound" && l.revealed).length;
  const fixed = (s: SessionState) => s.lessons.filter((l) => l.status === "fixed").length;

  it("has no games on a principle's page for a player with no games", async () => {
    const { call, signUp } = await setup({ llm: null });
    const cookie = await signUp("tre@example.com");
    expect((await (await call(`/api/me/progress/diagnosis/${concept}`, { cookie })).json()).perGame).toEqual(
      [],
    );
  });

  it("says where each game on the trend came from: played here, or the source it was imported from", async () => {
    const { call, signUp } = await setup({ llm: null });
    const cookie = await signUp("trs@example.com");
    const post = async (json: unknown) =>
      (await (await call("/api/games", { method: "POST", cookie, json })).json()).id as string;
    const lichess = await post({
      ...importBody({ playedAt: "2026-01-01T12:00:00.000Z" }),
      source: "lichess",
    });
    const played = await post({ ...newGameBody({ ...recorded, resigned: true }), finished: true });

    const { trend } = await (await call("/api/me/progress", { cookie })).json();
    expect(trend.games.map((g: { id: string; source: string }) => [g.id, g.source])).toEqual([
      [lichess, "lichess"],
      [played, "played"],
    ]);
  });

  it("says how each game ended on both charts, and null for the one still being played", async () => {
    const { call, signUp, server } = await setup({ llm: null });
    const cookie = await signUp("tro@example.com");
    const post = async (json: unknown) =>
      (await (await call("/api/games", { method: "POST", cookie, json })).json()).id as string;
    const ended: [string, string | null][] = [];
    // A source that doesn't say how a game ended leaves it "ended".
    for (const [i, result] of (["won", "lost", "drawn", undefined] as const).entries()) {
      const id = await post({
        ...importBody({ playedAt: `2026-01-0${i + 1}T12:00:00.000Z`, externalId: `pgn:o${i}` }),
        state: { ...recorded, ...(result ? { result } : {}) },
      });
      ended.push([id, result ?? "ended"]);
    }
    const playing = await post(newGameBody(recorded));

    const outcomes = (games: { id: string; outcome: string | null }[]) => games.map((g) => [g.id, g.outcome]);
    const check = async () => {
      const { trend } = await (await call("/api/me/progress", { cookie })).json();
      expect(outcomes(trend.games)).toEqual(ended);
      const { perGame } = await (await call(`/api/me/progress/diagnosis/${concept}`, { cookie })).json();
      expect(outcomes(perGame)).toEqual([...ended, [playing, null]]);
    };
    await check();
    // A game finished before outcomes were kept has its worked out from its save.
    await server.db.update(games).set({ outcome: null });
    await check();
  });

  it("gives each finished standard game's average loss and each game's lessons on a principle, oldest first", async () => {
    const { call, signUp } = await setup({ llm: null });
    const cookie = await signUp("trg@example.com");
    const importing = async (state: Partial<SessionState>, playedAt: string, n: number) =>
      (
        await (
          await call("/api/games", {
            method: "POST",
            cookie,
            json: { ...importBody({ playedAt, externalId: `pgn:${n}`, opponentRating: 1200 + n }), state },
          })
        ).json()
      ).id as string;
    // The recorded game played with two take-backs, whose undone move lost 30 points, and its
    // first lesson shown during the game.
    const firstShown = recorded.lessons.findIndex((l) => l.status === "triggered");
    const undid: SessionState = {
      ...recorded,
      takebacks: 2,
      undone: { loss: 30, judged: 1 },
      lessons: recorded.lessons.map((l, i) => (i === firstShown ? { ...l, revealed: true } : l)),
    };
    const later = await importing(undid, "2026-03-01T12:00:00.000Z", 3);
    const old = await importing(v11, "2026-02-01T12:00:00.000Z", 2);
    const first = await importing(imported, "2026-01-01T12:00:00.000Z", 1);
    const unknown = await importing(v16, "2026-01-15T12:00:00.000Z", 4);
    // Saved after the imports, so newest: neither a test game nor an unfinished one has a loss.
    await call("/api/games", {
      method: "POST",
      cookie,
      json: { ...newGameBody({ ...recorded, resigned: true, mode: "test" }), finished: true },
    });
    const unfinished = (
      await (await call("/api/games", { method: "POST", cookie, json: newGameBody(recorded) })).json()
    ).id as string;

    const { trend } = await (await call("/api/me/progress", { cookie })).json();
    const judged = gameLoss(recorded)?.judged ?? 0;
    expect(trend.games).toEqual([
      {
        id: first,
        source: "pgn",
        date: "2026-01-01T12:00:00.000Z",
        opponentRating: 1201,
        outcome: "lost",
        loss: gameLoss(imported)?.loss,
        rewinds: 0,
        takebacks: 0,
        lessons: shown(imported),
        lessonsFixed: fixed(imported),
        lossWithUndone: gameLoss(imported)?.loss,
      },
      // Saved before take-backs were counted: neither they nor the undone moves are known.
      {
        id: unknown,
        source: "pgn",
        date: "2026-01-15T12:00:00.000Z",
        opponentRating: 1204,
        outcome: "ended",
        loss,
        rewinds: rewindsOf(recorded),
        takebacks: null,
        lessons: shown(recorded),
        lessonsFixed: fixed(recorded),
        lossWithUndone: null,
      },
      {
        id: later,
        source: "pgn",
        date: "2026-03-01T12:00:00.000Z",
        opponentRating: 1203,
        outcome: "ended",
        loss,
        rewinds: rewindsOf(recorded),
        takebacks: 2,
        lessons: shown(recorded) + 1,
        lessonsFixed: fixed(recorded),
        lossWithUndone: (loss * judged + 30) / (judged + 1),
      },
    ]);
    expect(firstShown).toBeGreaterThanOrEqual(0);

    // Every game counted, of any version, finished or not, with or without a lesson on it.
    expect(onConcept(recorded)).toBeGreaterThan(onConcept(imported));
    const { perGame } = await (await call(`/api/me/progress/diagnosis/${concept}`, { cookie })).json();
    expect(perGame.map((g: { id: string; count: number }) => [g.id, g.count])).toEqual([
      [first, onConcept(imported)],
      [unknown, onConcept(recorded)],
      [old, onConcept(recorded)],
      [later, onConcept(recorded)],
      [unfinished, onConcept(recorded)],
    ]);
    expect(perGame[2].date).toBe("2026-02-01T12:00:00.000Z");
  });
});

describe("lessons from pack rules", () => {
  const RULE = "chess-teacher/opening/early_queen";
  const text = {
    "en-GB": { title: "Develop before you bring the queen out", text: "{move} brings your queen out." },
    "en-US": { title: "Develop before you bring out the queen", text: "{move} brings your queen out." },
  };

  /** 1. e4 e5 2. Qh5, which a rule taught after 2... Nc6; and the rule's lesson. */
  async function ruleGame(): Promise<SessionState> {
    const level: Engine = { analyse: () => Promise.resolve([]), play: () => Promise.resolve("b8c6") };
    const rules: RuleJudge = {
      judge: () => [
        {
          rule: RULE,
          packVersion: 1,
          squares: ["h5"],
          facts: {},
          text,
          engine: "ignored",
          maxPerGame: null,
          advice: null,
        },
      ],
    };
    const engines = { analyst: level, opponent: level, rules };
    const s = { ...newSession({ userColour: "w" }), moves: ["e2e4", "e7e5"] };
    const made = await userMove(s, "d1h5", engines);
    return (await opponentMove(made.state, engines)).state;
  }

  it("counts them under their rule, titled by the pack's words in each locale", async () => {
    const { call, signUp } = await setup({ llm: null });
    const cookie = await signUp("rue@example.com");
    await call("/api/games", { method: "POST", cookie, json: newGameBody(await ruleGame()) });
    const progress = await (await call("/api/me/progress", { cookie })).json();
    expect(progress.principles).toEqual([
      {
        source: "rule",
        id: RULE,
        title: { "en-GB": text["en-GB"].title, "en-US": text["en-US"].title },
        lessons: 1,
        fixed: 0,
        recentGames: 1,
      },
    ]);
  });

  it("has a page of its own, at its full id", async () => {
    const { call, signUp } = await setup({ llm: null });
    const cookie = await signUp("rex@example.com");
    const state = await ruleGame();
    await call("/api/games", { method: "POST", cookie, json: newGameBody(state) });
    const res = await call(`/api/me/progress/rule/${encodeURIComponent(RULE)}`, { cookie });
    expect(res.status).toBe(200);
    const detail = await res.json();
    expect(detail.progress).toMatchObject({ source: "rule", id: RULE, lessons: 1 });
    expect(detail.occurrences[0].lessons).toEqual([
      {
        lesson: expect.objectContaining({ source: "rule", rule: RULE }),
        played: ["d1h5", "b8c6"],
        onGameLine: true,
      },
    ]);
    expect((await call("/api/me/progress/rule/not%20a%20rule", { cookie })).status).toBe(404);
  });

  it("refuses a saved rule lesson without its id or its source-locale text", async () => {
    const { call, signUp } = await setup({ llm: null });
    const cookie = await signUp("ros@example.com");
    const state = await ruleGame();
    const broken = (change: Record<string, unknown>) => ({
      ...state,
      lessons: state.lessons.map((l) => ({ ...l, ...change })),
    });
    for (const change of [{ rule: "Not An Id" }, { text: { "en-US": text["en-US"] } }]) {
      const res = await call("/api/games", { method: "POST", cookie, json: newGameBody(broken(change)) });
      expect(res.status).toBe(400);
    }
  });

  it("are rated like any lesson, under their rule", async () => {
    const { server, call, signUp } = await setup({ llm: null });
    const cookie = await signUp("ray@example.com");
    const state = await ruleGame();
    const game = await (
      await call("/api/games", { method: "POST", cookie, json: newGameBody(state) })
    ).json();
    const url = `/api/games/${game.id}/lessons/${state.lessons[0]?.id}/feedback`;
    expect((await call(url, { method: "PUT", cookie, json: { rating: 1 } })).status).toBe(200);
    const { lessonFeedback } = await import("../src/db/schema.ts");
    expect(await server.db.select().from(lessonFeedback)).toMatchObject([
      { feature: "rule", principle: RULE },
    ]);
  });

  it("leave practice while turned off, and come back when on again", async () => {
    const { call, signUp } = await setup({ llm: null });
    const cookie = await signUp("rop@example.com");
    const game = await (
      await call("/api/games", {
        method: "POST",
        cookie,
        json: { ...newGameBody(await ruleGame()), finished: true },
      })
    ).json();
    const practice = async () => (await call("/api/me/practice/next", { cookie })).json();
    const hasLessons = async () => (await (await call("/api/me", { cookie })).json()).hasLessons;
    expect((await practice()).items).toMatchObject([{ gameId: game.id, lesson: { rule: RULE } }]);
    expect(await hasLessons()).toBe(true);

    // Practice scoped to the rule has it too, by the rule's full id.
    const scoped = async (id: string) =>
      (await call(`/api/me/practice/next?${new URLSearchParams({ source: "rule", id })}`, { cookie })).json();
    expect((await scoped(RULE)).items).toMatchObject([{ gameId: game.id, lesson: { rule: RULE } }]);
    expect((await scoped("chess-teacher/opening/same_piece_twice")).items).toEqual([]);

    // Another lesson of its kind turned off leaves it to practise.
    const sibling = { disabledLessons: ["chess-teacher/opening/same_piece_twice"] };
    await call("/api/me/settings", { method: "PUT", cookie, json: sibling });
    expect((await practice()).items).toMatchObject([{ gameId: game.id, lesson: { rule: RULE } }]);

    await call("/api/me/settings", { method: "PUT", cookie, json: { disabledLessons: [RULE] } });
    expect(await practice()).toMatchObject({ items: [], positions: 0, nextDue: null });
    expect(await hasLessons()).toBe(false);
    // Progress and the review keep the lessons the player had.
    expect((await (await call("/api/me/progress", { cookie })).json()).lessons).toBe(1);

    await call("/api/me/settings", { method: "PUT", cookie, json: { disabledLessons: [] } });
    expect((await practice()).items).toMatchObject([{ gameId: game.id, lesson: { rule: RULE } }]);
  });

  it("get no coach's explanation, and spend nothing: the pack's text is the lesson", async () => {
    const llm = fakeLlm();
    const { call, signUp } = await setup({ llm });
    const cookie = await signUp("roy@example.com");
    const state = await ruleGame();
    const game = await (
      await call("/api/games", { method: "POST", cookie, json: newGameBody(state) })
    ).json();
    const url = `/api/games/${game.id}/lessons/${state.lessons[0]?.id}/explanation`;
    const res = await (await call(url, { method: "POST", cookie, json: EN_GB })).json();
    expect(res).toMatchObject({ status: "unavailable", coachedGamesRemaining: 30 });
    expect(llm.calls).toBe(0);
  });
});

describe("AI prompt facts", () => {
  it("gives the moves really played apart from the engine's predictions", async () => {
    const { diagnosisPromptFacts, DIAGNOSIS_PROMPT } = await import("../src/explain.ts");
    const { diagnosisFacts } = await import("@chess-teacher/core");
    const f = diagnosisPromptFacts(
      diagnosisFacts(diagnosed(recorded.lessons[0]!)),
      {
        movesPlayed: "15. e4 dxe4 16. fxe4",
        trigger: { kind: "losing_material" },
      },
      CONCEPT_IDS,
    );
    expect(f).toMatchObject({
      moves_played_in_the_game: "15. e4 dxe4 16. fxe4",
      what_happened_in_the_game: "You're about to lose material.",
    });
    expect(f).toHaveProperty("predicted_continuation_after_your_move");
    expect(f).not.toHaveProperty("your_line");
    expect(DIAGNOSIS_PROMPT).toMatch(/has NOT happened/);
  });

  it("words the verified facts and the concepts in en-GB from the catalogue", async () => {
    const { diagnosisPromptFacts } = await import("../src/explain.ts");
    const { diagnosisFacts } = await import("@chess-teacher/core");
    const f = diagnosisPromptFacts(
      diagnosisFacts(diagnosed(recorded.lessons[0]!)),
      {
        movesPlayed: "",
        trigger: null,
      },
      CONCEPT_IDS,
    );
    for (const value of [...f.verified_facts, ...f.concepts.map((c) => c.name)]) {
      expect(typeof value).toBe("string");
      expect(value).not.toBe("");
    }
  });

  it("still words the facts of a lesson saved before diagnosis", async () => {
    const { promptFacts } = await import("../src/explain.ts");
    const { facts } = await import("@chess-teacher/core");
    const f = promptFacts(facts(featureLesson()), { movesPlayed: "", trigger: null });
    for (const value of [f.key_factor, f.before_your_move, f.end_of_your_line, f.principle.title]) {
      expect(typeof value).toBe("string");
      expect(value).not.toBe("");
    }
  });
});

describe("explanation language", () => {
  const capture = () => {
    const llm = fakeLlm();
    const seen: { system?: string; user?: string } = {};
    const create = llm.complete;
    llm.complete = async (b?: LlmRequest) => {
      Object.assign(seen, b);
      return create();
    };
    return { llm, seen };
  };

  it("asks the model to write in the player's locale", async () => {
    const { llm, seen } = capture();
    const { call, signUp } = await setup({ llm });
    const cookie = await signUp("una@example.com");
    const game = await (
      await call("/api/games", { method: "POST", cookie, json: newGameBody(recorded) })
    ).json();
    const url = `/api/games/${game.id}/lessons/${recorded.lessons[0]!.id}/explanation`;
    await call(url, { method: "POST", cookie, json: { locale: "en-US" } });
    expect(seen.system).toMatch(/American English \(en-US\)/);
  });

  it("tells the model the moves really played since the lesson's move", async () => {
    const { llm, seen } = capture();
    const { call, signUp } = await setup({ llm });
    const cookie = await signUp("ola@example.com");
    const game = await (
      await call("/api/games", { method: "POST", cookie, json: newGameBody(recorded) })
    ).json();
    const lesson = recorded.lessons[0]!;
    await call(`/api/games/${game.id}/lessons/${lesson.id}/explanation`, {
      method: "POST",
      cookie,
      json: EN_GB,
    });
    const { playedLine, variationSan } = await import("@chess-teacher/core");
    const played = variationSan(lesson.fenBefore, playedLine(recorded, lesson));
    const sent = seen.user ?? "";
    expect(JSON.parse(sent.replace(/^[^{]*/, ""))).toMatchObject({ moves_played_in_the_game: played });
  });

  it("falls back to en-GB for a locale we don't ship", async () => {
    const { llm, seen } = capture();
    const { call, signUp } = await setup({ llm });
    const cookie = await signUp("vic@example.com");
    const game = await (
      await call("/api/games", { method: "POST", cookie, json: newGameBody(recorded) })
    ).json();
    const url = `/api/games/${game.id}/lessons/${recorded.lessons[0]!.id}/explanation`;
    await call(url, { method: "POST", cookie, json: { locale: "tlh" } });
    expect(seen.system).toMatch(/British English \(en-GB\)/);
  });

  it("explains lessons from games saved before lesson text was data", async () => {
    const llm = fakeLlm();
    const { call, signUp } = await setup({ llm });
    const cookie = await signUp("wes@example.com");
    // Version 1 kept details and triggers as English text, and lessons didn't say their source.
    const { trigger, ...lesson } = featureLesson();
    const v1 = {
      ...newSession({ userColour: "w" }),
      moves: ["e2e4", "e7e5", "f1a6", "b8a6"],
      version: 1,
      lessons: [
        {
          ...lesson,
          source: undefined,
          baselineDetail: "material balance +0",
          userDetail: "material balance -3",
          bestDetail: "material balance +0",
          triggerText: trigger ? "You've lost a bishop: you're 3 pawns worse off than before." : "",
        },
      ],
    };
    const game = await (
      await call("/api/games", { method: "POST", cookie, json: newGameBody(v1 as never) })
    ).json();
    const res = await (
      await call(`/api/games/${game.id}/lessons/${lesson.id}/explanation`, {
        method: "POST",
        cookie,
        json: EN_GB,
      })
    ).json();
    expect(res.status).toBe("ready");
  });
});

describe("errors", () => {
  it("are codes, for the client to word in the player's language", async () => {
    const { call, signUp } = await setup();
    const cookie = await signUp("xan@example.com");
    expect(await (await call("/api/me")).json()).toEqual({ error: "not_signed_in" });
    const illegal = { ...newSession({ userColour: "w" }), moves: ["e2e5"] };
    expect(
      await (await call("/api/games", { method: "POST", cookie, json: newGameBody(illegal) })).json(),
    ).toEqual({ error: "illegal_move" });
    expect(
      await (await call("/api/games", { method: "POST", cookie, json: { nonsense: true } })).json(),
    ).toEqual({
      error: "invalid_request",
    });
    expect(await (await call("/api/games/00000000-0000-0000-0000-000000000000", { cookie })).json()).toEqual({
      error: "not_found",
    });
  });

  it("a body that is not JSON is an invalid request, not a server error", async () => {
    const { call, signUp } = await setup();
    const cookie = await signUp("yan@example.com");
    const logged = vi.spyOn(console, "error");
    onTestFinished(() => logged.mockRestore());
    const malformed = { cookie, headers: { "content-type": "application/json" }, body: "{" };
    for (const [method, path] of [
      ["POST", "/api/games"],
      ["POST", "/api/me/player-names"],
    ]) {
      const res = await call(path, { method, ...malformed });
      expect([path, res.status]).toEqual([path, 400]);
      expect(await res.json()).toEqual({ error: "invalid_request" });
    }
    expect(logged).not.toHaveBeenCalled();
  });
});

describe("structured explanations", () => {
  it("treats a reply that isn't the three-part JSON as an error, and doesn't charge", async () => {
    const llm = fakeLlm();
    (llm as unknown as { parts: unknown }).parts = "just a paragraph";
    const { call, signUp } = await setup({ llm });
    const cookie = await signUp("sal@example.com");
    const game = await (
      await call("/api/games", { method: "POST", cookie, json: newGameBody(recorded) })
    ).json();
    const res = await (
      await call(`/api/games/${game.id}/lessons/${recorded.lessons[0]!.id}/explanation`, {
        method: "POST",
        cookie,
        json: EN_GB,
      })
    ).json();
    expect(res).toEqual({ status: "error", coachedGamesRemaining: 30, canRetry: true });
  });

  it("asks the API for the three-part structure", async () => {
    let body: { schema?: { properties?: object } } = {};
    const llm = fakeLlm();
    const create = llm.complete;
    llm.complete = async (b?: LlmRequest) => {
      body = b as typeof body;
      return create();
    };
    const { explainDiagnosis } = await import("../src/explain.ts");
    const { diagnosisFacts } = await import("@chess-teacher/core");
    const r = await explainDiagnosis(
      llm as never,
      "claude-opus-5-5",
      diagnosisFacts(diagnosed(recorded.lessons[0]!)),
      { movesPlayed: "", trigger: null },
      [],
      "en-GB",
      null,
    );
    expect(Object.keys(body.schema?.properties ?? {})).toEqual(
      expect.arrayContaining(["headline", "what_it_allowed", "why_better"]),
    );
    expect(r.parts?.headline).toBe("Your move left a weakness");
  });
});

describe("practice", () => {
  const DAY = 24 * 60 * 60 * 1000;
  const practisable = recorded.lessons.filter(isPractisable);
  const finishedGame = { ...newGameBody({ ...recorded, resigned: true }), finished: true };

  /** A server whose clock the test moves on. */
  async function practising(email: string) {
    const clock = { at: Date.UTC(2026, 11, 2, 9) };
    const { server, call, signUp } = await setup({ llm: null, now: () => new Date(clock.at) });
    const cookie = await signUp(email);
    const next = async (query = "") => (await call(`/api/me/practice/next${query}`, { cookie })).json();
    const report = (id: string, result: string) =>
      call(`/api/me/practice/${id}/result`, { method: "POST", cookie, json: { result } });
    return { call, cookie, clock, db: server.db, next, report, signUp };
  }

  it("is offered once a finished game has a lesson, and not for a game still being played", async () => {
    const { call, cookie, next } = await practising("pat@example.com");
    const hasLessons = async () => (await (await call("/api/me", { cookie })).json()).hasLessons;
    expect(await hasLessons()).toBe(false);
    expect(await next()).toEqual({ items: [], positions: 0, nextDue: null });

    await call("/api/games", { method: "POST", cookie, json: newGameBody(recorded) });
    expect(await hasLessons()).toBe(false);
    expect((await next()).positions).toBe(0);

    await call("/api/games", { method: "POST", cookie, json: finishedGame });
    expect(await hasLessons()).toBe(true);
    expect((await next()).positions).toBe(practisable.length);
  });

  it("leaves out the lessons of a concept turned off, and brings them back when it is on again", async () => {
    const { call, cookie, next } = await practising("pac@example.com");
    const concepts = [...new Set(practisable.flatMap((l) => diagnosed(l).concept ?? []))];
    const [first, ...others] = concepts;
    if (!first || others.length === 0) throw new Error("expected lessons on two concepts or more");
    const off = (disabledLessons: string[]) =>
      call("/api/me/settings", { method: "PUT", cookie, json: { disabledLessons } });
    const hasLessons = async () => (await (await call("/api/me", { cookie })).json()).hasLessons;
    await call("/api/games", { method: "POST", cookie, json: finishedGame });

    // One concept off leaves the others' lessons to practise.
    await off([first]);
    const shown = practisable.filter((l) => diagnosed(l).concept !== first).length;
    expect((await next()).positions).toBe(shown);
    expect(await hasLessons()).toBe(true);

    await off(concepts);
    expect(await next()).toEqual({ items: [], positions: 0, nextDue: null });
    expect(await hasLessons()).toBe(false);
    // Progress keeps the lessons the player had.
    expect((await (await call("/api/me/progress", { cookie })).json()).lessons).toBe(recorded.lessons.length);

    await off([]);
    expect((await next()).positions).toBe(practisable.length);
  });

  it("isn't offered for a lesson whose move was already the best one", async () => {
    const { call, cookie, next } = await practising("ned@example.com");
    const lessons = recorded.lessons.map((l) => ({ ...l, bestMove: l.userMove }));
    expect(lessons.some(isPractisable)).toBe(false);
    const json = { ...newGameBody({ ...recorded, lessons, resigned: true }), finished: true };
    expect((await call("/api/games", { method: "POST", cookie, json })).status).toBe(201);
    expect((await (await call("/api/me", { cookie })).json()).hasLessons).toBe(false);
    expect(await next()).toEqual({ items: [], positions: 0, nextDue: null });
  });

  it("only looks as far back as progress does, counting games still being played", async () => {
    const { call, cookie, next } = await practising("oli@example.com");
    await call("/api/games", { method: "POST", cookie, json: finishedGame });
    for (let i = 0; i < PROGRESS_GAMES; i++)
      await call("/api/games", { method: "POST", cookie, json: newGameBody() });
    expect((await (await call("/api/me", { cookie })).json()).hasLessons).toBe(false);
    expect(await next()).toEqual({ items: [], positions: 0, nextDue: null });
  });

  it("serves a session of the positions before the mistakes, each with the moves that led there", async () => {
    const { call, cookie, next } = await practising("quin@example.com");
    const game = await (await call("/api/games", { method: "POST", cookie, json: finishedGame })).json();
    const session = await next();
    expect(session.items).toHaveLength(Math.min(PRACTICE_SESSION_SIZE, practisable.length));
    for (const item of session.items) {
      const lesson = practisable.find((l) => l.id === item.lesson.id);
      expect(item.gameId).toBe(game.id);
      expect(item.lesson).toMatchObject({ fenBefore: lesson?.fenBefore, userMove: lesson?.userMove });
      expect(item.history).toEqual(lesson && practiceHistory(recorded, lesson));
    }
    expect(new Set(session.items.map((i: { id: string }) => i.id)).size).toBe(session.items.length);
  });

  it("brings a position back later once solved, and soon once missed", async () => {
    const { call, cookie, clock, next, report } = await practising("rae@example.com");
    await call("/api/games", { method: "POST", cookie, json: finishedGame });
    const [solved, missed] = (await next()).items;

    const res = await report(solved.id, "first_try");
    expect(res.status).toBe(200);
    expect(new Date((await res.json()).dueAt).getTime()).toBe(clock.at + DAY);
    expect((await report(missed.id, "missed")).status).toBe(200);

    const served = async () => (await next()).items.map((i: { id: string }) => i.id);
    expect(await served()).not.toContain(solved.id);
    expect(await served()).not.toContain(missed.id);
    clock.at += 60 * 60 * 1000;
    expect(await served()).toContain(missed.id);
    expect(await served()).not.toContain(solved.id);
    clock.at += DAY;
    expect(await served()).toContain(solved.id);
  });

  it("says when the next position is due when none is due now", async () => {
    const { call, cookie, next, report } = await practising("sol@example.com");
    await call("/api/games", { method: "POST", cookie, json: finishedGame });
    for (let session = await next(); session.items.length > 0; session = await next()) {
      for (const item of session.items) await report(item.id, "first_try");
    }
    const done = await next();
    expect(done.items).toEqual([]);
    expect(done.positions).toBe(practisable.length);
    expect(done.nextDue).not.toBeNull();
  });

  it("scoped to one lesson, serves only that lesson's positions, and all of them", async () => {
    const { call, cookie, next } = await practising("lea@example.com");
    await call("/api/games", { method: "POST", cookie, json: finishedGame });
    const concepts = [...new Set(practisable.flatMap((l) => diagnosed(l).concept ?? []))];
    expect(concepts.length).toBeGreaterThan(1);
    for (const concept of concepts) {
      const ids = practisable.filter((l) => diagnosed(l).concept === concept).map((l) => l.id);
      const session = await next(`?source=diagnosis&id=${concept}`);
      expect(session.positions).toBe(ids.length);
      expect(session.items).toHaveLength(Math.min(PRACTICE_SESSION_SIZE, ids.length));
      for (const item of session.items) expect(ids).toContain(item.lesson.id);
    }
    // Unscoped practice still has them all.
    expect((await next()).positions).toBe(practisable.length);
  });

  it("scoped to one lesson, keeps to its schedule and says when its next position is due", async () => {
    const { call, cookie, clock, next, report } = await practising("lou@example.com");
    await call("/api/games", { method: "POST", cookie, json: finishedGame });
    const concept = practisable.map((l) => diagnosed(l).concept).find((c) => c !== null);
    const query = `?source=diagnosis&id=${concept}`;
    const { positions } = await next(query);
    for (let session = await next(query); session.items.length > 0; session = await next(query)) {
      for (const item of session.items) await report(item.id, "first_try");
    }
    // The other lessons' positions, due now, don't count towards when this one's come back.
    expect(await next(query)).toEqual({
      items: [],
      positions,
      nextDue: new Date(clock.at + DAY).toISOString(),
    });
    expect((await next()).items.length).toBeGreaterThan(0);
  });

  it("scoped to a lesson turned off, or one the player hasn't had, has nothing to practise", async () => {
    const { call, cookie, next } = await practising("lil@example.com");
    await call("/api/games", { method: "POST", cookie, json: finishedGame });
    const none = { items: [], positions: 0, nextDue: null };
    const concept = practisable.map((l) => diagnosed(l).concept).find((c) => c !== null);
    // The same id is another lesson under another source.
    expect(await next(`?source=features&id=${concept}`)).toEqual(none);
    expect(await next("?source=diagnosis&id=no_such_lesson")).toEqual(none);
    await call("/api/me/settings", { method: "PUT", cookie, json: { disabledLessons: [concept] } });
    expect(await next(`?source=diagnosis&id=${concept}`)).toEqual(none);
  });

  it.each(["?source=diagnosis", "?id=lost_time", "?source=nowhere&id=lost_time", "?source=rule&id="])(
    "refuses a scope that doesn't name a lesson: %s",
    async (query) => {
      const { call, cookie } = await practising("lyn@example.com");
      const res = await call(`/api/me/practice/next${query}`, { cookie });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: "invalid_request" });
    },
  );

  describe("the summary of what is due", () => {
    /** The positions `practice/next` would serve, session after session, found on their first try. */
    async function drain(p: Awaited<ReturnType<typeof practising>>) {
      let served = 0;
      for (let session = await p.next(); session.items.length > 0; session = await p.next()) {
        served += session.items.length;
        for (const item of session.items) await p.report(item.id, "first_try");
      }
      return served;
    }
    const dueFor = async ({ call, cookie }: Awaited<ReturnType<typeof practising>>) =>
      (await (await call("/api/me/practice/summary", { cookie })).json()).due;

    it("is zero for a new player, and for a game still being played", async () => {
      const p = await practising("sam@example.com");
      expect(await dueFor(p)).toBe(0);
      await p.call("/api/games", { method: "POST", cookie: p.cookie, json: newGameBody(recorded) });
      expect(await dueFor(p)).toBe(0);
    });

    // A lesson becomes a practice item only when `practice/next` first offers it, due at once. So
    // the summary counts a lesson with no item yet as due, and leaves making the item to `next`.
    it("counts lessons not offered yet as due, without making practice items of them", async () => {
      const p = await practising("sid@example.com");
      await p.call("/api/games", { method: "POST", cookie: p.cookie, json: finishedGame });
      const { practiceItems } = await import("../src/db/schema.ts");
      expect(await dueFor(p)).toBe(practisable.length);
      expect(await p.db.select().from(practiceItems)).toEqual([]);
      expect(await drain(p)).toBe(practisable.length);
    });

    it("counts what practice would serve as positions are done and come back", async () => {
      const p = await practising("sue@example.com");
      await p.call("/api/games", { method: "POST", cookie: p.cookie, json: finishedGame });
      const [solved, missed] = (await p.next()).items;
      await p.report(solved.id, "first_try");
      await p.report(missed.id, "missed");
      expect(await dueFor(p)).toBe(practisable.length - 2);
      p.clock.at += 60 * 60 * 1000;
      expect(await dueFor(p)).toBe(practisable.length - 1);
      expect(await drain(p)).toBe(practisable.length - 1);
      expect(await dueFor(p)).toBe(0);
      p.clock.at += DAY;
      expect(await dueFor(p)).toBe(practisable.length);
    });

    it("leaves out the lessons turned off, as practice does", async () => {
      const p = await practising("sky@example.com");
      await p.call("/api/games", { method: "POST", cookie: p.cookie, json: finishedGame });
      const concept = practisable.map((l) => diagnosed(l).concept).find((c) => c !== null);
      await p.call("/api/me/settings", {
        method: "PUT",
        cookie: p.cookie,
        json: { disabledLessons: [concept] },
      });
      const due = await dueFor(p);
      expect(due).toBe(practisable.filter((l) => diagnosed(l).concept !== concept).length);
      expect(due).toBe((await p.next()).positions);
    });

    it("is each player's own, and needs signing in", async () => {
      const p = await practising("stu@example.com");
      await p.call("/api/games", { method: "POST", cookie: p.cookie, json: finishedGame });
      const other = await p.signUp("una@example.com");
      expect(await dueFor({ ...p, cookie: other })).toBe(0);
      expect((await p.call("/api/me/practice/summary")).status).toBe(401);
    });
  });

  it("refuses a result it can't record, and keeps each user's positions private", async () => {
    const { call, cookie, next, report, signUp } = await practising("tam@example.com");
    await call("/api/games", { method: "POST", cookie, json: finishedGame });
    const [item] = (await next()).items;
    expect((await report(item.id, "nearly")).status).toBe(400);
    expect((await report("not-an-id", "missed")).status).toBe(404);
    // Hex and dashes of a UUID's length, but not a UUID: the database would refuse to read it.
    expect((await report("a".repeat(36), "missed")).status).toBe(404);

    const other = await signUp("uma@example.com");
    const theirs = await call(`/api/me/practice/${item.id}/result`, {
      method: "POST",
      cookie: other,
      json: { result: "missed" },
    });
    expect(theirs.status).toBe(404);
    expect((await (await call("/api/me/practice/next", { cookie: other })).json()).items).toEqual([]);
    expect((await call("/api/me/practice/next")).status).toBe(401);
  });
});
