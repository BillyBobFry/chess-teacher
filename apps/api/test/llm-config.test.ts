/** Where the coach's model and client come from, from fake environments only. */

import { describe, expect, it } from "vitest";
import { readEnv } from "../src/env.ts";
import { createFakeLlmClient } from "../src/explain.ts";
import { createLlmResolver } from "../src/llm-config.ts";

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

  it("builds the client once, however many times and for whoever it is asked", async () => {
    for (const vars of [{ ANTHROPIC_API_KEY: KEY }, { FAKE_LLM: "1" }]) {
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
