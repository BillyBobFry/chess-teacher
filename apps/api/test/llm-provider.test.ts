/** The coach's providers, and what `callModel` makes of their answers, with no network. */

import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it, vi } from "vitest";
import { callModel } from "../src/explain.ts";
import {
  anthropicClient,
  createOpenAiCompatibleClient,
  type LlmClient,
  type LlmReply,
  type LlmRequest,
} from "../src/llm-provider.ts";

const SCHEMA = {
  type: "object",
  properties: { headline: { type: "string" } },
  required: ["headline"],
  additionalProperties: false,
};
const REQUEST: LlmRequest = {
  model: "some-model",
  system: "You are a coach.",
  user: "Facts: none",
  schema: SCHEMA,
  maxTokens: 2000,
};
const KEY = "sk-not-a-real-key";

/** A `fetch` that answers every request with `answer`, and remembers what it was asked. */
function stubFetch(answer: () => Response | Promise<Response>) {
  const seen: { url: string; init: RequestInit }[] = [];
  const fetch = async (url: string | URL | Request, init?: RequestInit) => {
    seen.push({ url: String(url), init: init ?? {} });
    return answer();
  };
  return { fetch: fetch as typeof globalThis.fetch, seen };
}

const completion = (over: {
  finish_reason?: string;
  content?: string | null;
  refusal?: string;
  usage?: object;
}) =>
  Response.json({
    model: "served-model",
    choices: [
      {
        message: {
          role: "assistant",
          content: over.content ?? '{"headline":"Hi"}',
          refusal: over.refusal ?? null,
        },
        finish_reason: over.finish_reason ?? "stop",
      },
    ],
    ...("usage" in over ? { usage: over.usage } : { usage: { prompt_tokens: 120, completion_tokens: 30 } }),
  });

/** What `callModel` reports for a client's answer or failure. */
const outcome = (client: LlmClient, model = "some-model") =>
  callModel(
    client,
    model,
    "system",
    "user",
    SCHEMA,
    (raw) => {
      try {
        return JSON.parse(raw) as { headline: string };
      } catch {
        return null;
      }
    },
    (v) => (v.headline === "bad" ? "said bad" : null),
  );

