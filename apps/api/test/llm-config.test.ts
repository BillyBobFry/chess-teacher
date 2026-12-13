/** Where the coach's model and client come from, from fake environments only. */

import { describe, expect, it } from "vitest";
import { readEnv } from "../src/env.ts";
import { createFakeLlmClient } from "../src/explain.ts";
import { createLlmResolver, llmOffReason, type LlmConfig } from "../src/llm-config.ts";

const KEY = "sk-ant-not-a-real-key";
/** No settings stored in the instance's database. */
const readStored = async () => null;
const storedIsOn = async () => false;

describe("createLlmResolver", () => {
  it("uses an injected client over the API key and FAKE_LLM", async () => {
    const injected = createFakeLlmClient();
    const resolve = createLlmResolver({
      env: readEnv({ ANTHROPIC_API_KEY: KEY, FAKE_LLM: "1", LLM_MODEL: "claude-sonnet-5" }),
      llm: injected,
      readStored,
      storedIsOn,
    });
    expect(await resolve("user-1")).toEqual({
      client: injected,
      model: "claude-sonnet-5",
      source: "injected",
    });
  });

  it("is off when null is injected, whatever the environment says", async () => {
    const resolve = createLlmResolver({
      env: readEnv({ ANTHROPIC_API_KEY: KEY, FAKE_LLM: "1" }),
      llm: null,
      readStored,
      storedIsOn,
    });
    expect(await resolve()).toBeNull();
    expect(await resolve("user-1")).toBeNull();
  });

  it("uses the API key, with the environment's model, over FAKE_LLM", async () => {
    const resolve = createLlmResolver({
      env: readEnv({ ANTHROPIC_API_KEY: KEY, FAKE_LLM: "1", LLM_MODEL: "claude-sonnet-5" }),
      readStored,
      storedIsOn,
    });
    const resolved = await resolve("user-1");
    expect(resolved?.source).toBe("env");
    expect(resolved?.model).toBe("claude-sonnet-5");
  });

  it("uses the fake client with FAKE_LLM and no API key", async () => {
    const resolve = createLlmResolver({ env: readEnv({ FAKE_LLM: "1" }), readStored, storedIsOn });
    const resolved = await resolve();
    expect(resolved?.source).toBe("fake");
    expect(resolved?.model).toBe("claude-opus-5-5");
  });

  it("is off with no API key and no FAKE_LLM", async () => {
    const resolve = createLlmResolver({ env: readEnv({}), readStored, storedIsOn });
    expect(await resolve()).toBeNull();
    expect(await resolve("user-1")).toBeNull();
  });

  it("uses an OpenAI-compatible server with the environment's model, and a key or a URL, over FAKE_LLM", async () => {
    for (const [vars, url, authorization] of [
      [{ LLM_API_KEY: KEY }, "https://api.openai.com/v1/chat/completions", `Bearer ${KEY}`],
      [{ LLM_BASE_URL: "http://localhost:11434/v1" }, "http://localhost:11434/v1/chat/completions", null],
      [
        { LLM_API_KEY: KEY, LLM_BASE_URL: "https://openrouter.ai/api/v1" },
        "https://openrouter.ai/api/v1/chat/completions",
        `Bearer ${KEY}`,
      ],
    ] as const) {
      const env = readEnv({ LLM_PROVIDER: "openai", LLM_MODEL: "gpt-5", FAKE_LLM: "1", ...vars });
      const seen: { url: string; headers: Headers }[] = [];
      const fetch = async (input: string | URL | Request, init?: RequestInit) => {
        seen.push({ url: String(input), headers: new Headers(init?.headers) });
        return Response.json({
          model: "gpt-5",
          choices: [{ message: { content: "{}" }, finish_reason: "stop" }],
        });
      };
      const resolved = await createLlmResolver({
        env,
        fetch: fetch as typeof globalThis.fetch,
        readStored,
        storedIsOn,
      })("user-1");
      expect(resolved).toMatchObject({ model: "gpt-5", source: "env" });
      expect(llmOffReason(env)).toBeNull();
      await resolved?.client.complete({ model: "gpt-5", system: "s", user: "u", schema: {}, maxTokens: 10 });
      expect(seen.map((s) => s.url)).toEqual([url]);
      expect(seen[0]?.headers.get("authorization")).toBe(authorization);
    }
  });

  it("leaves an OpenAI-compatible server off without a model, or without a key or a URL, and says why", async () => {
    for (const [vars, why] of [
      [{ LLM_API_KEY: KEY, LLM_BASE_URL: "http://localhost:11434/v1" }, "LLM_MODEL"],
      [{ LLM_MODEL: "gpt-5" }, "LLM_API_KEY or LLM_BASE_URL"],
      // The Anthropic key is for the Anthropic provider only.
      [{ LLM_MODEL: "gpt-5", ANTHROPIC_API_KEY: KEY }, "LLM_API_KEY or LLM_BASE_URL"],
    ] as const) {
      const env = readEnv({ LLM_PROVIDER: "openai", ...vars });
      expect(await createLlmResolver({ env, readStored, storedIsOn })()).toBeNull();
      expect(llmOffReason(env)).toContain(why);
      expect(
        (
          await createLlmResolver({
            env: readEnv({ LLM_PROVIDER: "openai", FAKE_LLM: "1", ...vars }),
            readStored,
            storedIsOn,
          })()
        )?.source,
      ).toBe("fake");
    }
  });

  it("uses OpenRouter's or Ollama's preset address when LLM_BASE_URL isn't set; Ollama with no key", async () => {
    for (const [vars, url, authorization] of [
      [
        { LLM_PROVIDER: "openrouter", LLM_API_KEY: KEY },
        "https://openrouter.ai/api/v1/chat/completions",
        `Bearer ${KEY}`,
      ],
      [{ LLM_PROVIDER: "ollama" }, "http://localhost:11434/v1/chat/completions", null],
      [
        { LLM_PROVIDER: "ollama", LLM_BASE_URL: "http://gpu.lan:11434/v1" },
        "http://gpu.lan:11434/v1/chat/completions",
        null,
      ],
    ] as const) {
      const env = readEnv({ LLM_MODEL: "llama3.1", ...vars });
      const seen: { url: string; headers: Headers }[] = [];
      const fetch = async (input: string | URL | Request, init?: RequestInit) => {
        seen.push({ url: String(input), headers: new Headers(init?.headers) });
        return Response.json({ choices: [{ message: { content: "{}" }, finish_reason: "stop" }] });
      };
      const resolved = await createLlmResolver({
        env,
        fetch: fetch as typeof globalThis.fetch,
        readStored,
        storedIsOn,
      })();
      expect(llmOffReason(env)).toBeNull();
      expect(resolved).toMatchObject({ model: "llama3.1", source: "env" });
      await resolved?.client.complete({
        model: "llama3.1",
        system: "s",
        user: "u",
        schema: {},
        maxTokens: 10,
      });
      expect(seen.map((s) => [s.url, s.headers.get("authorization")])).toEqual([[url, authorization]]);
    }
  });

  it("leaves OpenRouter off without a key, and OpenRouter or Ollama without a model, and says why", async () => {
    for (const [vars, why] of [
      [
        { LLM_PROVIDER: "openrouter", LLM_MODEL: "openai/gpt-5" },
        "LLM_PROVIDER=openrouter needs LLM_API_KEY",
      ],
      // Its own address doesn't make OpenRouter's key unnecessary.
      [
        {
          LLM_PROVIDER: "openrouter",
          LLM_MODEL: "openai/gpt-5",
          LLM_BASE_URL: "https://openrouter.ai/api/v1",
        },
        "LLM_PROVIDER=openrouter needs LLM_API_KEY",
      ],
      [{ LLM_PROVIDER: "openrouter", LLM_API_KEY: KEY }, "LLM_PROVIDER=openrouter needs LLM_MODEL"],
      [{ LLM_PROVIDER: "ollama" }, "LLM_PROVIDER=ollama needs LLM_MODEL"],
    ] as const) {
      const env = readEnv(vars);
      expect(await createLlmResolver({ env, readStored, storedIsOn })()).toBeNull();
      expect(llmOffReason(env)).toBe(why);
    }
  });

  it("builds the client once, however many times and for whoever it is asked", async () => {
    for (const vars of [
      { ANTHROPIC_API_KEY: KEY },
      { LLM_PROVIDER: "openai", LLM_MODEL: "gpt-5", LLM_API_KEY: KEY },
      { FAKE_LLM: "1" },
    ]) {
      const resolve = createLlmResolver({ env: readEnv(vars), readStored, storedIsOn });
      const [first, ...rest] = await Promise.all([
        resolve(),
        resolve("user-1"),
        resolve("user-2"),
        resolve(),
      ]);
      expect(first).not.toBeNull();
      for (const r of rest) expect(r?.client).toBe(first?.client);
    }
  });

  describe("with the instance's settings stored by its admin", () => {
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

    it("uses the environment's model over them, without reading them", async () => {
      const { settings, readStored, storedIsOn } = stored(OLLAMA);
      const resolve = createLlmResolver({ env: readEnv({ ANTHROPIC_API_KEY: KEY }), readStored, storedIsOn });
      expect(await resolve("user-1")).toMatchObject({ source: "env", model: "claude-opus-5-5" });
      expect(settings.reads).toBe(0);
    });

    it("uses them when the environment makes no model, over FAKE_LLM", async () => {
      const { readStored, storedIsOn } = stored(OLLAMA);
      const resolve = createLlmResolver({ env: readEnv({ FAKE_LLM: "1" }), readStored, storedIsOn });
      expect(await resolve("user-1")).toMatchObject({ source: "db", model: "llama3" });
    });

    it("says whether the coach is on without reading the stored key, or building a client", async () => {
      const { settings, readStored } = stored(OLLAMA);
      const on = (vars: Record<string, string>, storedOn: boolean) =>
        createLlmResolver({ env: readEnv(vars), readStored, storedIsOn: async () => storedOn }).isOn();
      expect(await on({}, true)).toBe(true);
      expect(await on({}, false)).toBe(false);
      expect(await on({ FAKE_LLM: "1" }, false)).toBe(true);
      expect(await on({ ANTHROPIC_API_KEY: KEY }, false)).toBe(true);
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
