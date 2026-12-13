/** Where the coach's model and client come from, from fake environments and fake stored settings only. */

import { afterEach, describe, expect, it, vi } from "vitest";
import { readEnv } from "../src/env.ts";
import { createFakeLlmClient } from "../src/explain.ts";
import { createLlmResolver, type LlmConfig } from "../src/llm-config.ts";

const KEY = "sk-ant-not-a-real-key";
/** No settings stored in the instance's database. */
const readStored = async () => null;
const storedIsOn = async () => false;

/** Settings an admin may change between requests, and how often they were read. */
function stored(config: LlmConfig | null) {
  const settings = { config, reads: 0 };
  const readStored = async () => {
    settings.reads += 1;
    return settings.config;
  };
  return { settings, readStored, storedIsOn: async () => settings.config !== null };
}
const OLLAMA: LlmConfig = { provider: "openai", model: "llama3", baseUrl: "http://localhost:11434/v1" };

describe("createLlmResolver", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("uses an injected client over the stored settings and FAKE_LLM", async () => {
    const injected = createFakeLlmClient();
    const resolve = createLlmResolver({ env: readEnv({ FAKE_LLM: "1" }), llm: injected, ...stored(OLLAMA) });
    expect(await resolve("user-1")).toMatchObject({ client: injected, source: "injected" });
  });

  it("is off when null is injected, whatever is stored or set", async () => {
    const resolve = createLlmResolver({ env: readEnv({ FAKE_LLM: "1" }), llm: null, ...stored(OLLAMA) });
    expect(await resolve()).toBeNull();
    expect(await resolve("user-1")).toBeNull();
    expect(await resolve.isOn()).toBe(false);
  });

  it("uses the stored settings over FAKE_LLM", async () => {
    const resolve = createLlmResolver({ env: readEnv({ FAKE_LLM: "1" }), ...stored(OLLAMA) });
    expect(await resolve("user-1")).toMatchObject({ source: "db", model: "llama3" });
  });

  it("uses the fake client with FAKE_LLM and nothing stored", async () => {
    const resolve = createLlmResolver({ env: readEnv({ FAKE_LLM: "1" }), readStored, storedIsOn });
    expect((await resolve())?.source).toBe("fake");
    expect(await resolve.isOn()).toBe(true);
  });

  it("is off with nothing stored and no FAKE_LLM", async () => {
    const resolve = createLlmResolver({ env: readEnv({}), readStored, storedIsOn });
    expect(await resolve()).toBeNull();
    expect(await resolve("user-1")).toBeNull();
    expect(await resolve.isOn()).toBe(false);
  });

  it("ignores the variables that used to set the coach (D23): off with nothing stored", async () => {
    for (const [name, value] of Object.entries({
      ANTHROPIC_API_KEY: KEY,
      LLM_PROVIDER: "openai",
      LLM_MODEL: "gpt-5",
      LLM_BASE_URL: "http://localhost:11434/v1",
      LLM_API_KEY: KEY,
    }))
      vi.stubEnv(name, value);
    vi.stubEnv("FAKE_LLM", "");
    const resolve = createLlmResolver({ env: readEnv(), readStored, storedIsOn });
    expect(await resolve("user-1")).toBeNull();
    expect(await resolve.isOn()).toBe(false);
  });

  it("builds the fake client once, however many times and for whoever it is asked", async () => {
    const resolve = createLlmResolver({ env: readEnv({ FAKE_LLM: "1" }), readStored, storedIsOn });
    const [first, ...rest] = await Promise.all([resolve(), resolve("user-1"), resolve("user-2"), resolve()]);
    expect(first).not.toBeNull();
    for (const r of rest) expect(r?.client).toBe(first?.client);
  });

  describe("with the instance's settings stored by its admin", () => {
    it("sends an OpenAI-compatible model's requests to its address, with its key if it has one", async () => {
      for (const [config, url, authorization] of [
        [
          { provider: "openai", model: "gpt-5", apiKey: KEY },
          "https://api.openai.com/v1/chat/completions",
          `Bearer ${KEY}`,
        ],
        [OLLAMA, "http://localhost:11434/v1/chat/completions", null],
        [
          { provider: "openrouter", model: "openai/gpt-5", apiKey: KEY },
          "https://openrouter.ai/api/v1/chat/completions",
          `Bearer ${KEY}`,
        ],
        [{ provider: "ollama", model: "llama3.1" }, "http://localhost:11434/v1/chat/completions", null],
      ] satisfies [LlmConfig, string, string | null][]) {
        const seen: { url: string; headers: Headers }[] = [];
        const fetch = async (input: string | URL | Request, init?: RequestInit) => {
          seen.push({ url: String(input), headers: new Headers(init?.headers) });
          return Response.json({ choices: [{ message: { content: "{}" }, finish_reason: "stop" }] });
        };
        const resolved = await createLlmResolver({
          env: readEnv({}),
          fetch: fetch as typeof globalThis.fetch,
          ...stored(config),
        })("user-1");
        expect(resolved).toMatchObject({ model: config.model, source: "db" });
        await resolved?.client.complete({
          model: config.model,
          system: "s",
          user: "u",
          schema: {},
          maxTokens: 10,
        });
        expect(seen.map((s) => [s.url, s.headers.get("authorization")])).toEqual([[url, authorization]]);
      }
    });

    it("says whether the coach is on without reading the stored key, or building a client", async () => {
      const { settings, readStored } = stored(OLLAMA);
      const on = (vars: Record<string, string>, storedOn: boolean) =>
        createLlmResolver({ env: readEnv(vars), readStored, storedIsOn: async () => storedOn }).isOn();
      expect(await on({}, true)).toBe(true);
      expect(await on({}, false)).toBe(false);
      expect(await on({ FAKE_LLM: "1" }, false)).toBe(true);
      expect(settings.reads).toBe(0);
    });

    it("reads them on every request: a change is used by the next one, with a new client", async () => {
      const { settings, readStored, storedIsOn } = stored(OLLAMA);
      const resolve = createLlmResolver({ env: readEnv({}), readStored, storedIsOn });
      const first = await resolve("user-1");
      const again = await resolve("user-1");
      expect(again?.client).toBe(first?.client);
      settings.config = { ...OLLAMA, model: "qwen3" };
      const changed = await resolve("user-1");
      expect(changed).toMatchObject({ source: "db", model: "qwen3" });
      expect(changed?.client).not.toBe(first?.client);
      settings.config = { ...OLLAMA, model: "qwen3", apiKey: "a-new-key" };
      expect((await resolve("user-1"))?.client).not.toBe(changed?.client);
      settings.config = null;
      expect(await resolve("user-1")).toBeNull();
      expect(settings.reads).toBe(5);
    });
  });
});
