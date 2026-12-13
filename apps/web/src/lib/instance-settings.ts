/**
 * The instance settings page's forms (D21), apart from React so they can be tested: what each
 * starts as, what it sends, and what it finds wrong before sending. The server checks it all
 * again; this only saves the admin a round trip and says what to fix where it is.
 */

import {
  ALLOWLIST_PER_REQUEST,
  allowlistEntriesOf,
  allowlistEntryOf,
  LLM_DEFAULT_BASE_URLS,
  LLM_MODEL_EXAMPLES,
  llmKeyRequired,
  type AllowlistAddResponse,
  type InstanceSettingsResponse,
  type LlmProvider,
  type LlmSettingsBody,
  type LlmTestResponse,
} from "@chess-teacher/contract";
import { m } from "../paraglide/messages.js";
import { getLocale } from "../paraglide/runtime.js";

type LlmView = InstanceSettingsResponse["llm"];

export const PROVIDER_NAME: Record<LlmProvider, () => string> = {
  anthropic: m.settings_provider_anthropic,
  openai: m.settings_provider_openai,
  openrouter: m.settings_provider_openrouter,
  ollama: m.settings_provider_ollama,
};

/** What the coach's form holds. `apiKey` is only what the admin typed: a saved key is never here. */
export interface CoachForm {
  provider: LlmProvider;
  model: string;
  /** Empty for the provider's preset; Anthropic has none. */
  baseUrl: string;
  apiKey: string;
}

/** The form as the settings stand: an unset model is the provider's first example (UX-18). */
export function coachFormOf(llm: LlmView): CoachForm {
  const provider = llm.provider ?? "anthropic";
  return {
    provider,
    model: llm.model ?? LLM_MODEL_EXAMPLES[provider][0] ?? "",
    baseUrl: llm.baseUrl ?? "",
    apiKey: "",
  };
}

/** Another provider: its own first example model and its preset address, as another provider's model and URL won't do. */
export const withProvider = (form: CoachForm, provider: LlmProvider): CoachForm => ({
  ...form,
  provider,
  model: LLM_MODEL_EXAMPLES[provider][0] ?? "",
  baseUrl: "",
});

const trimmedUrl = (url: string) => url.trim().replace(/\/+$/, "");

/** Where the model's requests, and so the key, go, as the server judges it (`destinationOf` in the API). */
function destinationOf(provider: LlmProvider | null, baseUrl: string | null): string | null {
  if (!provider || provider === "anthropic") return provider;
  return `${provider}:${baseUrl ? trimmedUrl(baseUrl) : LLM_DEFAULT_BASE_URLS[provider]}`;
}

/**
 * Whether a key is saved and the form sends the model somewhere else: the saved key isn't sent
 * there, so it must be entered again (the server answers `llm_key_required` otherwise).
 */
export const addressChanged = (llm: LlmView, form: CoachForm): boolean =>
  llm.keySet &&
  destinationOf(llm.provider, llm.baseUrl) !== destinationOf(form.provider, form.baseUrl.trim() || null);

/** Whether the form's provider and address need a key at all. */
export const keyRequired = (form: CoachForm): boolean =>
  llmKeyRequired(form.provider, form.baseUrl.trim() || null);

const isHttpUrl = (text: string) => {
  try {
    return ["http:", "https:"].includes(new URL(text).protocol);
  } catch {
    return false;
  }
};

export interface CoachErrors {
  model?: string;
  baseUrl?: string;
  apiKey?: string;
}

/** What to fix before the form is sent, saved or tried, by field (UX-20); empty when nothing. */
export function coachErrors(llm: LlmView, form: CoachForm): CoachErrors {
  const errors: CoachErrors = {};
  if (!form.model.trim()) errors.model = m.settings_model_missing();
  if (form.provider !== "anthropic" && form.baseUrl.trim() && !isHttpUrl(form.baseUrl.trim()))
    errors.baseUrl = m.settings_base_url_invalid();
  if (!form.apiKey.trim()) {
    // A saved key the server can't read doesn't count: it is as good as none.
    const usable = llm.keySet && llm.keyReadable;
    if (addressChanged(llm, form))
      errors.apiKey = keyRequired(form) ? m.settings_key_again() : m.settings_key_again_or_remove();
    else if (!usable && keyRequired(form)) errors.apiKey = m.settings_key_missing();
  }
  return errors;
}

