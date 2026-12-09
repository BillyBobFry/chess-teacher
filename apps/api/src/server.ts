/** Wires the API together from the environment: database, auth, LLM client. */

import type { OpeningBook } from "@chess-teacher/core";
import { createApp } from "./app.ts";
import { createAuth } from "./auth.ts";
import { connect, MIGRATIONS } from "./db/client.ts";
import { readEnv, type Env } from "./env.ts";
import { createFakeLlmClient, createLlmClient, type LlmClient } from "./explain.ts";
import type { FetchLimits } from "./sites.ts";

export async function createServer(
  opts: {
    env?: Env;
    llm?: LlmClient | null;
    migrate?: boolean;
    migrationsFolder?: string;
    now?: () => Date;
    fetchLimits?: FetchLimits;
    openingBook?: () => Promise<OpeningBook>;
  } = {},
) {
  const env = opts.env ?? readEnv();
  const handle = await connect({
    databaseUrl: env.databaseUrl,
    databaseDriver: env.databaseDriver,
    pgliteDir: env.pgliteDir,
  });
  if (opts.migrate) await handle.migrate(opts.migrationsFolder ?? MIGRATIONS);
  const auth = createAuth(handle.db, env);
  const llm =
    opts.llm !== undefined
      ? opts.llm
      : env.anthropicApiKey
        ? createLlmClient(env.anthropicApiKey)
        : process.env.FAKE_LLM === "1" && env.local
          ? createFakeLlmClient()
          : null;
  const app = createApp({
    db: handle.db,
    auth,
    env,
    llm,
    ...(opts.now ? { now: opts.now } : {}),
    ...(opts.fetchLimits ? { fetchLimits: opts.fetchLimits } : {}),
    ...(opts.openingBook ? { openingBook: opts.openingBook } : {}),
  });
  return { app, env, db: handle.db, databaseKind: handle.kind, close: () => handle.close() };
}
