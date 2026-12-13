/** Wires the API together from the environment: database, auth, the coach's model. */

import type { OpeningBook } from "@chess-teacher/core";
import { createApp } from "./app.ts";
import { createAuth } from "./auth.ts";
import { connect, MIGRATIONS } from "./db/client.ts";
import { readEnv, type Env } from "./env.ts";
import { createLlmResolver } from "./llm-config.ts";
import type { LlmClient } from "./llm-provider.ts";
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
  const resolveLlm = createLlmResolver(opts.llm !== undefined ? { env, llm: opts.llm } : { env });
  const app = createApp({
    db: handle.db,
    auth,
    env,
    resolveLlm,
    ...(opts.now ? { now: opts.now } : {}),
    ...(opts.fetchLimits ? { fetchLimits: opts.fetchLimits } : {}),
    ...(opts.openingBook ? { openingBook: opts.openingBook } : {}),
  });
  return { app, env, resolveLlm, db: handle.db, databaseKind: handle.kind, close: () => handle.close() };
}
