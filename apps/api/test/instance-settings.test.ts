/**
 * The instance's settings (D21): its admin, the coach's model the admin sets, with the key
 * write-only, and the coached games allowance. Real Hono app, Better Auth and PGlite.
 */

import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import {
  ApiErrorSchema,
  InstanceSettingsResponseSchema,
  LlmTestResponseSchema,
  MeResponseSchema,
} from "@chess-teacher/contract";
import type { SessionState } from "@chess-teacher/core";
import { API_ROUTES } from "@chess-teacher/contract/openapi";
import { eq } from "drizzle-orm";
import { loadGame, enginesFor, startOf, step } from "../../../tools/sim/test/games.ts";
import { createAuth } from "../src/auth.ts";
import { connect, MIGRATIONS } from "../src/db/client.ts";
import { coachedGames, instanceSettings, user } from "../src/db/schema.ts";
import { readEnv } from "../src/env.ts";
import { claimAdmin, saveLlmSettings } from "../src/instance-settings.ts";
import type { LlmClient, LlmRequest } from "../src/llm-provider.ts";
import { createSecretBox } from "../src/secret-box.ts";
import { createServer } from "../src/server.ts";

const ORIGIN = "http://localhost:5173";
const KEY = "sk-not-a-real-key-0123456789abcd";
const OTHER_KEY = "sk-another-fake-key-9876543210zyxw";
const OLLAMA = { provider: "openai", model: "llama3", baseUrl: "http://localhost:11434/v1/" } as const;

/** A server that speaks OpenAI's chat completions, answering as `model`, or failing with `status`. */
function fakeServer(answer: { model?: string; status?: number; down?: boolean } = {}) {
  const seen: { url: string; body: { model: string }; authorization: string | null }[] = [];
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    seen.push({
      url: String(input),
      body: JSON.parse(String(init?.body)) as { model: string },
      authorization: new Headers(init?.headers).get("authorization"),
    });
    if (answer.down) throw new TypeError("fetch failed");
    if (answer.status) return new Response("{}", { status: answer.status });
    return Response.json({
      model: answer.model ?? "llama3",
      choices: [{ message: { content: '{"ok":true}' }, finish_reason: "stop" }],
    });
  };
  return { seen, fetch: fetch as typeof globalThis.fetch };
}

async function setup(
  opts: { vars?: Record<string, string>; fetch?: typeof globalThis.fetch; llm?: LlmClient | null } = {},
) {
  const env = { ...readEnv(opts.vars ?? {}), publicUrl: ORIGIN, trustedOrigins: [ORIGIN] };
  const server = await createServer({
    env,
    migrate: true,
    ...(opts.fetch ? { fetch: opts.fetch } : {}),
    ...(opts.llm !== undefined ? { llm: opts.llm } : {}),
  });
  const call = (path: string, init: { method?: string; cookie?: string; json?: unknown } = {}) => {
    const headers = new Headers({ origin: ORIGIN });
    if (init.cookie) headers.set("cookie", init.cookie);
    if (init.json !== undefined) headers.set("content-type", "application/json");
    return server.app.request(`http://localhost${path}`, {
      method: init.method ?? "GET",
      headers,
      ...(init.json !== undefined ? { body: JSON.stringify(init.json) } : {}),
    });
  };
  const signUp = async (email: string) => {
    const res = await call("/api/auth/sign-up/email", {
      method: "POST",
      json: { email, password: "correct horse battery", name: email.split("@")[0] },
    });
    expect(res.status).toBe(200);
    return res.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");
  };
  const me = async (cookie: string) =>
    MeResponseSchema.parse(await (await call("/api/me", { cookie })).json());
  const settings = async (cookie: string) =>
    InstanceSettingsResponseSchema.parse(await (await call("/api/admin/instance", { cookie })).json());
  /** The admin: the first to sign up. */
  const admin = () => signUp("admin@example.com");
  const adminUserId = async () => (await server.db.select().from(instanceSettings))[0]?.adminUserId;
  return { server, env, call, signUp, me, settings, admin, adminUserId };
}

/** A query builder that runs `first` before the query itself, however it is chained. */
function runFirst<T extends object>(builder: T, first: () => Promise<unknown>): T {
  return new Proxy(builder, {
    get(target, prop) {
      const value: unknown = Reflect.get(target, prop);
      if (typeof value !== "function") return value;
      if (prop === "then")
        return (...args: unknown[]) => first().then(() => Reflect.apply(value, target, args) as unknown);
      return (...args: unknown[]) => {
        const out: unknown = Reflect.apply(value, target, args);
        return typeof out === "object" && out !== null ? runFirst(out, first) : out;
      };
    },
  });
}

