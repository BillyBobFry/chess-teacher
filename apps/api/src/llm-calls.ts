/**
 * The calls to the coach's model an operator on DEBUG_USER_IDS makes, kept for a game's debug
 * sheet: what each was asked and answered, rejected or malformed ones above all. Nothing is kept
 * for anyone else, so the prompts and replies of ordinary players are never stored.
 */

import type { LlmCallKind } from "@chess-teacher/contract";
import { lt } from "drizzle-orm";
import type { Db } from "./db/client.ts";
import { llmCalls } from "./db/schema.ts";
import type { ModelCall, ModelCallLog } from "./explain.ts";

/** How long a call is kept. */
export const LLM_CALL_DAYS = 30;

/** When the oldest call still kept was made. */
export const keptSince = (at: Date) => new Date(at.getTime() - LLM_CALL_DAYS * 24 * 60 * 60 * 1000);

/** Deletes the calls older than `LLM_CALL_DAYS`, everyone's: a range of the `created_at` index. */
export async function forgetOldCalls(db: Db, at: Date): Promise<void> {
  await db.delete(llmCalls).where(lt(llmCalls.createdAt, keptSince(at)));
}

/** What a call was about, which the call itself doesn't know. */
export interface CallSubject {
  kind: LlmCallKind;
  lessonId: number | null;
  ply: number | null;
  promptVersion: number;
}

/** A request's calls to the model, gathered as they are made, then kept with `save`. */
export interface CallRecorder {
  /** Where the calls about `subject` are reported (`callModel`'s `log`). */
  log: (subject: CallSubject) => ModelCallLog;
  /** Keeps the calls gathered, and forgets those older than `LLM_CALL_DAYS`. */
  save: () => Promise<void>;
}

export function callRecorder(db: Db, userId: string, gameId: string, now: () => Date): CallRecorder {
  const gathered: (ModelCall & CallSubject & { at: Date })[] = [];
  return {
    log: (subject) => (call) => gathered.push({ ...call, ...subject, at: now() }),
    async save() {
      // The debug sheet is a diagnosis aid: failing to keep a call must not fail the player's request.
      try {
        const at = now();
        if (gathered.length)
          await db.insert(llmCalls).values(
            gathered.splice(0).map((c) => ({
              userId,
              gameId,
              kind: c.kind,
              lessonId: c.lessonId,
              ply: c.ply,
              model: c.model,
              promptVersion: c.promptVersion,
              system: c.system,
              prompt: c.prompt,
              reply: c.reply,
              status: c.status,
              error: c.error,
              inputTokens: c.inputTokens,
              outputTokens: c.outputTokens,
              durationMs: c.durationMs,
              createdAt: c.at,
            })),
          );
        await forgetOldCalls(db, at);
      } catch (err) {
        console.error(err);
      }
    },
  };
}
