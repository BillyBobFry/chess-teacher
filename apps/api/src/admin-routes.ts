/**
 * The instance's settings for its admin (D21): the coach's model, with its key write-only, the
 * coached games allowance, and who may sign up, with the allowlist (D22). Behind `requireAdmin`
 * (app.ts). The model or allowance the host's environment makes can't be changed here:
 * `managed_by_host`.
 */

import {
  AllowlistAddBody,
  CoachedGamesSettingsBody,
  LlmSettingsBody,
  SignupSettingsBody,
} from "@chess-teacher/contract";
import type {
  AllowlistAddResponse,
  AllowlistResponse,
  InstanceSettingsResponse,
  LlmTestResponse,
  OkResponse,
} from "@chess-teacher/contract";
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
  saveSignupMode,
} from "./instance-settings.ts";
import type { LlmConfig } from "./llm-config.ts";
import { LlmProviderError, type LlmClient } from "./llm-provider.ts";
import type { SecretBox } from "./secret-box.ts";
import { addToAllowlist, listAllowlist, removeFromAllowlist } from "./signup-allowlist.ts";

/** What the admin's routes share with the rest of the app. */
interface AdminDeps {
  db: Db;
  env: Env;
  box: SecretBox;
  /** A client for a model's settings (`llmClientOf`); tests stand in for the network under it. */
  llmClientOf: (config: LlmConfig) => LlmClient;
  isUuid: (id: string) => boolean;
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
  const { db, env, box, llmClientOf, isUuid } = deps;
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
    const saved = await saveCoachedGamesLimit(db, c.req.valid("json").limit);
    if (saved !== "saved") return c.json(failure(saved), 409);
    return c.json<InstanceSettingsResponse>(await view());
  });

  app.put("/admin/instance/signup", zValidator("json", SignupSettingsBody), async (c) => {
    const saved = await saveSignupMode(db, env, c.req.valid("json").mode);
    if (saved !== "saved") return c.json(failure(saved), 409);
    return c.json<InstanceSettingsResponse>(await view());
  });

  // The allowlist stays the admin's to change while sign-ups are open: it is unused then, and harmless.
  app.get("/admin/instance/allowlist", async (c) =>
    c.json<AllowlistResponse>({ entries: await listAllowlist(db) }),
  );

  app.post("/admin/instance/allowlist", zValidator("json", AllowlistAddBody), async (c) => {
    const result = await addToAllowlist(db, c.get("userId"), c.req.valid("json").entry);
    if (typeof result === "string") return c.json(failure(result), 400);
    return c.json<AllowlistAddResponse>(result);
  });

  app.delete("/admin/instance/allowlist/:id", async (c) => {
    const id = c.req.param("id");
    if (!isUuid(id) || !(await removeFromAllowlist(db, id))) return c.json(failure("not_found"), 404);
    return c.json<OkResponse>({ ok: true });
  });
}

/** A provider's refusal as the coach reports it; no status, or no answer at all, is "unreachable". */
function testError(error: unknown): string {
  if (!(error instanceof LlmProviderError)) return "unreachable";
  const { reason } = error;
  if (reason.kind !== "status") return reason.kind;
  return reason.status === undefined ? "unreachable" : `API error ${reason.status}`;
}
