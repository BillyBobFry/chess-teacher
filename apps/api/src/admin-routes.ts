/**
 * The instance's settings for its admin (D21): the coach's model, with its key write-only, and the
 * coached games allowance. Behind `requireAdmin` (app.ts). A setting the host's environment makes
 * can't be changed here: `managed_by_host`.
 */

import { CoachedGamesSettingsBody, LlmSettingsBody } from "@chess-teacher/contract";
import type { InstanceSettingsResponse, LlmTestResponse } from "@chess-teacher/contract";
import type { Db } from "./db/client.ts";
import { settingsSecretIsDefault, type Env } from "./env.ts";
import { failure, type ApiApp, zValidator } from "./http.ts";
import {
  candidateLlmConfig,
  deleteLlmKey,
  instanceSettingsView,
  managedByHost,
  saveCoachedGamesLimit,
  saveLlmSettings,
} from "./instance-settings.ts";
import type { LlmConfig } from "./llm-config.ts";
import { LlmProviderError, type LlmClient } from "./llm-provider.ts";
import type { SecretBox } from "./secret-box.ts";

/** What the admin's routes share with the rest of the app. */
interface AdminDeps {
  db: Db;
  env: Env;
  box: SecretBox;
  /** A client for a model's settings (`llmClientOf`); tests stand in for the network under it. */
  llmClientOf: (config: LlmConfig) => LlmClient;
}

/** A question any model answers in a few tokens, in the structure every answer is asked for in. */
const TEST_REQUEST = {
  system: "You are checking that a connection works.",
  user: 'Answer with {"ok": true}.',
  schema: {
    type: "object",
    properties: { ok: { type: "boolean" } },
    required: ["ok"],
    additionalProperties: false,
  },
  maxTokens: 50,
};

export function adminRoutes(app: ApiApp, deps: AdminDeps) {
  const { db, env, box, llmClientOf } = deps;
  const view = () => instanceSettingsView(db, env, box);
  let warnedOfSecret = false;

  app.get("/admin/instance", async (c) => c.json<InstanceSettingsResponse>(await view()));

  app.put("/admin/instance/llm", zValidator("json", LlmSettingsBody), async (c) => {
    if (managedByHost(env).llm) return c.json(failure("managed_by_host"), 409);
    const body = c.req.valid("json");
    if ((await saveLlmSettings(db, box, body)) === "llm_key_required")
      return c.json(failure("llm_key_required"), 400);
    if (body.apiKey !== undefined && settingsSecretIsDefault(env) && !warnedOfSecret) {
      warnedOfSecret = true;
      console.warn(
        "The coach's API key was saved encrypted with the public development secret: anyone with " +
          "the database can read it. Set LLM_SETTINGS_SECRET, then enter the key again.",
      );
    }
    return c.json<InstanceSettingsResponse>(await view());
  });

  app.delete("/admin/instance/llm/key", async (c) => {
    if (managedByHost(env).llm) return c.json(failure("managed_by_host"), 409);
    await deleteLlmKey(db);
    return c.json<InstanceSettingsResponse>(await view());
  });

  /**
   * One small request to the model the body describes, nothing saved. What went wrong is said
   * as the coach's errors are, never with the provider's words, which may echo the key.
   */
  app.post("/admin/instance/llm/test", zValidator("json", LlmSettingsBody), async (c) => {
    if (managedByHost(env).llm) return c.json(failure("managed_by_host"), 409);
    const config = await candidateLlmConfig(db, box, c.req.valid("json"));
    if (config === "llm_key_required") return c.json(failure(config), 400);
    if (!config) return c.json(failure("invalid_request"), 400);
    try {
      const reply = await llmClientOf(config).complete({ model: config.model, ...TEST_REQUEST });
      return c.json<LlmTestResponse>({ ok: true, model: reply.model });
    } catch (error) {
      return c.json<LlmTestResponse>({ ok: false, error: testError(error) });
    }
  });

  app.put("/admin/instance/coached-games", zValidator("json", CoachedGamesSettingsBody), async (c) => {
    if (managedByHost(env).coachedGames) return c.json(failure("managed_by_host"), 409);
    await saveCoachedGamesLimit(db, c.req.valid("json").limit);
    return c.json<InstanceSettingsResponse>(await view());
  });
}

/** A provider's refusal as the coach reports it; no status, or no answer at all, is "unreachable". */
function testError(error: unknown): string {
  if (!(error instanceof LlmProviderError)) return "unreachable";
  const { reason } = error;
  if (reason.kind !== "status") return reason.kind;
  return reason.status === undefined ? "unreachable" : `API error ${reason.status}`;
}
