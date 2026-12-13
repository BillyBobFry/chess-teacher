/** Where the coach's model and client come from, from fake environments only. */

import { describe, expect, it } from "vitest";
import { readEnv } from "../src/env.ts";
import { createFakeLlmClient } from "../src/explain.ts";
import { createLlmResolver, llmOffReason } from "../src/llm-config.ts";

const KEY = "sk-ant-not-a-real-key";

describe("createLlmResolver", () => {
  it("uses an injected client over the API key and FAKE_LLM", async () => {
    const injected = createFakeLlmClient();
    const resolve = createLlmResolver({
      env: readEnv({ ANTHROPIC_API_KEY: KEY, FAKE_LLM: "1", LLM_MODEL: "claude-sonnet-5" }),
      llm: injected,
    });
    expect(await resolve("user-1")).toEqual({
      client: injected,
      model: "claude-sonnet-5",
      source: "injected",
    });
  });

  it("is off when null is injected, whatever the environment says", async () => {
    const resolve = createLlmResolver({ env: readEnv({ ANTHROPIC_API_KEY: KEY, FAKE_LLM: "1" }), llm: null });
    expect(await resolve()).toBeNull();
    expect(await resolve("user-1")).toBeNull();
  });

  it("uses the API key, with the environment's model, over FAKE_LLM", async () => {
    const resolve = createLlmResolver({
      env: readEnv({ ANTHROPIC_API_KEY: KEY, FAKE_LLM: "1", LLM_MODEL: "claude-sonnet-5" }),
    });
    const resolved = await resolve("user-1");
    expect(resolved?.source).toBe("env");
    expect(resolved?.model).toBe("claude-sonnet-5");
  });

  it("uses the fake client with FAKE_LLM and no API key", async () => {
    const resolve = createLlmResolver({ env: readEnv({ FAKE_LLM: "1" }) });
    const resolved = await resolve();
    expect(resolved?.source).toBe("fake");
    expect(resolved?.model).toBe("claude-opus-5-5");
  });

  it("is off with no API key and no FAKE_LLM", async () => {
    const resolve = createLlmResolver({ env: readEnv({}) });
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
      const resolved = await createLlmResolver({ env, fetch: fetch as typeof globalThis.fetch })("user-1");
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
      expect(await createLlmResolver({ env })()).toBeNull();
      expect(llmOffReason(env)).toContain(why);
      expect(
        (await createLlmResolver({ env: readEnv({ LLM_PROVIDER: "openai", FAKE_LLM: "1", ...vars }) })())
          ?.source,
      ).toBe("fake");
    }
  });

  it("builds the client once, however many times and for whoever it is asked", async () => {
    for (const vars of [
      { ANTHROPIC_API_KEY: KEY },
      { LLM_PROVIDER: "openai", LLM_MODEL: "gpt-5", LLM_API_KEY: KEY },
      { FAKE_LLM: "1" },
    ]) {
      const resolve = createLlmResolver({ env: readEnv(vars) });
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
});
