/**
 * The HTTP API (Hono). Platform-independent: served by @hono/node-server locally and by a
 * Vercel Function in production. Everything lives under /api.
 */

import {
  CheckImportedBody,
  CreateGameBody,
  ExplanationBody,
  FeedbackBody,
  GameExplanationBody,
  FetchGamesBody,
  GamesQuery,
  IMPORTED_SOURCES,
  isImportedGame,
  isImportedSource,
  LISTED_OPENING_FAMILIES,
  PlayerNameBody,
  PracticeResultBody,
  SaveGameBody,
} from "@chess-teacher/contract";
import type {
  ApiError,
  ApiErrorCode,
  CheckImportedResponse,
  ConfigResponse,
  ExplanationResponse,
  FetchGamesResponse,
  GameExplanationResponse,
  GameRecord,
  GameSource,
  GameSummary,
  MeResponse,
  OkResponse,
  OpeningFamiliesResponse,
  PlayerNamesResponse,
  PracticeResponse,
  PracticeResultResponse,
  PrincipleDetailResponse,
  ProgressResponse,
  RememberPlayerNameResponse,
  SaveGameResponse,
} from "@chess-teacher/contract";
import {
  Game,
  diagnosisFacts,
  facts,
  identifyOpening,
  isGameFen,
  loadOpeningBook,
  PLAYED_AHEAD_MS,
  playedLine,
  practiceBatch,
  PRACTICE_SESSION_SIZE,
  schedulePractice,
  upgradeSession,
  variationSan,
  type Lesson,
  type OpeningBook,
  type SavedSessionState,
} from "@chess-teacher/core";
import { baseLocale, isLocale } from "@chess-teacher/lesson-text";
import { zValidator as validator } from "@hono/zod-validator";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  notExists,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import type { Auth } from "./auth.ts";
import type { Db } from "./db/client.ts";
import {
  coachedGames,
  explanations,
  gameColumns,
  gameExplanations,
  gameDate,
  games,
  type GameRow,
  lessonFeedback,
  playerNames,
  practiceItems,
} from "./db/schema.ts";
import { practisableOf } from "./practice.ts";
import {
  isPrinciple,
  outcomeOf,
  principleDetailOf,
  progressOf,
  PROGRESS_GAMES,
  summaryOf,
} from "./progress.ts";
import type { Env } from "./env.ts";
import { PROMPT_VERSION, explainDiagnosis, explainLesson, parseParts, type LlmClient } from "./explain.ts";
import { explainGame, mergeExplanation, NOTE_PROMPT_VERSION } from "./game-explanation.ts";
import { FETCH_LIMITS, SiteError, fetchRecentGames, type FetchLimits } from "./sites.ts";

export interface AppDeps {
  db: Db;
  auth: Auth;
  env: Env;
  /** null → AI explanations are off. */
  llm: LlmClient | null;
  now?: () => Date;
  /** How long fetching games from a site may take; tests shorten it. */
  fetchLimits?: FetchLimits;
  /** Where the opening table comes from; tests make it fail. */
  openingBook?: () => Promise<OpeningBook>;
}

type Vars = { Variables: { userId: string; user: { id: string; name: string; email: string } } };

const PENDING_TIMEOUT_MS = 2 * 60 * 1000;
/** The most names remembered for a player: more than anyone plays under, and a bound on the table. */
const MAX_PLAYER_NAMES = 100;
/**
 * Times one lesson's explanation may be written. The client tries three times on its own (a
 * request and two retries) and the player can ask for one more round; past that the facts
 * stand alone, so a lesson the coach keeps failing on can't keep spending.
 */
const MAX_ATTEMPTS = 6;
const FAILED = ["error", "rejected"];
/**
 * Times one game's explanation may be written: the first, then retries of a failed one and
 * regenerations, as each can spend on a dozen calls to the model.
 */
const MAX_GAME_ATTEMPTS = 3;

/** Errors are codes; the client words them in the player's language. */
const failure = (error: ApiErrorCode, extra: Omit<ApiError, "error"> = {}): ApiError => ({ error, ...extra });

/** Request validation that answers with an error code, not Zod's English issues. */
const zValidator = <T extends Parameters<typeof validator>[1]>(target: "json" | "query", schema: T) =>
  validator(target, schema, (result, c) => {
    if (!result.success) return c.json(failure("invalid_request"), 400);
  });

