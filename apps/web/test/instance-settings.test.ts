import type { AllowlistEntry, InstanceSettingsResponse } from "@chess-teacher/contract";
import { QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  addToAllowlistMutation,
  allowlistQuery,
  configQuery,
  instanceSettingsQuery,
  llmModelsMutation,
  meQuery,
  queryClient,
  removeFromAllowlistMutation,
  runMutation,
  saveCoachedGamesMutation,
  saveLlmMutation,
  saveSignupMutation,
} from "../src/api/queries.ts";
import { HttpError } from "../src/api/client.ts";
import { errorText } from "../src/api/errors.ts";
import { ModelField, TestResult, type ModelNote } from "../src/components/CoachSettings.tsx";
import { InstanceSettings } from "../src/components/InstanceSettings.tsx";
import {
  addressChanged,
  addressLeft,
  allowanceBody,
  allowanceErrors,
  allowanceFormOf,
  allowlistAddedText,
  allowlistErrors,
  allowlistFieldAfter,
  canAutoList,
  coachBody,
  coachErrors,
  coachFormOf,
  destinationKey,
  keepKeyFor,
  modelsBlocker,
  modelsBody,
  modelsNote,
  sendableForm,
  testResultText,
  withProvider,
  type CoachForm,
} from "../src/lib/instance-settings.ts";

type LlmView = InstanceSettingsResponse["llm"];

const NONE: LlmView = {
  source: "none",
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
const ALLOWANCE = { limit: 30, unlimited: false };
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
      createElement(InstanceSettings, { isAdmin, toast: () => {} }),
    ),
  );
};
const passwordFields = (html: string) => html.match(/<input[^>]*type="password"[^>]*>/g) ?? [];

