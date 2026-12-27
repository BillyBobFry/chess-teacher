/**
 * The HTTP API (Hono). Platform-independent: served by @hono/node-server locally and by a
 * Vercel Function in production. Everything lives under /api.
 */

import {
  CheckImportedBody,
  CreateGameBody,
  FetchGamesBody,
  GamesQuery,
  IMPORTED_SOURCES,
  isImportedGame,
  isImportedSource,
  LESSON_IDS,
  LISTED_OPENING_FAMILIES,
  PlayerNameBody,
  PlayerSettingsBody,
  PracticeQuery,
  PracticeResultBody,
  PROGRESS_GAMES,
  ProgressQuery,
  SaveGameBody,
} from "@chess-teacher/contract";
import type {
  ApiErrorCode,
  CheckImportedResponse,
  ConfigResponse,
  FetchGamesResponse,
  GameRecord,
  GameSource,
  GameSummary,
  LessonId,
  MeResponse,
  OkResponse,
  OpeningFamiliesResponse,
  PlayerNamesResponse,
  PlayerSettings,
  PracticeResponse,
  PracticeResultResponse,
  PracticeSummaryResponse,
  PrincipleDetailResponse,
  ProgressResponse,
  RememberPlayerNameResponse,
  SaveGameResponse,
} from "@chess-teacher/contract";
import {
  Game,
  identifyOpening,
  isDue,
  isGameFen,
  loadOpeningBook,
  PLAYED_AHEAD_MS,
  practiceBatch,
  PRACTICE_SESSION_SIZE,
  schedulePractice,
  upgradeSession,
  type OpeningBook,
  type SavedSessionState,
} from "@chess-teacher/core";
import { and, asc, count, desc, eq, inArray, isNotNull, isNull, notInArray, sql } from "drizzle-orm";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import type { Auth } from "./auth.ts";
import type { Db } from "./db/client.ts";
import {
  coachedGames,
  gameColumns,
  gameDate,
  games,
  type GameRow,
  playerNames,
  practiceItems,
  user,
} from "./db/schema.ts";
import { practisableOf, scheduleOf } from "./practice.ts";
import { isPrinciple, outcomeOf, principleDetailOf, progressOf, summaryOf } from "./progress.ts";
import { canDebug, type Env } from "./env.ts";
import { debugRoutes } from "./debug-routes.ts";
import { lessonExplanationRoutes } from "./explanations.ts";
import { gameExplanationRoutes } from "./game-explanation-routes.ts";
import { failure, type ApiApp, type Vars, zValidator } from "./http.ts";
import { adminRoutes } from "./admin-routes.ts";
import {
  coachedGamesLimit,
  isAdmin,
  readInstanceSettings,
  signupMode,
  type Coaching,
} from "./instance-settings.ts";
import type { LlmConnection, LlmResolver } from "./llm-config.ts";
import type { LlmClient } from "./llm-provider.ts";
import type { SecretBox } from "./secret-box.ts";
import { FETCH_LIMITS, SiteError, fetchRecentGames, type FetchLimits } from "./sites.ts";

export interface AppDeps {
  db: Db;
  auth: Auth;
  env: Env;
  /** The coach's model for a request; null when AI explanations are off. */
  resolveLlm: LlmResolver;
  /** A client for a connection, for the admin to try a model or list them (`llmClientOf`). */
  llmClientOf: (config: LlmConnection) => LlmClient;
  /** Encrypts the API key the admin saves. */
  box: SecretBox;
  now?: () => Date;
  /** How long fetching games from a site may take; tests shorten it. */
  fetchLimits?: FetchLimits;
  /** Where the opening table comes from; tests make it fail. */
  openingBook?: () => Promise<OpeningBook>;
}

/** The most names remembered for a player: more than anyone plays under, and a bound on the table. */
const MAX_PLAYER_NAMES = 100;

