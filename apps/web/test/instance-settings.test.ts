import type { AllowlistEntry, InstanceSettingsResponse } from "@chess-teacher/contract";
import { QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  addToAllowlistMutation,
  allowlistQuery,
  configQuery,
  instanceSettingsQuery,
  meQuery,
  queryClient,
  removeFromAllowlistMutation,
  saveCoachedGamesMutation,
  saveLlmMutation,
  saveSignupMutation,
} from "../src/api/queries.ts";
import { HttpError } from "../src/api/client.ts";
import { errorText } from "../src/api/errors.ts";
import { InstanceSettings } from "../src/components/InstanceSettings.tsx";
import {
  addressChanged,
  allowanceBody,
  allowanceErrors,
  allowanceFormOf,
  allowlistAddedText,
  allowlistErrors,
  allowlistFieldAfter,
  coachBody,
  coachErrors,
  coachFormOf,
  testResultText,
  withProvider,
  type CoachForm,
} from "../src/lib/instance-settings.ts";

type LlmView = InstanceSettingsResponse["llm"];

const NONE: LlmView = {
  source: "none",
  managedByHost: false,
  provider: null,
  model: null,
  baseUrl: null,
  keySet: false,
  keyHint: null,
  keyReadable: true,
  secretIsDefault: false,
};
const OPENAI_SAVED: LlmView = {
  ...NONE,
  source: "db",
  provider: "openai",
  model: "gpt-5",
  keySet: true,
  keyHint: "abcd",
};
const ALLOWANCE = { limit: 30, unlimited: false, managedByHost: false };
const SIGNUP: InstanceSettingsResponse["signup"] = { mode: "invite_only", allowlistCount: 0 };

const page = (
  settings: {
    llm?: Partial<LlmView>;
    coachedGames?: Partial<InstanceSettingsResponse["coachedGames"]>;
    signup?: Partial<InstanceSettingsResponse["signup"]>;
    allowlist?: AllowlistEntry[];
  },
  isAdmin: boolean | null = true,
) => {
  queryClient.setQueryData(instanceSettingsQuery.queryKey, {
    llm: { ...NONE, ...settings.llm },
    coachedGames: { ...ALLOWANCE, ...settings.coachedGames },
    signup: { ...SIGNUP, ...settings.signup },
  });
  queryClient.setQueryData(allowlistQuery.queryKey, { entries: settings.allowlist ?? [] });
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: queryClient },
      createElement(InstanceSettings, { isAdmin, toast: () => {}, onBack: () => {} }),
    ),
  );
};
const passwordFields = (html: string) => html.match(/<input[^>]*type="password"[^>]*>/g) ?? [];