describe("the coach's form", () => {
  it("starts from the settings, with Anthropic's model filled in when none is set", () => {
    expect(coachFormOf(NONE)).toEqual({
      provider: "anthropic",
      model: "claude-sonnet-5-5",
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

  it("takes another provider's preset address, and no model but Anthropic's, when the provider changes", () => {
    const form: CoachForm = { provider: "openai", model: "gpt-5", baseUrl: "http://gpu.lan/v1", apiKey: "" };
    expect(withProvider(form, "ollama")).toEqual({ provider: "ollama", model: "", baseUrl: "", apiKey: "" });
    expect(withProvider(form, "openrouter").model).toBe("");
    expect(withProvider(form, "anthropic").model).toBe("claude-sonnet-5-5");
  });

  it("drops a key typed for one provider when another is chosen, and keeps it when the same one is", () => {
    const typed: CoachForm = {
      provider: "anthropic",
      model: "claude-opus-5-5",
      baseUrl: "",
      apiKey: "sk-ant-typed",
    };
    for (const provider of ["openai", "openrouter", "ollama"] as const) {
      expect(withProvider(typed, provider).apiKey).toBe("");
      // Not even listing its models: nothing to send it with.
      expect(modelsBody(withProvider(typed, provider))).not.toHaveProperty("apiKey");
    }
    expect(withProvider(typed, "anthropic")).toEqual(typed);
  });

  it("knows the address the models were listed from, whatever its last slash", () => {
    const form: CoachForm = { provider: "openai", model: "", baseUrl: "http://gpu.lan/v1", apiKey: "" };
    expect(destinationKey({ ...form, baseUrl: "http://gpu.lan/v1/ " })).toBe(destinationKey(form));
    expect(destinationKey({ ...form, baseUrl: "http://gpu.lan/v2" })).not.toBe(destinationKey(form));
    expect(destinationKey({ ...form, provider: "ollama" })).not.toBe(destinationKey(form));
    expect(destinationKey({ ...form, provider: "anthropic" })).toBe(
      destinationKey({ ...form, provider: "anthropic", baseUrl: "" }),
    );
    // The preset's address written out is the preset, as the server judges it.
    expect(destinationKey({ ...form, baseUrl: "https://api.openai.com/v1/" })).toBe(
      destinationKey({ ...form, baseUrl: "" }),
    );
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

  it("sends a key typed only to the address it was typed for, clearing it once the form points elsewhere", () => {
    const a: CoachForm = {
      provider: "openai",
      model: "gpt-5",
      baseUrl: "http://a.example/v1",
      apiKey: "sk-for-a",
    };
    const typedFor = destinationKey(a);
    // Typed for A, still A, the model changed: kept, and sent.
    expect(keepKeyFor({ ...a, model: "gpt-5-mini" }, typedFor)).toEqual({
      form: { ...a, model: "gpt-5-mini" },
      keyTypedFor: typedFor,
      cleared: false,
    });
    expect(coachBody(sendableForm(a, typedFor)).apiKey).toBe("sk-for-a");
    // Moved to B: cleared at once, and said; back at A, not there again.
    const atB = keepKeyFor({ ...a, baseUrl: "http://b.example/v1" }, typedFor);
    expect(atB).toEqual({
      form: { ...a, baseUrl: "http://b.example/v1", apiKey: "" },
      keyTypedFor: null,
      cleared: true,
    });
    const backAtA = keepKeyFor({ ...atB.form, baseUrl: a.baseUrl }, atB.keyTypedFor);
    expect(backAtA).toEqual({ form: { ...a, apiKey: "" }, keyTypedFor: null, cleared: false });
    expect(coachBody(sendableForm(backAtA.form, backAtA.keyTypedFor))).not.toHaveProperty("apiKey");
    // Another provider: cleared too.
    expect(keepKeyFor({ ...a, provider: "openrouter" }, typedFor).form.apiKey).toBe("");
    // Only spaces: nothing to say.
    expect(keepKeyFor({ ...a, apiKey: "   ", baseUrl: "http://b.example/v1" }, typedFor)).toMatchObject({
      form: { apiKey: "" },
      cleared: false,
    });
    // Never sent elsewhere, even should the form still hold it.
    for (const send of [coachBody, modelsBody])
      expect(send(sendableForm({ ...a, baseUrl: "http://b.example/v1" }, typedFor))).not.toHaveProperty(
        "apiKey",
      );
  });

  it("keeps a key typed over a saved one while the address stays, and drops it, field hidden, on going back", () => {
    // A key saved for OpenAI's preset; another address, where a key is typed for it.
    const preset = coachFormOf(OPENAI_SAVED);
    const b = { ...preset, baseUrl: "http://b.example/v1" };
    expect(addressChanged(OPENAI_SAVED, b)).toBe(true);
    const typed = keepKeyFor({ ...b, apiKey: "sk-for-b" }, destinationKey(b));
    expect(typed).toEqual({
      form: { ...b, apiKey: "sk-for-b" },
      keyTypedFor: destinationKey(b),
      cleared: false,
    });
    // The preset again: the saved key's place, its field hidden; B's key is gone, and Save sends none.
    const back = keepKeyFor({ ...typed.form, baseUrl: "" }, typed.keyTypedFor);
    expect(addressChanged(OPENAI_SAVED, back.form)).toBe(false);
    expect(back).toMatchObject({ form: { apiKey: "" }, cleared: true });
    expect(coachBody(sendableForm(back.form, back.keyTypedFor))).toEqual({
      provider: "openai",
      model: "gpt-5",
    });
    // A key typed over the saved one, the address the same: kept.
    const replacing = keepKeyFor({ ...preset, apiKey: "sk-new" }, destinationKey(preset));
    expect(coachBody(sendableForm(replacing.form, replacing.keyTypedFor)).apiKey).toBe("sk-new");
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
      expect(coachErrors(OPENAI_SAVED, { ...changed, model: "m", apiKey: "sk-new" })).toEqual({});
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
      expect(coachErrors(NONE, { ...withProvider(coachFormOf(NONE), provider), model: "m" })).toEqual({
        apiKey: "Enter the API key: this provider needs one.",
      });
    // OpenAI's own address, written out, needs a key as much as the default does.
    const openai = { ...withProvider(coachFormOf(NONE), "openai"), model: "m" };
    expect(coachErrors(NONE, { ...openai, baseUrl: "https://api.openai.com/v1/" }).apiKey).toBe(
      "Enter the API key: this provider needs one.",
    );
    expect(coachErrors(NONE, { ...openai, baseUrl: "http://localhost:1234/v1" })).toEqual({});
    const ollama = { ...withProvider(coachFormOf(NONE), "ollama"), model: "llama3.1" };
    expect(coachErrors(NONE, ollama)).toEqual({});
    expect(coachErrors(NONE, { ...ollama, model: " ", baseUrl: "localhost:11434" })).toEqual({
      model: "Enter the model's name, or choose one from the list.",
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
    expect(testResultText({ ok: false, error: "rate_limited" })).toMatch(/limiting requests/);
    expect(testResultText({ ok: false, error: "status", status: 404 })).toMatch(
      /^The provider answered with API error 404\./,
    );
    expect(testResultText({ ok: false, error: "unreachable" })).toMatch(/^Couldn't reach that address\./);
  });
});

describe("the allowance's form", () => {
  it("sends no limit, or a whole number from 0 to 100,000", () => {
    // With no limit set, choosing one starts from a new instance's 30.
    expect(allowanceFormOf({ limit: null, unlimited: true })).toEqual({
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

  it("says the coach is off, and how to turn it on, until a model is saved; never mentions the environment", () => {
    const off = page({});
    expect(off).toContain(
      "The coach is off. Choose a provider and a model, then Save, to turn on AI explanations.",
    );
    expect(off).toContain("Test connection");
    expect(page({ llm: OPENAI_SAVED })).not.toContain("The coach is off");
    for (const html of [off, page({ llm: OPENAI_SAVED })])
      expect(html).not.toMatch(/environment|Set by the host/);
  });

  it("says only that a saved key can't be read, not also that the coach is off", () => {
    const html = page({ llm: { ...OPENAI_SAVED, source: "none", keyHint: null, keyReadable: false } });
    expect(html).toContain("The saved key can&#x27;t be read (the secret changed). Enter it again.");
    expect(html).not.toContain("The coach is off");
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
      coachedGames: { limit: 5, unlimited: false },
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
        canDebug: false,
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

describe("the coach's key field", () => {
  it("hides the key by default, behind a button that shows it, not pressed", () => {
    const html = page({});
    const [field] = passwordFields(html);
    expect(field).toMatch(/name="api-key"/);
    expect(html).toMatch(/<button[^>]*aria-label="Show key"[^>]*>/);
    const toggle = html.match(/<button[^>]*aria-label="Show key"[^>]*>/)?.[0];
    expect(toggle).toMatch(/aria-pressed="false"/);
  });

  it("gives an example of each provider's keys, and none for Ollama, which needs none", () => {
    const placeholder = (provider: LlmView["provider"]) =>
      passwordFields(page({ llm: { provider, model: "m" } }))[0]?.match(/placeholder="([^"]*)"/)?.[1];
    expect(placeholder("anthropic")).toBe("sk-ant-…");
    expect(placeholder("openai")).toBe("sk-…");
    expect(placeholder("openrouter")).toBe("sk-or-…");
    expect(placeholder("ollama")).toBeUndefined();
  });
});

describe("Test connection's result", () => {
  const result = (props: Parameters<typeof TestResult>[0]) =>
    renderToStaticMarkup(createElement(TestResult, props));

  it("shows a check beside the words when the model answered, the words carrying the meaning", () => {
    const html = result({ result: { ok: true, model: "m" }, failure: null, notice: null });
    expect(html).toMatch(/^<p role="status"/);
    expect(html).toContain("Connected: the model answered.");
    expect(html).toMatch(
      /<span class="[^"]*text-success[^"]*"><svg(?=[^>]*aria-hidden="true")(?=[^>]*lucide-circle-check)/,
    );
    expect(html).not.toContain("text-warning");
  });

  it("shows a warning beside the words when it failed, or nothing before it is tried", () => {
    for (const html of [
      result({ result: { ok: false, error: "authentication" }, failure: null, notice: null }),
      result({ result: undefined, failure: "Couldn't reach the server.", notice: null }),
    ]) {
      expect(html).toMatch(
        /<span class="[^"]*text-warning[^"]*"><svg(?=[^>]*aria-hidden="true")(?=[^>]*lucide-circle-alert)/,
      );
      expect(html).not.toContain("circle-check");
    }
    expect(result({ result: undefined, failure: null, notice: null })).toBe(
      '<p role="status" class="m-0"></p>',
    );
  });

  it("says the form's notice before a test, and the test's result after", () => {
    const notice = "The key was cleared because the address changed. Enter it again.";
    expect(result({ result: undefined, failure: null, notice })).toBe(
      `<p role="status" class="m-0">${notice}</p>`,
    );
    expect(result({ result: { ok: true, model: "m" }, failure: null, notice })).not.toContain(notice);
  });
});

describe("the coach's model", () => {
  const field = (over: Partial<Parameters<typeof ModelField>[0]>) =>
    renderToStaticMarkup(
      createElement(ModelField, {
        fieldRef: { current: null },
        value: "b",
        onChange: () => {},
        errorMessage: undefined,
        models: ["a", "b"],
        typing: false,
        onTyping: () => {},
        note: null,
        ...over,
      }),
    );
  const retry: ModelNote = {
    text: "Couldn't reach the provider to list its models. Type a name instead.",
    button: { label: "Try again", pending: false, keepFocus: false, onPress: () => {} },
  };

  it("is chosen from the provider's list once it's read, searchable", () => {
    expect(field({})).toMatch(/<input[^>]*role="combobox"[^>]*value="b"/);
  });

  it("keeps a model the list doesn't have, rather than blanking it", () => {
    expect(field({ value: "my-own-model" })).toMatch(/<input[^>]*role="combobox"[^>]*value="my-own-model"/);
  });

  it("is typed, with the reason and Try again, when the list couldn't be read", () => {
    const html = field({ models: null, value: "llama3", note: retry });
    expect(html).not.toContain('role="combobox"');
    expect(html).toMatch(/<input[^>]*type="text"[^>]*value="llama3"/);
    expect(html).toContain("Couldn&#x27;t reach the provider to list its models. Type a name instead.");
    expect(html).toMatch(/<button[^>]*>Try again<\/button>/);
  });

  it("is typed after Other…, with a way back to the list", () => {
    const html = field({ typing: true, value: "fine-tuned-1" });
    expect(html).not.toContain('role="combobox"');
    expect(html).toMatch(/<input[^>]*value="fine-tuned-1"/);
    expect(html).toContain("Choose from the list");
  });

  it("says why there's no list, and offers to load it or try again when that helps", () => {
    const idle = { pending: false, data: undefined, failure: null, askedBy: null } as const;
    const anthropic = coachFormOf(NONE);
    expect(modelsNote(NONE, anthropic, idle)).toEqual({
      text: "Enter the API key to choose from the provider's models, or type a name.",
      button: null,
    });
    expect(modelsNote(NONE, { ...anthropic, apiKey: "sk-typed" }, idle)?.button).toBe("load");
    expect(modelsNote(NONE, anthropic, { ...idle, pending: true, askedBy: "retry" })).toEqual({
      text: "Loading the provider's models…",
      button: "retry",
    });
    expect(modelsNote(NONE, anthropic, { ...idle, data: { ok: true, models: ["m"] } })).toBeNull();
    expect(modelsNote(NONE, anthropic, { ...idle, data: { ok: true, models: [] } })).toEqual({
      text: "The provider listed no models. Type a name instead.",
      button: "retry",
    });
    for (const [failure, text] of [
      [{ error: "authentication" }, /^The key was rejected, so the models couldn't be listed\./],
      [{ error: "rate_limited" }, /limiting requests/],
      [{ error: "status", status: 404 }, /^The provider answered with API error 404,/],
      [{ error: "unreachable" }, /^Couldn't reach the provider to list its models\./],
    ] as const) {
      const note = modelsNote(NONE, anthropic, { ...idle, data: { ok: false, ...failure } });
      expect(note?.text).toMatch(text);
      expect(note?.button).toBe("retry");
    }
    expect(modelsNote(NONE, anthropic, { ...idle, failure: "Something went wrong." })?.button).toBe("retry");
  });

  it("is listed for Ollama with no key, and for a saved key only where it was saved for", () => {
    const ollama = withProvider(coachFormOf(NONE), "ollama");
    expect(modelsBlocker(NONE, ollama)).toBeNull();
    expect(modelsBody(ollama)).toEqual({ provider: "ollama" });
    expect(modelsBlocker(OPENAI_SAVED, coachFormOf(OPENAI_SAVED))).toBeNull();
    expect(modelsBlocker(OPENAI_SAVED, withProvider(coachFormOf(OPENAI_SAVED), "openrouter"))).toBe("key");
    expect(modelsBlocker(NONE, { ...ollama, baseUrl: "localhost:11434" })).toBe("baseUrl");
  });

  it("is listed unasked only with no key typed, or from the key's field for the address it was typed for", () => {
    const ollama = { ...withProvider(coachFormOf(NONE), "ollama"), baseUrl: "https://models.example/v1" };
    expect(canAutoList(ollama, null)).toBe(true);
    const typed = { ...ollama, apiKey: "sk-typed" };
    // Chosen a provider, left the base URL's field: never with a key typed.
    expect(canAutoList(typed, null)).toBe(false);
    // Left the key's field: where it was typed for, whatever the last slash, and nowhere else.
    expect(canAutoList(typed, destinationKey(typed))).toBe(true);
    expect(canAutoList({ ...typed, baseUrl: "https://models.example/v1/" }, destinationKey(typed))).toBe(
      true,
    );
    expect(canAutoList({ ...typed, baseUrl: "https://models.example.co/v1" }, destinationKey(typed))).toBe(
      false,
    );
    // Typed for another provider, or only spaces.
    const anthropic: CoachForm = { provider: "anthropic", model: "m", baseUrl: "", apiKey: "sk-ant-typed" };
    expect(canAutoList({ ...anthropic, provider: "openai" }, destinationKey(anthropic))).toBe(false);
    expect(canAutoList({ ...ollama, apiKey: "   " }, null)).toBe(true);
  });

  it("is asked for again on coming back to an address whose list went", () => {
    const at = coachFormOf(OPENAI_SAVED);
    const listedAt = destinationKey(at);
    expect(addressLeft(OPENAI_SAVED, at, listedAt)).toEqual({ list: "keep", listedAt });
    // Elsewhere, the saved key doesn't go: the list goes, known as gone there.
    const elsewhere = { ...at, baseUrl: "http://gpu.lan/v1" };
    const left = addressLeft(OPENAI_SAVED, elsewhere, listedAt);
    expect(left).toEqual({ list: "forget", listedAt: destinationKey(elsewhere) });
    expect(addressLeft(OPENAI_SAVED, at, left.listedAt)).toEqual({ list: "ask", listedAt });
    // With a key typed, the list goes, and comes only with Load models pressed.
    const typed = { ...elsewhere, apiKey: "sk-typed" };
    expect(addressLeft(OPENAI_SAVED, typed, listedAt).list).toBe("forget");
  });

  it("is listed with the key typed, sent once and kept out of the cache", async () => {
    const KEY = "sk-typed-not-real-0123456789";
    const sent: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      sent.push(`${url} ${String(init?.body)}`);
      return Response.json({ ok: true, models: ["m"] });
    });
    const form: CoachForm = { provider: "openrouter", model: "", baseUrl: "", apiKey: ` ${KEY} ` };
    try {
      expect(
        await runMutation(
          llmModelsMutation(() => modelsBody(form)),
          undefined,
        ),
      ).toEqual({
        ok: true,
        models: ["m"],
      });
    } finally {
      vi.unstubAllGlobals();
    }
    expect(sent).toEqual([
      `/api/admin/instance/llm/models ${JSON.stringify({ provider: "openrouter", apiKey: KEY })}`,
    ]);
    const cached = JSON.stringify([
      queryClient
        .getQueryCache()
        .getAll()
        .map((q) => [q.queryKey, q.state]),
      queryClient
        .getMutationCache()
        .getAll()
        .map((m) => m.state),
    ]);
    expect(cached).not.toContain(KEY);
  });
});
