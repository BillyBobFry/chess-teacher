/** Server configuration, read once from environment variables. */

import { z } from "zod";

export interface Env {
  /** Neon connection string. Unset → embedded PGlite (local development and tests). */
  databaseUrl?: string;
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

const EnvSchema = z.object({
  DATABASE_URL: nonEmpty,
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
  // Kept as `Number(...)`, so a value that isn't a number becomes NaN rather than failing at
  // start-up (ARCH-005 keeps today's behaviour).
  // Not built on `nonEmpty`: '' must stay 0 (`Number("")`), as before, not become 30.
  FREE_COACHED_GAMES_PER_MONTH: z
    .string()
    .optional()
    .transform((v) => Number(v ?? 30)),
});

export function readEnv(e: Record<string, string | undefined> = process.env): Env {
  const v = EnvSchema.parse(e);
  const authUrl = v.BETTER_AUTH_URL ?? v.VERCEL_URL;
  const production = v.VERCEL_ENV === "production" || v.NODE_ENV === "production";
  const local = !v.VERCEL && !production;
  const authSecret = v.BETTER_AUTH_SECRET ?? (production ? undefined : DEV_SECRET);
  if (!authSecret) throw new Error("BETTER_AUTH_SECRET must be set in production.");
  return {
    databaseUrl: v.DATABASE_URL,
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
  };
}
