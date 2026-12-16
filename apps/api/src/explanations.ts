/**
 * A lesson's explanation: the coach's words on one lesson of a saved game, written once and
 * paid for from the coached games allowance, and the player's rating of the lesson.
 */

import { ExplanationBody, FeedbackBody } from "@chess-teacher/contract";
import type { ExplanationResponse, OkResponse } from "@chess-teacher/contract";
import {
  diagnosisFacts,
  facts,
  playedLine,
  upgradeSession,
  variationSan,
  type Lesson,
  type SavedSessionState,
} from "@chess-teacher/core";
import { baseLocale, isLocale } from "@chess-teacher/lesson-text";
import { and, eq, inArray, lt, or, sql } from "drizzle-orm";
import type { Db } from "./db/client.ts";
import { coachedGames, explanations, type GameRow, lessonFeedback } from "./db/schema.ts";
import {
  PROMPT_VERSION,
  explainDiagnosis,
  explainLesson,
  parseParts,
  type ExplanationResult,
} from "./explain.ts";
import { failure, type ApiApp, zValidator } from "./http.ts";
import { callRecorder } from "./llm-calls.ts";
import type { Coaching } from "./instance-settings.ts";
import type { ResolvedLlm } from "./llm-config.ts";

export const PENDING_TIMEOUT_MS = 2 * 60 * 1000;
/**
 * Times one lesson's explanation may be written. The client tries three times on its own (a
 * request and two retries) and the player can ask for one more round; past that the facts
 * stand alone, so a lesson the coach keeps failing on can't keep spending.
 */
const MAX_ATTEMPTS = 6;
const FAILED = ["error", "rejected"];

/** What the lesson explanation routes share with the rest of the app. */
interface ExplanationDeps {
  db: Db;
  now: () => Date;
  period: () => string;
  usedThisMonth: (userId: string) => Promise<number>;
  coachedThisMonth: (userId: string, gameId: string) => Promise<boolean>;
  /** The month's allowance and the coach's model; asked once per request. */
  coaching: (userId: string) => Promise<Coaching>;
  remaining: (used: number, limit: number | null) => number | null;
  ownGame: (userId: string, id: string) => Promise<GameRow | null>;
  /** Whether the user is on DEBUG_USER_IDS, so their calls to the model are kept. */
  canDebug: (userId: string) => boolean;
}

export function lessonExplanationRoutes(app: ApiApp, deps: ExplanationDeps) {
  const { db, now, period, usedThisMonth, coachedThisMonth, coaching, remaining, ownGame, canDebug } = deps;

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

  const respond = (
    row: typeof explanations.$inferSelect | null,
    used: number,
    limit: number | null,
    llm: ResolvedLlm | null,
  ): ExplanationResponse => {
    const coachedGamesRemaining = remaining(used, limit);
    if (!row) return { status: llm ? "pending" : "unavailable", coachedGamesRemaining };
    if (row.status === "ready") {
      const parts = parseParts(row.text);
      return parts
        ? { status: "ready", parts, coachedGamesRemaining }
        : { status: "ready", text: row.text ?? "", coachedGamesRemaining };
    }
    const status = row.status as ExplanationResponse["status"];
    return FAILED.includes(status)
      ? { status, coachedGamesRemaining, canRetry: canRetry(row, llm) }
      : { status, coachedGamesRemaining };
  };

  const canRetry = (row: typeof explanations.$inferSelect, llm: ResolvedLlm | null) =>
    !!llm && FAILED.includes(row.status) && row.attempts < MAX_ATTEMPTS;

  app.get("/games/:id/lessons/:lessonId/explanation", async (c) => {
    const userId = c.get("userId");
    const found = await lessonOf(userId, c.req.param("id"), Number(c.req.param("lessonId")));
    if (!found) return c.json(failure("not_found"), 404);
    const row = await existing(found.game.id, found.lesson.id);
    const { limit, llm } = await coaching(userId);
    return c.json(respond(row, await usedThisMonth(userId), limit, llm));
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
    const { limit, llm } = await coaching(userId);
    // A rule's lesson is taught with its pack's own text. Its pack can come from anyone, so
    // its words never go into a prompt either.
    if (!llm || lesson.source === "rule")
      return c.json<ExplanationResponse>({
        status: "unavailable",
        coachedGamesRemaining: remaining(used, limit),
      });

    const current = await existing(game.id, lesson.id);
    const stale =
      current?.status === "pending" && now().getTime() - current.updatedAt.getTime() > PENDING_TIMEOUT_MS;
    if (current && !stale && !canRetry(current, llm)) return c.json(respond(current, used, limit, llm));
    // A game already coached this month has paid for the rest of its explanations.
    if (remaining(used, limit) === 0 && !(await coachedThisMonth(userId, game.id))) {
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
    if (!claim) return c.json(respond(await existing(game.id, lesson.id), used, limit, llm));
    const rowId = claim.id;

    const recorder = canDebug(userId) ? callRecorder(db, userId, game.id, now) : null;
    const log =
      recorder?.log({
        kind: lesson.source === "features" ? "lesson_explanation" : "diagnosis_explanation",
        lessonId: lesson.id,
        ply: lesson.ply,
        promptVersion: PROMPT_VERSION,
      }) ?? null;
    let result: ExplanationResult;
    try {
      result =
        lesson.source === "features"
          ? await explainLesson(llm.client, llm.model, facts(lesson), soFar, locale, log)
          : await explainDiagnosis(
              llm.client,
              llm.model,
              diagnosisFacts(lesson),
              soFar,
              state.config.disabledLessons,
              locale,
              log,
            );
    } finally {
      // The calls made before anything threw are the ones an operator most wants to see.
      await recorder?.save();
    }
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
        coachedGamesRemaining: remaining(used, limit),
      });
    }
    return c.json<ExplanationResponse>({
      status: result.status,
      coachedGamesRemaining: remaining(used, limit),
      canRetry: claim.attempts < MAX_ATTEMPTS,
    });
  });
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