describe("the coach's form", () => {
  it("starts from the settings, with a model filled in when none is set", () => {
    expect(coachFormOf(NONE)).toEqual({
      provider: "anthropic",
      model: "claude-opus-5-5",
      baseUrl: "",
      apiKey: "",
    });
    expect(coachFormOf({ ...OPENAI_SAVED, baseUrl: "http://gpu.lan/v1" })).toEqual({
      provider: "openai",
      model: "gpt-5",
      baseUrl: "http://gpu.lan/v1",
      apiKey: "",
    });
  });

  it("takes another provider's first example and preset address when the provider changes", () => {
    const form: CoachForm = { provider: "openai", model: "gpt-5", baseUrl: "http://gpu.lan/v1", apiKey: "" };
    expect(withProvider(form, "ollama")).toEqual({
      provider: "ollama",
      model: "llama3.1",
      baseUrl: "",
      apiKey: "",
    });
    expect(withProvider(form, "openrouter").model).toMatch(/^[\w-]+\/[\w.-]+$/);
  });

  it("sends the key only when one is typed, so the saved one is kept, and no base URL for Anthropic", () => {
    const form = coachFormOf(OPENAI_SAVED);
    expect(coachBody({ ...form, model: " gpt-5-mini " })).toEqual({
      provider: "openai",
      model: "gpt-5-mini",
    });
    expect(coachBody({ ...form, apiKey: " sk-new ", baseUrl: "https://api.example.com/v1" })).toEqual({
      provider: "openai",
      model: "gpt-5",
      baseUrl: "https://api.example.com/v1",
      apiKey: "sk-new",
    });
    expect(coachBody({ ...form, provider: "anthropic", baseUrl: "https://x.example" })).toEqual({
      provider: "anthropic",
      model: "gpt-5",
    });
  });

  it("asks for the key again when the provider or the address changes, as the server would", () => {
    const form = coachFormOf(OPENAI_SAVED);
    expect(coachErrors(OPENAI_SAVED, form)).toEqual({});
    // The preset's own address, written out, or with its slash, is the same place.
    for (const baseUrl of ["https://api.openai.com/v1", "https://api.openai.com/v1/", "  "])
      expect(addressChanged(OPENAI_SAVED, { ...form, baseUrl })).toBe(false);
    for (const changed of [withProvider(form, "openrouter"), withProvider(form, "anthropic")]) {
      expect(addressChanged(OPENAI_SAVED, changed)).toBe(true);
      expect(coachErrors(OPENAI_SAVED, changed).apiKey).toBe(
        "Enter the API key again: the provider or address changed.",
      );
      expect(coachErrors(OPENAI_SAVED, { ...changed, apiKey: "sk-new" })).toEqual({});
    }
    // Ollama, or a server of its own, needs no key, but the saved one doesn't go there: enter
    // one, or remove it.
    for (const changed of [withProvider(form, "ollama"), { ...form, baseUrl: "http://gpu.lan/v1" }]) {
      expect(addressChanged(OPENAI_SAVED, changed)).toBe(true);
      expect(coachErrors(OPENAI_SAVED, changed).apiKey).toMatch(/^The saved key was for another address\./);
    }
  });

  it("needs a key for Anthropic, OpenAI and OpenRouter, none for Ollama, and a model and an http address", () => {
    for (const provider of ["anthropic", "openai", "openrouter"] as const)
      expect(coachErrors(NONE, withProvider(coachFormOf(NONE), provider))).toEqual({
        apiKey: "Enter the API key: this provider needs one.",
      });
    // OpenAI's own address, written out, needs a key as much as the default does.
    const openai = withProvider(coachFormOf(NONE), "openai");
    expect(coachErrors(NONE, { ...openai, baseUrl: "https://api.openai.com/v1/" }).apiKey).toBe(
      "Enter the API key: this provider needs one.",
    );
    expect(coachErrors(NONE, { ...openai, baseUrl: "http://localhost:1234/v1" })).toEqual({});
    const ollama = withProvider(coachFormOf(NONE), "ollama");
    expect(coachErrors(NONE, ollama)).toEqual({});
    expect(coachErrors(NONE, { ...ollama, model: " ", baseUrl: "localhost:11434" })).toEqual({
      model: "Enter the model's name, or choose an example from the list.",
      baseUrl: "Enter a full address starting with http:// or https://, or leave it empty.",
    });
    // A key the server can't read is no key.
    expect(coachErrors({ ...OPENAI_SAVED, keyReadable: false }, coachFormOf(OPENAI_SAVED)).apiKey).toBe(
      "Enter the API key: this provider needs one.",
    );
  });

  it("says how trying the connection went, in plain words", () => {
    expect(testResultText({ ok: true, model: "gpt-5" })).toBe("Connected: the model answered.");
    expect(testResultText({ ok: false, error: "authentication" })).toBe(
      "The key was rejected. Check it and enter it again.",
    );
    expect(testResultText({ ok: false, error: "rate limited" })).toMatch(/limiting requests/);
    expect(testResultText({ ok: false, error: "API error 404" })).toMatch(
      /^The provider answered with API error 404\./,
    );
    expect(testResultText({ ok: false, error: "unreachable" })).toMatch(/^Couldn't reach that address\./);
  });
});

describe("the allowance's form", () => {
  it("sends no limit, or a whole number from 0 to 100,000", () => {
    // With no limit set, choosing one starts from a new instance's 30.
    expect(allowanceFormOf({ limit: null, unlimited: true, managedByHost: false })).toEqual({
      unlimited: true,
      limit: "30",
    });
    expect(allowanceBody({ unlimited: true, limit: "abc" })).toEqual({ limit: null });
    expect(allowanceErrors({ unlimited: true, limit: "abc" })).toEqual({});
    for (const [limit, sent] of [
      ["0", 0],
      [" 5 ", 5],
      ["100000", 100_000],
    ] as const) {
      expect(allowanceErrors({ unlimited: false, limit })).toEqual({});
      expect(allowanceBody({ unlimited: false, limit })).toEqual({ limit: sent });
    }
    for (const limit of ["", "-1", "1.5", "100001", "ten"])
      expect(allowanceErrors({ unlimited: false, limit })).toEqual({
        limit: "Enter a whole number from 0 to 100,000.",
      });
  });
});

describe("the instance settings page", () => {
  it("tells anyone but the admin that only the admin can change them, with no form", () => {
    const html = page({}, false);
    expect(html).toContain("Only the instance admin can change these settings.");
    expect(html).not.toContain("Coach");
  });

  it("asks for a key when none is saved, as a password no browser fills in", () => {
    const html = page({});
    const [field, ...more] = passwordFields(html);
    expect(more).toEqual([]);
    // "new-password" would have the browser offer to make one up, and save it.
    expect(field).toMatch(/autocomplete="off"/i);
    expect(field).toMatch(/name="api-key"/);
    expect(field).not.toMatch(/value="[^"]/);
    expect(html).not.toContain("Saved");
    expect(html).toContain("Test connection");
  });

  it("shows a saved key by its last four characters only, to replace or remove", () => {
    const html = page({ llm: OPENAI_SAVED });
    expect(html).toContain("Saved, ending …abcd");
    expect(html).toContain("Replace key");
    expect(html).toContain("Remove key");
    expect(passwordFields(html)).toEqual([]);
    // OpenAI's address is optional, its default said in words, not only as the placeholder.
    expect(html).toContain("Base URL (optional)");
    expect(html).toContain("Leave it empty to use https://api.openai.com/v1.");
    expect(page({ llm: { ...OPENAI_SAVED, keyHint: null } })).toMatch(/>Saved</);
  });

  it("asks for a key the server can't read again, and warns of the public development secret", () => {
    const html = page({ llm: { ...OPENAI_SAVED, keyHint: null, keyReadable: false, secretIsDefault: true } });
    expect(html).toContain("The saved key can&#x27;t be read (the secret changed). Enter it again.");
    expect(html).toContain("Keys are encrypted with a public development secret. Set LLM_SETTINGS_SECRET");
    expect(passwordFields(html)).toHaveLength(1);
  });

  it("says what the provider is, as segments and as the list a phone shows instead", () => {
    expect(page({}).match(/Where the coach(&#x27;|')s model runs\./g)).toHaveLength(2);
  });

  it("says Ollama needs no key", () => {
    const html = page({ llm: { ...NONE, source: "db", provider: "ollama", model: "llama3.1" } });
    expect(html).toContain("API key (optional)");
    expect(html).toContain("Not needed for a local Ollama.");
    expect(html).toContain('placeholder="http://localhost:11434/v1"');
  });

  it("shows what the host set, read-only, with no form and no key", () => {
    const html = page({
      llm: {
        ...NONE,
        source: "env",
        managedByHost: true,
        provider: "anthropic",
        model: "claude-opus-5-5",
        keySet: true,
      },
      coachedGames: { limit: 5, managedByHost: true },
    });
    // The coach and the allowance; who may sign up is always the admin's (D22).
    const cards = html.slice(0, html.indexOf("Sign-ups"));
    expect(cards.match(/Set by the host/g)).toHaveLength(2);
    expect(cards).toContain("Anthropic");
    expect(cards).toContain("claude-opus-5-5");
    expect(cards).toContain("5 coached games per player a month");
    expect(cards).not.toContain("<input");
    expect(cards).not.toContain("Save");
    expect(cards).not.toContain("Test connection");
  });

  it("offers the allowance as unlimited or a limit, the number only for a limit", () => {
    const limited = page({});
    expect(limited).toContain("Limit each player");
    expect(limited).toMatch(/<input[^>]*value="30"/);
    const unlimited = page({ coachedGames: { limit: null, unlimited: true } });
    expect(unlimited).toMatch(
      /<input[^>]*disabled=""[^>]*inputMode="numeric"|<input[^>]*inputMode="numeric"[^>]*disabled=""/,
    );
  });
});

describe("saving the instance's settings", () => {
  it("shows what was saved, and reads the coach's state and the allowance again", async () => {
    const saved: InstanceSettingsResponse = {
      llm: OPENAI_SAVED,
      coachedGames: { limit: 5, unlimited: false, managedByHost: false },
      signup: SIGNUP,
    };
    for (const onSuccess of [
      saveCoachedGamesMutation.onSuccess,
      saveLlmMutation(() => ({ provider: "openai", model: "m" })).onSuccess,
      saveSignupMutation.onSuccess,
    ]) {
      queryClient.setQueryData(configQuery.queryKey, {
        googleEnabled: false,
        llmEnabled: false,
        signupMode: "open",
      });
      queryClient.setQueryData(meQuery.queryKey, {
        user: { id: "u", name: "Admin", email: "admin@example.com" },
        coachedGames: { enabled: true, used: 0, limit: 30, remaining: 30 },
        isAdmin: true,
        hasLessons: false,
      });
      onSuccess(saved);
      expect(queryClient.getQueryData(instanceSettingsQuery.queryKey)).toEqual(saved);
      expect(queryClient.getQueryState(configQuery.queryKey)?.isInvalidated).toBe(true);
      expect(queryClient.getQueryState(meQuery.queryKey)?.isInvalidated).toBe(true);
    }
  });

  it("words the server's refusals of an admin's change", () => {
    expect(errorText(new HttpError(403, { error: "forbidden" }))).toBe(
      "Only the instance admin can do that.",
    );
    expect(errorText(new HttpError(409, { error: "managed_by_host" }))).toMatch(/server's environment/);
    expect(errorText(new HttpError(400, { error: "llm_key_required" }))).toMatch(/Enter the API key again/);
    expect(errorText(new HttpError(409, { error: "open_signups_need_a_cap" }))).toBe(
      "Open sign-ups need a monthly limit. Set a limit first.",
    );
    expect(errorText(new HttpError(409, { error: "unlimited_needs_invite_only" }))).toBe(
      "An unlimited allowance needs invite-only sign-ups. Switch to invite-only first.",
    );
    expect(errorText(new HttpError(400, { error: "allowlist_entry_invalid" }))).toBe(
      "Enter an email address or a domain, like friend@example.com or @club.org.",
    );
  });

  it("reads the allowlist and the settings' count again after an entry is added or removed", () => {
    const entry = (id: string, text: string): AllowlistEntry => ({
      id,
      entry: text,
      kind: "email",
      createdAt: "2026-12-01T00:00:00.000Z",
    });
    queryClient.setQueryData(allowlistQuery.queryKey, {
      entries: [entry("a", "a@x.org"), entry("b", "b@x.org")],
    });
    queryClient.setQueryData(instanceSettingsQuery.queryKey, {
      llm: NONE,
      coachedGames: ALLOWANCE,
      signup: SIGNUP,
    });
    removeFromAllowlistMutation.onSuccess(undefined, "a");
    expect(queryClient.getQueryData(allowlistQuery.queryKey)?.entries.map((e) => e.id)).toEqual(["b"]);
    expect(queryClient.getQueryState(allowlistQuery.queryKey)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(instanceSettingsQuery.queryKey)?.isInvalidated).toBe(true);
    queryClient.setQueryData(allowlistQuery.queryKey, { entries: [] });
    addToAllowlistMutation.onSuccess();
    expect(queryClient.getQueryState(allowlistQuery.queryKey)?.isInvalidated).toBe(true);
  });
});

describe("the sign-ups card", () => {
  const entry = (id: string, text: string): AllowlistEntry => ({
    id,
    entry: text,
    kind: text.startsWith("@") ? "domain" : "email",
    createdAt: "2026-12-01T00:00:00.000Z",
  });

  it("offers invite-only or anyone, with an empty list that still lets the first account in", () => {
    const html = page({});
    expect(html).toContain("Sign-ups");
    expect(html).toContain("Who can create an account");
    expect(html).toMatch(/Invite-only[\s\S]*Anyone/);
    expect(html).toContain("Email addresses or domains");
    expect(html).toContain("For example friend@example.com or @club.org.");
    expect(html).toContain("Add to list");
    expect(html).toContain(
      "Nobody is listed yet. While sign-ups are invite-only, no one else can create an account until you add them.",
    );
    expect(html).not.toContain("Not used while sign-ups are open.");
  });

  it("lists each entry with its own Remove, named for it, and the count", () => {
    const html = page({
      signup: { allowlistCount: 2 },
      allowlist: [entry("1", "friend@example.com"), entry("2", "@club.org")],
    });
    expect(html).toContain("2 entries on the list");
    expect(html).toContain('aria-label="Remove friend@example.com"');
    expect(html).toContain('aria-label="Remove @club.org"');
    expect(html).not.toContain("Nobody is listed yet.");
  });

  it("says the list isn't used while sign-ups are open, and still lets it be changed", () => {
    const html = page({ signup: { mode: "open", allowlistCount: 1 }, allowlist: [entry("1", "a@b.org")] });
    expect(html).toContain("Not used while sign-ups are open.");
    expect(html).toContain("Add to list");
  });
});

describe("the allowlist's field", () => {
  it("asks for an entry, at most 50 at a time, and at least one address or domain", () => {
    const missing = "Enter an email address or a domain, like friend@example.com or @club.org.";
    expect(allowlistErrors(" ")).toEqual({ entry: missing });
    expect(allowlistErrors("friend, nonsense")).toEqual({ entry: missing });
    expect(allowlistErrors(Array.from({ length: 51 }, (_, i) => `p${i}@x.org`).join(" "))).toEqual({
      entry: "Add at most 50 at a time.",
    });
    expect(allowlistErrors("friend@example.com, @club.org, typo")).toEqual({});
  });

  it("says what was added and why the rest wasn't, keeping what wasn't an entry to fix", () => {
    const result = {
      added: [{ id: "1", entry: "a@x.org", kind: "email" as const, createdAt: "2026-12-01T00:00:00.000Z" }],
      skipped: [
        { entry: "b@x.org", reason: "duplicate" as const },
        { entry: "typo", reason: "invalid" as const },
        { entry: "c@x.org", reason: "list_full" as const },
      ],
    };
    expect(allowlistAddedText(result, 1000)).toEqual([
      "Added 1 entry.",
      "b@x.org is already on the list.",
      "typo isn't an email address or a domain like @club.org. It's still in the field to fix.",
      "c@x.org wasn't added: the list holds at most 1000 entries.",
    ]);
    expect(allowlistFieldAfter(result)).toBe("typo");
  });
});