export function createApp(deps: AppDeps) {
  const { db, auth, env, llm } = deps;
  const now = deps.now ?? (() => new Date());
  const fetchLimits = deps.fetchLimits ?? FETCH_LIMITS;
  const openingBook = deps.openingBook ?? loadOpeningBook;
  /** The month a time counts in, for the coached games allowance: "2026-11". */
  const periodOf = (at: Date) => at.toISOString().slice(0, 7);
  const period = () => periodOf(now());
  /** When the month `at` counts in began. */
  const startOfMonth = (at: Date) => new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1));

  const app = new Hono<Vars>().basePath("/api");

  app.onError((err, c) => {
    // Hono's validator throws a 400 for a body that is not JSON, before our hook can answer it.
    // The player's request is at fault, not the server: say so, without hono's English message.
    if (err instanceof HTTPException && err.status === 400) return c.json(failure("invalid_request"), 400);
    console.error(err);
    return c.json(failure("internal"), 500);
  });

  app.get("/health", (c) => c.json<OkResponse>({ ok: true }));

  app.get("/config", (c) => c.json<ConfigResponse>({ googleEnabled: !!env.google, llmEnabled: !!llm }));

  // Better Auth handles everything under /api/auth.
  app.on(["GET", "POST"], "/auth/*", (c) => auth.handler(c.req.raw));

  const requireUser = createMiddleware<Vars>(async (c, next) => {
    const s = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!s) return c.json(failure("not_signed_in"), 401);
    c.set("userId", s.user.id);
    c.set("user", { id: s.user.id, name: s.user.name, email: s.user.email });
    await next();
  });
  app.use("/me", requireUser);
  app.use("/me/*", requireUser);
  app.use("/games", requireUser);
  app.use("/games/*", requireUser);
  app.use("/import/*", requireUser);
  const limit = bodyLimit({ maxSize: 512 * 1024, onError: (c) => c.json(failure("game_too_large"), 413) });

  // ------------------------------------------------------------------ helpers

  /** Coached games this month. */
  async function usedThisMonth(userId: string): Promise<number> {
    const [row] = await db
      .select({ used: count() })
      .from(coachedGames)
      .where(and(eq(coachedGames.userId, userId), eq(coachedGames.period, period())));
    return row?.used ?? 0;
  }

  async function coachedThisMonth(userId: string, gameId: string): Promise<boolean> {
    const [row] = await db
      .select({ gameId: coachedGames.gameId })
      .from(coachedGames)
      .where(
        and(
          eq(coachedGames.userId, userId),
          eq(coachedGames.period, period()),
          eq(coachedGames.gameId, gameId),
        ),
      );
    return !!row;
  }

  const remaining = (used: number) => Math.max(0, env.coachedGamesPerMonth - used);

  /**
   * Moves must be legal from the start position, on every line; the server can check that much.
   * Each line has its own id, the line being played the latest, and every lesson is on one of them.
   * Only an imported game records how it ended (`result`), and only when the board didn't decide.
   * Only a game played here can be a test game: an imported one was played elsewhere.
   */
  function checkGame(state: CreateGameBody["state"], source: GameSource): ApiErrorCode | null {
    const line = state.line ?? 0;
    const branches = state.branches ?? [];
    const ids = new Set([line, ...branches.map((b) => b.id)]);
    if (ids.size !== branches.length + 1 || branches.some((b) => b.id > line)) return "invalid_request";
    if (state.lessons.some((l) => l.line !== undefined && !ids.has(l.line))) return "invalid_request";
    // The core measures these positions and would refuse one that isn't a position a game can be in.
    const fens = [...state.lessons.map((l) => l.fenBefore), ...(state.analysis ? [state.analysis.fen] : [])];
    if (!fens.every(isGameFen)) return "invalid_request";
    if (state.mode === "test" && isImportedSource(source)) return "invalid_request";
    try {
      for (const moves of branches.map((b) => b.moves)) new Game(state.startFen, moves);
      const game = new Game(state.startFen, state.moves);
      if (state.result !== undefined && (!isImportedSource(source) || game.isGameOver()))
        return "invalid_request";
      return null;
    } catch {
      return "illegal_move";
    }
  }

  const toRecord = (row: GameRow): GameRecord => ({
    id: row.id,
    source: row.source,
    externalId: row.externalId,
    state: row.state as GameRecord["state"],
    stateVersion: row.stateVersion,
    opponentRating: row.opponentRating,
    reveal: row.reveal as GameRecord["reveal"],
    finished: row.finished,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    playedAt: row.playedAt?.toISOString() ?? null,
    playedTimeKnown: row.playedTimeKnown,
  });

  // Postgres refuses to compare a uuid column with a string that isn't one, so check first.
  const isUuid = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

  async function ownGame(userId: string, id: string) {
    if (!isUuid(id)) return null;
    const [row] = await db
      .select(gameColumns)
      .from(games)
      .where(and(eq(games.id, id), eq(games.userId, userId)));
    return row ?? null;
  }

  // ------------------------------------------------------------------ me

  /**
   * The user's recent games, newest first by their date: the ones progress counts and practice
   * draws on. An imported game counts as of when it was played, so importing old games doesn't
   * push out the games played lately. Not test games: the player played those to see how they
   * do, not to learn from (as the game's record says, whatever a request says).
   */
  const recentGames = (userId: string) =>
    db
      .select(gameColumns)
      .from(games)
      .where(and(eq(games.userId, userId), eq(games.mode, "standard")))
      .orderBy(desc(gameDate))
      .limit(PROGRESS_GAMES);

  app.get("/me", async (c) => {
    const [used, lessons] = await Promise.all([
      usedThisMonth(c.get("userId")),
      recentGames(c.get("userId")).then((rows) => practisableOf(rows).length > 0),
    ]);
    return c.json<MeResponse>({
      user: c.get("user"),
      coachedGames: {
        enabled: !!llm,
        used,
        limit: env.coachedGamesPerMonth,
        remaining: remaining(used),
      },
      hasLessons: lessons,
    });
  });

  /** Lessons by principle or concept across the user's recent games (most common first). */
  app.get("/me/progress", async (c) =>
    c.json<ProgressResponse>(progressOf(await recentGames(c.get("userId")))),
  );

  /** One principle (`/features/:id` or `/diagnosis/:id`): its counts and the lessons behind them. */
  app.get("/me/progress/:source/:id", async (c) => {
    const { source, id } = c.req.param();
    if (!isPrinciple(source, id)) return c.json(failure("not_found"), 404);
    return c.json<PrincipleDetailResponse>(principleDetailOf(await recentGames(c.get("userId")), source, id));
  });

  // ------------------------------------------------------------------ player names

  /** The names the user played under on other sites, oldest first. */
  app.get("/me/player-names", async (c) => {
    const rows = await db
      .select({ service: playerNames.service, name: playerNames.name })
      .from(playerNames)
      .where(eq(playerNames.userId, c.get("userId")))
      .orderBy(playerNames.createdAt, playerNames.id);
    return c.json<PlayerNamesResponse>(rows);
  });

  /**
   * Remembers a name the user played under on a site; asking again is no error. The account's own
   * name already chooses their side, so it isn't stored; nor is one past the first 100.
   */
  app.post("/me/player-names", zValidator("json", PlayerNameBody), async (c) => {
    const { service, name } = c.req.valid("json");
    if (name.toLowerCase() === c.get("user").name.trim().toLowerCase())
      return c.json<RememberPlayerNameResponse>({ created: false });
    const [known] = await db
      .select({ names: count() })
      .from(playerNames)
      .where(eq(playerNames.userId, c.get("userId")));
    if ((known?.names ?? 0) >= MAX_PLAYER_NAMES)
      return c.json<RememberPlayerNameResponse>({ created: false });
    const rows = await db
      .insert(playerNames)
      .values({ userId: c.get("userId"), service, name })
      .onConflictDoNothing()
      .returning({ id: playerNames.id });
    return c.json<RememberPlayerNameResponse>({ created: rows.length > 0 });
  });

  /** Forgets a name the user played under on a site (`?service=&name=`); forgetting it again is no error. */
  app.delete("/me/player-names", zValidator("query", PlayerNameBody), async (c) => {
    const { service, name } = c.req.valid("query");
    await db
      .delete(playerNames)
      .where(
        and(
          eq(playerNames.userId, c.get("userId")),
          eq(playerNames.service, service),
          sql`lower(${playerNames.name}) = lower(${name})`,
        ),
      );
    return c.json<OkResponse>({ ok: true });
  });

  // ------------------------------------------------------------------ practice

  /**
   * A practice session: positions from the lessons of the finished games among the user's recent
   * games (the ones `/me`'s `hasLessons` reads) that are due, mixed across principles. A lesson becomes a practice item the first time it is offered,
   * due at once; there is nothing to set up beforehand.
   */
  app.get("/me/practice/next", async (c) => {
    const userId = c.get("userId");
    const positions = practisableOf(await recentGames(userId));
    if (positions.length > 0) {
      const at = now();
      await db
        .insert(practiceItems)
        .values(positions.map((p) => ({ userId, gameId: p.gameId, lessonId: p.lesson.id, dueAt: at })))
        .onConflictDoNothing();
    }
    const rows = await db.select().from(practiceItems).where(eq(practiceItems.userId, userId));
    const byLesson = new Map(rows.map((r) => [`${r.gameId}:${r.lessonId}`, r]));
    const candidates = positions.flatMap((p) => {
      const row = byLesson.get(`${p.gameId}:${p.lesson.id}`);
      return row ? [{ ...p, row, dueAt: row.dueAt.getTime(), attempts: row.attempts }] : [];
    });
    const items = practiceBatch(candidates, now().getTime(), PRACTICE_SESSION_SIZE);
    const waiting = candidates.filter((p) => !items.includes(p)).map((p) => p.dueAt);
    return c.json<PracticeResponse>({
      items: items.map((p) => ({ id: p.row.id, gameId: p.gameId, lesson: p.lesson, history: p.history })),
      positions: positions.length,
      nextDue: waiting.length > 0 ? new Date(Math.min(...waiting)).toISOString() : null,
    });
  });

  /** How a practice position went, which says when it comes back. */
  app.post("/me/practice/:id/result", zValidator("json", PracticeResultBody), async (c) => {
    const userId = c.get("userId");
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json(failure("not_found"), 404);
    const { result } = c.req.valid("json");
    const [item] = await db
      .select()
      .from(practiceItems)
      .where(and(eq(practiceItems.id, id), eq(practiceItems.userId, userId)));
    if (!item) return c.json(failure("not_found"), 404);
    const next = schedulePractice(item.intervalDays, result, now().getTime());
    const dueAt = new Date(next.dueAt);
    await db
      .update(practiceItems)
      .set({
        intervalDays: next.intervalDays,
        dueAt,
        attempts: sql`${practiceItems.attempts} + 1`,
        firstTry: sql`${practiceItems.firstTry} + ${result === "first_try" ? 1 : 0}`,
        lastResult: result,
        updatedAt: now(),
      })
      .where(eq(practiceItems.id, item.id));
    return c.json<PracticeResultResponse>({ dueAt: dueAt.toISOString() });
  });

  // ------------------------------------------------------------------ games

  /**
   * The user's latest games by their date that match every filter given (`GamesQuery`):
   * `?status=active` for unfinished ones, `?status=finished` for done.
   */
  app.get("/games", zValidator("query", GamesQuery), async (c) => {
    const { status, source, mode, outcome, colour, opening } = c.req.valid("query");
    const userId = c.get("userId");
    if (outcome) await fillOutcomes(userId);
    const rows = await db
      .select(gameColumns)
      .from(games)
      .where(
        and(
          eq(games.userId, userId),
          status && eq(games.finished, status === "finished"),
          source &&
            (source === "played" ? eq(games.source, "played") : inArray(games.source, [...IMPORTED_SOURCES])),
          mode && eq(games.mode, mode),
          outcome && eq(games.outcome, outcome),
          colour && sql`${games.state}->>'userColour' = ${colour}`,
          opening === undefined ? undefined : eq(games.openingFamily, opening),
        ),
      )
      .orderBy(desc(gameDate))
      .limit(20);
    return c.json<GameSummary[]>(rows.map(summaryOf));
  });

  /** The opening families of the user's finished games, so a list can be narrowed to one. */
  app.get("/games/openings", async (c) => {
    const played = count();
    const rows = await db
      .select({ family: games.openingFamily, games: played })
      .from(games)
      .where(and(eq(games.userId, c.get("userId")), eq(games.finished, true), isNotNull(games.openingFamily)))
      .groupBy(games.openingFamily)
      .orderBy(desc(played), asc(games.openingFamily))
      .limit(LISTED_OPENING_FAMILIES);
    return c.json<OpeningFamiliesResponse>({
      // The filter above leaves no null family; the check only narrows the type.
      openings: rows.flatMap((row) =>
        row.family === null ? [] : [{ family: row.family, games: row.games }],
      ),
    });
  });

  /**
   * The opening a game's moves played, by the opening table's name, or null: the table names
   * none, or didn't load. Never a reason to refuse a save: the next one names it again.
   */
  async function openingOf(s: { startFen: string; moves: readonly string[] }): Promise<string | null> {
    try {
      return identifyOpening(await openingBook(), s.startFen, s.moves)?.name ?? null;
    } catch (error) {
      console.warn(`Naming a game's opening: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  }

  /** Games whose outcome one statement of `fillOutcomes` keeps: well within Postgres's limit of parameters. */
  const FILL_OUTCOMES_CHUNK = 1000;

  /**
   * Keeps the outcome of the player's games finished before outcomes were kept. Drizzle's
   * migrations are SQL and can't run the core, so the server does it, once per game, in one
   * statement per `FILL_OUTCOMES_CHUNK` games.
   */
  async function fillOutcomes(userId: string) {
    const rows = await db
      .select({
        id: games.id,
        // Only what an outcome is worked out from, not a whole state with its lessons; a field
        // the save doesn't have stays absent, as in the state.
        state: sql<Parameters<typeof outcomeOf>[0]>`jsonb_strip_nulls(jsonb_build_object(
          'startFen', ${games.state}->'startFen', 'moves', ${games.state}->'moves',
          'userColour', ${games.state}->'userColour', 'resigned', ${games.state}->'resigned',
          'result', ${games.state}->'result'))`,
      })
      .from(games)
      .where(and(eq(games.userId, userId), eq(games.finished, true), isNull(games.outcome)));
    if (rows.length === 0) return;
    for (let i = 0; i < rows.length; i += FILL_OUTCOMES_CHUNK) {
      const chunk = rows.slice(i, i + FILL_OUTCOMES_CHUNK);
      const ids = chunk.map((row) => row.id);
      const outcomes = chunk.map((row) => sql`when ${row.id}::uuid then ${outcomeOf(row.state, true)}`);
      await db
        .update(games)
        .set({ outcome: sql`case ${games.id} ${sql.join(outcomes, sql` `)} end` })
        // A save in between keeps the outcome it wrote.
        .where(and(inArray(games.id, ids), eq(games.finished, true), isNull(games.outcome)));
    }
  }

  app.post("/games", limit, zValidator("json", CreateGameBody), async (c) => {
    const body = c.req.valid("json");
    const userId = c.get("userId");
    const problem = checkGame(body.state, body.source);
    if (problem) return c.json(failure(problem), 400);
    const at = isImportedGame(body) && body.playedAt !== null ? new Date(body.playedAt) : null;
    // The player's clock checked it, and may be ahead of ours: the game still imports, undated.
    const playedAt = at && at.getTime() <= now().getTime() + PLAYED_AHEAD_MS ? at : null;
    const opening = await openingOf(body.state);
    const [row] = await db
      .insert(games)
      .values({
        userId,
        state: body.state,
        opponentRating: body.opponentRating,
        ...(isImportedGame(body)
          ? // An imported game was played to its end elsewhere, and analysed whole.
            {
              source: body.source,
              externalId: body.externalId,
              reveal: null,
              finished: true,
              outcome: outcomeOf(body.state, true),
              opening,
              playedAt,
              // A time can't be known of a date there isn't.
              playedTimeKnown: playedAt !== null && body.playedTimeKnown,
              pgn: body.pgn ?? null,
            }
          : {
              source: body.source,
              mode: body.state.mode ?? "standard",
              reveal: body.reveal,
              finished: body.finished,
              outcome: outcomeOf(body.state, body.finished),
              opening,
            }),
      })
      // The one conflict a new game can have: an import of a game this player already imported,
      // from any source: the same game pasted and fetched from a site is one game.
      .onConflictDoNothing()
      .returning();
    if (row) return c.json<GameRecord>(toRecord(row), 201);
    if (!isImportedGame(body) || body.externalId === null) throw new Error("a new game conflicted");
    const [first] = await db
      .select({ id: games.id })
      .from(games)
      .where(and(eq(games.userId, userId), eq(games.externalId, body.externalId)));
    if (!first) throw new Error("an import conflicted with no game");
    return c.json(failure("already_imported", { gameId: first.id }), 409);
  });

  /**
   * Which of the games asked about the player imported before, from any source, so the client
   * doesn't analyse them again. Only theirs: another player's imports are never said to exist.
   */
  app.post("/games/imported/check", limit, zValidator("json", CheckImportedBody), async (c) => {
    const { externalIds } = c.req.valid("json");
    const rows = await db
      .select({ externalId: games.externalId, gameId: games.id })
      .from(games)
      .where(and(eq(games.userId, c.get("userId")), inArray(games.externalId, externalIds)));
    return c.json<CheckImportedResponse>({
      existing: rows.flatMap((r) =>
        r.externalId === null ? [] : [{ externalId: r.externalId, gameId: r.gameId }],
      ),
    });
  });

  // ------------------------------------------------------------------ import

  /**
   * The player's most recent rated games on Lichess or Chess.com, by their name there, as PGN
   * for the device to read and analyse as a paste (`sites.ts`). A site's failure is its own
   * error, never a 500, and nothing it said is passed on.
   */
  app.post("/import/fetch", limit, zValidator("json", FetchGamesBody), async (c) => {
    const body = c.req.valid("json");
    try {
      const fetched = await fetchRecentGames(
        { lichess: env.lichessApiUrl, chesscom: env.chesscomApiUrl },
        body,
        fetchLimits,
      );
      return c.json<FetchGamesResponse>(fetched);
    } catch (error) {
      if (!(error instanceof SiteError)) throw error;
      if (error.code !== "user_not_found")
        console.warn(`Fetching games from ${body.service}: ${error.message}`);
      const wait = error.retryAfterSeconds;
      if (wait !== undefined) c.header("retry-after", String(wait));
      return c.json(failure(error.code, wait === undefined ? {} : { retryAfterSeconds: wait }), error.status);
    }
  });

  app.get("/games/:id", async (c) => {
    const row = await ownGame(c.get("userId"), c.req.param("id"));
    return row ? c.json<GameRecord>(toRecord(row)) : c.json(failure("not_found"), 404);
  });

  app.put("/games/:id", limit, zValidator("json", SaveGameBody), async (c) => {
    const body = c.req.valid("json");
    const userId = c.get("userId");
    const id = c.req.param("id");
    const problem = checkGame(body.state, "played");
    if (problem) return c.json(failure(problem), 400);
    if (!isUuid(id)) return c.json(failure("not_found"), 404);
    const opening = await openingOf(body.state);
    // Only saves based on the latest version succeed, so two devices can't overwrite each other.
    const [row] = await db
      .update(games)
      .set({
        state: body.state,
        reveal: body.reveal,
        finished: body.finished,
        outcome: outcomeOf(body.state, body.finished),
        opening,
        opponentRating: body.opponentRating,
        stateVersion: sql`${games.stateVersion} + 1`,
        updatedAt: now(),
      })
      .where(
        and(
          eq(games.id, id),
          eq(games.userId, userId),
          // An imported game stays as it was played: there is nothing to play on in it.
          notInArray(games.source, [...IMPORTED_SOURCES]),
          // A game is played as it was created: a test game stays out of progress and practice.
          eq(games.mode, body.state.mode ?? "standard"),
          eq(games.stateVersion, body.expectedVersion),
        ),
      )
      .returning({ stateVersion: games.stateVersion });
    if (row) return c.json<SaveGameResponse>({ stateVersion: row.stateVersion });
    const existing = await ownGame(userId, id);
    if (!existing) return c.json(failure("not_found"), 404);
    if (isImportedSource(existing.source) || existing.mode !== (body.state.mode ?? "standard"))
      return c.json(failure("invalid_request"), 400);
    return c.json(failure("conflict", { stateVersion: existing.stateVersion }), 409);
  });

  // ------------------------------------------------------------------ explanations

  async function lessonOf(userId: string, gameId: string, lessonId: number) {
    const game = await ownGame(userId, gameId);
    if (!game) return null;
    // Games saved by an older version hold lesson text in English; bring them up to date.
    const state = upgradeSession(game.state as SavedSessionState);
    const lesson = state.lessons.find((l: Lesson) => l.id === lessonId);
    return lesson ? { game, state, lesson } : null;
  }

  async function existing(gameId: string, lessonId: number) {
    const [row] = await db
      .select()
      .from(explanations)
      .where(and(eq(explanations.gameId, gameId), eq(explanations.lessonId, lessonId)));
    return row ?? null;
  }

  const respond = (row: typeof explanations.$inferSelect | null, used: number): ExplanationResponse => {
    if (!row) return { status: llm ? "pending" : "unavailable", coachedGamesRemaining: remaining(used) };
    if (row.status === "ready") {
      const parts = parseParts(row.text);
      return parts
        ? { status: "ready", parts, coachedGamesRemaining: remaining(used) }
        : { status: "ready", text: row.text ?? "", coachedGamesRemaining: remaining(used) };
    }
    const status = row.status as ExplanationResponse["status"];
    return FAILED.includes(status)
      ? { status, coachedGamesRemaining: remaining(used), canRetry: canRetry(row) }
      : { status, coachedGamesRemaining: remaining(used) };
  };

  const canRetry = (row: typeof explanations.$inferSelect) =>
    !!llm && FAILED.includes(row.status) && row.attempts < MAX_ATTEMPTS;

  app.get("/games/:id/lessons/:lessonId/explanation", async (c) => {
    const userId = c.get("userId");
    const found = await lessonOf(userId, c.req.param("id"), Number(c.req.param("lessonId")));
    if (!found) return c.json(failure("not_found"), 404);
    const row = await existing(found.game.id, found.lesson.id);
    return c.json(respond(row, await usedThisMonth(userId)));
  });

  /** "Did this lesson make sense?" Rating again replaces the earlier rating. */
  app.put("/games/:id/lessons/:lessonId/feedback", zValidator("json", FeedbackBody), async (c) => {
    const userId = c.get("userId");
    const found = await lessonOf(userId, c.req.param("id"), Number(c.req.param("lessonId")));
    if (!found) return c.json(failure("not_found"), 404);
    const { rating, comment } = c.req.valid("json");
    const { lesson } = found;
    await db
      .insert(lessonFeedback)
      .values({
        userId,
        gameId: found.game.id,
        lessonId: lesson.id,
        rating,
        comment: comment ?? null,
        ...feedbackLabels(lesson),
        kind: String(lesson.kind),
      })
      .onConflictDoUpdate({
        target: [lessonFeedback.gameId, lessonFeedback.lessonId],
        set: { rating, comment: comment ?? null, updatedAt: now() },
      });
    return c.json<OkResponse>({ ok: true });
  });

  /**
   * Generate the explanation for a lesson in a saved game. The client calls this when the
   * lesson is revealed, so the explanation can say what really happened after the move; it is
   * usually written while the player looks for the cause. The facts come from the saved game,
   * not from the request; the request only says which language to write in. An explanation is
   * written once, in the locale first asked for.
   */
  app.post("/games/:id/lessons/:lessonId/explanation", zValidator("json", ExplanationBody), async (c) => {
    const userId = c.get("userId");
    const requested = c.req.valid("json").locale;
    const locale = isLocale(requested) ? requested : baseLocale;
    const found = await lessonOf(userId, c.req.param("id"), Number(c.req.param("lessonId")));
    if (!found) return c.json(failure("not_found"), 404);
    const { game, state, lesson } = found;
    let used = await usedThisMonth(userId);
    // A rule's lesson is taught with its pack's own text. Its pack can come from anyone, so
    // its words never go into a prompt either.
    if (!llm || lesson.source === "rule")
      return c.json<ExplanationResponse>({ status: "unavailable", coachedGamesRemaining: remaining(used) });

    const current = await existing(game.id, lesson.id);
    const stale =
      current?.status === "pending" && now().getTime() - current.updatedAt.getTime() > PENDING_TIMEOUT_MS;
    if (current && !stale && !canRetry(current)) return c.json(respond(current, used));
    // A game already coached this month has paid for the rest of its explanations.
    if (remaining(used) <= 0 && !(await coachedThisMonth(userId, game.id))) {
      return c.json<ExplanationResponse>({ status: "quota", coachedGamesRemaining: 0 });
    }

    let soFar;
    try {
      // Reading the facts here turns a malformed lesson into a 400 before any work is claimed.
      if (lesson.source === "features") facts(lesson);
      else diagnosisFacts(lesson);
      soFar = {
        movesPlayed: variationSan(lesson.fenBefore, playedLine(state, lesson)),
        trigger: lesson.trigger,
      };
    } catch {
      return c.json(failure("malformed_lesson"), 400);
    }

    // Claim the work: insert a pending row, or take over a stale or failed one.
    const claimed = current
      ? await db
          .update(explanations)
          .set({
            status: "pending",
            locale,
            attempts: sql`${explanations.attempts} + 1`,
            updatedAt: now(),
          })
          .where(
            and(
              eq(explanations.id, current.id),
              or(
                and(
                  eq(explanations.status, "pending"),
                  lt(explanations.updatedAt, new Date(now().getTime() - PENDING_TIMEOUT_MS)),
                ),
                and(inArray(explanations.status, FAILED), lt(explanations.attempts, MAX_ATTEMPTS)),
              ),
            ),
          )
          .returning({ id: explanations.id, attempts: explanations.attempts })
      : await db
          .insert(explanations)
          .values({
            userId,
            gameId: game.id,
            lessonId: lesson.id,
            status: "pending",
            promptVersion: PROMPT_VERSION,
            locale,
          })
          .onConflictDoNothing()
          .returning({ id: explanations.id, attempts: explanations.attempts });
    const [claim] = claimed;
    if (!claim) return c.json(respond(await existing(game.id, lesson.id), used));
    const rowId = claim.id;

    const result =
      lesson.source === "features"
        ? await explainLesson(llm, env.llmModel, facts(lesson), soFar, locale)
        : await explainDiagnosis(llm, env.llmModel, diagnosisFacts(lesson), soFar, locale);
    await db
      .update(explanations)
      .set({
        status: result.status,
        model: result.model,
        text: result.text ?? null,
        inputTokens: result.inputTokens ?? null,
        outputTokens: result.outputTokens ?? null,
        costUsd: result.costUsd ?? null,
        error: result.error ?? null,
        updatedAt: now(),
      })
      .where(eq(explanations.id, rowId));

    if (result.status === "ready") {
      // Only a successful explanation makes the game coached, and only its first one this
      // month uses up the allowance.
      const counted = await db
        .insert(coachedGames)
        .values({ userId, period: period(), gameId: game.id })
        .onConflictDoNothing()
        .returning({ gameId: coachedGames.gameId });
      used += counted.length;
      return c.json<ExplanationResponse>({
        status: "ready",
        parts: result.parts!,
        coachedGamesRemaining: remaining(used),
      });
    }
    return c.json<ExplanationResponse>({
      status: result.status,
      coachedGamesRemaining: remaining(used),
      canRetry: claim.attempts < MAX_ATTEMPTS,
    });
  });

  // ------------------------------------------------------------------ a game's explanation (D18)

  type GameExplanationRow = typeof gameExplanations.$inferSelect;

  async function gameExplanationOf(gameId: string): Promise<GameExplanationRow | null> {
    const [row] = await db.select().from(gameExplanations).where(eq(gameExplanations.gameId, gameId));
    return row ?? null;
  }

  const nothing = (status: GameExplanationResponse["status"], used: number): GameExplanationResponse => ({
    status,
    lessons: [],
    notes: [],
    coachedGamesRemaining: remaining(used),
    canRegenerate: false,
  });

  const canWriteAgain = (row: GameExplanationRow) =>
    !!llm && row.status !== "pending" && row.attempts < MAX_GAME_ATTEMPTS;

  const respondGame = (row: GameExplanationRow, used: number): GameExplanationResponse => ({
    status: row.status,
    // Hidden while it's being written again, and kept only when it's ready.
    lessons: row.status === "ready" ? row.lessons : [],
    notes: row.status === "ready" ? row.notes : [],
    coachedGamesRemaining: remaining(used),
    canRegenerate: canWriteAgain(row),
  });

  /** Whether the user's allowance has room for this game: one already coached this month is paid for. */
  const affordable = async (userId: string, gameId: string, used: number) =>
    remaining(used) > 0 || (await coachedThisMonth(userId, gameId));

  /**
   * Takes the game's place in the user's allowance before the model is asked, so two games asked
   * for at once can't both take the last one. "coached" when the game has its place this month
   * already, "reserved" when this request took it, null when none is left.
   *
   * The place is taken first and the allowance checked after, counting every place this month,
   * this one among them: over the allowance, it is given back. A check before the insert, even in
   * the same statement, reads a snapshot that misses a place taken at the same moment under
   * Postgres's READ COMMITTED; a place taken first is seen by every check that follows it. Two
   * games taking the last place at the same moment can each see the other's and both give theirs
   * back: neither is written, which is safe, where both being written would go over.
   */
  async function reserve(userId: string, gameId: string, at: Date): Promise<"coached" | "reserved" | null> {
    if (await coachedThisMonth(userId, gameId)) return "coached";
    const month = periodOf(at);
    const taken = await db
      .insert(coachedGames)
      .values({ userId, period: month, gameId })
      .onConflictDoNothing()
      .returning({ gameId: coachedGames.gameId });
    // Taken at the same moment by a lesson's explanation of this game: it has its place.
    if (!taken.length) return "coached";
    const [taking] = await db
      .select({ places: count() })
      .from(coachedGames)
      .where(and(eq(coachedGames.userId, userId), eq(coachedGames.period, month)));
    if ((taking?.places ?? 0) <= env.coachedGamesPerMonth) return "reserved";
    // Over the allowance: another game took a place meanwhile.
    return (await unreserve(userId, gameId, at)) ? null : "coached";
  }

  /**
   * Gives back the place `reserve` took at `at` when nothing was written, unless a lesson's
   * explanation of the game counts on it: any ready this month, as a lesson's explanation is
   * stamped before it takes its place. Says how many places it gave back.
   */
  async function unreserve(userId: string, gameId: string, at: Date): Promise<number> {
    const freed = await db
      .delete(coachedGames)
      .where(
        and(
          eq(coachedGames.userId, userId),
          eq(coachedGames.period, periodOf(at)),
          eq(coachedGames.gameId, gameId),
          notExists(
            db
              .select({ id: explanations.id })
              .from(explanations)
              .where(
                and(
                  eq(explanations.gameId, gameId),
                  eq(explanations.status, "ready"),
                  gte(explanations.updatedAt, startOfMonth(at)),
                ),
              ),
          ),
        ),
      )
      .returning({ gameId: coachedGames.gameId });
    return freed.length;
  }

  /** Whether a row holds a ready explanation, perhaps being written again: one to keep if that fails. */
  const holdsReady = (row: GameExplanationRow) =>
    row.status === "ready" || (row.status === "pending" && row.wasReady);

  /** The stored explanation of a game, or why there is none: not asked for yet, or can't be. */
  app.get("/games/:id/explanation", async (c) => {
    const userId = c.get("userId");
    const game = await ownGame(userId, c.req.param("id"));
    if (!game) return c.json(failure("not_found"), 404);
    const used = await usedThisMonth(userId);
    const row = await gameExplanationOf(game.id);
    if (row) return c.json(respondGame(row, used));
    // A game still being played can't be explained yet (see the POST).
    if (!llm || !game.finished) return c.json(nothing("unavailable", used));
    return c.json(nothing((await affordable(userId, game.id, used)) ? "none" : "quota", used));
  });

  /**
   * Explain a finished game: the lessons with no explanation of their own, and coach's notes on
   * the worst moves no lesson covers. Written once; asking again returns the stored one unless
   * `regenerate` asks for it to be written again. It makes the game coached (D13) when anything
   * in it is written, so a game coached this month already, by a lesson's explanation, costs
   * nothing more. Facts come from the saved game, as for a lesson. A ready one written again
   * that fails is kept, and the request answers `coach_failed`.
   */
  app.post("/games/:id/explanation", zValidator("json", GameExplanationBody), async (c) => {
    const userId = c.get("userId");
    const { locale: requested, regenerate = false } = c.req.valid("json");
    const locale = isLocale(requested) ? requested : baseLocale;
    const game = await ownGame(userId, c.req.param("id"));
    if (!game) return c.json(failure("not_found"), 404);
    let used = await usedThisMonth(userId);
    if (!llm) return c.json(nothing("unavailable", used));
    // A game still being played has lessons yet to be revealed: explaining them would spoil them.
    if (!game.finished) return c.json(failure("invalid_request"), 400);

    const current = await gameExplanationOf(game.id);
    const staleBefore = new Date(now().getTime() - PENDING_TIMEOUT_MS);
    const stale = current?.status === "pending" && current.updatedAt < staleBefore;
    if (current && stale && current.attempts >= MAX_GAME_ATTEMPTS) {
      // Stalled once too often: given up on as failed, or kept if it was a ready one written again.
      const given = await db
        .update(gameExplanations)
        .set({
          status: holdsReady(current) ? "ready" : "failed",
          reservedAt: null,
          wasReady: false,
          updatedAt: now(),
        })
        .where(
          and(
            eq(gameExplanations.id, current.id),
            eq(gameExplanations.status, "pending"),
            eq(gameExplanations.attempts, current.attempts),
            current.reservedAt
              ? eq(gameExplanations.reservedAt, current.reservedAt)
              : isNull(gameExplanations.reservedAt),
          ),
        )
        .returning({ id: gameExplanations.id });
      // Nothing new was written, so the place the stalled writing took is given back (a ready
      // one written again keeps the place it had), unless a lesson's explanation counts on it.
      if (given.length && current.reservedAt) {
        await unreserve(userId, game.id, current.reservedAt);
        used = await usedThisMonth(userId);
      }
      const latest = await gameExplanationOf(game.id);
      return c.json(respondGame(latest ?? current, used));
    }
    const writeAgain =
      !!current && (stale || (canWriteAgain(current) && (current.status === "failed" || regenerate)));
    if (current && !writeAgain) return c.json(respondGame(current, used));
    if (!(await affordable(userId, game.id, used))) return c.json(nothing("quota", used));

    // Claim the work: insert a pending row, or take over a stale, failed or regenerated one. The
    // row's locale stays the one its parts were written in until new ones are.
    const wasReady = !!current && holdsReady(current);
    const claimed = current
      ? await db
          .update(gameExplanations)
          .set({
            status: "pending",
            attempts: sql`${gameExplanations.attempts} + 1`,
            wasReady,
            updatedAt: now(),
          })
          .where(
            and(
              eq(gameExplanations.id, current.id),
              // Unchanged since it was read: another request hasn't claimed it first.
              eq(gameExplanations.status, current.status),
              eq(gameExplanations.attempts, current.attempts),
            ),
          )
          .returning({
            id: gameExplanations.id,
            attempts: gameExplanations.attempts,
            reservedAt: gameExplanations.reservedAt,
          })
      : await db
          .insert(gameExplanations)
          .values({
            userId,
            gameId: game.id,
            status: "pending",
            promptVersion: PROMPT_VERSION,
            notePromptVersion: NOTE_PROMPT_VERSION,
            locale,
            updatedAt: now(),
          })
          .onConflictDoNothing()
          .returning({
            id: gameExplanations.id,
            attempts: gameExplanations.attempts,
            reservedAt: gameExplanations.reservedAt,
          });
    const [claim] = claimed;
    if (!claim) {
      const latest = await gameExplanationOf(game.id);
      return c.json(latest ? respondGame(latest, used) : nothing("pending", used));
    }
    // Written by this claim only: once taken over as stalled, or given up on, the row isn't ours.
    const ours = and(
      eq(gameExplanations.id, claim.id),
      eq(gameExplanations.attempts, claim.attempts),
      eq(gameExplanations.status, "pending"),
    );

    const reservedAt = now();
    const month = periodOf(reservedAt);
    const reservation = await reserve(userId, game.id, reservedAt);
    if (!reservation) {
      // The last place went to another game meanwhile: put the row back as it was. Its old
      // updatedAt too, deliberately: a stalled one stays stalled, to be taken over or given up on.
      if (current)
        await db
          .update(gameExplanations)
          .set({
            status: current.status,
            attempts: current.attempts,
            wasReady: current.wasReady,
            updatedAt: current.updatedAt,
          })
          .where(ours);
      else await db.delete(gameExplanations).where(ours);
      return c.json(nothing("quota", await usedThisMonth(userId)));
    }
    if (reservation === "reserved") used += 1;
    // The place this writing gives back if nothing gets written: the one it took, or the one a
    // stalled writing it took over took this month, which it now holds.
    const inherited = claim.reservedAt;
    const held =
      reservation === "reserved" ? reservedAt : inherited && periodOf(inherited) === month ? inherited : null;
    const holding = await db
      .update(gameExplanations)
      .set({ reservedAt: held })
      .where(ours)
      .returning({ id: gameExplanations.id });
    if (!holding.length) {
      // Taken over or given up on already: whoever did so holds the row's place, not this one's.
      if (reservation === "reserved") await unreserve(userId, game.id, reservedAt);
      const latest = await gameExplanationOf(game.id);
      used = await usedThisMonth(userId);
      return c.json(latest ? respondGame(latest, used) : nothing("pending", used));
    }
    // A stalled writing's place in an earlier month: nothing was written on it.
    if (inherited && periodOf(inherited) !== month) await unreserve(userId, game.id, inherited);

    // Lessons explained on their own (at the reveal) keep their explanation.
    const own = await db
      .select({ lessonId: explanations.lessonId })
      .from(explanations)
      .where(and(eq(explanations.gameId, game.id), eq(explanations.status, "ready")));
    const state = upgradeSession(game.state as SavedSessionState);
    const run = await explainGame(llm, env.llmModel, state, new Set(own.map((r) => r.lessonId)), locale);
    // Nothing to explain is ready, and free; every call failing is a failure, and free.
    const failed = run.attempted > 0 && run.succeeded === 0;
    // A ready one written again that fails keeps what it had; one that partly fails keeps the
    // parts it couldn't write again.
    const keep = failed && wasReady;
    // Parts in another language aren't kept: the explanation would mix two.
    const written = current && current.locale === locale ? mergeExplanation(current, run) : run;
    const spent = {
      // What every attempt has cost, all told.
      inputTokens: sql`coalesce(${gameExplanations.inputTokens}, 0) + ${run.inputTokens}`,
      outputTokens: sql`coalesce(${gameExplanations.outputTokens}, 0) + ${run.outputTokens}`,
      costUsd: sql`coalesce(${gameExplanations.costUsd}, 0) + ${run.costUsd}`,
      error: run.errors.length ? run.errors.join("\n") : null,
      // Earned when anything is written, given back below when nothing is.
      reservedAt: null,
      wasReady: false,
      updatedAt: now(),
    };
    const [row] = await db
      .update(gameExplanations)
      .set(
        keep
          ? { status: "ready", ...spent }
          : {
              status: failed ? "failed" : "ready",
              locale,
              promptVersion: PROMPT_VERSION,
              notePromptVersion: NOTE_PROMPT_VERSION,
              lessons: written.lessons,
              notes: written.notes,
              model: run.attempted ? run.model : null,
              ...spent,
            },
      )
      .where(ours)
      .returning();
    if (!row) {
      // Taken over as stalled, or given up on: the row's place went with it, and the request that
      // took over, or gave up, settles it.
      const latest = await gameExplanationOf(game.id);
      used = await usedThisMonth(userId);
      return c.json(latest ? respondGame(latest, used) : nothing("pending", used));
    }
    if (run.succeeded === 0 && held) {
      await unreserve(userId, game.id, held);
      used = await usedThisMonth(userId);
    }
    if (keep) return c.json(failure("coach_failed"), 502);
    return c.json(respondGame(row, used));
  });

  return app;
}

/**
 * What a rating is filed under: the lesson's feature or kind of mistake, and the principle it
 * teaches (a principle, concept or rule id: ADR 0001, ADR 0002), or null for a diagnosed lesson
 * with no concept.
 */
function feedbackLabels(lesson: Lesson): { feature: string; principle: string | null } {
  switch (lesson.source) {
    case "features":
      return { feature: String(lesson.feature), principle: String(lesson.principle) };
    case "diagnosis":
      return { feature: `diagnosis:${lesson.mistake}`, principle: lesson.concept };
    case "rule":
      return { feature: "rule", principle: lesson.rule };
  }
}

export type App = ReturnType<typeof createApp>;
