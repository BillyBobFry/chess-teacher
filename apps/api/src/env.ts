/** Server configuration, read once from environment variables. */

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
   * FAKE_LLM=1 and `local`: canned explanations with no key, unless the instance's settings make
   * a model. Never on a hosted site. The coach's model and the allowance are the instance's
   * settings, set in the app (D23): no variable sets them.
   */
  fakeLlm: boolean;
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
  /**
   * Which of the variables that used to set the coach and the allowance are set (D23), so the
   * server can say they are no longer read. Names only: never their values.
   */
  removedVariables: string[];
  /**
   * The users who may see a game's debug sheet, and whose calls to the coach's model are kept for
   * it (DEBUG_USER_IDS, comma-separated user ids): the operators diagnosing the coach. Empty when
   * unset. Not the admin (D21): a self-hosted instance's admin is just its owner.
   */
  debugUserIds: string[];
}

/** The variables D23 removed: set, they are not read. */
export const REMOVED_VARIABLES = [
  "ANTHROPIC_API_KEY",
  "LLM_PROVIDER",
  "LLM_MODEL",
  "LLM_BASE_URL",
  "LLM_API_KEY",
  "FREE_COACHED_GAMES_PER_MONTH",
] as const;

const DEV_SECRET = "dev-only-secret-change-me-in-production-0123456789";

/**
 * Whether the API key an admin saves is encrypted with the public DEV_SECRET (no
 * LLM_SETTINGS_SECRET, and the auth secret left to its local default): anyone with the database
 * could read it.
 */
export const settingsSecretIsDefault = (env: Env): boolean => env.llmSettingsSecret === DEV_SECRET;

/** Whether a user is on DEBUG_USER_IDS. */
export const canDebug = (env: Env, userId: string): boolean => env.debugUserIds.includes(userId);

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
  FAKE_LLM: z.string().optional(),
  LLM_SETTINGS_SECRET: nonEmpty,
  LICHESS_API_URL: siteUrl("https://lichess.org"),
  CHESSCOM_API_URL: siteUrl("https://api.chess.com"),
  DEBUG_USER_IDS: z
    .string()
    .optional()
    .transform((ids) => (ids ?? "").split(",").flatMap((id) => (id.trim() ? [id.trim()] : []))),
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
  const v = EnvSchema.parse(e);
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
    fakeLlm: v.FAKE_LLM === "1" && local,
    llmSettingsSecret: v.LLM_SETTINGS_SECRET ?? authSecret,
    lichessApiUrl: v.LICHESS_API_URL,
    chesscomApiUrl: v.CHESSCOM_API_URL,
    removedVariables: REMOVED_VARIABLES.filter((name) => !!e[name]),
    debugUserIds: v.DEBUG_USER_IDS,
  };
}
