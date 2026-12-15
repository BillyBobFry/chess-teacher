/**
 * A game's explanation (D18) over HTTP: asking for one, writing it once and paying for it from the
 * coached games allowance, which it shares with a lesson's explanation (explanations.ts). What the
 * coach is asked and what is kept is game-explanation.ts.
 */

import { GameExplanationBody } from "@chess-teacher/contract";
import type { GameExplanationResponse } from "@chess-teacher/contract";
import { upgradeSession, type SavedSessionState } from "@chess-teacher/core";
import { baseLocale, isLocale } from "@chess-teacher/lesson-text";
import { and, count, eq, gte, isNull, notExists, sql } from "drizzle-orm";
import type { Db } from "./db/client.ts";
import { coachedGames, explanations, gameExplanations, type GameRow } from "./db/schema.ts";
import { PROMPT_VERSION } from "./explain.ts";
import { PENDING_TIMEOUT_MS } from "./explanations.ts";
import {
  explainGame,
  mergeExplanation,
  NOTE_PROMPT_VERSION,
  type GameExplanationRun,
} from "./game-explanation.ts";
import { failure, type ApiApp, zValidator } from "./http.ts";
import { callRecorder } from "./llm-calls.ts";
import type { Coaching } from "./instance-settings.ts";
import type { ResolvedLlm } from "./llm-config.ts";

/**
 * Times one game's explanation may be written: the first, then retries of a failed one and
 * regenerations, as each can spend on a dozen calls to the model.
 */
const MAX_GAME_ATTEMPTS = 3;

/** What a game's explanation routes share with the rest of the app. */
interface GameExplanationDeps {
  db: Db;
  now: () => Date;
  periodOf: (at: Date) => string;
  startOfMonth: (at: Date) => Date;
  usedThisMonth: (userId: string) => Promise<number>;
  coachedThisMonth: (userId: string, gameId: string) => Promise<boolean>;
  /** The month's allowance and the coach's model; asked once per request. */
  coaching: (userId: string) => Promise<Coaching>;
  remaining: (used: number, limit: number | null) => number | null;
  ownGame: (userId: string, id: string) => Promise<GameRow | null>;
  /** Whether the user is on DEBUG_USER_IDS, so their calls to the model are kept. */
  canDebug: (userId: string) => boolean;
}