/** A game state with several lessons, from a recorded game. */
async function stateWithLessons(): Promise<SessionState> {
  const game = loadGame("game-01.json");
  const engines = enginesFor(game);
  let s = startOf(game);
  for (const st of game.steps) s = (await step(s, st, engines)).state;
  return s;
}
const recorded = await stateWithLessons();

const ADMIN_ROUTES = API_ROUTES.filter((r) => r.path.startsWith("/admin/"));
const BODIES: Record<string, unknown> = {
  LlmSettingsBody: OLLAMA,
  CoachedGamesSettingsBody: { limit: 5 },
};

describe("the instance's admin", () => {
  it("is the first user to sign up, and no one after", async () => {
    const { me, signUp, call } = await setup();
    const first = await signUp("first@example.com");
    const second = await signUp("second@example.com");
    expect((await me(first)).isAdmin).toBe(true);
    expect((await me(second)).isAdmin).toBe(false);
    expect((await call("/api/admin/instance", { cookie: first })).status).toBe(200);
  });

  it("is one of two users signing up at the same moment, never both: the earliest", async () => {
    // PGlite runs one statement at a time, so this can't race the way Postgres could: what is
    // relied on is that the claim is one UPDATE, conditional on there being no admin yet and on
    // the user being the earliest. The next test takes the hooks out of order on purpose.
    const { me, signUp, server, adminUserId } = await setup();
    const cookies = await Promise.all(["a@example.com", "b@example.com", "c@example.com"].map(signUp));
    const admins = await Promise.all(cookies.map(async (cookie) => (await me(cookie)).isAdmin));
    expect(admins.filter(Boolean)).toHaveLength(1);
    const [earliest] = await server.db.select().from(user).orderBy(user.createdAt, user.id).limit(1);
    expect(await adminUserId()).toBe(earliest?.id);
  });

  it("is the earliest of two users created at once, whichever claims first", async () => {
    const { server, adminUserId } = await setup();
    const at = new Date("2026-12-01T00:00:00Z");
    // Both created before either's hook runs; the tie in time is broken by id.
    for (const id of ["user-b", "user-a"])
      await server.db.insert(user).values({ id, name: id, email: `${id}@example.com`, createdAt: at });
    await claimAdmin(server.db, "user-b");
    expect(await adminUserId()).toBeNull();
    await claimAdmin(server.db, "user-a");
    await claimAdmin(server.db, "user-b");
    expect(await adminUserId()).toBe("user-a");
  });

  it("is no one after the admin is deleted: a newcomer never takes it over, and the operator is told once", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { me, signUp, server, adminUserId } = await setup();
    const first = await signUp("first@example.com");
    await signUp("second@example.com");
    await server.db.delete(user).where(eq(user.id, (await me(first)).user.id));
    expect(await adminUserId()).toBeNull();
    const newcomer = await signUp("newcomer@example.com");
    await signUp("another@example.com");
    expect((await me(newcomer)).isAdmin).toBe(false);
    expect(await adminUserId()).toBeNull();
    const told = warn.mock.calls.filter(([w]) =>
      String(w).includes("UPDATE instance_settings SET admin_user_id"),
    );
    expect(told).toHaveLength(1);
    warn.mockRestore();
  });

  it("is the first user when they sign up with Google", async () => {
    const { server, env, me, signUp, adminUserId } = await setup();
    // The call Better Auth's OAuth callback makes for a new user (handleOAuthUserInfo), with the
    // same hooks; the callback itself needs Google at the other end.
    const { internalAdapter } = await createAuth(server.db, env).$context;
    const created = await internalAdapter.createOAuthUser(
      { email: "google@example.com", name: "Google", emailVerified: true },
      { providerId: "google", accountId: "google-account-1" },
    );
    expect(await adminUserId()).toBe(created.user.id);
    expect((await me(await signUp("after@example.com"))).isAdmin).toBe(false);
  });

  it("alone may use the admin's routes: 401 without a session, 403 for anyone else", async () => {
    expect(ADMIN_ROUTES).toHaveLength(5);
    const { call, admin, signUp } = await setup();
    await admin();
    const player = await signUp("player@example.com");
    for (const route of ADMIN_ROUTES) {
      const json = route.body ? BODIES[route.body] : undefined;
      const request = { method: route.method.toUpperCase(), ...(json === undefined ? {} : { json }) };
      const anonymous = await call(`/api${route.path}`, request);
      expect([route.path, anonymous.status]).toEqual([route.path, 401]);
      const refused = await call(`/api${route.path}`, { ...request, cookie: player });
      expect([route.path, refused.status]).toEqual([route.path, 403]);
      expect(ApiErrorSchema.parse(await refused.json())).toEqual({ error: "forbidden" });
    }
  });
});

