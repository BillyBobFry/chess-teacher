/**
 * The instance's own settings (D21), one row in `instance_settings`: who its admin is, and the
 * coach's model, the coached games allowance and who may sign up (D22), which the admin sets. The
 * environment wins over the model and the allowance: one the host makes there is "managed by the
 * host", and the stored one is ignored.
 */

import {
  LLM_DEFAULT_BASE_URLS,
  llmKeyRequired,
  type InstanceSettingsResponse,
  type LlmProvider,
  type LlmSettingsBody,
  type SignupMode,
} from "@chess-teacher/contract";
import { and, count, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "./db/client.ts";
import { instanceSettings, signupAllowlist, user } from "./db/schema.ts";
import { DEFAULT_COACHED_GAMES, settingsSecretIsDefault, type Env } from "./env.ts";
import { envLlmConfig, type LlmConfig, type ResolvedLlm } from "./llm-config.ts";
import type { SecretBox } from "./secret-box.ts";
import { isAllowlisted } from "./signup-allowlist.ts";

/** The one row's id; a check in the database refuses any other. */
const INSTANCE = "instance";
const thisInstance = eq(instanceSettings.id, INSTANCE);

export type InstanceSettings = typeof instanceSettings.$inferSelect;

/** Makes the row if it isn't there: the migration makes it, but nothing else should count on that. */
async function ensureRow(db: Db): Promise<void> {
  await db.insert(instanceSettings).values({ id: INSTANCE }).onConflictDoNothing();
}

/**
 * The settings, or null before the row is made: read once per request and handed to whatever
 * needs them there (the allowance, the admin check, the coach's model).
 */
export async function readInstanceSettings(db: Db): Promise<InstanceSettings | null> {
  const [row] = await db.select().from(instanceSettings).where(thisInstance);
  return row ?? null;
}

/** The databases whose missing admin has been warned about: once per process, not on every sign-up. */
const warnedNoAdmin = new WeakSet<Db>();

/**
 * Makes `userId` the admin if the instance has none and they are its earliest user (by creation,
 * then id): called after each user is created, by email or Google, so the first one becomes the
 * admin. One statement: of two first sign-ups at once, both created before either's call, only
 * the earlier is. Once the admin is deleted no one becomes it by signing up, or a stranger could
 * take the instance over: the operator names the next one in the database (D21).
 */
export async function claimAdmin(db: Db, userId: string): Promise<void> {
  await ensureRow(db);
  const claimed = await db
    .update(instanceSettings)
    .set({ adminUserId: userId })
    .where(
      and(
        thisInstance,
        isNull(instanceSettings.adminUserId),
        sql`${userId} = (select ${user.id} from ${user} order by ${user.createdAt}, ${user.id} limit 1)`,
      ),
    )
    .returning({ id: instanceSettings.id });
  if (claimed.length || warnedNoAdmin.has(db) || (await readInstanceSettings(db))?.adminUserId !== null)
    return;
  warnedNoAdmin.add(db);
  console.warn(
    "The instance has no admin, and a user who isn't its first doesn't become it by signing up. " +
      "To make a user the admin: UPDATE instance_settings SET admin_user_id = '<user id>';",
  );
}

export const isAdmin = (settings: InstanceSettings | null, userId: string): boolean =>
  settings?.adminUserId === userId;

// ------------------------------------------------------------------ coached games

interface CoachedGamesCap {
  /** Per player per month; null for no limit. */
  limit: number | null;
  managedByHost: boolean;
}

/** FREE_COACHED_GAMES_PER_MONTH when the host sets it; else no limit, or the admin's, else 30. */
function capOf(env: Env, row: InstanceSettings | null): CoachedGamesCap {
  if (env.coachedGamesPerMonth !== undefined) return { limit: env.coachedGamesPerMonth, managedByHost: true };
  if (row?.coachedGamesUnlimited) return { limit: null, managedByHost: false };
  return { limit: row?.coachedGamesPerMonth ?? DEFAULT_COACHED_GAMES, managedByHost: false };
}

/** The monthly allowance of coached games per player, null for no limit: what every check of it reads. */
export const coachedGamesLimit = (env: Env, settings: InstanceSettings | null): number | null =>
  capOf(env, settings).limit;

// ------------------------------------------------------------------ who may sign up (D22)

/** The admin's choice; invite-only before the row is made. */
export const signupMode = (settings: InstanceSettings | null): SignupMode =>
  settings?.signupMode ?? "invite_only";

/**
 * How long a claim of the first account holds: long enough for the sign-up that made it to create
 * the account. If that sign-up failed after its claim, the next can claim again after this.
 */
const FIRST_ACCOUNT_CLAIM = "1 minute";

/**
 * Claims the first account of an instance that has none, in one statement: of two sign-ups at
 * the same moment, the second waits for the first's update and then finds it claimed. Better
 * Auth creates the account after this returns, in a statement of its own (the Neon driver has no
 * transactions), so the claim, not the empty table, is what keeps a second sign-up out meanwhile.
 */
async function claimFirstAccount(db: Db): Promise<boolean> {
  await ensureRow(db);
  const claimed = await db
    .update(instanceSettings)
    .set({ firstAccountClaimedAt: sql`now()` })
    .where(
      and(
        thisInstance,
        sql`not exists (select 1 from ${user})`,
        sql`(${instanceSettings.firstAccountClaimedAt} is null or ${instanceSettings.firstAccountClaimedAt} < now() - ${FIRST_ACCOUNT_CLAIM}::interval)`,
      ),
    )
    .returning({ id: instanceSettings.id });
  return claimed.length > 0;
}

/**
 * Whether a new account may be created for `email`, by email or Google (`user.create.before`):
 * always while sign-ups are open; while invite-only, when the email or its domain is on the
 * allowlist, or when it is the instance's first account, so a new instance can get its admin.
 * Accounts that exist sign in whatever this says: it is asked only when one is created.
 */
export async function mayCreateAccount(db: Db, email: string): Promise<boolean> {
  if (signupMode(await readInstanceSettings(db)) === "open") return true;
  return (await isAllowlisted(db, email)) || (await claimFirstAccount(db));
}

/** What a request may spend on the coach: the month's allowance, and the model, if any. */
export interface Coaching {
  /** Per player per month; null for no limit. */
  limit: number | null;
  llm: ResolvedLlm | null;
}

// ------------------------------------------------------------------ the coach's model

interface StoredLlm {
  provider: LlmConfig["provider"] | null;
  model: string | null;
  baseUrl: string | null;
  keySet: boolean;
  /** The stored key, or null when there is none or it can't be decrypted. */
  apiKey: string | null;
}

async function storedLlmOf(row: InstanceSettings | null, box: SecretBox): Promise<StoredLlm> {
  const sealed = row?.llmApiKeyEnc ?? null;
  return {
    provider: row?.llmProvider ?? null,
    model: row?.llmModel ?? null,
    baseUrl: row?.llmBaseUrl ?? null,
    keySet: sealed !== null,
    apiKey: sealed === null ? null : await box.open(sealed),
  };
}

/**
 * The model the stored settings make, by the environment's rules: a model, and a key where the
 * provider needs one (`llmKeyRequired`). Otherwise null, as with a key that can't be decrypted.
 */
function configOf(stored: Omit<StoredLlm, "keySet">): LlmConfig | null {
  const { provider, model, baseUrl, apiKey } = stored;
  if (!model || !provider) return null;
  if (provider === "anthropic") return apiKey ? { provider, model, apiKey } : null;
  if (!apiKey && llmKeyRequired(provider, baseUrl)) return null;
  return { provider, model, ...(apiKey ? { apiKey } : {}), ...(baseUrl ? { baseUrl } : {}) };
}

/** The model the instance's stored settings make, or null: read on every request (`createLlmResolver`). */
export async function storedLlmConfig(
  settings: InstanceSettings | null,
  box: SecretBox,
): Promise<LlmConfig | null> {
  return configOf(await storedLlmOf(settings, box));
}

/**
 * Whether the stored settings make a model, by `configOf`'s rules, without decrypting the key:
 * enough to say the coach is on (`/config`). A key that can't be decrypted still counts here; the
 * admin is told about it (`keyReadable`).
 */
export function storedLlmIsOn(settings: InstanceSettings | null): boolean {
  if (!settings?.llmModel || !settings.llmProvider) return false;
  return settings.llmApiKeyEnc !== null || !llmKeyRequired(settings.llmProvider, settings.llmBaseUrl);
}

/** An http or https URL as stored: with no trailing slash, as the environment's LLM_BASE_URL. */
const baseUrlOf = (body: LlmSettingsBody): string | null =>
  body.provider !== "anthropic" && body.baseUrl ? body.baseUrl.replace(/\/+$/, "") : null;

/**
 * Where a model's requests, and so its key, go: Anthropic's API, or a provider's server at the
 * base URL, else at the provider's preset (so its default, written out, is the same place).
 */
const destinationOf = (provider: LlmProvider | null, baseUrl: string | null) =>
  !provider || provider === "anthropic"
    ? provider
    : `${provider}:${baseUrl ?? LLM_DEFAULT_BASE_URLS[provider]}`;

/**
 * Whether a request with no key of its own sends the model's requests somewhere the stored key
 * wasn't saved for: another provider or another address. The stored key goes only where it was
 * saved for, so an admin's request, or a stolen admin session, can't send it to a server of its
 * choosing.
 */
const needsNewKey = (settings: InstanceSettings | null, body: LlmSettingsBody): boolean =>
  body.apiKey === undefined &&
  !!settings?.llmApiKeyEnc &&
  destinationOf(settings.llmProvider, settings.llmBaseUrl) !== destinationOf(body.provider, baseUrlOf(body));

/**
 * The model an admin's request asks for, to try before saving: its key, or else the stored one
 * when it goes where that was saved for ("llm_key_required" otherwise). Null when it makes none
 * (Anthropic with no key).
 */
export async function candidateLlmConfig(
  db: Db,
  box: SecretBox,
  body: LlmSettingsBody,
): Promise<LlmConfig | null | "llm_key_required"> {
  const settings = await readInstanceSettings(db);
  if (needsNewKey(settings, body)) return "llm_key_required";
  return configOf({
    provider: body.provider,
    model: body.model,
    baseUrl: baseUrlOf(body),
    apiKey: body.apiKey ?? (await storedLlmOf(settings, box)).apiKey,
  });
}

/**
 * Saves the coach's model; the stored key stays unless the request gives a new one, and only for
 * the same provider and address ("llm_key_required" otherwise, and nothing is saved).
 */
export async function saveLlmSettings(
  db: Db,
  box: SecretBox,
  body: LlmSettingsBody,
): Promise<"saved" | "llm_key_required"> {
  const checked = await readInstanceSettings(db);
  if (needsNewKey(checked, body)) return "llm_key_required";
  await ensureRow(db);
  const saved = await db
    .update(instanceSettings)
    .set({
      llmProvider: body.provider,
      llmModel: body.model,
      llmBaseUrl: baseUrlOf(body),
      ...(body.apiKey === undefined ? {} : { llmApiKeyEnc: await box.seal(body.apiKey) }),
      updatedAt: new Date(),
    })
    .where(and(thisInstance, body.apiKey === undefined ? keyStillGoesWhereChecked(checked) : undefined))
    .returning({ id: instanceSettings.id });
  return saved.length ? "saved" : "llm_key_required";
}

/**
 * Keeps a request with no key from pairing a key saved after its check (by another request
 * between the two) with its own destination: the row must still have no key, or the key the
 * check passed must still go where it did.
 */
const keyStillGoesWhereChecked = (checked: InstanceSettings | null) =>
  checked?.llmApiKeyEnc
    ? sql`${instanceSettings.llmProvider} is not distinct from ${checked.llmProvider} and ${instanceSettings.llmBaseUrl} is not distinct from ${checked.llmBaseUrl}`
    : isNull(instanceSettings.llmApiKeyEnc);

export async function deleteLlmKey(db: Db): Promise<void> {
  await ensureRow(db);
  await db.update(instanceSettings).set({ llmApiKeyEnc: null, updatedAt: new Date() }).where(thisInstance);
}

/**
 * The rule (D22): open sign-ups never go with no limit, or anyone could sign up and spend the
 * instance's key without end. Each writer of either setting keeps it in its one update, whose
 * condition reads the other setting from the row as the update finds it: of two requests at once,
 * one opening sign-ups and one lifting the limit, the second waits for the first and is refused.
 */
export async function saveCoachedGamesLimit(
  db: Db,
  limit: number | null,
): Promise<"saved" | "unlimited_needs_invite_only"> {
  await ensureRow(db);
  const saved = await db
    .update(instanceSettings)
    .set({ coachedGamesPerMonth: limit, coachedGamesUnlimited: limit === null, updatedAt: new Date() })
    .where(and(thisInstance, limit === null ? eq(instanceSettings.signupMode, "invite_only") : undefined))
    .returning({ id: instanceSettings.id });
  return saved.length ? "saved" : "unlimited_needs_invite_only";
}

/**
 * Saves who may sign up: open, which the rule refuses while the allowance is no limit, or
 * invite-only. A limit the host sets is never none, so open is always allowed under it.
 */
export async function saveSignupMode(
  db: Db,
  env: Env,
  mode: SignupMode,
): Promise<"saved" | "open_signups_need_a_cap"> {
  await ensureRow(db);
  const saved = await db
    .update(instanceSettings)
    .set({ signupMode: mode, updatedAt: new Date() })
    .where(
      and(
        thisInstance,
        mode === "open" && !managedByHost(env).coachedGames
          ? eq(instanceSettings.coachedGamesUnlimited, false)
          : undefined,
      ),
    )
    .returning({ id: instanceSettings.id });
  return saved.length ? "saved" : "open_signups_need_a_cap";
}

/** Whether the environment sets the coach's model or the allowance: the admin can't change it then. */
export const managedByHost = (env: Env) => ({
  llm: envLlmConfig(env) !== null,
  coachedGames: env.coachedGamesPerMonth !== undefined,
});

/** A key's last four characters, to recognise it by; none for a key so short they'd give most of it away. */
const hintOf = (key: string) => (key.length >= 12 ? key.slice(-4) : null);

/** The settings as the admin sees them: never the key itself. */
export async function instanceSettingsView(
  db: Db,
  env: Env,
  box: SecretBox,
): Promise<InstanceSettingsResponse> {
  const row = await readInstanceSettings(db);
  const cap = capOf(env, row);
  const secretIsDefault = settingsSecretIsDefault(env);
  const [listed] = await db.select({ entries: count() }).from(signupAllowlist);
  const shared = {
    coachedGames: { limit: cap.limit, unlimited: cap.limit === null, managedByHost: cap.managedByHost },
    signup: { mode: signupMode(row), allowlistCount: listed?.entries ?? 0 },
  };
  const fromEnv = envLlmConfig(env);
  if (fromEnv)
    return {
      llm: {
        source: "env",
        managedByHost: true,
        provider: fromEnv.provider,
        model: fromEnv.model,
        baseUrl: fromEnv.provider === "anthropic" ? null : (fromEnv.baseUrl ?? null),
        keySet: !!fromEnv.apiKey,
        keyHint: null,
        keyReadable: true,
        secretIsDefault,
      },
      ...shared,
    };
  const stored = await storedLlmOf(row, box);
  return {
    llm: {
      source: configOf(stored) ? "db" : "none",
      managedByHost: false,
      provider: stored.provider,
      model: stored.model,
      baseUrl: stored.baseUrl,
      keySet: stored.keySet,
      keyHint: stored.apiKey === null ? null : hintOf(stored.apiKey),
      keyReadable: !stored.keySet || stored.apiKey !== null,
      secretIsDefault,
    },
    ...shared,
  };
}
