/**
 * The instance's settings (D21): its admin, the coach's model the admin sets, with the key
 * write-only, and the coached games allowance. Real Hono app, Better Auth and PGlite.
 */

import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import {
  AllowlistAddResponseSchema,
  AllowlistResponseSchema,
  ApiErrorSchema,
  ConfigResponseSchema,
  InstanceSettingsResponseSchema,
  LlmModelsResponseSchema,
  LlmTestResponseSchema,
  MeResponseSchema,
} from "@chess-teacher/contract";
import type { SessionState } from "@chess-teacher/core";
import { API_ROUTES } from "@chess-teacher/contract/openapi";
import { eq, sql } from "drizzle-orm";
import { loadGame, enginesFor, startOf, step } from "../../../tools/sim/test/games.ts";
import { createAuth } from "../src/auth.ts";
import { connect, MIGRATIONS, type Db } from "../src/db/client.ts";
import { coachedGames, instanceSettings, signupAllowlist, user } from "../src/db/schema.ts";
import { readEnv } from "../src/env.ts";
import {
  claimAdmin,
  mayCreateAccount,
  saveCoachedGamesLimit,
  saveLlmSettings,
  saveSignupMode,
  type InstanceSettings,
} from "../src/instance-settings.ts";
import type { LlmClient, LlmRequest } from "../src/llm-provider.ts";
import { createSecretBox } from "../src/secret-box.ts";
import { createServer } from "../src/server.ts";
import { openSignUps } from "./open-sign-ups.ts";

const ORIGIN = "http://localhost:5173";
const KEY = "sk-not-a-real-key-0123456789abcd";
const OTHER_KEY = "sk-another-fake-key-9876543210zyxw";
const OLLAMA = { provider: "openai", model: "llama3", baseUrl: "http://localhost:11434/v1/" } as const;

/**
 * A server that speaks OpenAI's chat completions, answering as `model`, or failing with `status`,
 * and lists `MODELS` at `/models`.
 */
function fakeServer(answer: { model?: string; status?: number; down?: boolean } = {}) {
  const seen: { url: string; body: { model?: string }; authorization: string | null }[] = [];
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    seen.push({
      url: String(input),
      body: init?.body ? (JSON.parse(String(init.body)) as { model: string }) : {},
      authorization: new Headers(init?.headers).get("authorization"),
    });
    if (answer.down) throw new TypeError("fetch failed");
    if (answer.status) return new Response("{}", { status: answer.status });
    if (String(input).endsWith("/models")) return Response.json({ data: MODELS.map((id) => ({ id })) });
    return Response.json({
      model: answer.model ?? "llama3",
      choices: [{ message: { content: '{"ok":true}' }, finish_reason: "stop" }],
    });
  };
  return { seen, fetch: fetch as typeof globalThis.fetch };
}
const MODELS = ["qwen3", "llama3"];

