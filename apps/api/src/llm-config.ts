/**
 * Where the coach's model comes from (D19): the one place that decides which client and model
 * explain a game, so the routes never read the environment for them.
 */

import type { Env } from "./env.ts";
import { createFakeLlmClient, createLlmClient, type LlmClient } from "./explain.ts";

export interface ResolvedLlm {
  client: LlmClient;
  model: string;
  /** "injected": a client a test passed in. */
  source: "env" | "fake" | "injected";
}

/**
 * The model to use for a request, or null when AI explanations are off. A route asks once and
 * keeps the answer for the whole request, so its checks and its calls agree. `userId` is who
 * the request is for, absent when there is none (`/config`).
 */
export type LlmResolver = (userId?: string) => Promise<ResolvedLlm | null>;

export function createLlmResolver({ env, llm }: { env: Env; llm?: LlmClient | null }): LlmResolver {
  // A test's client, or its null for off, wins over everything.
  if (llm !== undefined) {
    const injected: ResolvedLlm | null = llm && { client: llm, model: env.llmModel, source: "injected" };
    return async () => injected;
  }
  // Built on first use rather than at boot, then kept: the environment doesn't change.
  let built: ResolvedLlm | null | undefined;
  return async () => {
    // First match wins:
    // 1. ANTHROPIC_API_KEY, with LLM_MODEL.
    // 2. (Planned) the instance's settings an admin saves in the database. The environment wins
    //    over them, so a host's own key can't be overridden from the app.
    // 3. FAKE_LLM=1, locally: the free stand-in.
    // Otherwise off.
    built ??= env.anthropicApiKey
      ? { client: createLlmClient(env.anthropicApiKey), model: env.llmModel, source: "env" }
      : env.fakeLlm
        ? { client: createFakeLlmClient(), model: env.llmModel, source: "fake" }
        : null;
    return built;
  };
}
