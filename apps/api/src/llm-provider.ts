/**
 * The coach's model behind one small interface, so the explanation code doesn't depend on a
 * provider's API: Anthropic's, through its SDK, or any server that speaks OpenAI's chat
 * completions (OpenAI, OpenRouter, Ollama, LM Studio...), through plain `fetch`.
 */

import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

/** One question to the model: a prompt and the JSON structure its answer must have. */
export interface LlmRequest {
  model: string;
  system: string;
  user: string;
  /** A JSON schema for the answer, enforced by the provider's structured outputs. */
  schema: object;
  maxTokens: number;
}

/** The model's answer, whatever the provider. */
export interface LlmReply {
  text: string;
  /** Why it stopped: "end" when it finished its answer. */
  stop: "end" | "refusal" | "max_tokens" | "other";
  /** The model that answered, as the provider names it. */
  model: string;
  inputTokens: number;
  outputTokens: number;
}

/** What the explanation code asks of a provider, so tests can supply a fake. */
export interface LlmClient {
  complete: (req: LlmRequest) => Promise<LlmReply>;
}

/** The provider refused the request: the key, the rate limit, or another HTTP status. */
export class LlmProviderError extends Error {
  constructor(
    readonly reason:
      { kind: "authentication" } | { kind: "rate limited" } | { kind: "status"; status: number | undefined },
  ) {
    super(reason.kind === "status" ? `API error ${reason.status}` : reason.kind);
    this.name = "LlmProviderError";
  }
}

/** Models that support server-side refusal fallbacks. */
const FALLBACK_MODELS = new Set(["claude-sonnet-5-5", "claude-opus-5-5"]);

/** The part of the Anthropic SDK we use, so tests can supply a fake. */
export interface AnthropicMessages {
  beta: { messages: { create: (body: never) => Promise<unknown> } };
}

interface MessageLike {
  content: { type: string; text?: string }[];
  stop_reason: string | null;
  model: string;
  usage: { input_tokens: number; output_tokens: number };
}

const ANTHROPIC_STOPS: Record<string, LlmReply["stop"]> = {
  end_turn: "end",
  refusal: "refusal",
  max_tokens: "max_tokens",
};

/** `fetch`: tests only, the network under the SDK. */
export function createLlmClient(apiKey: string, fetch?: typeof globalThis.fetch): LlmClient {
  return anthropicClient(
    new Anthropic({ apiKey, baseURL: "https://api.anthropic.com", ...(fetch ? { fetch } : {}) }),
  );
}

export function anthropicClient(sdk: AnthropicMessages): LlmClient {
  return {
    complete: async ({ model, system, user, schema, maxTokens }) => {
      const body = {
        model,
        max_tokens: maxTokens,
        output_config: { effort: "low", format: { type: "json_schema", schema } },
        system,
        messages: [{ role: "user", content: user }],
        ...(FALLBACK_MODELS.has(model)
          ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" }
          : {}),
      };
      let response: MessageLike;
      try {
        response = (await sdk.beta.messages.create(body as never)) as MessageLike;
      } catch (err) {
        if (err instanceof Anthropic.AuthenticationError)
          throw new LlmProviderError({ kind: "authentication" });
        if (err instanceof Anthropic.RateLimitError) throw new LlmProviderError({ kind: "rate limited" });
        if (err instanceof Anthropic.APIError)
          throw new LlmProviderError({ kind: "status", status: err.status });
        throw err;
      }
      return {
        text: response.content
          .filter((b) => b.type === "text")
          .map((b) => b.text ?? "")
          .join("")
          .trim(),
        stop: (response.stop_reason && ANTHROPIC_STOPS[response.stop_reason]) || "other",
        model: response.model,
        inputTokens: response.usage.input_tokens,
        outputTokens: response.usage.output_tokens,
      };
    },
  };
}

/** OpenAI's own API, when LLM_BASE_URL isn't set. */
export const OPENAI_BASE_URL = "https://api.openai.com/v1";
/** A local model on a slow machine can take a while; longer than this, the player has gone. */
const OPENAI_TIMEOUT_MS = 60_000;

/** The part of a chat completion we read. The server is someone else's, so it's checked. */
const ChatCompletionSchema = z.object({
  model: z.string().optional(),
  choices: z
    .array(
      z.object({
        message: z.object({ content: z.string().nullish(), refusal: z.string().nullish() }),
        finish_reason: z.string().nullish(),
      }),
    )
    .min(1),
  usage: z
    .object({ prompt_tokens: z.number().optional(), completion_tokens: z.number().optional() })
    .nullish(),
});

/**
 * How to cap the answer's length. OpenAI's own API takes `max_completion_tokens` and rejects
 * `max_tokens` (with a 400) for its reasoning models; other servers (Ollama, LM Studio, vLLM,
 * OpenRouter...) are only known to accept `max_tokens`, so they get that. A reasoning model's
 * hidden reasoning counts against the cap, so OpenAI's is 4x the answer's budget, to leave the
 * answer room. Best effort, from OpenAI's documentation, not checked against every model.
 */
function tokenLimit(baseUrl: string, maxTokens: number) {
  return new URL(baseUrl).host === "api.openai.com"
    ? { max_completion_tokens: maxTokens * 4 }
    : { max_tokens: maxTokens };
}

const OPENAI_STOPS: Record<string, LlmReply["stop"]> = {
  stop: "end",
  length: "max_tokens",
  content_filter: "refusal",
};

/**
 * A server that speaks OpenAI's chat completions, at `baseUrl` (no trailing slash). `apiKey` is
 * sent as a bearer token; a local server (Ollama, LM Studio) needs none. The answer's structure
 * is asked for with `response_format`; a server that rejects it usually answers 400, reported as
 * such, and one that ignores it answers free text, which fails the check as malformed.
 */
export function createOpenAiCompatibleClient({
  apiKey,
  baseUrl,
  fetch = globalThis.fetch,
}: {
  apiKey?: string;
  baseUrl: string;
  /** Stands in for the network in tests. */
  fetch?: typeof globalThis.fetch;
}): LlmClient {
  return {
    complete: async ({ model, system, user, schema, maxTokens }) => {
      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
          ...tokenLimit(baseUrl, maxTokens),
          response_format: {
            type: "json_schema",
            json_schema: { name: "explanation", strict: true, schema },
          },
        }),
        signal: AbortSignal.timeout(OPENAI_TIMEOUT_MS),
      });
      if (!res.ok) {
        // The body of an error isn't read, as some servers echo the request, key and all; it's
        // cancelled so the connection isn't held open waiting for it.
        await res.body?.cancel().catch(() => {});
        if (res.status === 401 || res.status === 403) throw new LlmProviderError({ kind: "authentication" });
        if (res.status === 429) throw new LlmProviderError({ kind: "rate limited" });
        throw new LlmProviderError({ kind: "status", status: res.status });
      }
      const completion = ChatCompletionSchema.safeParse(await res.json().catch(() => null));
      // An answer that isn't a completion reads as an empty one, which isn't the expected JSON.
      if (!completion.success) return { text: "", stop: "other", model, inputTokens: 0, outputTokens: 0 };
      const { choices, usage } = completion.data;
      const [choice] = choices;
      return {
        text: choice.message.content?.trim() ?? "",
        stop: choice.message.refusal
          ? "refusal"
          : (choice.finish_reason && OPENAI_STOPS[choice.finish_reason]) || "other",
        model: completion.data.model ?? model,
        inputTokens: usage?.prompt_tokens ?? 0,
        outputTokens: usage?.completion_tokens ?? 0,
      };
    },
  };
}
