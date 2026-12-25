/**
 * The instance's settings for its admin (D21): the coach's model, with its key write-only, the
 * coached games allowance, and who may sign up, with the allowlist (D22). Behind `requireAdmin`
 * (app.ts). The only place the model and the allowance are set (D23).
 */

import {
  AllowlistAddBody,
  CoachedGamesSettingsBody,
  LlmModelsBody,
  LlmSettingsBody,
  SignupSettingsBody,
} from "@chess-teacher/contract";
import type {
  AllowlistAddResponse,
  AllowlistResponse,
  InstanceSettingsResponse,
  LlmFailure,
  LlmModelsResponse,
  LlmTestResponse,
  OkResponse,
} from "@chess-teacher/contract";
import type { Db } from "./db/client.ts";
import { settingsSecretIsDefault, type Env } from "./env.ts";
import { failure, type ApiApp, zValidator } from "./http.ts";
import {
  candidateLlmConnection,
  deleteLlmKey,
  instanceSettingsView,
  saveCoachedGamesLimit,
  saveLlmSettings,
  saveSignupMode,
} from "./instance-settings.ts";
import type { LlmConnection } from "./llm-config.ts";
import { LlmProviderError, type LlmClient } from "./llm-provider.ts";
import type { SecretBox } from "./secret-box.ts";
import { addToAllowlist, listAllowlist, removeFromAllowlist } from "./signup-allowlist.ts";

/** What the admin's routes share with the rest of the app. */
interface AdminDeps {
  db: Db;
  env: Env;
  box: SecretBox;
  /** A client for a connection (`llmClientOf`); tests stand in for the network under it. */
  llmClientOf: (config: LlmConnection) => LlmClient;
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
    await deleteLlmKey(db);
    return c.json<InstanceSettingsResponse>(await view());
  });

  /**
   * One small request to the model the body describes, nothing saved. What went wrong is said
   * as a code, never with the provider's words, which may echo the key.
   */
  app.post("/admin/instance/llm/test", zValidator("json", LlmSettingsBody), async (c) => {
    const body = c.req.valid("json");
    const connection = await candidateLlmConnection(db, box, body);
    if (connection === "llm_key_required") return c.json(failure(connection), 400);
    if (!connection) return c.json(failure("invalid_request"), 400);
    try {
      const reply = await llmClientOf(connection).complete({ model: body.model, ...TEST_REQUEST });
      return c.json<LlmTestResponse>({ ok: true, model: reply.model });
    } catch (error) {
      return c.json<LlmTestResponse>(llmFailureOf(error));
    }
  });

  /**
   * The models the provider the body describes offers, for the admin to choose from; the key
   * goes where it may as for trying a model, and what went wrong is said in the same codes.
   */
  app.post("/admin/instance/llm/models", zValidator("json", LlmModelsBody), async (c) => {
    const connection = await candidateLlmConnection(db, box, c.req.valid("json"));
    if (connection === "llm_key_required") return c.json(failure(connection), 400);
    if (!connection) return c.json(failure("invalid_request"), 400);
    try {
      const models = (await llmClientOf(connection).models?.()) ?? [];
      return c.json<LlmModelsResponse>({ ok: true, models });
    } catch (error) {
      return c.json<LlmModelsResponse>(llmFailureOf(error));
    }
  });

  app.put("/admin/instance/coached-games", zValidator("json", CoachedGamesSettingsBody), async (c) => {
    const saved = await saveCoachedGamesLimit(db, c.req.valid("json").limit);
    if (saved !== "saved") return c.json(failure(saved), 409);
    return c.json<InstanceSettingsResponse>(await view());
  });

  app.put("/admin/instance/signup", zValidator("json", SignupSettingsBody), async (c) => {
    const saved = await saveSignupMode(db, c.req.valid("json").mode);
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

/** What went wrong, as the contract's codes; no status, or no answer at all, is "unreachable". */
function llmFailureOf(error: unknown): LlmFailure {
  if (!(error instanceof LlmProviderError)) return { ok: false, error: "unreachable" };
  const { reason } = error;
  switch (reason.kind) {
    case "authentication":
      return { ok: false, error: "authentication" };
    case "rate limited":
      return { ok: false, error: "rate_limited" };
    case "status":
      return reason.status === undefined
        ? { ok: false, error: "unreachable" }
        : { ok: false, error: "status", status: reason.status };
  }
}
