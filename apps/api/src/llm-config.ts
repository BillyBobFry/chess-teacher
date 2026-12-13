/**
 * Where the coach's model comes from (D19): the one place that decides which client and model
 * explain a game, so the routes never read the model or its key themselves.
 */

import {
  LLM_DEFAULT_BASE_URLS,
  type LlmProvider,
  type OpenAiCompatibleProvider,
} from "@chess-teacher/contract";
import type { Env } from "./env.ts";
import { createFakeLlmClient } from "./explain.ts";
import type { InstanceSettings } from "./instance-settings.ts";
import { createLlmClient, createOpenAiCompatibleClient, type LlmClient } from "./llm-provider.ts";

export interface ResolvedLlm {
  client: LlmClient;
  model: string;
  /**
   * "db": the instance's settings an admin saved (D21, D23). "fake": FAKE_LLM=1, locally.
   * "injected": a client a test passed in.
   */
  source: "db" | "fake" | "injected";
}

/**
 * Where a coach's model is asked, wherever its settings come from: Anthropic's API with its key,
 * or a server that speaks OpenAI's chat completions at `baseUrl` (unset: the provider's preset,
 * `LLM_DEFAULT_BASE_URLS`), with a key if it needs one.
 */
export type LlmConnection =
  | { provider: Extract<LlmProvider, "anthropic">; apiKey: string }
  | { provider: OpenAiCompatibleProvider; apiKey?: string; baseUrl?: string };

/** A coach's model: a connection, and the model asked there. */
export type LlmConfig = LlmConnection & { model: string };

/**
 * The model to use for a request, or null when AI explanations are off. A route asks once and
 * keeps the answer for the whole request, so its checks and its calls agree. `userId` is who
 * the request is for. `settings`: the instance's settings when the request has read them
 * already, so they aren't read again; absent, they are read when needed.
 */
export interface LlmResolver {
  (userId?: string, settings?: InstanceSettings | null): Promise<ResolvedLlm | null>;
  /**
   * Whether AI explanations are on, for `/config`, which anyone may ask: answered from the
   * settings alone, with no stored key decrypted and no client built.
   */
  isOn: () => Promise<boolean>;
}

/** The model a fake or a test's client is asked for: it answers whatever it is asked. */
const STAND_IN_MODEL = "fake";

export function createLlmResolver({
  env,
  llm,
  fetch,
  readStored,
  storedIsOn,
}: {
  env: Env;
  llm?: LlmClient | null;
  /** Tests only: stands in for the network under an OpenAI-compatible client the resolver builds. */
  fetch?: typeof globalThis.fetch;
  /**
   * The model the instance's settings an admin saved make, if any (`storedLlmConfig`): from
   * `settings` when given, else read.
   */
  readStored: (settings?: InstanceSettings | null) => Promise<LlmConfig | null>;
  /** Whether they make one, without decrypting the key (`storedLlmIsOn`). */
  storedIsOn: () => Promise<boolean>;
}): LlmResolver {
  // A test's client, or its null for off, wins over everything.
  if (llm !== undefined) {
    const injected: ResolvedLlm | null = llm && { client: llm, model: STAND_IN_MODEL, source: "injected" };
    return Object.assign(async () => injected, { isOn: async () => !!injected });
  }
  // Built on first use rather than at boot, then kept.
  let fake: ResolvedLlm | undefined;
  // The client of the stored settings last read, kept while they stay the same. The settings
  // themselves are read on every request: an admin can change them at any moment, on any of the
  // server's instances.
  let stored: { hash: string; resolved: ResolvedLlm } | undefined;
  // In the order the resolver tries them.
  const isOn = async () => (await storedIsOn()) || env.fakeLlm;
  const resolve = async (_userId?: string, settings?: InstanceSettings | null) => {
    // First match wins:
    // 1. The instance's settings an admin saved in the database (D23): a model, and a key where
    //    the provider needs one (`llmKeyRequired`).
    // 2. FAKE_LLM=1, locally: the free stand-in.
    // Otherwise off.
    const config = await readStored(settings);
    if (config) {
      const hash = await hashOf(config);
      if (stored?.hash !== hash)
        stored = {
          hash,
          resolved: { client: llmClientOf(config, fetch), model: config.model, source: "db" },
        };
      return stored.resolved;
    }
    if (!env.fakeLlm) return null;
    return (fake ??= { client: createFakeLlmClient(), model: STAND_IN_MODEL, source: "fake" });
  };
  return Object.assign(resolve, { isOn });
}

/** A digest of the settings, so the key itself isn't kept as a cache's key. */
async function hashOf(config: LlmConfig): Promise<string> {
  const text = JSON.stringify([
    config.provider,
    config.model,
    config.apiKey ?? null,
    "baseUrl" in config ? (config.baseUrl ?? null) : null,
  ]);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** A client for a connection. `fetch`: tests only, the network under it. */
export function llmClientOf(config: LlmConnection, fetch?: typeof globalThis.fetch): LlmClient {
  if (config.provider === "anthropic") return createLlmClient(config.apiKey, fetch);
  return createOpenAiCompatibleClient({
    ...(config.apiKey ? { apiKey: config.apiKey } : {}),
    baseUrl: config.baseUrl ?? LLM_DEFAULT_BASE_URLS[config.provider],
    ...(fetch ? { fetch } : {}),
  });
}