export const hasErrors = (errors: CoachErrors | AllowanceErrors | AllowlistErrors): boolean =>
  Object.keys(errors).length > 0;

/** What Save and Test connection send: the key only when one was typed, so the saved one is kept. */
export function coachBody(form: CoachForm): LlmSettingsBody {
  const baseUrl = form.provider === "anthropic" ? "" : form.baseUrl.trim();
  const apiKey = form.apiKey.trim();
  return {
    provider: form.provider,
    model: form.model.trim(),
    ...(baseUrl ? { baseUrl } : {}),
    ...(apiKey ? { apiKey } : {}),
  };
}

/** Test connection's answer, in plain words (UX-14). */
export function testResultText(result: LlmTestResponse): string {
  if (result.ok) return m.settings_test_ok();
  if (result.error === "authentication") return m.settings_test_authentication();
  if (result.error === "rate limited") return m.settings_test_rate_limited();
  const status = /^API error (\d+)$/.exec(result.error)?.[1];
  if (status) return m.settings_test_status({ status });
  return m.settings_test_unreachable();
}

// ------------------------------------------------------------------ the allowance

export const MAX_COACHED_GAMES = 100_000;

export interface AllowanceForm {
  unlimited: boolean;
  /** As typed. */
  limit: string;
}

export interface AllowanceErrors {
  limit?: string;
}

/** The number offered when a limit is chosen after none: the allowance with nothing set (UX-18). */
const SUGGESTED_LIMIT = 30;

export const allowanceFormOf = (coachedGames: InstanceSettingsResponse["coachedGames"]): AllowanceForm => ({
  unlimited: coachedGames.limit === null,
  limit: String(coachedGames.limit ?? SUGGESTED_LIMIT),
});

/** The limit typed, as a number, or null when it isn't a whole number from 0 to 100,000. */
function limitOf(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d{1,6}$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return n <= MAX_COACHED_GAMES ? n : null;
}

export function allowanceErrors(form: AllowanceForm): AllowanceErrors {
  if (form.unlimited || limitOf(form.limit) !== null) return {};
  return {
    limit: m.settings_allowance_invalid({
      max: new Intl.NumberFormat(getLocale()).format(MAX_COACHED_GAMES),
    }),
  };
}

/** What Save sends; only for a form with no errors. */
export const allowanceBody = (form: AllowanceForm): { limit: number | null } => ({
  limit: form.unlimited ? null : limitOf(form.limit),
});

// ------------------------------------------------------------------ the allowlist (D22)

export interface AllowlistErrors {
  entry?: string;
}

/**
 * What to fix before entries are added: none typed, more than one request takes, or none an
 * address or a domain. Entries the server skips among good ones are said after it answers.
 */
export function allowlistErrors(text: string): AllowlistErrors {
  const entries = allowlistEntriesOf(text);
  if (entries.length === 0) return { entry: m.settings_allowlist_missing() };
  if (entries.length > ALLOWLIST_PER_REQUEST)
    return { entry: m.settings_allowlist_too_many({ max: ALLOWLIST_PER_REQUEST }) };
  if (entries.every((e) => allowlistEntryOf(e) === null)) return { entry: m.settings_allowlist_missing() };
  return {};
}

/** What adding did, in a sentence each: how many were added, and why each other one wasn't. */
export function allowlistAddedText(result: AllowlistAddResponse, max: number): string[] {
  const said = result.added.length ? [m.settings_allowlist_added({ count: result.added.length })] : [];
  for (const { entry, reason } of result.skipped)
    said.push(
      reason === "duplicate"
        ? m.settings_allowlist_skipped_duplicate({ entry })
        : reason === "invalid"
          ? m.settings_allowlist_skipped_invalid({ entry })
          : m.settings_allowlist_skipped_full({ entry, max }),
    );
  return said;
}

/** What stays in the field after adding: the entries that weren't addresses or domains, to fix (UX-14). */
export const allowlistFieldAfter = (result: AllowlistAddResponse): string =>
  result.skipped
    .filter((s) => s.reason === "invalid")
    .map((s) => s.entry)
    .join(", ");
