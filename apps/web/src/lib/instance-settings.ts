/**
 * The instance settings page's forms (D21), apart from React so they can be tested: what each
 * starts as, what it sends, and what it finds wrong before sending. The server checks it all
 * again; this only saves the admin a round trip and says what to fix where it is.
 */

import {
  ALLOWLIST_PER_REQUEST,
  allowlistEntriesOf,
  allowlistEntryOf,
  COACHED_GAMES_MAX,
  LLM_DEFAULT_BASE_URLS,
  llmKeyRequired,
  type AllowlistAddResponse,
  type InstanceSettingsResponse,
  type LlmFailure,
  type LlmModelsBody,
  type LlmModelsResponse,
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

/**
 * The model a new Anthropic coach starts with (UX-18). Other providers' models are chosen from
 * their own list, with none chosen for the admin: no name is known to be there.
 */
const ANTHROPIC_MODEL = "claude-sonnet-5-5";
const firstModel = (provider: LlmProvider) => (provider === "anthropic" ? ANTHROPIC_MODEL : "");

/** The form as the settings stand. */
export function coachFormOf(llm: LlmView): CoachForm {
  const provider = llm.provider ?? "anthropic";
  return { provider, model: llm.model ?? firstModel(provider), baseUrl: llm.baseUrl ?? "", apiKey: "" };
}

/**
 * Another provider: its preset address, and no model but Anthropic's, as another provider's won't
 * do. A key typed is for the provider it was typed for: it goes, so it is never sent to another
 * (as the arrow keys pass over each provider on the way to one), and is entered again.
 */
export const withProvider = (form: CoachForm, provider: LlmProvider): CoachForm =>
  provider === form.provider ? form : { provider, model: firstModel(provider), baseUrl: "", apiKey: "" };

/** An example of each provider's keys, as the key field's placeholder; Ollama needs none. */
export const KEY_PLACEHOLDER: Record<LlmProvider, (() => string) | null> = {
  anthropic: m.settings_key_placeholder_anthropic,
  openai: m.settings_key_placeholder_openai,
  openrouter: m.settings_key_placeholder_openrouter,
  ollama: null,
};

const trimmedUrl = (url: string) => url.trim().replace(/\/+$/, "");

/**
 * Where the model's requests, and so the key, go, as the server judges it (`destinationOf` in the
 * API). The web sends the base URL trimmed, so the server's string and this one match.
 */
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

/**
 * Where the form's requests, and so a key typed, go, as the server judges it: to know when it
 * changed. The preset's address written out is the preset.
 */
export const destinationKey = (form: CoachForm): string =>
  destinationOf(form.provider, form.baseUrl.trim() || null) ?? form.provider;

/**
 * Whether the provider's models may be listed without a button pressed: a key typed leaves the
 * browser only when the admin presses one (Load models, Try again, Test connection, Save), to the
 * address shown. One exception: leaving the key's own field, which lists with it when the address
 * is still the one it was typed for (`keyTypedFor`, its `destinationKey`), so not on the way to
 * another. Anywhere else (a provider chosen, the base URL's field left) passes null.
 */
export const canAutoList = (form: CoachForm, keyTypedFor: string | null): boolean =>
  !form.apiKey.trim() || keyTypedFor === destinationKey(form);

/** Whether the key typed is for where the form now sends: the one place it may go. */
const keyIsFor = (form: CoachForm, keyTypedFor: string | null): boolean =>
  !!form.apiKey.trim() && keyTypedFor === destinationKey(form);

/**
 * The form as Save, Test connection and Load models send it: with the key typed only where it
 * was typed for, else none, so the server's rule for the saved key applies (it refuses a moved
 * one with `llm_key_required`). `keepKeyFor` clears such a key already; this holds should it not.
 */
export const sendableForm = (form: CoachForm, keyTypedFor: string | null): CoachForm =>
  keyIsFor(form, keyTypedFor) ? form : { ...form, apiKey: "" };

/**
 * The form after a change, and the address its key is typed for (`keyTypedFor`, which the key's
 * field sets to the form's own as it's typed). A key typed for one address is cleared as soon as
 * the form points elsewhere, the field showing or not, so it is never sent there, nor there again
 * once the form is back; `cleared` says so, for the page to tell the admin (none for spaces).
 */
export function keepKeyFor(
  next: CoachForm,
  keyTypedFor: string | null,
): { form: CoachForm; keyTypedFor: string | null; cleared: boolean } {
  if (!next.apiKey) return { form: next, keyTypedFor: null, cleared: false };
  if (keyIsFor(next, keyTypedFor)) return { form: next, keyTypedFor, cleared: false };
  return { form: { ...next, apiKey: "" }, keyTypedFor: null, cleared: !!next.apiKey.trim() };
}

/**
 * What leaving the base URL's field does to the provider's list, and the address it is then
 * known for (`listedAt`): nothing while the address is the one listed; else the list goes, known
 * as gone for this address, so that coming back asks again, and is asked for again at once when
 * that sends no key typed and nothing stands in the way.
 */
export function addressLeft(
  llm: LlmView,
  form: CoachForm,
  listedAt: string,
): { list: "keep" | "forget" | "ask"; listedAt: string } {
  const here = destinationKey(form);
  if (here === listedAt) return { list: "keep", listedAt };
  return { list: canAutoList(form, null) && !modelsBlocker(llm, form) ? "ask" : "forget", listedAt: here };
}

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

/** What listing the provider's models sends: the key only when one was typed, so the saved one is used. */
export function modelsBody(form: CoachForm): LlmModelsBody {
  const baseUrl = form.provider === "anthropic" ? "" : form.baseUrl.trim();
  const apiKey = form.apiKey.trim();
  return { provider: form.provider, ...(baseUrl ? { baseUrl } : {}), ...(apiKey ? { apiKey } : {}) };
}

/** What Save and Test connection send: as `modelsBody`, with the model. */
export const coachBody = (form: CoachForm): LlmSettingsBody => ({
  ...modelsBody(form),
  model: form.model.trim(),
});

/**
 * Why the provider's models can't be listed as the form stands, or null when they can: the key
 * or the address it would need, as for Test connection (`coachErrors`).
 */
export function modelsBlocker(llm: LlmView, form: CoachForm): "key" | "baseUrl" | null {
  const errors = coachErrors(llm, form);
  if (errors.baseUrl) return "baseUrl";
  return errors.apiKey ? "key" : null;
}

/** Where the list of the provider's models stands, as the page's request for it says. */
export interface ModelsRequest {
  pending: boolean;
  /** The answer, once there is one. */
  data: LlmModelsResponse | undefined;
  /** The request's own failure (the server's, or the network's), in words; null if none. */
  failure: string | null;
  /** The button that asked for it, if one did. */
  askedBy: "load" | "retry" | null;
}

/**
 * What the model's field says of the list under it, and the button that asks for it: none once
 * there is a list; otherwise why not, in plain words, as there is a text field instead.
 */
export function modelsNote(
  llm: LlmView,
  form: CoachForm,
  request: ModelsRequest,
): { text: string; button: "load" | "retry" | null } | null {
  if (request.pending) return { text: m.settings_models_loading(), button: request.askedBy };
  const { data } = request;
  if (data?.ok) return data.models.length ? null : { text: m.settings_models_empty(), button: "retry" };
  if (data) return { text: modelsFailureText(data), button: "retry" };
  if (request.failure) return { text: request.failure, button: "retry" };
  const blocker = modelsBlocker(llm, form);
  if (blocker === "key") return { text: m.settings_models_need_key(), button: null };
  if (blocker === "baseUrl") return { text: m.settings_models_need_base_url(), button: null };
  return { text: m.settings_models_load_prompt(), button: "load" };
}

/** Why the provider's models couldn't be listed, in plain words, with what to do instead (UX-14). */
export function modelsFailureText({ error, status }: LlmFailure): string {
  switch (error) {
    case "authentication":
      return m.settings_models_authentication();
    case "rate_limited":
      return m.settings_models_rate_limited();
    case "status":
      return status === undefined
        ? m.settings_models_unreachable()
        : m.settings_models_status({ status: String(status) });
    case "unreachable":
      return m.settings_models_unreachable();
  }
}

/** Test connection's answer, in plain words (UX-14). */
export function testResultText(result: LlmTestResponse): string {
  if (result.ok) return m.settings_test_ok();
  const { error, status } = result;
  switch (error) {
    case "authentication":
      return m.settings_test_authentication();
    case "rate_limited":
      return m.settings_test_rate_limited();
    case "status":
      return status === undefined
        ? m.settings_test_unreachable()
        : m.settings_test_status({ status: String(status) });
    case "unreachable":
      return m.settings_test_unreachable();
  }
}

// ------------------------------------------------------------------ the allowance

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

/** The limit typed, as a number, or null when it isn't a whole number from 0 to `COACHED_GAMES_MAX`. */
function limitOf(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d{1,6}$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return n <= COACHED_GAMES_MAX ? n : null;
}

export function allowanceErrors(form: AllowanceForm): AllowanceErrors {
  if (form.unlimited || limitOf(form.limit) !== null) return {};
  return {
    limit: m.settings_allowance_invalid({
      max: new Intl.NumberFormat(getLocale()).format(COACHED_GAMES_MAX),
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