export function gameExplanationRoutes(app: ApiApp, deps: GameExplanationDeps) {
  const {
    db,
    now,
    periodOf,
    startOfMonth,
    usedThisMonth,
    coachedThisMonth,
    coaching,
    remaining,
    ownGame,
    canDebug,
  } = deps;
  type GameExplanationRow = typeof gameExplanations.$inferSelect;

  async function gameExplanationOf(gameId: string): Promise<GameExplanationRow | null> {
    const [row] = await db.select().from(gameExplanations).where(eq(gameExplanations.gameId, gameId));
    return row ?? null;
  }

  const nothing = (
    status: GameExplanationResponse["status"],
    used: number,
    limit: number | null,
  ): GameExplanationResponse => ({
    status,
    lessons: [],
    notes: [],
    coachedGamesRemaining: remaining(used, limit),
    canRegenerate: false,
  });

  const canWriteAgain = (row: GameExplanationRow, llm: ResolvedLlm | null) =>
    !!llm && row.status !== "pending" && row.attempts < MAX_GAME_ATTEMPTS;

  const respondGame = (
    row: GameExplanationRow,
    used: number,
    limit: number | null,
    llm: ResolvedLlm | null,
  ): GameExplanationResponse => ({
    status: row.status,
    // Hidden while it's being written again, and kept only when it's ready.
    lessons: row.status === "ready" ? row.lessons : [],
    notes: row.status === "ready" ? row.notes : [],
    coachedGamesRemaining: remaining(used, limit),
    canRegenerate: canWriteAgain(row, llm),
  });

  /** Whether the user's allowance has room for this game: one already coached this month is paid for. */
  const affordable = async (userId: string, gameId: string, used: number, limit: number | null) =>
    remaining(used, limit) !== 0 || (await coachedThisMonth(userId, gameId));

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
   * back: neither is written, which is safe, where both being written would go over. With no
   * limit the place is still taken, so the month's coached games are counted all the same.
   */
  async function reserve(
    userId: string,
    gameId: string,
    at: Date,
    limit: number | null,
  ): Promise<"coached" | "reserved" | null> {
    if (await coachedThisMonth(userId, gameId)) return "coached";
    const month = periodOf(at);
    const taken = await db
      .insert(coachedGames)
      .values({ userId, period: month, gameId })
      .onConflictDoNothing()
      .returning({ gameId: coachedGames.gameId });
    // Taken at the same moment by a lesson's explanation of this game: it has its place.
    if (!taken.length) return "coached";
    if (limit === null) return "reserved";
    const [taking] = await db
      .select({ places: count() })
      .from(coachedGames)
      .where(and(eq(coachedGames.userId, userId), eq(coachedGames.period, month)));
    if ((taking?.places ?? 0) <= limit) return "reserved";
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
    const { limit, llm } = await coaching(userId);
    const row = await gameExplanationOf(game.id);
    if (row) return c.json(respondGame(row, used, limit, llm));
    // A game still being played can't be explained yet (see the POST).
    if (!llm || !game.finished) return c.json(nothing("unavailable", used, limit));
    return c.json(nothing((await affordable(userId, game.id, used, limit)) ? "none" : "quota", used, limit));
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
    const { limit, llm } = await coaching(userId);
    if (!llm) return c.json(nothing("unavailable", used, limit));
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
      return c.json(respondGame(latest ?? current, used, limit, llm));
    }
    const writeAgain =
      !!current && (stale || (canWriteAgain(current, llm) && (current.status === "failed" || regenerate)));
    if (current && !writeAgain) return c.json(respondGame(current, used, limit, llm));
    if (!(await affordable(userId, game.id, used, limit))) return c.json(nothing("quota", used, limit));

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
      return c.json(latest ? respondGame(latest, used, limit, llm) : nothing("pending", used, limit));
    }
    // Written by this claim only: once taken over as stalled, or given up on, the row isn't ours.
    const ours = and(
      eq(gameExplanations.id, claim.id),
      eq(gameExplanations.attempts, claim.attempts),
      eq(gameExplanations.status, "pending"),
    );

    const reservedAt = now();
    const month = periodOf(reservedAt);
    const reservation = await reserve(userId, game.id, reservedAt, limit);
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
      return c.json(nothing("quota", await usedThisMonth(userId), limit));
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
      return c.json(latest ? respondGame(latest, used, limit, llm) : nothing("pending", used, limit));
    }
    // A stalled writing's place in an earlier month: nothing was written on it.
    if (inherited && periodOf(inherited) !== month) await unreserve(userId, game.id, inherited);

    // Lessons explained on their own (at the reveal) keep their explanation.
    const own = await db
      .select({ lessonId: explanations.lessonId })
      .from(explanations)
      .where(and(eq(explanations.gameId, game.id), eq(explanations.status, "ready")));
    const state = upgradeSession(game.state as SavedSessionState);
    const recorder = canDebug(userId) ? callRecorder(db, userId, game.id, now) : null;
    let run: GameExplanationRun;
    try {
      run = await explainGame(
        llm.client,
        llm.model,
        state,
        new Set(own.map((r) => r.lessonId)),
        locale,
        recorder?.log ?? null,
      );
    } finally {
      // The calls made before anything threw are the ones an operator most wants to see.
      await recorder?.save();
    }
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
      return c.json(latest ? respondGame(latest, used, limit, llm) : nothing("pending", used, limit));
    }
    if (run.succeeded === 0 && held) {
      await unreserve(userId, game.id, held);
      used = await usedThisMonth(userId);
    }
    if (keep) return c.json(failure("coach_failed"), 502);
    return c.json(respondGame(row, used, limit, llm));
  });
}
