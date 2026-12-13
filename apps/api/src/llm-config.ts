/**
 * Where the coach's model comes from (D19): the one place that decides which client and model
 * explain a game, so the routes never read the environment for them.
 */

import type { Env } from "./env.ts";
import { createFakeLlmClient } from "./explain.ts";
import {
  createLlmClient,
  createOpenAiCompatibleClient,
  OPENAI_BASE_URL,
  type LlmClient,
} from "./llm-provider.ts";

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

/** The fake answers as "fake" whatever it is asked for; this names it when no model is set. */
const UNSET_MODEL = "fake";

export function createLlmResolver({
  env,
  llm,
  fetch,
}: {
  env: Env;
  llm?: LlmClient | null;
  /** Tests only: stands in for the network under an OpenAI-compatible client from the environment. */
  fetch?: typeof globalThis.fetch;
}): LlmResolver {
  // A test's client, or its null for off, wins over everything.
  if (llm !== undefined) {
    const injected: ResolvedLlm | null = llm && {
      client: llm,
      model: env.llmModel ?? UNSET_MODEL,
      source: "injected",
    };
    return async () => injected;
  }
  // Built on first use rather than at boot, then kept: the environment doesn't change.
  let built: ResolvedLlm | null | undefined;
  return async () => {
    // First match wins:
    // 1. The environment's provider (LLM_PROVIDER), with LLM_MODEL: ANTHROPIC_API_KEY for
    //    Anthropic; for "openai", LLM_API_KEY or LLM_BASE_URL (a local server needs no key).
    // 2. (Planned) the instance's settings an admin saves in the database. The environment wins
    //    over them, so a host's own key can't be overridden from the app.
    // 3. FAKE_LLM=1, locally: the free stand-in.
    // Otherwise off.
    built ??=
      fromEnv(env, fetch) ??
      (env.fakeLlm
        ? { client: createFakeLlmClient(), model: env.llmModel ?? UNSET_MODEL, source: "fake" }
        : null);
    return built;
  };
}

function fromEnv(env: Env, fetch: typeof globalThis.fetch | undefined): ResolvedLlm | null {
  if (llmOffReason(env) || !env.llmModel) return null;
  if (env.llmProvider === "openai")
    return {
      client: createOpenAiCompatibleClient({
        ...(env.llmApiKey ? { apiKey: env.llmApiKey } : {}),
        baseUrl: env.llmBaseUrl ?? OPENAI_BASE_URL,
        ...(fetch ? { fetch } : {}),
      }),
      model: env.llmModel,
      source: "env",
    };
  return env.anthropicApiKey
    ? { client: createLlmClient(env.anthropicApiKey), model: env.llmModel, source: "env" }
    : null;
}

/** Why the environment's provider is off, naming the variables to set; null when it's on. */
export function llmOffReason(env: Env): string | null {
  if (env.llmProvider === "anthropic") return env.anthropicApiKey ? null : "no ANTHROPIC_API_KEY";
  if (!env.llmModel) return "LLM_PROVIDER=openai needs LLM_MODEL";
  if (!env.llmApiKey && !env.llmBaseUrl) return "LLM_PROVIDER=openai needs LLM_API_KEY or LLM_BASE_URL";
  return null;
}