async function setup(
  opts: {
    vars?: Record<string, string>;
    fetch?: typeof globalThis.fetch;
    llm?: LlmClient | null;
    /** As a new instance is: invite-only, with no limit (D22). Otherwise open, with 30, as before. */
    newInstance?: true;
  } = {},
) {
  const env = { ...readEnv(opts.vars ?? {}), publicUrl: ORIGIN, trustedOrigins: [ORIGIN] };
  const server = await createServer({
    env,
    migrate: true,
    ...(opts.fetch ? { fetch: opts.fetch } : {}),
    ...(opts.llm !== undefined ? { llm: opts.llm } : {}),
  });
  if (!opts.newInstance) await openSignUps(server.db);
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
  const trySignUp = (email: string) =>
    call("/api/auth/sign-up/email", {
      method: "POST",
      json: { email, password: "correct horse battery", name: email.split("@")[0] },
    });
  const signUp = async (email: string) => {
    const res = await trySignUp(email);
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
  return { server, env, call, trySignUp, signUp, me, settings, admin, adminUserId };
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
  LlmModelsBody: { provider: "ollama" },
  CoachedGamesSettingsBody: { limit: 5 },
  SignupSettingsBody: { mode: "invite_only" },
  AllowlistAddBody: { entry: "friend@example.com" },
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
    expect(ADMIN_ROUTES).toHaveLength(10);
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

  async function migrated(
    users: { id: string; createdAt: Date }[],
    before = "0019_instance_settings",
    then: (db: Db) => Promise<unknown> = async () => {},
  ) {
    const handle = await connect({ databaseDriver: undefined });
    await handle.migrate(migrationsBefore(before));
    // In SQL, not through the schema: it has columns that later migrations add.
    for (const u of users)
      await handle.db.execute(
        sql`insert into "user" (id, name, email, created_at) values (${u.id}, ${u.id}, ${`${u.id}@example.com`}, ${u.createdAt})`,
      );
    await then(handle.db);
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

  // D22: the sign-up mode's migration, from an instance with the settings of D21.
  const signupDefaults = (rows: InstanceSettings[]) =>
    rows.map((r) => ({
      mode: r.signupMode,
      unlimited: r.coachedGamesUnlimited,
      perMonth: r.coachedGamesPerMonth,
    }));

  it("leaves an instance that has users open to sign-ups, its allowance as it was", async () => {
    const at = new Date("2026-01-01T00:00:00Z");
    const kept = await migrated([{ id: "old", createdAt: at }], "0020_signup_mode", (db) =>
      db.update(instanceSettings).set({ coachedGamesPerMonth: 12 }),
    );
    expect(signupDefaults(kept)).toEqual([{ mode: "open", unlimited: false, perMonth: 12 }]);
    const unset = await migrated([{ id: "old", createdAt: at }], "0020_signup_mode");
    expect(signupDefaults(unset)).toEqual([{ mode: "open", unlimited: false, perMonth: null }]);
  });

  it("makes an instance with users and no limit invite-only, as the rule allows no other way", async () => {
    const at = new Date("2026-01-01T00:00:00Z");
    const rows = await migrated([{ id: "old", createdAt: at }], "0020_signup_mode", (db) =>
      db.update(instanceSettings).set({ coachedGamesUnlimited: true }),
    );
    expect(signupDefaults(rows)).toEqual([{ mode: "invite_only", unlimited: true, perMonth: null }]);
  });

  it("makes a new instance, with no users, invite-only with no limit on coached games", async () => {
    const rows = await migrated([], "0020_signup_mode");
    expect(signupDefaults(rows)).toEqual([{ mode: "invite_only", unlimited: true, perMonth: null }]);
  });

  // D23: with the allowance no longer the environment's, a stored "no limit" it overrode is in effect.
  it("makes an instance left open with no limit invite-only, and leaves one open with a limit as it was", async () => {
    const at = new Date("2026-01-01T00:00:00Z");
    const unlimited = await migrated([{ id: "old", createdAt: at }], "0021_open_signups_have_a_cap", (db) =>
      db.update(instanceSettings).set({ signupMode: "open", coachedGamesUnlimited: true }),
    );
    expect(signupDefaults(unlimited)).toEqual([{ mode: "invite_only", unlimited: true, perMonth: null }]);
    const capped = await migrated([{ id: "old", createdAt: at }], "0021_open_signups_have_a_cap", (db) =>
      db
        .update(instanceSettings)
        .set({ signupMode: "open", coachedGamesUnlimited: false, coachedGamesPerMonth: 12 }),
    );
    expect(signupDefaults(capped)).toEqual([{ mode: "open", unlimited: false, perMonth: 12 }]);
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
    expect(await (await call("/api/config")).json()).toMatchObject({ llmEnabled: false });
    await call("/api/admin/instance/llm", { method: "PUT", cookie, json: OLLAMA });
    expect((await settings(cookie)).llm).toMatchObject({
      source: "db",
      baseUrl: "http://localhost:11434/v1",
      keySet: false,
    });
    expect(await (await call("/api/config")).json()).toMatchObject({ llmEnabled: true });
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

  it("is the only place the coach is set: the variables that used to set it are ignored (D23)", async () => {
    const vars = {
      ANTHROPIC_API_KEY: KEY,
      LLM_PROVIDER: "openai",
      LLM_MODEL: "gpt-5",
      LLM_API_KEY: KEY,
      LLM_BASE_URL: "http://localhost:11434/v1",
    };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { call, admin, settings, server } = await setup({ vars, fetch: fakeServer().fetch });
    warn.mockRestore();
    const cookie = await admin();
    const llmEnabled = async () =>
      ConfigResponseSchema.parse(await (await call("/api/config")).json()).llmEnabled;
    expect(await server.resolveLlm()).toBeNull();
    expect(await llmEnabled()).toBe(false);
    expect((await settings(cookie)).llm).toMatchObject({ source: "none", provider: null, keySet: false });
    expect((await call("/api/admin/instance/llm", { method: "PUT", cookie, json: OLLAMA })).status).toBe(200);
    expect(await server.resolveLlm()).toMatchObject({ source: "db", model: "llama3" });
    expect(await llmEnabled()).toBe(true);
  });

  it("tells the operator once, by name and never by value, that those variables are no longer read", async () => {
    const vars = {
      ANTHROPIC_API_KEY: "sk-removed-key-123",
      LLM_PROVIDER: "removed-provider-456",
      LLM_MODEL: "removed-model-789",
      LLM_BASE_URL: "http://removed-base-url.example",
      LLM_API_KEY: "sk-removed-llm-key-012",
      FREE_COACHED_GAMES_PER_MONTH: "345",
    };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await setup({ vars });
    const told = warn.mock.calls.map((args) => args.join(" ")).filter((w) => w.includes("D23"));
    expect(told).toHaveLength(1);
    for (const name of Object.keys(vars)) expect(told[0]).toContain(name);
    for (const value of Object.values(vars)) expect(told[0]).not.toContain(value);
    expect(told[0]).toContain("Instance settings page");
    expect(told[0]).toContain("The allowance is now the one saved in the app.");
    warn.mockClear();
    await setup({ vars: { LLM_MODEL: "removed-model-789", LLM_API_KEY: "" } });
    expect(warn.mock.calls.map((args) => args.join(" "))).toEqual([
      "LLM_MODEL is no longer read (D23): set the coach and the allowance on the Instance settings page.",
    ]);
    warn.mockClear();
    await setup();
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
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

  it("says why it failed, as a code", async () => {
    for (const [answer, failure] of [
      [{ status: 401 }, { error: "authentication" }],
      [{ status: 429 }, { error: "rate_limited" }],
      [{ status: 500 }, { error: "status", status: 500 }],
      [{ down: true }, { error: "unreachable" }],
    ] as const) {
      const { call, admin } = await setup({ fetch: fakeServer(answer).fetch });
      const cookie = await admin();
      expect(await test(call, cookie, OLLAMA)).toEqual({ status: 200, body: { ok: false, ...failure } });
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

describe("listing a provider's models", () => {
  const list = async (call: Awaited<ReturnType<typeof setup>>["call"], cookie: string, json: object) => {
    const res = await call("/api/admin/instance/llm/models", { method: "POST", cookie, json });
    const text = await res.text();
    expect(text).not.toContain(KEY);
    return {
      status: res.status,
      body:
        res.status === 200 ? LlmModelsResponseSchema.parse(JSON.parse(text)) : (JSON.parse(text) as unknown),
    };
  };

  it("lists Ollama's at its preset address with no key, and saves nothing", async () => {
    const network = fakeServer();
    const { call, admin, settings } = await setup({ fetch: network.fetch });
    const cookie = await admin();
    expect(await list(call, cookie, { provider: "ollama" })).toEqual({
      status: 200,
      body: { ok: true, models: ["llama3", "qwen3"] },
    });
    expect(network.seen.map((s) => [s.url, s.authorization])).toEqual([
      ["http://localhost:11434/v1/models", null],
    ]);
    expect((await settings(cookie)).llm).toMatchObject({ source: "none", provider: null, keySet: false });
  });

  it("uses the stored key only where it was saved for, and asks nothing elsewhere", async () => {
    const network = fakeServer();
    const { call, admin } = await setup({ fetch: network.fetch });
    const cookie = await admin();
    await call("/api/admin/instance/llm", { method: "PUT", cookie, json: { ...OLLAMA, apiKey: KEY } });
    network.seen.length = 0;
    expect((await list(call, cookie, { provider: "openai", baseUrl: OLLAMA.baseUrl })).status).toBe(200);
    expect(network.seen.map((s) => [s.url, s.authorization])).toEqual([
      ["http://localhost:11434/v1/models", `Bearer ${KEY}`],
    ]);
    network.seen.length = 0;
    for (const json of [
      { provider: "openai", baseUrl: "http://attacker.example/v1" },
      { provider: "openai" },
      { provider: "ollama" },
      { provider: "anthropic" },
    ])
      expect([json, await list(call, cookie, json)]).toEqual([
        json,
        { status: 400, body: { error: "llm_key_required" } },
      ]);
    expect(network.seen).toEqual([]);
    // With a key of its own, another address is asked with that key.
    expect(
      (
        await list(call, cookie, {
          provider: "openai",
          baseUrl: "http://other.example/v1",
          apiKey: OTHER_KEY,
        })
      ).status,
    ).toBe(200);
    expect(network.seen.map((s) => [s.url, s.authorization])).toEqual([
      ["http://other.example/v1/models", `Bearer ${OTHER_KEY}`],
    ]);
  });

  it("refuses Anthropic with no key sent or stored", async () => {
    const { call, admin } = await setup();
    const cookie = await admin();
    expect(await list(call, cookie, { provider: "anthropic" })).toEqual({
      status: 400,
      body: { error: "invalid_request" },
    });
  });

  it("says why it couldn't list them, in the codes trying a model uses", async () => {
    for (const [answer, failure] of [
      [{ status: 401 }, { error: "authentication" }],
      [{ status: 429 }, { error: "rate_limited" }],
      [{ status: 500 }, { error: "status", status: 500 }],
      [{ down: true }, { error: "unreachable" }],
    ] as const) {
      const { call, admin } = await setup({ fetch: fakeServer(answer).fetch });
      const cookie = await admin();
      expect(await list(call, cookie, { provider: "openrouter", apiKey: KEY })).toEqual({
        status: 200,
        body: { ok: false, ...failure },
      });
    }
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
    expect((await settings(cookie)).coachedGames).toEqual({ limit: 3, unlimited: false });
    await call("/api/admin/instance/signup", { method: "PUT", cookie, json: { mode: "invite_only" } });
    expect((await set(null)).status).toBe(200);
    expect((await me(cookie)).coachedGames).toMatchObject({ used: 0, limit: null, remaining: null });
    expect((await settings(cookie)).coachedGames).toEqual({ limit: null, unlimited: true });
    for (const limit of [-1, 1.5, 100_001, "10"])
      expect(
        (await call("/api/admin/instance/coached-games", { method: "PUT", cookie, json: { limit } })).status,
      ).toBe(400);
  });

  it("is the admin's alone: FREE_COACHED_GAMES_PER_MONTH is ignored (D23)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { call, admin, me, settings } = await setup({ vars: { FREE_COACHED_GAMES_PER_MONTH: "5" } });
    warn.mockRestore();
    const cookie = await admin();
    expect((await me(cookie)).coachedGames).toMatchObject({ limit: 30, remaining: 30 });
    await call("/api/admin/instance/signup", { method: "PUT", cookie, json: { mode: "invite_only" } });
    const res = await call("/api/admin/instance/coached-games", {
      method: "PUT",
      cookie,
      json: { limit: null },
    });
    expect(res.status).toBe(200);
    expect((await settings(cookie)).coachedGames).toEqual({ limit: null, unlimited: true });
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

      await call("/api/admin/instance/signup", { method: "PUT", cookie, json: { mode: "invite_only" } });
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

describe("who may sign up (D22)", () => {
  const PASSWORD = "correct horse battery";
  const users = async (db: Db) => (await db.select({ email: user.email }).from(user)).map((u) => u.email);
  const config = async (call: Awaited<ReturnType<typeof setup>>["call"]) =>
    (await call("/api/config")).json() as Promise<unknown>;
  /** Signs up the admin of a new instance, and lists `entries` (as typed) on its allowlist. */
  async function invited(entries: string) {
    const s = await setup({ newInstance: true });
    const cookie = await s.admin();
    const res = await s.call("/api/admin/instance/allowlist", {
      method: "POST",
      cookie,
      json: { entry: entries },
    });
    expect(res.status).toBe(200);
    return { ...s, cookie };
  }
  const refusal = async (res: Response) => [res.status, ((await res.json()) as { code?: string }).code];

  it("is no one but its first account on a new instance, which is invite-only with no limit", async () => {
    const { call, trySignUp, admin, settings, me, server } = await setup({ newInstance: true });
    expect(await config(call)).toEqual({
      googleEnabled: false,
      llmEnabled: false,
      signupMode: "invite_only",
    });
    const cookie = await admin();
    expect((await me(cookie)).isAdmin).toBe(true);
    expect(await refusal(await trySignUp("stranger@example.com"))).toEqual([403, "signup_closed"]);
    expect(await users(server.db)).toEqual(["admin@example.com"]);
    const view = await settings(cookie);
    expect(view.signup).toEqual({ mode: "invite_only", allowlistCount: 0 });
    expect(view.coachedGames).toEqual({ limit: null, unlimited: true });
  });

  it("lets in a listed address, and any at a listed domain, but not its subdomains or lookalikes", async () => {
    const { trySignUp, server, settings, cookie } = await invited(" Friend@Example.com,\n@Club.ORG ");
    expect((await settings(cookie)).signup.allowlistCount).toBe(2);
    for (const email of ["FRIEND@example.com", "anyone@club.org", "Someone.Else@CLUB.org"])
      expect([email, (await trySignUp(email)).status]).toEqual([email, 200]);
    for (const email of [
      "other@example.com",
      "a@sub.club.org",
      "a@club.org.evil.com",
      "a@notclub.org",
      "friend@example.com.evil.com",
    ])
      expect([email, ...(await refusal(await trySignUp(email)))]).toEqual([email, 403, "signup_closed"]);
    expect((await users(server.db)).sort()).toEqual([
      "admin@example.com",
      "anyone@club.org",
      "friend@example.com",
      "someone.else@club.org",
    ]);
  });

  it("refuses a stranger's Google sign-up the same way, creating no user, and lets in a listed one", async () => {
    // The call Better Auth's OAuth callback makes for a new user (handleOAuthUserInfo), with the
    // same hooks; the callback itself, which turns the refusal into a redirect to its error page
    // with ?error=signup_closed, needs Google at the other end.
    const { server, env } = await invited("@club.org");
    const { internalAdapter } = await createAuth(server.db, env).$context;
    const google = (email: string, accountId: string) =>
      internalAdapter.createOAuthUser(
        { email, name: "Google", emailVerified: true },
        { providerId: "google", accountId },
      );
    await expect(google("stranger@gmail.com", "google-1")).rejects.toMatchObject({
      body: { code: "signup_closed" },
    });
    await google("member@club.org", "google-2");
    expect((await users(server.db)).sort()).toEqual(["admin@example.com", "member@club.org"]);
  });

  it("never stops an account that exists from signing in, though its entry is taken off", async () => {
    const { call, trySignUp, cookie } = await invited("friend@example.com");
    expect((await trySignUp("friend@example.com")).status).toBe(200);
    const list = await (await call("/api/admin/instance/allowlist", { cookie })).json();
    const [entry] = AllowlistResponseSchema.parse(list).entries;
    const removed = await call(`/api/admin/instance/allowlist/${entry?.id}`, { method: "DELETE", cookie });
    expect([removed.status, await removed.json()]).toEqual([200, { ok: true }]);
    const signIn = await call("/api/auth/sign-in/email", {
      method: "POST",
      json: { email: "friend@example.com", password: PASSWORD },
    });
    expect(signIn.status).toBe(200);
    // Off the list, it can't make a second account by another address there.
    expect(await refusal(await trySignUp("friend2@example.com"))).toEqual([403, "signup_closed"]);
  });

  it("is one first account of several signing up at once, never two", async () => {
    // PGlite runs one statement at a time, so this can't race the way Postgres could: what is
    // relied on is that the claim is one conditional UPDATE, which a second sign-up, on Postgres,
    // waits for and then finds claimed. The next test claims twice before any account exists.
    const { trySignUp, server, adminUserId } = await setup({ newInstance: true });
    const statuses = await Promise.all(
      ["a@example.com", "b@example.com", "c@example.com"].map(async (e) => (await trySignUp(e)).status),
    );
    expect(statuses.sort()).toEqual([200, 403, 403]);
    const [only] = await server.db.select().from(user);
    expect(await users(server.db)).toHaveLength(1);
    expect(await adminUserId()).toBe(only?.id);
  });

  it("lets only the first of two sign-ups claim the first account before either's account exists", async () => {
    const { server } = await setup({ newInstance: true });
    expect(await mayCreateAccount(server.db, "first@example.com")).toBe(true);
    expect(await mayCreateAccount(server.db, "second@example.com")).toBe(false);
    // A claim whose account was never made lapses, so a new instance can't be locked for good.
    await server.db
      .update(instanceSettings)
      .set({ firstAccountClaimedAt: new Date(Date.now() - 10 * 60_000) });
    expect(await mayCreateAccount(server.db, "retry@example.com")).toBe(true);
  });

  it("never opens sign-ups with no limit, nor sets no limit while they are open", async () => {
    const { call, admin, settings } = await setup({ newInstance: true });
    const cookie = await admin();
    const mode = (m: string) =>
      call("/api/admin/instance/signup", { method: "PUT", cookie, json: { mode: m } });
    const limit = (l: number | null) =>
      call("/api/admin/instance/coached-games", { method: "PUT", cookie, json: { limit: l } });
    const answer = async (res: Response) => [res.status, await res.json()];
    expect(await answer(await mode("open"))).toEqual([409, { error: "open_signups_need_a_cap" }]);
    expect((await settings(cookie)).signup.mode).toBe("invite_only");
    expect((await limit(30)).status).toBe(200);
    expect((await mode("open")).status).toBe(200);
    expect(await answer(await limit(null))).toEqual([409, { error: "unlimited_needs_invite_only" }]);
    const view = await settings(cookie);
    expect([view.signup.mode, view.coachedGames.limit]).toEqual(["open", 30]);
    expect((await mode("closed")).status).toBe(400);
  });

  it("is refused by the database too, should anything but the app write open sign-ups with no limit", async () => {
    const { server } = await setup({ newInstance: true });
    await expect(server.db.update(instanceSettings).set({ signupMode: "open" })).rejects.toThrow();
    await server.db.delete(instanceSettings);
    await expect(
      server.db.execute(
        sql`insert into instance_settings (id, signup_mode, coached_games_unlimited) values ('instance', 'open', true)`,
      ),
    ).rejects.toThrow();
    expect(await server.db.select().from(instanceSettings)).toEqual([]);
    // The app's writers still answer with their own refusals, never a failed write.
    await server.db
      .insert(instanceSettings)
      .values({ id: "instance", signupMode: "invite_only", coachedGamesUnlimited: true });
    expect(await saveSignupMode(server.db, "open")).toBe("open_signups_need_a_cap");
    expect(await saveCoachedGamesLimit(server.db, 30)).toBe("saved");
    expect(await saveSignupMode(server.db, "open")).toBe("saved");
    expect(await saveCoachedGamesLimit(server.db, null)).toBe("unlimited_needs_invite_only");
  });

  it("lets only one of two requests at once through, opening sign-ups or lifting the limit", async () => {
    const { server } = await setup({ newInstance: true });
    const row = async () => {
      const [r] = await server.db.select().from(instanceSettings);
      return [r?.signupMode, r?.coachedGamesUnlimited];
    };
    const open = (db: Db) => saveSignupMode(db, "open");
    const unlimited = (db: Db) => saveCoachedGamesLimit(db, null);
    for (const { request, meanwhile, refused, after } of [
      { request: unlimited, meanwhile: open, refused: "unlimited_needs_invite_only", after: ["open", false] },
      {
        request: open,
        meanwhile: unlimited,
        refused: "open_signups_need_a_cap",
        after: ["invite_only", true],
      },
    ]) {
      // Invite-only with a limit: either request alone would be saved.
      await server.db
        .update(instanceSettings)
        .set({ signupMode: "invite_only", coachedGamesUnlimited: false, coachedGamesPerMonth: 30 });
      // The other request lands just before this one's write, after anything it read.
      let landed = false;
      const db = new Proxy(server.db, {
        get(target, prop, receiver) {
          if (prop !== "update" || landed) return Reflect.get(target, prop, receiver);
          return (...args: Parameters<typeof target.update>) =>
            runFirst(target.update(...args), async () => {
              landed = true;
              expect(await meanwhile(target)).toBe("saved");
            });
        },
      });
      expect(await request(db)).toBe(refused);
      expect(landed).toBe(true);
      expect(await row()).toEqual(after);
    }
  });

  it("is a list of addresses and domains, trimmed and lower-cased, each once, at most 1000", async () => {
    const { call, admin, server } = await setup({ newInstance: true });
    const cookie = await admin();
    const add = async (entry: string) => {
      const res = await call("/api/admin/instance/allowlist", { method: "POST", cookie, json: { entry } });
      return [res.status, await res.json()];
    };
    for (const entry of [
      "friend",
      "@",
      "a@",
      "@club",
      "a@@club.org",
      "*@club.org",
      "@*.club.org",
      "a@club_org.com",
    ])
      expect([entry, ...(await add(entry))]).toEqual([entry, 400, { error: "allowlist_entry_invalid" }]);
    expect(await add("  ")).toEqual([400, { error: "invalid_request" }]);
    const many = Array.from({ length: 51 }, (_, i) => `p${i}@example.com`).join(",");
    expect(await add(many)).toEqual([400, { error: "invalid_request" }]);

    const [status, body] = await add("A@Example.com; a@example.com\t@Sub.Club.org nonsense");
    expect(status).toBe(200);
    const added = AllowlistAddResponseSchema.parse(body);
    expect(added.added.map((e) => [e.entry, e.kind])).toEqual([
      ["a@example.com", "email"],
      ["@sub.club.org", "domain"],
    ]);
    expect(added.skipped).toEqual([
      { entry: "a@example.com", reason: "duplicate" },
      { entry: "nonsense", reason: "invalid" },
    ]);
    expect(await add("@SUB.club.org")).toEqual([
      200,
      { added: [], skipped: [{ entry: "@SUB.club.org", reason: "duplicate" }] },
    ]);

    await server.db
      .insert(signupAllowlist)
      .values(
        Array.from({ length: 997 }, (_, i) => ({ entry: `n${i}@example.com`, kind: "email" as const })),
      );
    const [, full] = await add("last@example.com over@example.com");
    expect(AllowlistAddResponseSchema.parse(full)).toMatchObject({
      added: [{ entry: "last@example.com" }],
      skipped: [{ entry: "over@example.com", reason: "list_full" }],
    });
    const list = AllowlistResponseSchema.parse(
      await (await call("/api/admin/instance/allowlist", { cookie })).json(),
    );
    expect(list.entries).toHaveLength(1000);

    for (const id of ["not-a-uuid", "00000000-0000-4000-8000-000000000000"]) {
      const res = await call(`/api/admin/instance/allowlist/${id}`, { method: "DELETE", cookie });
      expect([res.status, await res.json()]).toEqual([404, { error: "not_found" }]);
    }
  });
});