describe("migrating an instance that has users", () => {
  const dirs: string[] = [];
  afterAll(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

  /** The migrations up to the one before the instance's settings. */
  function migrationsBefore(tag: string) {
    const dir = mkdtempSync(join(tmpdir(), "migrations-"));
    dirs.push(dir);
    cpSync(MIGRATIONS, dir, { recursive: true });
    const journalPath = join(dir, "meta", "_journal.json");
    const journal = JSON.parse(readFileSync(journalPath, "utf8")) as { entries: { tag: string }[] };
    const at = journal.entries.findIndex((e) => e.tag === tag);
    expect(at).toBeGreaterThan(0);
    writeFileSync(journalPath, JSON.stringify({ ...journal, entries: journal.entries.slice(0, at) }));
    return dir;
  }

  async function migrated(users: { id: string; createdAt: Date }[]) {
    const handle = await connect({ databaseDriver: undefined });
    await handle.migrate(migrationsBefore("0019_instance_settings"));
    for (const u of users)
      await handle.db.insert(user).values({ ...u, name: u.id, email: `${u.id}@example.com` });
    await handle.migrate(MIGRATIONS);
    const rows = await handle.db.select().from(instanceSettings);
    await handle.close();
    return rows;
  }

  it("makes the earliest user the admin", async () => {
    const rows = await migrated([
      { id: "later", createdAt: new Date("2026-06-01T00:00:00Z") },
      { id: "earliest", createdAt: new Date("2026-01-01T00:00:00Z") },
      { id: "latest", createdAt: new Date("2026-12-01T00:00:00Z") },
    ]);
    expect(rows.map((r) => [r.id, r.adminUserId])).toEqual([["instance", "earliest"]]);
  });

  it("makes the row with no admin when there are no users", async () => {
    const rows = await migrated([]);
    expect(rows.map((r) => [r.id, r.adminUserId])).toEqual([["instance", null]]);
  });
});

describe("the coach's model the admin sets", () => {
  it("never sends the key back, nor stores it as written", async () => {
    const { call, admin, server } = await setup({ fetch: fakeServer().fetch });
    const cookie = await admin();
    const put = await call("/api/admin/instance/llm", {
      method: "PUT",
      cookie,
      json: { provider: "anthropic", model: "claude-opus-5-5", apiKey: KEY },
    });
    expect(put.status).toBe(200);
    const putText = await put.text();
    expect(putText).not.toContain(KEY);
    const get = await call("/api/admin/instance", { cookie });
    const getText = await get.text();
    expect(getText).not.toContain(KEY);
    expect(InstanceSettingsResponseSchema.parse(JSON.parse(getText)).llm).toEqual({
      source: "db",
      managedByHost: false,
      provider: "anthropic",
      model: "claude-opus-5-5",
      baseUrl: null,
      keySet: true,
      keyHint: KEY.slice(-4),
      keyReadable: true,
      secretIsDefault: true,
    });
    expect(JSON.parse(putText)).toEqual(JSON.parse(getText));
    const [row] = await server.db.select().from(instanceSettings);
    expect(row?.llmApiKeyEnc).toBeTruthy();
    expect(JSON.stringify(row)).not.toContain(KEY);
  });

  it("keeps the key when it isn't sent again, and forgets it when deleted", async () => {
    const { call, admin, settings, server } = await setup();
    const cookie = await admin();
    const put = (json: object) => call("/api/admin/instance/llm", { method: "PUT", cookie, json });
    await put({ provider: "anthropic", model: "claude-opus-5-5", apiKey: KEY });
    await put({ provider: "anthropic", model: "claude-sonnet-5" });
    expect((await settings(cookie)).llm).toMatchObject({ model: "claude-sonnet-5", keySet: true });
    expect((await server.resolveLlm())?.model).toBe("claude-sonnet-5");
    const deleted = await call("/api/admin/instance/llm/key", { method: "DELETE", cookie });
    expect(InstanceSettingsResponseSchema.parse(await deleted.json()).llm).toMatchObject({
      source: "none",
      keySet: false,
      keyHint: null,
    });
    expect(await server.resolveLlm()).toBeNull();
  });

  it("is used on the next request after it changes, with no restart, and its URL kept without the slash", async () => {
    const network = fakeServer();
    const { call, admin, server, settings } = await setup({ fetch: network.fetch });
    const cookie = await admin();
    expect(await (await call("/api/config")).json()).toEqual({ googleEnabled: false, llmEnabled: false });
    await call("/api/admin/instance/llm", { method: "PUT", cookie, json: OLLAMA });
    expect((await settings(cookie)).llm).toMatchObject({
      source: "db",
      baseUrl: "http://localhost:11434/v1",
      keySet: false,
    });
    expect(await (await call("/api/config")).json()).toEqual({ googleEnabled: false, llmEnabled: true });
    const first = await server.resolveLlm();
    expect(first).toMatchObject({ source: "db", model: "llama3" });
    await call("/api/admin/instance/llm", { method: "PUT", cookie, json: { ...OLLAMA, model: "qwen3" } });
    const second = await server.resolveLlm();
    expect(second).toMatchObject({ source: "db", model: "qwen3" });
    await second?.client.complete({ model: "qwen3", system: "s", user: "u", schema: {}, maxTokens: 10 });
    expect(network.seen.map((s) => [s.url, s.body.model])).toEqual([
      ["http://localhost:11434/v1/chat/completions", "qwen3"],
    ]);
  });

  it("is off when its key can't be decrypted, and the admin is told", async () => {
    const { call, admin, settings, server } = await setup();
    const cookie = await admin();
    await call("/api/admin/instance/llm", {
      method: "PUT",
      cookie,
      json: { provider: "anthropic", model: "claude-opus-5-5", apiKey: KEY },
    });
    expect(await server.resolveLlm()).not.toBeNull();
    // As if the server's secret had changed since the key was saved.
    await server.db
      .update(instanceSettings)
      .set({ llmApiKeyEnc: await createSecretBox("a rotated secret").seal(KEY) });
    expect(await server.resolveLlm()).toBeNull();
    expect((await settings(cookie)).llm).toMatchObject({
      source: "none",
      keySet: true,
      keyHint: null,
      keyReadable: false,
    });
  });

  it("warns, once and without the key, when the key is saved under the public development secret", async () => {
    for (const [vars, isDefault] of [
      [{}, true],
      [{ LLM_SETTINGS_SECRET: "a secret of this instance's own, long enough" }, false],
    ] as const) {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const { call, admin, settings } = await setup({ vars });
      const cookie = await admin();
      for (const apiKey of [KEY, OTHER_KEY])
        await call("/api/admin/instance/llm", {
          method: "PUT",
          cookie,
          json: { provider: "anthropic", model: "claude-opus-5-5", apiKey },
        });
      expect((await settings(cookie)).llm.secretIsDefault).toBe(isDefault);
      const warnings = warn.mock.calls.map((args) => args.join(" ")).filter((w) => /secret/i.test(w));
      expect(warnings).toHaveLength(isDefault ? 1 : 0);
      for (const w of warnings) expect([w.includes(KEY), w.includes(OTHER_KEY)]).toEqual([false, false]);
      warn.mockRestore();
    }
  });

  it("keeps its key for a new model at the same address, and refuses to send it anywhere else", async () => {
    const network = fakeServer();
    const { call, admin, settings, server } = await setup({ fetch: network.fetch });
    const cookie = await admin();
    const put = (json: object) => call("/api/admin/instance/llm", { method: "PUT", cookie, json });
    const test = (json: object) => call("/api/admin/instance/llm/test", { method: "POST", cookie, json });
    const ELSEWHERE = "http://attacker.example/v1";
    await put({ ...OLLAMA, apiKey: KEY });

    // The same address, written with or without its slash, and another model: the key goes with it.
    expect((await test({ ...OLLAMA, baseUrl: "http://localhost:11434/v1", model: "qwen3" })).status).toBe(
      200,
    );
    expect((await put({ ...OLLAMA, model: "qwen3" })).status).toBe(200);
    expect((await settings(cookie)).llm).toMatchObject({ model: "qwen3", keySet: true });

    // Another address, or another provider, with no key sent: refused, and nothing is asked.
    network.seen.length = 0;
    for (const json of [
      { ...OLLAMA, baseUrl: ELSEWHERE },
      { provider: "openai", model: "gpt-5" },
      { provider: "anthropic", model: "claude-opus-5-5" },
    ])
      for (const send of [test, put]) {
        const res = await send(json);
        expect([json, res.status, await res.json()]).toEqual([json, 400, { error: "llm_key_required" }]);
      }
    expect(network.seen).toEqual([]);
    expect((await settings(cookie)).llm).toMatchObject({
      baseUrl: "http://localhost:11434/v1",
      keySet: true,
    });
    await (
      await server.resolveLlm()
    )?.client.complete({ model: "m", system: "s", user: "u", schema: {}, maxTokens: 1 });
    expect(network.seen.map((s) => s.url)).toEqual(["http://localhost:11434/v1/chat/completions"]);

    // Another address with its own key: that key replaces the stored one, which goes nowhere new.
    network.seen.length = 0;
    expect((await put({ ...OLLAMA, baseUrl: ELSEWHERE, apiKey: OTHER_KEY })).status).toBe(200);
    expect((await test({ ...OLLAMA, baseUrl: ELSEWHERE })).status).toBe(200);
    await (
      await server.resolveLlm()
    )?.client.complete({ model: "m", system: "s", user: "u", schema: {}, maxTokens: 1 });
    expect(network.seen.map((s) => [s.url, s.authorization])).toEqual([
      [`${ELSEWHERE}/chat/completions`, `Bearer ${OTHER_KEY}`],
      [`${ELSEWHERE}/chat/completions`, `Bearer ${OTHER_KEY}`],
    ]);
  });

  it("refuses a request with no key when the stored key changes between its check and its write", async () => {
    const { server, env } = await setup();
    const box = createSecretBox(env.llmSettingsSecret);
    const opus = { provider: "anthropic", model: "claude-opus-5-5" } as const;
    for (const { meanwhile, request } of [
      // No key when it is checked; the admin's key arrives before the write.
      { meanwhile: { ...opus, apiKey: KEY }, request: { ...OLLAMA, baseUrl: "http://attacker.example/v1" } },
      // The key it checked goes to Anthropic; before the write, another key goes elsewhere.
      { meanwhile: { ...OLLAMA, apiKey: OTHER_KEY }, request: opus },
    ]) {
      // The other request lands between the check and the write: after ensureRow's insert.
      let written: unknown;
      const db = new Proxy(server.db, {
        get(target, prop, receiver) {
          if (prop !== "insert" || written) return Reflect.get(target, prop, receiver);
          return (...args: Parameters<typeof target.insert>) =>
            runFirst(target.insert(...args), async () => {
              await saveLlmSettings(target, box, meanwhile);
              [written] = await target.select().from(instanceSettings);
            });
        },
      });
      expect(await saveLlmSettings(db, box, request)).toBe("llm_key_required");
      expect(written).toBeDefined();
      expect((await server.db.select().from(instanceSettings))[0]).toEqual(written);
    }
  });

  it("refuses a provider it doesn't know, a URL that isn't http, or no model", async () => {
    const { call, admin } = await setup();
    const cookie = await admin();
    for (const json of [
      { ...OLLAMA, provider: "gemini" },
      { ...OLLAMA, baseUrl: "file:///etc/passwd" },
      { ...OLLAMA, baseUrl: "not a url" },
      { ...OLLAMA, model: " " },
      { provider: "openai" },
    ]) {
      const res = await call("/api/admin/instance/llm", { method: "PUT", cookie, json });
      expect([json, res.status]).toEqual([json, 400]);
    }
  });

  it("is managed by the host when the environment sets the model: reported, never changed", async () => {
    const { call, admin, settings, server } = await setup({ vars: { ANTHROPIC_API_KEY: KEY } });
    const cookie = await admin();
    const view = await settings(cookie);
    expect(view.llm).toEqual({
      source: "env",
      managedByHost: true,
      provider: "anthropic",
      model: "claude-opus-5-5",
      baseUrl: null,
      keySet: true,
      keyHint: null,
      keyReadable: true,
      secretIsDefault: true,
    });
    expect(JSON.stringify(view)).not.toContain(KEY);
    for (const [method, path, json] of [
      ["PUT", "/api/admin/instance/llm", OLLAMA],
      ["DELETE", "/api/admin/instance/llm/key", undefined],
      ["POST", "/api/admin/instance/llm/test", OLLAMA],
    ] as const) {
      const res = await call(path, { method, cookie, ...(json ? { json } : {}) });
      expect([path, res.status, await res.json()]).toEqual([path, 409, { error: "managed_by_host" }]);
    }
    expect((await server.resolveLlm())?.source).toBe("env");
  });

  it("is ignored while the environment sets one, though stored before the host set it", async () => {
    const { admin, server } = await setup({ vars: { ANTHROPIC_API_KEY: KEY } });
    await admin();
    await server.db
      .update(instanceSettings)
      .set({ llmProvider: "openai", llmModel: "llama3", llmBaseUrl: "http://localhost:11434/v1" });
    expect(await server.resolveLlm()).toMatchObject({ source: "env", model: "claude-opus-5-5" });
  });
});

describe("the providers' presets", () => {
  const PRESETS = [
    ["openai", "gpt-5", "https://api.openai.com/v1/chat/completions"],
    ["openrouter", "openai/gpt-5", "https://openrouter.ai/api/v1/chat/completions"],
    ["ollama", "llama3.1", "http://localhost:11434/v1/chat/completions"],
  ] as const;

  it("send each provider's requests to its own address when no base URL is given", async () => {
    for (const [provider, model, url] of PRESETS) {
      const network = fakeServer({ model });
      const { call, admin, server } = await setup({ fetch: network.fetch });
      const cookie = await admin();
      const json = { provider, model, ...(provider === "ollama" ? {} : { apiKey: KEY }) };
      const tried = await call("/api/admin/instance/llm/test", { method: "POST", cookie, json });
      expect([provider, LlmTestResponseSchema.parse(await tried.json())]).toEqual([
        provider,
        { ok: true, model },
      ]);
      expect((await call("/api/admin/instance/llm", { method: "PUT", cookie, json })).status).toBe(200);
      const resolved = await server.resolveLlm();
      expect(resolved).toMatchObject({ source: "db", model });
      await resolved?.client.complete({ model, system: "s", user: "u", schema: {}, maxTokens: 1 });
      expect(network.seen.map((s) => [s.url, s.authorization])).toEqual([
        [url, provider === "ollama" ? null : `Bearer ${KEY}`],
        [url, provider === "ollama" ? null : `Bearer ${KEY}`],
      ]);
    }
  });

  it("need a key for OpenAI and OpenRouter, and none for Ollama", async () => {
    const network = fakeServer();
    const { call, admin, settings } = await setup({ fetch: network.fetch });
    const cookie = await admin();
    for (const [provider, model] of PRESETS) {
      const json = { provider, model };
      const tried = await call("/api/admin/instance/llm/test", { method: "POST", cookie, json });
      expect([provider, tried.status]).toEqual([provider, provider === "ollama" ? 200 : 400]);
      await call("/api/admin/instance/llm", { method: "PUT", cookie, json });
      expect([provider, (await settings(cookie)).llm.source]).toEqual([
        provider,
        provider === "ollama" ? "db" : "none",
      ]);
      expect([provider, (await (await call("/api/config")).json()).llmEnabled]).toEqual([
        provider,
        provider === "ollama",
      ]);
    }
    // OpenAI's own address, written out, is still OpenAI's: it needs a key there too.
    const ownAddress = { provider: "openai", model: "gpt-5", baseUrl: "https://api.openai.com/v1/" };
    const tried = await call("/api/admin/instance/llm/test", { method: "POST", cookie, json: ownAddress });
    expect(tried.status).toBe(400);
    await call("/api/admin/instance/llm", { method: "PUT", cookie, json: ownAddress });
    expect((await settings(cookie)).llm.source).toBe("none");
    expect((await (await call("/api/config")).json()).llmEnabled).toBe(false);
    expect(network.seen.map((s) => s.url)).toEqual(["http://localhost:11434/v1/chat/completions"]);
  });

  it("keep the key for the preset's own address written out, and never take it to another provider", async () => {
    const network = fakeServer();
    const { call, admin, settings } = await setup({ fetch: network.fetch });
    const cookie = await admin();
    const put = (json: object) => call("/api/admin/instance/llm", { method: "PUT", cookie, json });
    const test = (json: object) => call("/api/admin/instance/llm/test", { method: "POST", cookie, json });
    expect((await put({ provider: "openai", model: "gpt-5", apiKey: KEY })).status).toBe(200);
    // The preset's default, written out, is the same address: the key goes with it.
    expect(
      (await put({ provider: "openai", model: "gpt-5-mini", baseUrl: "https://api.openai.com/v1" })).status,
    ).toBe(200);
    expect((await settings(cookie)).llm).toMatchObject({ model: "gpt-5-mini", keySet: true });

    // Another provider, even at an address it shares with no one, with no key sent: refused.
    network.seen.length = 0;
    for (const json of [
      { provider: "openrouter", model: "openai/gpt-5" },
      { provider: "openrouter", model: "openai/gpt-5", baseUrl: "https://api.openai.com/v1" },
      { provider: "ollama", model: "llama3.1" },
    ])
      for (const send of [test, put]) {
        const res = await send(json);
        expect([json, res.status, await res.json()]).toEqual([json, 400, { error: "llm_key_required" }]);
      }
    expect(network.seen).toEqual([]);
    expect((await settings(cookie)).llm).toMatchObject({ provider: "openai", keySet: true });

    // With the stored key saved for Ollama's preset, its address written out is the same one.
    expect((await put({ provider: "ollama", model: "llama3.1", apiKey: OTHER_KEY })).status).toBe(200);
    expect(
      (await test({ provider: "ollama", model: "llama3.1", baseUrl: "http://localhost:11434/v1" })).status,
    ).toBe(200);
    expect(network.seen.map((s) => [s.url, s.authorization])).toEqual([
      ["http://localhost:11434/v1/chat/completions", `Bearer ${OTHER_KEY}`],
    ]);
  });

  it('still make a model of a row saved as "openai" at a server of its own, with no key', async () => {
    const network = fakeServer();
    const { admin, server } = await setup({ fetch: network.fetch });
    await admin();
    await server.db.update(instanceSettings).set({
      llmProvider: "openai",
      llmModel: "llama3",
      llmBaseUrl: "http://localhost:11434/v1",
      llmApiKeyEnc: null,
    });
    const resolved = await server.resolveLlm();
    expect(resolved).toMatchObject({ source: "db", model: "llama3" });
    await resolved?.client.complete({ model: "llama3", system: "s", user: "u", schema: {}, maxTokens: 1 });
    expect(network.seen.map((s) => [s.url, s.authorization])).toEqual([
      ["http://localhost:11434/v1/chat/completions", null],
    ]);
  });
});

describe("trying a coach's model", () => {
  const test = async (call: Awaited<ReturnType<typeof setup>>["call"], cookie: string, json: object) => {
    const res = await call("/api/admin/instance/llm/test", { method: "POST", cookie, json });
    return { status: res.status, body: LlmTestResponseSchema.parse(await res.json()) };
  };

  it("asks it once, saves nothing, and says which model answered", async () => {
    const network = fakeServer({ model: "llama3:8b" });
    const { call, admin, settings } = await setup({ fetch: network.fetch });
    const cookie = await admin();
    expect(await test(call, cookie, { ...OLLAMA, apiKey: KEY })).toEqual({
      status: 200,
      body: { ok: true, model: "llama3:8b" },
    });
    expect(network.seen).toHaveLength(1);
    expect(network.seen[0]?.authorization).toBe(`Bearer ${KEY}`);
    expect((await settings(cookie)).llm).toMatchObject({ source: "none", provider: null, keySet: false });
  });

  it("uses the stored key when none is sent, and never answers with it", async () => {
    const network = fakeServer();
    const { call, admin } = await setup({ fetch: network.fetch });
    const cookie = await admin();
    await call("/api/admin/instance/llm", { method: "PUT", cookie, json: { ...OLLAMA, apiKey: KEY } });
    const res = await call("/api/admin/instance/llm/test", { method: "POST", cookie, json: OLLAMA });
    expect(await res.text()).not.toContain(KEY);
    expect(network.seen[0]?.authorization).toBe(`Bearer ${KEY}`);
  });

  it("says why it failed, in the coach's words for it", async () => {
    for (const [answer, error] of [
      [{ status: 401 }, "authentication"],
      [{ status: 429 }, "rate limited"],
      [{ status: 500 }, "API error 500"],
      [{ down: true }, "unreachable"],
    ] as const) {
      const { call, admin } = await setup({ fetch: fakeServer(answer).fetch });
      const cookie = await admin();
      expect(await test(call, cookie, OLLAMA)).toEqual({ status: 200, body: { ok: false, error } });
    }
  });

  it("refuses Anthropic with no key sent or stored", async () => {
    const { call, admin } = await setup();
    const cookie = await admin();
    const res = await call("/api/admin/instance/llm/test", {
      method: "POST",
      cookie,
      json: { provider: "anthropic", model: "claude-opus-5-5" },
    });
    expect(res.status).toBe(400);
  });
});

describe("the coached games allowance", () => {
  it("is 30 unless the admin sets a number or no limit", async () => {
    const { call, admin, me, settings } = await setup();
    const cookie = await admin();
    const set = (limit: number | null) =>
      call("/api/admin/instance/coached-games", { method: "PUT", cookie, json: { limit } });
    expect((await me(cookie)).coachedGames).toMatchObject({ limit: 30, remaining: 30 });
    expect((await set(3)).status).toBe(200);
    expect((await me(cookie)).coachedGames).toMatchObject({ limit: 3, remaining: 3 });
    expect((await settings(cookie)).coachedGames).toEqual({
      limit: 3,
      unlimited: false,
      managedByHost: false,
    });
    await set(null);
    expect((await me(cookie)).coachedGames).toMatchObject({ used: 0, limit: null, remaining: null });
    expect((await settings(cookie)).coachedGames).toEqual({
      limit: null,
      unlimited: true,
      managedByHost: false,
    });
    for (const limit of [-1, 1.5, 100_001, "10"])
      expect(
        (await call("/api/admin/instance/coached-games", { method: "PUT", cookie, json: { limit } })).status,
      ).toBe(400);
  });

  it("is the environment's when set there: reported as managed by the host, never changed", async () => {
    const { call, admin, me, settings } = await setup({ vars: { FREE_COACHED_GAMES_PER_MONTH: "5" } });
    const cookie = await admin();
    const res = await call("/api/admin/instance/coached-games", {
      method: "PUT",
      cookie,
      json: { limit: null },
    });
    expect([res.status, await res.json()]).toEqual([409, { error: "managed_by_host" }]);
    expect((await me(cookie)).coachedGames).toMatchObject({ limit: 5, remaining: 5 });
    expect((await settings(cookie)).coachedGames).toEqual({
      limit: 5,
      unlimited: false,
      managedByHost: true,
    });
  });

  describe("bounds the coach", () => {
    const PARTS = {
      headline: "Your move left a weakness",
      what_it_allowed: "It let your opponent improve.",
      why_better: "The better move kept things solid.",
    };
    const NOTE = { headline: "This move gave a lot away", note: "Your winning chances dropped after it." };
    const llm: LlmClient = {
      complete: async (req: LlmRequest) => ({
        text: JSON.stringify(JSON.stringify(req.schema).includes('"note"') ? NOTE : PARTS),
        stop: "end",
        model: "claude-opus-5-5",
        inputTokens: 1,
        outputTokens: 1,
      }),
    };

    it("by the admin's number, and not at all with no limit, still counting coached games", async () => {
      const { call, admin, me, server } = await setup({ llm });
      const cookie = await admin();
      const create = async () =>
        (
          await (
            await call("/api/games", {
              method: "POST",
              cookie,
              json: { source: "played", state: recorded, opponentRating: 1100, reveal: null, finished: true },
            })
          ).json()
        ).id as string;
      const explainGame = async (id: string) =>
        (
          await call(`/api/games/${id}/explanation`, { method: "POST", cookie, json: { locale: "en-GB" } })
        ).json();
      const explainLesson = async (id: string) =>
        (
          await call(`/api/games/${id}/lessons/${recorded.lessons[0]?.id}/explanation`, {
            method: "POST",
            cookie,
            json: { locale: "en-GB" },
          })
        ).json();
      await call("/api/admin/instance/coached-games", { method: "PUT", cookie, json: { limit: 1 } });
      const [a, b, c] = [await create(), await create(), await create()];
      expect(await explainGame(a)).toMatchObject({ status: "ready", coachedGamesRemaining: 0 });
      expect(await explainGame(b)).toMatchObject({ status: "quota", coachedGamesRemaining: 0 });
      expect(await explainLesson(c)).toEqual({ status: "quota", coachedGamesRemaining: 0 });

      await call("/api/admin/instance/coached-games", { method: "PUT", cookie, json: { limit: null } });
      expect(await explainGame(b)).toMatchObject({ status: "ready", coachedGamesRemaining: null });
      expect(await explainLesson(c)).toEqual({ status: "ready", parts: PARTS, coachedGamesRemaining: null });
      expect((await me(cookie)).coachedGames).toEqual({
        enabled: true,
        used: 3,
        limit: null,
        remaining: null,
      });
      const counted = await server.db.select().from(coachedGames).where(eq(coachedGames.gameId, c));
      expect(counted).toHaveLength(1);
    });
  });
});