describe("the OpenAI-compatible client", () => {
  it("posts the prompt and the schema to the chat completions endpoint, with the key as a bearer token", async () => {
    const { fetch, seen } = stubFetch(() => completion({}));
    await createOpenAiCompatibleClient({
      apiKey: KEY,
      baseUrl: "https://llm.example.com/v1",
      fetch,
    }).complete(REQUEST);
    expect(seen).toHaveLength(1);
    const [{ url, init }] = seen as [(typeof seen)[number]];
    expect(url).toBe("https://llm.example.com/v1/chat/completions");
    expect(init.method).toBe("POST");
    expect(new Headers(init.headers).get("authorization")).toBe(`Bearer ${KEY}`);
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(String(init.body))).toEqual({
      model: "some-model",
      messages: [
        { role: "system", content: "You are a coach." },
        { role: "user", content: "Facts: none" },
      ],
      max_tokens: 2000,
      response_format: {
        type: "json_schema",
        json_schema: { name: "explanation", strict: true, schema: SCHEMA },
      },
    });
  });

  it("asks OpenAI's own API for max_completion_tokens, with room for a reasoning model's hidden tokens", async () => {
    const { fetch, seen } = stubFetch(() => completion({}));
    await createOpenAiCompatibleClient({ apiKey: KEY, baseUrl: "https://api.openai.com/v1", fetch }).complete(
      REQUEST,
    );
    const body = JSON.parse(String(seen[0]?.init.body)) as Record<string, unknown>;
    expect(body.max_completion_tokens).toBe(8000);
    expect(body).not.toHaveProperty("max_tokens");
  });

  it.each([
    "https://openrouter.ai/api/v1",
    "http://localhost:11434/v1",
    // Only OpenAI's own host: not one that merely contains its name.
    "https://api.openai.com.example.com/v1",
    "https://proxy.example.com/api.openai.com/v1",
  ])("asks %s for max_tokens, the name every compatible server accepts", async (baseUrl) => {
    const { fetch, seen } = stubFetch(() => completion({}));
    await createOpenAiCompatibleClient({ baseUrl, fetch }).complete(REQUEST);
    const body = JSON.parse(String(seen[0]?.init.body)) as Record<string, unknown>;
    expect(body.max_tokens).toBe(2000);
    expect(body).not.toHaveProperty("max_completion_tokens");
  });

  it("sends no authorization header without a key, as a local server needs none", async () => {
    const { fetch, seen } = stubFetch(() => completion({}));
    await createOpenAiCompatibleClient({ baseUrl: "http://localhost:11434/v1", fetch }).complete(REQUEST);
    expect(new Headers(seen[0]?.init.headers).has("authorization")).toBe(false);
  });

  it("reads the answer, the model that wrote it and the tokens used", async () => {
    const { fetch } = stubFetch(() => completion({}));
    const reply = await createOpenAiCompatibleClient({ baseUrl: "http://x.invalid", fetch }).complete(
      REQUEST,
    );
    expect(reply).toEqual({
      text: '{"headline":"Hi"}',
      stop: "end",
      model: "served-model",
      inputTokens: 120,
      outputTokens: 30,
    } satisfies LlmReply);
  });

  it("counts no tokens when the server reports no usage", async () => {
    const { fetch } = stubFetch(() => completion({ usage: undefined }));
    const reply = await createOpenAiCompatibleClient({ baseUrl: "http://x.invalid", fetch }).complete(
      REQUEST,
    );
    expect(reply).toMatchObject({ inputTokens: 0, outputTokens: 0 });
  });

  it.each([
    ["stop", "end"],
    ["length", "max_tokens"],
    ["content_filter", "refusal"],
    ["tool_calls", "other"],
  ] as const)("reads finish_reason %s as %s", async (finish_reason, stop) => {
    const { fetch } = stubFetch(() => completion({ finish_reason }));
    const reply = await createOpenAiCompatibleClient({ baseUrl: "http://x.invalid", fetch }).complete(
      REQUEST,
    );
    expect(reply.stop).toBe(stop);
  });

  it("reads a refusal the model writes instead of an answer as declined", async () => {
    const { fetch } = stubFetch(() => completion({ content: null, refusal: "I can't help with that." }));
    const client = createOpenAiCompatibleClient({ baseUrl: "http://x.invalid", fetch });
    expect(await outcome(client)).toMatchObject({ status: "error", error: "model declined" });
  });

  it.each([
    [401, "authentication"],
    [403, "authentication"],
    [429, "rate limited"],
    [500, "API error 500"],
    // A server that can't do structured outputs: reported, not retried another way.
    [400, "API error 400"],
  ])("reports HTTP %i as %s, without the response body", async (status, error) => {
    const response = new Response(JSON.stringify({ error: { message: `bad key ${KEY}` } }), { status });
    const json = vi.spyOn(response, "json");
    const text = vi.spyOn(response, "text");
    const cancel = response.body && vi.spyOn(response.body, "cancel");
    const { fetch, seen } = stubFetch(() => response);
    const client = createOpenAiCompatibleClient({ apiKey: KEY, baseUrl: "http://x.invalid", fetch });
    const result = await outcome(client);
    expect(result).toEqual({ status: "error", model: "some-model", error });
    expect(JSON.stringify(result)).not.toContain(KEY);
    expect(seen).toHaveLength(1);
    // Released, so the connection isn't held open, but never read.
    expect(cancel).toHaveBeenCalledOnce();
    expect(json).not.toHaveBeenCalled();
    expect(text).not.toHaveBeenCalled();
  });

  it("reports a network failure or a timeout by its message", async () => {
    for (const failure of [
      new TypeError("fetch failed"),
      new DOMException("The operation was aborted due to timeout", "TimeoutError"),
    ]) {
      const { fetch } = stubFetch(() => Promise.reject(failure));
      const client = createOpenAiCompatibleClient({ baseUrl: "http://x.invalid", fetch });
      expect(await outcome(client)).toEqual({ status: "error", model: "some-model", error: failure.message });
    }
  });

  it("reports an answer that isn't a chat completion as malformed", async () => {
    const { fetch } = stubFetch(() => Response.json({ choices: [] }));
    const client = createOpenAiCompatibleClient({ baseUrl: "http://x.invalid", fetch });
    expect(await outcome(client)).toMatchObject({ status: "error", error: "malformed response" });
  });
});

