/**
 * A game's debug sheet, for an operator on DEBUG_USER_IDS diagnosing a bad lesson or coach's note
 * on their own game: the game as saved, its lessons, the explanations stored for it, and the calls
 * to the model it made (llm-calls.ts). Anyone else is refused, whatever the game, so the route
 * says nothing about which games exist.
 */

import type { GameDebugResponse, RevealState } from "@chess-teacher/contract";
import {
  diagnosisFacts,
  Game,
  sanOf,
  upgradeSession,
  type Lesson,
  type SavedSessionState,
} from "@chess-teacher/core";
import { baseLocale, claimText } from "@chess-teacher/lesson-text";
import { and, asc, desc, eq, gte } from "drizzle-orm";
import type { Db } from "./db/client.ts";
import { explanations, gameExplanations, llmCalls, type GameRow } from "./db/schema.ts";
import { failure, type ApiApp } from "./http.ts";
import { forgetOldCalls, keptSince } from "./llm-calls.ts";

interface DebugDeps {
  db: Db;
  ownGame: (userId: string, id: string) => Promise<GameRow | null>;
  canDebug: (userId: string) => boolean;
  now: () => Date;
}

/** A move in SAN, or as saved when it doesn't replay: the sheet shows what is there. */
function san(fen: string, uci: string): string {
  try {
    return sanOf(fen, uci);
  } catch {
    return uci;
  }
}

/** A diagnosed lesson's claims as the model reads them, in en-GB; none when they don't read. */
function claimsOf(lesson: Lesson): string[] {
  if (lesson.source !== "diagnosis") return [];
  try {
    return diagnosisFacts(lesson).claims.map((c) => claimText(c, baseLocale));
  } catch {
    return [];
  }
}

function lessonOf(lesson: Lesson): GameDebugResponse["lessons"][number] {
  const diagnosed = lesson.source === "diagnosis" ? lesson : null;
  return {
    id: lesson.id,
    ply: lesson.ply,
    line: lesson.line,
    source: lesson.source,
    kind: String(lesson.kind),
    status: String(lesson.status),
    move: san(lesson.fenBefore, lesson.userMove),
    mistake: diagnosed?.mistake ?? null,
    concept: diagnosed?.concept ?? null,
    principle:
      lesson.source === "features" ? String(lesson.principle) : lesson.source === "rule" ? lesson.rule : null,
    claims: claimsOf(lesson),
    winBefore: diagnosed?.winBefore ?? null,
    winAfter: diagnosed?.winAfter ?? null,
  };
}

export function debugRoutes(app: ApiApp, { db, ownGame, canDebug, now }: DebugDeps) {
  /**
   * Read from what is saved: a game in progress is saved after every move, its lessons with it, so
   * the sheet works while it is played.
   */
  app.get("/games/:id/debug", async (c) => {
    const userId = c.get("userId");
    if (!canDebug(userId)) return c.json(failure("forbidden"), 403);
    const game = await ownGame(userId, c.req.param("id"));
    if (!game) return c.json(failure("not_found"), 404);
    const state = upgradeSession(game.state as SavedSessionState);
    const replay = new Game(state.startFen);
    const moveSans = state.moves.map((uci) => {
      const s = san(replay.fen, uci);
      try {
        replay.push(uci);
      } catch {
        // A move that doesn't replay: the ones after it are shown as saved.
      }
      return s;
    });
    // Calls are otherwise forgotten only when more are kept, which can be never (an operator
    // removed from DEBUG_USER_IDS): none older than LLM_CALL_DAYS is shown, and opening the sheet
    // deletes them. A failed delete doesn't stop the sheet: the reads below still skip them.
    const at = now();
    try {
      await forgetOldCalls(db, at);
    } catch (err) {
      console.error(err);
    }
    const [lessonRows, [gameRow], calls] = await Promise.all([
      db
        .select()
        .from(explanations)
        .where(eq(explanations.gameId, game.id))
        .orderBy(asc(explanations.lessonId)),
      db.select().from(gameExplanations).where(eq(gameExplanations.gameId, game.id)),
      db
        .select()
        .from(llmCalls)
        .where(and(eq(llmCalls.gameId, game.id), gte(llmCalls.createdAt, keptSince(at))))
        .orderBy(desc(llmCalls.createdAt)),
    ]);
    const reveal = game.reveal as RevealState | null;
    return c.json<GameDebugResponse>({
      game: {
        id: game.id,
        source: game.source,
        mode: game.mode,
        finished: game.finished,
        opponentRating: game.opponentRating,
        userColour: state.userColour,
        startFen: state.startFen,
        moves: [...state.moves],
        san: moveSans,
        revealLessonId: reveal?.lessonId ?? null,
        stateVersion: game.stateVersion,
        createdAt: game.createdAt.toISOString(),
        updatedAt: game.updatedAt.toISOString(),
      },
      lessons: state.lessons.map(lessonOf),
      explanations: lessonRows.map((r) => ({
        lessonId: r.lessonId,
        status: r.status,
        model: r.model,
        promptVersion: r.promptVersion,
        locale: r.locale,
        error: r.error,
        attempts: r.attempts,
        inputTokens: r.inputTokens,
        outputTokens: r.outputTokens,
        text: r.text,
        updatedAt: r.updatedAt.toISOString(),
      })),
      gameExplanation: gameRow
        ? {
            status: gameRow.status,
            model: gameRow.model,
            promptVersion: gameRow.promptVersion,
            notePromptVersion: gameRow.notePromptVersion,
            locale: gameRow.locale,
            error: gameRow.error,
            attempts: gameRow.attempts,
            inputTokens: gameRow.inputTokens,
            outputTokens: gameRow.outputTokens,
            text: JSON.stringify({ lessons: gameRow.lessons, notes: gameRow.notes }),
            updatedAt: gameRow.updatedAt.toISOString(),
          }
        : null,
      calls: calls.map((r) => ({
        id: r.id,
        kind: r.kind,
        lessonId: r.lessonId,
        ply: r.ply,
        model: r.model,
        promptVersion: r.promptVersion,
        system: r.system,
        prompt: r.prompt,
        reply: r.reply,
        status: r.status,
        error: r.error,
        inputTokens: r.inputTokens,
        outputTokens: r.outputTokens,
        durationMs: r.durationMs,
        createdAt: r.createdAt.toISOString(),
      })),
    });
  });
}