export function createApp(deps: AppDeps) {
  const { db, auth, env, resolveLlm, llmClientOf, box } = deps;
  const now = deps.now ?? (() => new Date());
  const fetchLimits = deps.fetchLimits ?? FETCH_LIMITS;
  const openingBook = deps.openingBook ?? loadOpeningBook;
  /** The month a time counts in, for the coached games allowance: "2026-11". */
  const periodOf = (at: Date) => at.toISOString().slice(0, 7);
  const period = () => periodOf(now());
  /** When the month `at` counts in began. */
  const startOfMonth = (at: Date) => new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1));

  const app: ApiApp = new Hono<Vars>().basePath("/api");

  app.onError((err, c) => {
    // Hono's validator throws a 400 for a body that is not JSON, before our hook can answer it.
    // The player's request is at fault, not the server: say so, without hono's English message.
    if (err instanceof HTTPException && err.status === 400) return c.json(failure("invalid_request"), 400);
    console.error(err);
    return c.json(failure("internal"), 500);
  });

  app.get("/health", (c) => c.json<OkResponse>({ ok: true }));

  app.get("/config", async (c) => {
    const [llmEnabled, settings] = await Promise.all([resolveLlm.isOn(), readInstanceSettings(db)]);
    return c.json<ConfigResponse>({
      googleEnabled: !!env.google,
      llmEnabled,
      signupMode: signupMode(settings),
    });
  });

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
  const requireAdmin = createMiddleware<Vars>(async (c, next) => {
    if (!isAdmin(await readInstanceSettings(db), c.get("userId"))) return c.json(failure("forbidden"), 403);
    await next();
  });
  app.use("/admin/*", requireUser, requireAdmin);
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

  /**
   * The month's allowance and the coach's model for a request, from one read of the instance's
   * settings, as the admin may change them at any moment.
   */
  const coaching = async (userId: string): Promise<Coaching> => {
    const settings = await readInstanceSettings(db);
    return { limit: coachedGamesLimit(settings), llm: await resolveLlm(userId, settings) };
  };
  /** Coached games left this month; null when there is no limit. */
  const remaining = (used: number, limit: number | null) =>
    limit === null ? null : Math.max(0, limit - used);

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
    opening: row.opening,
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
   * The user's latest `limit` games, newest first by their date: the ones progress counts and
   * practice draws on. An imported game counts as of when it was played, so importing old games doesn't
   * push out the games played lately. Not test games: the player played those to see how they
   * do, not to learn from (as the game's record says, whatever a request says).
   */
  const recentGames = (userId: string, limit: number) =>
    db
      .select(gameColumns)
      .from(games)
      .where(and(eq(games.userId, userId), eq(games.mode, "standard")))
      .orderBy(desc(gameDate))
      .limit(limit);

  /**
   * The lessons the player has turned off now (`/me/settings`). A lesson the app no longer has is
   * left out: kept, it would fail the settings' schema, and the next save with it.
   */
  async function disabledLessonsOf(userId: string): Promise<PlayerSettings["disabledLessons"]> {
    const [row] = await db
      .select({ disabledLessons: user.disabledLessons })
      .from(user)
      .where(eq(user.id, userId));
    return (row?.disabledLessons ?? []).filter((id): id is LessonId =>
      LESSON_IDS.some((known) => known === id),
    );
  }

  /** What the player can practise now: their recent games' lessons, but those turned off. However progress is zoomed. */
  const practisableFor = async (userId: string) => {
    const [rows, disabledLessons] = await Promise.all([
      recentGames(userId, PROGRESS_GAMES),
      disabledLessonsOf(userId),
    ]);
    return practisableOf(rows, disabledLessons);
  };

  app.get("/me", async (c) => {
    const userId = c.get("userId");
    const settings = await readInstanceSettings(db);
    const [used, lessons, llm] = await Promise.all([
      usedThisMonth(userId),
      practisableFor(userId).then((positions) => positions.length > 0),
      resolveLlm(userId, settings),
    ]);
    const limit = coachedGamesLimit(settings);
    return c.json<MeResponse>({
      user: c.get("user"),
      coachedGames: { enabled: !!llm, used, limit, remaining: remaining(used, limit) },
      hasLessons: lessons,
      isAdmin: isAdmin(settings, userId),
      canDebug: canDebug(env, userId),
    });
  });

  /** Lessons by principle or concept across the user's latest `?games=` games (most common first). */
  app.get("/me/progress", zValidator("query", ProgressQuery), async (c) =>
    c.json<ProgressResponse>(progressOf(await recentGames(c.get("userId"), c.req.valid("query").games))),
  );

  /** One principle (`/features/:id` or `/diagnosis/:id`): its counts and the lessons behind them. */
  app.get("/me/progress/:source/:id", zValidator("query", ProgressQuery), async (c) => {
    const { source, id } = c.req.param();
    if (!isPrinciple(source, id)) return c.json(failure("not_found"), 404);
    const rows = await recentGames(c.get("userId"), c.req.valid("query").games);
    return c.json<PrincipleDetailResponse>(principleDetailOf(rows, source, id));
  });

  // ------------------------------------------------------------------ the player's settings

  app.get("/me/settings", async (c) =>
    c.json<PlayerSettings>({ disabledLessons: await disabledLessonsOf(c.get("userId")) }),
  );

  /** Replaces the player's settings; the games they start from now on keep them (`POST /games`). */
  app.put("/me/settings", zValidator("json", PlayerSettingsBody), async (c) => {
    const { disabledLessons } = c.req.valid("json");
    await db
      .update(user)
      .set({ disabledLessons })
      .where(eq(user.id, c.get("userId")));
    return c.json<PlayerSettings>({ disabledLessons });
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

  const practiceItemsOf = (userId: string) =>
    db.select().from(practiceItems).where(eq(practiceItems.userId, userId));

  /**
   * How many positions are due, for the home page: what `/me/practice/next` would offer, without
   * making practice items of the lessons it hasn't offered yet, which are due at once.
   */
  app.get("/me/practice/summary", async (c) => {
    const userId = c.get("userId");
    const [positions, items] = await Promise.all([practisableFor(userId), practiceItemsOf(userId)]);
    const at = now().getTime();
    const due = scheduleOf(positions, items, at).filter((p) => isDue(p, at)).length;
    return c.json<PracticeSummaryResponse>({ due });
  });

  /**
   * A practice session: positions from the lessons of the finished games among the user's recent
   * games (the ones `/me`'s `hasLessons` reads) that are due, mixed across principles. A lesson becomes a practice item the first time it is offered,
   * due at once; there is nothing to set up beforehand.
   */
  app.get("/me/practice/next", zValidator("query", PracticeQuery), async (c) => {
    const { source, id } = c.req.valid("query");
    const userId = c.get("userId");
    const practisable = await practisableFor(userId);
    const positions =
      source === undefined ? practisable : practisable.filter((p) => p.principle === `${source}:${id}`);
    if (positions.length > 0) {
      const at = now();
      await db
        .insert(practiceItems)
        .values(positions.map((p) => ({ userId, gameId: p.gameId, lessonId: p.lesson.id, dueAt: at })))
        .onConflictDoNothing();
    }
    const at = now().getTime();
    const candidates = scheduleOf(positions, await practiceItemsOf(userId), at);
    const items = practiceBatch(candidates, at, PRACTICE_SESSION_SIZE);
    const waiting = candidates.filter((p) => !items.includes(p)).map((p) => p.dueAt);
    return c.json<PracticeResponse>({
      // Each position was given its item above. One whose game was deleted since has none.
      items: items.flatMap((p) =>
        p.itemId === null ? [] : [{ id: p.itemId, gameId: p.gameId, lesson: p.lesson, history: p.history }],
      ),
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
    const { status, source, mode, outcome, colour, family } = c.req.valid("query");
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
          family === undefined ? undefined : eq(games.openingFamily, family),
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
    // A game played here starts with the lessons the player has turned off, whatever the client
    // sent, and keeps them whatever the player changes later. An import was analysed already.
    const state = isImportedGame(body)
      ? body.state
      : { ...body.state, config: { ...body.state.config, disabledLessons: await disabledLessonsOf(userId) } };
    const [row] = await db
      .insert(games)
      .values({
        userId,
        state,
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
    const stored = await ownGame(userId, id);
    if (!stored) return c.json(failure("not_found"), 404);
    // The lessons turned off stay those the game started with (`POST /games`), whatever is sent,
    // as `upgradeSession` reads them from any version of the save.
    const { disabledLessons } = upgradeSession(stored.state as SavedSessionState).config;
    // Only saves based on the latest version succeed, so two devices can't overwrite each other.
    const [row] = await db
      .update(games)
      .set({
        state: { ...body.state, config: { ...body.state.config, disabledLessons } },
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

  /**
   * Deletes one of the user's games, whatever state it is in. Its explanations, practice items and
   * lesson ratings go with it (their foreign keys cascade); its coached months don't, so deleting
   * a game doesn't give its allowance back.
   */
  app.delete("/games/:id", async (c) => {
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json(failure("not_found"), 404);
    const rows = await db
      .delete(games)
      .where(and(eq(games.id, id), eq(games.userId, c.get("userId"))))
      .returning({ id: games.id });
    return rows.length > 0 ? c.json<OkResponse>({ ok: true }) : c.json(failure("not_found"), 404);
  });

  // ------------------------------------------------------------------ explanations

  lessonExplanationRoutes(app, {
    db,
    now,
    period,
    usedThisMonth,
    coachedThisMonth,
    coaching,
    remaining,
    ownGame,
    canDebug: (userId) => canDebug(env, userId),
  });

  // ------------------------------------------------------------------ a game's explanation (D18)

  gameExplanationRoutes(app, {
    db,
    now,
    periodOf,
    startOfMonth,
    usedThisMonth,
    coachedThisMonth,
    coaching,
    remaining,
    ownGame,
    canDebug: (userId) => canDebug(env, userId),
  });

  // ------------------------------------------------------------------ a game's debug sheet (DEBUG_USER_IDS)

  debugRoutes(app, { db, ownGame, canDebug: (userId) => canDebug(env, userId), now });

  // ------------------------------------------------------------------ the instance's settings (D21)

  adminRoutes(app, { db, env, box, llmClientOf, isUuid });

  return app;
}

export type App = ReturnType<typeof createApp>;