describe("the Anthropic client", () => {
  /** An SDK stand-in that answers with `answer`, or throws it, and remembers the bodies it was sent. */
  function fakeSdk(answer: (() => object) | Error) {
    const bodies: Record<string, unknown>[] = [];
    const sdk = {
      beta: {
        messages: {
          create: async (body: Record<string, unknown>) => {
            bodies.push(body);
            if (answer instanceof Error) throw answer;
            return answer();
          },
        },
      },
    };
    return { sdk, bodies };
  }
  const message = (stop_reason: string) => () => ({
    content: [
      { type: "thinking", thinking: "..." },
      { type: "text", text: ' {"headline":' },
      { type: "text", text: '"Hi"} ' },
    ],
    stop_reason,
    model: "claude-opus-5-5-20261201",
    usage: { input_tokens: 400, output_tokens: 150 },
  });

  it("asks with low effort for the schema, and the refusal fallback only for the models that have it", async () => {
    const { sdk, bodies } = fakeSdk(message("end_turn"));
    const client = anthropicClient(sdk);
    for (const model of ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"])
      await client.complete({ ...REQUEST, model });
    const base = {
      max_tokens: 2000,
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
      system: "You are a coach.",
      messages: [{ role: "user", content: "Facts: none" }],
    };
    const fallback = { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" };
    expect(bodies).toEqual([
      { model: "claude-opus-5-5", ...base, ...fallback },
      { model: "claude-sonnet-5-5", ...base, ...fallback },
      { model: "claude-haiku-5-5", ...base },
    ]);
  });

  it("reads the text, the model that wrote it and the tokens used", async () => {
    const { sdk } = fakeSdk(message("end_turn"));
    expect(await anthropicClient(sdk).complete(REQUEST)).toEqual({
      text: '{"headline":"Hi"}',
      stop: "end",
      model: "claude-opus-5-5-20261201",
      inputTokens: 400,
      outputTokens: 150,
    } satisfies LlmReply);
  });

  it.each([
    ["end_turn", "end"],
    ["max_tokens", "max_tokens"],
    ["refusal", "refusal"],
    ["pause_turn", "other"],
  ] as const)("reads stop_reason %s as %s", async (stop_reason, stop) => {
    const { sdk } = fakeSdk(message(stop_reason));
    expect((await anthropicClient(sdk).complete(REQUEST)).stop).toBe(stop);
  });

  it.each([
    [Anthropic.APIError.generate(401, undefined, "invalid x-api-key", new Headers()), "authentication"],
    [Anthropic.APIError.generate(429, undefined, "slow down", new Headers()), "rate limited"],
    [Anthropic.APIError.generate(529, undefined, "overloaded", new Headers()), "API error 529"],
    [new Error("socket hang up"), "socket hang up"],
  ])("reports %s as %s", async (thrown, error) => {
    const { sdk } = fakeSdk(thrown);
    expect(await outcome(anthropicClient(sdk))).toEqual({ status: "error", model: "some-model", error });
  });
});

describe("callModel", () => {
  const replying = (reply: Partial<LlmReply>): LlmClient => ({
    complete: async () => ({
      text: '{"headline":"Hi"}',
      stop: "end",
      model: "claude-opus-5-5",
      inputTokens: 1_000_000,
      outputTokens: 1_000_000,
      ...reply,
    }),
  });

  it("is ready with the checked answer, costed by the model's price", async () => {
    expect(await outcome(replying({}), "claude-opus-5-5")).toEqual({
      status: "ready",
      text: '{"headline":"Hi"}',
      value: { headline: "Hi" },
      model: "claude-opus-5-5",
      inputTokens: 1_000_000,
      outputTokens: 1_000_000,
      costUsd: 24,
    });
  });

  it("costs nothing for a model with no known price", async () => {
    expect(await outcome(replying({ model: "llama3.3" }), "llama3.3")).toMatchObject({
      status: "ready",
      model: "llama3.3",
      costUsd: 0,
    });
  });

  it.each([
    [{ stop: "refusal" }, "error", "model declined"],
    [{ stop: "max_tokens" }, "error", "cut off"],
    [{ text: "not json" }, "error", "malformed response"],
    [{ text: '{"headline":"bad"}' }, "rejected", "said bad"],
    [{ stop: "other" }, "ready", undefined],
  ] as const)("with %o is %s: %s", async (reply, status, error) => {
    const result = await outcome(replying(reply), "claude-opus-5-5");
    expect(result.status).toBe(status);
    expect(result.error).toBe(error);
    expect(result.costUsd).toBe(24);
  });
});
