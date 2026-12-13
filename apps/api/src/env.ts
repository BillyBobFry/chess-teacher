/** Server configuration, read once from environment variables. */

import { LLM_PROVIDERS, type LlmProvider } from "@chess-teacher/contract";
import { z } from "zod";

export const DATABASE_DRIVERS = ["neon", "postgres"] as const;
export type DatabaseDriver = (typeof DATABASE_DRIVERS)[number];

export interface Env {
  /** Postgres connection string (Neon or any other). Unset → embedded PGlite (local development and tests). */
  databaseUrl?: string;
  /**
   * How to reach DATABASE_URL: Neon's serverless HTTP driver or a standard Postgres connection
   * pool. Unset → chosen from the URL's host (`pickDriver` in db/client.ts).
   */
  databaseDriver?: DatabaseDriver;
  /** Where PGlite stores data locally. Unset → in memory. */
  pgliteDir?: string;
  /**
   * Public base URL of the site, e.g. https://chess.example.com. Unset locally: it's then
   * taken from each request, so the web dev server can run on any port.
   */
  publicUrl?: string;
  /**
   * Running on a developer's machine: not production (NODE_ENV or VERCEL_ENV), not on Vercel
   * (VERCEL), and no PUBLIC_URL, which only a hosted site sets.
   */
  local: boolean;
  authSecret: string;
  trustedOrigins: string[];
  google?: { clientId: string; clientSecret: string };
  /**
   * LLM_PROVIDER: who serves the coach's model. Unset → Anthropic. "openrouter" and "ollama" are
   * presets of "openai", with their own default LLM_BASE_URL (`LLM_DEFAULT_BASE_URLS`).
   */
  llmProvider: LlmProvider;
  /** Anthropic API key, for Anthropic. Unset → AI explanations are off and the app uses templates. */
  anthropicApiKey?: string;
  /** LLM_API_KEY, for every provider but Anthropic: sent as a bearer token. Ollama needs none. */
  llmApiKey?: string;
  /** LLM_BASE_URL, for every provider but Anthropic, with no trailing slash. Unset → the provider's preset. */
  llmBaseUrl?: string;
  /** FAKE_LLM=1 and `local`: canned explanations with no key. Never on a hosted site. */
  fakeLlm: boolean;
  /**
   * LLM_MODEL. Unset → claude-opus-5-5 for Anthropic; the other providers have no default, as no
   * model is served everywhere, so with none set AI explanations are off.
   */
  llmModel?: string;
  /**
   * FREE_COACHED_GAMES_PER_MONTH: coached games (games with an AI explanation, D13) per user per
   * calendar month. Set, it wins over the instance's setting (D21); unset, the admin's setting,
   * else 30 (`coachedGamesLimit` in instance-settings.ts).
   */
  coachedGamesPerMonth?: number;
  /**
   * What the API key an admin saves is encrypted with (`secret-box.ts`): LLM_SETTINGS_SECRET,
   * else the auth secret. A changed secret can't read the key saved under the old one.
   */
  llmSettingsSecret: string;
  /**
   * Where a player's games are fetched from (`POST /api/import/fetch`), with no trailing slash:
   * Lichess and Chess.com, unless tests or the smoke point them at a fake.
   */
  lichessApiUrl: string;
  chesscomApiUrl: string;
}

const DEV_SECRET = "dev-only-secret-change-me-in-production-0123456789";

/**
 * Whether the API key an admin saves is encrypted with the public DEV_SECRET (no
 * LLM_SETTINGS_SECRET, and the auth secret left to its local default): anyone with the database
 * could read it.
 */
export const settingsSecretIsDefault = (env: Env): boolean => env.llmSettingsSecret === DEV_SECRET;

/** http://localhost or http://127.0.0.1 on any port: trusted only when running locally. */
export const isLocalOrigin = (origin: string): boolean =>
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);

/** Set to a non-empty string, else undefined. */
const nonEmpty = z
  .string()
  .optional()
  .transform((v) => v || undefined);
/** A Vercel host name (set without a scheme) as an https URL. */
const vercelHost = nonEmpty.transform((host) => host && `https://${host}`);

/** The coached games allowance when neither the environment nor the instance's admin sets one. */
export const DEFAULT_COACHED_GAMES = 30;
/** A whole number of 0 or more, at most 9 digits (a longer one would reach Infinity). Unset or empty → undefined. */
const coachedGames = nonEmpty.pipe(
  z
    .string()
    .regex(/^\d{1,9}$/, "must be a whole number of 0 or more, up to 9 digits")
    .transform(Number)
    .optional(),
);

/** An http or https URL with no trailing slash; unset or empty → undefined. */
const httpUrl = nonEmpty
  .pipe(z.url({ protocol: /^https?$/ }).optional())
  .transform((url) => url?.replace(/\/+$/, ""));
/** An http or https URL; unset or empty → the site's own. */
const siteUrl = (fallback: string) => httpUrl.transform((url) => url ?? fallback);

