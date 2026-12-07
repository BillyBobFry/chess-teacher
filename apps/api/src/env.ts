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
  authUrl?: string;
  /** Running on a developer's machine (not on Vercel, not production). */
  local: boolean;
  authSecret: string;
  trustedOrigins: string[];
  google?: { clientId: string; clientSecret: string };
  /** Anthropic API key. Unset → AI explanations are off and the app uses templates. */
  anthropicApiKey?: string;
  llmModel: string;
  /** Coached games (games with an AI explanation, D13) per user per calendar month. */
  coachedGamesPerMonth: number;
  /**
   * Where a player's games are fetched from (`POST /api/import/fetch`), with no trailing slash:
   * Lichess and Chess.com, unless tests or the smoke point them at a fake.
   */
  lichessApiUrl: string;
  chesscomApiUrl: string;
}

const DEV_SECRET = "dev-only-secret-change-me-in-production-0123456789";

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

const DEFAULT_COACHED_GAMES = 30;
/** A whole number of 0 or more, at most 9 digits (a longer one would reach Infinity). Unset or empty → the default. */
const coachedGames = nonEmpty
  .pipe(
    z
      .string()
      .regex(/^\d{1,9}$/, "must be a whole number of 0 or more, up to 9 digits")
      .transform(Number)
      .optional(),
  )
  .transform((n) => n ?? DEFAULT_COACHED_GAMES);

/** An http or https URL; unset or empty → the site's own. */
const siteUrl = (fallback: string) =>
  nonEmpty
    .pipe(z.url({ protocol: /^https?$/ }).optional())
    .transform((url) => (url ?? fallback).replace(/\/+$/, ""));

const EnvSchema = z.object({
  DATABASE_URL: nonEmpty,
  DATABASE_DRIVER: nonEmpty.pipe(z.enum(DATABASE_DRIVERS).optional()),
  PGLITE_DIR: nonEmpty,
  // An empty BETTER_AUTH_URL or BETTER_AUTH_SECRET stays empty, as before: an empty secret
  // refuses to start, an empty site URL is trusted by no one.
  BETTER_AUTH_URL: z.string().optional(),
  BETTER_AUTH_SECRET: z.string().optional(),
  VERCEL: nonEmpty,
  VERCEL_ENV: z.string().optional(),
  NODE_ENV: z.string().optional(),
  VERCEL_URL: vercelHost,
  VERCEL_BRANCH_URL: vercelHost,
  GOOGLE_CLIENT_ID: nonEmpty,
  GOOGLE_CLIENT_SECRET: nonEmpty,
  ANTHROPIC_API_KEY: nonEmpty,
  LLM_MODEL: nonEmpty.transform((v) => v ?? "claude-opus-5-5"),
  FREE_COACHED_GAMES_PER_MONTH: coachedGames,
  LICHESS_API_URL: siteUrl("https://lichess.org"),
  CHESSCOM_API_URL: siteUrl("https://api.chess.com"),
});

/**
 * At run time a bad allowance falls back to the default instead of failing: on Vercel the
 * API reads its environment on a cold start, after the deploy, so the build checks it instead
 * (`validateEnv`, run by `scripts/check-env.mjs`).
 */
const RuntimeEnvSchema = EnvSchema.extend({
  FREE_COACHED_GAMES_PER_MONTH: coachedGames.catch(DEFAULT_COACHED_GAMES),
});

/** What is wrong with the environment, one line per variable; empty when nothing is. */
export function validateEnv(e: Record<string, string | undefined>): string[] {
  const result = EnvSchema.safeParse(e);
  return result.success ? [] : result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
}

export function readEnv(e: Record<string, string | undefined> = process.env): Env {
  const v = RuntimeEnvSchema.parse(e);
  const authUrl = v.BETTER_AUTH_URL ?? v.VERCEL_URL;
  const production = v.VERCEL_ENV === "production" || v.NODE_ENV === "production";
  const local = !v.VERCEL && !production;
  const authSecret = v.BETTER_AUTH_SECRET ?? (production ? undefined : DEV_SECRET);
  if (!authSecret) throw new Error("BETTER_AUTH_SECRET must be set in production.");
  return {
    databaseUrl: v.DATABASE_URL,
    databaseDriver: v.DATABASE_DRIVER,
    pgliteDir: v.PGLITE_DIR,
    authUrl,
    local,
    authSecret,
    trustedOrigins: [authUrl, v.VERCEL_URL, v.VERCEL_BRANCH_URL].filter((x): x is string => !!x),
    google:
      v.GOOGLE_CLIENT_ID && v.GOOGLE_CLIENT_SECRET
        ? { clientId: v.GOOGLE_CLIENT_ID, clientSecret: v.GOOGLE_CLIENT_SECRET }
        : undefined,
    anthropicApiKey: v.ANTHROPIC_API_KEY,
    llmModel: v.LLM_MODEL,
    coachedGamesPerMonth: v.FREE_COACHED_GAMES_PER_MONTH,
    lichessApiUrl: v.LICHESS_API_URL,
    chesscomApiUrl: v.CHESSCOM_API_URL,
  };
}