const EnvSchema = z.object({
  DATABASE_URL: nonEmpty,
  DATABASE_DRIVER: nonEmpty.pipe(z.enum(DATABASE_DRIVERS).optional()),
  PGLITE_DIR: nonEmpty,
  // An empty BETTER_AUTH_URL or BETTER_AUTH_SECRET stays empty, as before: an empty secret
  // refuses to start, an empty site URL is trusted by no one.
  BETTER_AUTH_URL: z.string().optional(),
  BETTER_AUTH_SECRET: z.string().optional(),
  // Some tools also read PUBLIC_URL (Create React App takes it as a path prefix), so a value
  // that is not a full http or https URL fails validation rather than being half-used.
  PUBLIC_URL: httpUrl,
  VERCEL: nonEmpty,
  VERCEL_ENV: z.string().optional(),
  NODE_ENV: z.string().optional(),
  VERCEL_URL: vercelHost,
  VERCEL_BRANCH_URL: vercelHost,
  GOOGLE_CLIENT_ID: nonEmpty,
  GOOGLE_CLIENT_SECRET: nonEmpty,
  LLM_PROVIDER: nonEmpty.pipe(z.enum(LLM_PROVIDERS).optional()).transform((v) => v ?? "anthropic"),
  ANTHROPIC_API_KEY: nonEmpty,
  LLM_API_KEY: nonEmpty,
  LLM_BASE_URL: httpUrl,
  FAKE_LLM: z.string().optional(),
  LLM_MODEL: nonEmpty,
  LLM_SETTINGS_SECRET: nonEmpty,
  FREE_COACHED_GAMES_PER_MONTH: coachedGames,
  LICHESS_API_URL: siteUrl("https://lichess.org"),
  CHESSCOM_API_URL: siteUrl("https://api.chess.com"),
});

/**
 * At run time a bad allowance falls back to the default instead of failing, and still counts as
 * set by the host: on Vercel the API reads its environment on a cold start, after the deploy, so
 * the build checks it instead (`validateEnv`, run by `scripts/check-env.mjs`).
 */
const RuntimeEnvSchema = EnvSchema.extend({
  FREE_COACHED_GAMES_PER_MONTH: coachedGames.catch(DEFAULT_COACHED_GAMES),
});

/**
 * The database settings alone, for the migrate CLI: it runs during the Vercel build, where
 * `readEnv` would ask for BETTER_AUTH_SECRET.
 */
export function readDatabaseEnv(e: Record<string, string | undefined>): {
  databaseUrl?: string;
  databaseDriver: DatabaseDriver | undefined;
  pgliteDir?: string;
} {
  const v = EnvSchema.pick({ DATABASE_URL: true, DATABASE_DRIVER: true, PGLITE_DIR: true }).parse(e);
  return { databaseUrl: v.DATABASE_URL, databaseDriver: v.DATABASE_DRIVER, pgliteDir: v.PGLITE_DIR };
}

/** What is wrong with the environment, one line per variable; empty when nothing is. */
export function validateEnv(e: Record<string, string | undefined>): string[] {
  const result = EnvSchema.safeParse(e);
  return result.success ? [] : result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
}

export function readEnv(e: Record<string, string | undefined> = process.env): Env {
  const v = RuntimeEnvSchema.parse(e);
  // The site's URL: BETTER_AUTH_URL, else PUBLIC_URL, else (on Vercel) the deployment's own.
  const publicUrl = v.BETTER_AUTH_URL ?? v.PUBLIC_URL ?? v.VERCEL_URL;
  // Production is NODE_ENV=production anywhere; on Vercel, also VERCEL_ENV. Any Vercel
  // deployment, preview included, is not local.
  const production = v.NODE_ENV === "production" || v.VERCEL_ENV === "production";
  // A site with a PUBLIC_URL is hosted, even if NODE_ENV=production was forgotten: it must
  // neither trust localhost nor sign sessions with the well-known DEV_SECRET. BETTER_AUTH_URL
  // doesn't count, as developers set it locally.
  const local = !v.VERCEL && !production && !v.PUBLIC_URL;
  const secretRequired = production || !!v.PUBLIC_URL;
  const authSecret = v.BETTER_AUTH_SECRET ?? (secretRequired ? undefined : DEV_SECRET);
  if (!authSecret) throw new Error("BETTER_AUTH_SECRET must be set in production or when PUBLIC_URL is set.");
  return {
    databaseUrl: v.DATABASE_URL,
    databaseDriver: v.DATABASE_DRIVER,
    pgliteDir: v.PGLITE_DIR,
    publicUrl,
    local,
    authSecret,
    trustedOrigins: [
      ...new Set(
        [publicUrl, v.PUBLIC_URL, v.VERCEL_URL, v.VERCEL_BRANCH_URL].filter((x): x is string => !!x),
      ),
    ],
    google:
      v.GOOGLE_CLIENT_ID && v.GOOGLE_CLIENT_SECRET
        ? { clientId: v.GOOGLE_CLIENT_ID, clientSecret: v.GOOGLE_CLIENT_SECRET }
        : undefined,
    llmProvider: v.LLM_PROVIDER,
    anthropicApiKey: v.ANTHROPIC_API_KEY,
    llmApiKey: v.LLM_API_KEY,
    llmBaseUrl: v.LLM_BASE_URL,
    fakeLlm: v.FAKE_LLM === "1" && local,
    llmModel: v.LLM_MODEL ?? (v.LLM_PROVIDER === "anthropic" ? "claude-opus-5-5" : undefined),
    coachedGamesPerMonth: v.FREE_COACHED_GAMES_PER_MONTH,
    llmSettingsSecret: v.LLM_SETTINGS_SECRET ?? authSecret,
    lichessApiUrl: v.LICHESS_API_URL,
    chesscomApiUrl: v.CHESSCOM_API_URL,
  };
}
