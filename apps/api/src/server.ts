/** Wires the API together from the environment: database, auth, the coach's model. */

import type { OpeningBook } from "@chess-teacher/core";
import { createApp } from "./app.ts";
import { createAuth } from "./auth.ts";
import { connect, MIGRATIONS } from "./db/client.ts";
import { readEnv, type Env } from "./env.ts";
import { readInstanceSettings, storedLlmConfig, storedLlmIsOn } from "./instance-settings.ts";
import { createLlmResolver, llmClientOf, type LlmConfig } from "./llm-config.ts";
import type { LlmClient } from "./llm-provider.ts";
import { createSecretBox } from "./secret-box.ts";
import type { FetchLimits } from "./sites.ts";

export async function createServer(
  opts: {
    env?: Env;
    llm?: LlmClient | null;
    /** Tests only: the network under the coach's clients the server builds. */
    fetch?: typeof globalThis.fetch;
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
  const box = createSecretBox(env.llmSettingsSecret);
  const fetch = opts.fetch ? { fetch: opts.fetch } : {};
  const resolveLlm = createLlmResolver({
    env,
    ...(opts.llm !== undefined ? { llm: opts.llm } : {}),
    ...fetch,
    readStored: async (settings) =>
      storedLlmConfig(settings === undefined ? await readInstanceSettings(handle.db) : settings, box),
    storedIsOn: async () => storedLlmIsOn(await readInstanceSettings(handle.db)),
  });
  const app = createApp({
    db: handle.db,
    auth,
    env,
    resolveLlm,
    llmClientOf: (config: LlmConfig) => llmClientOf(config, opts.fetch),
    box,
    ...(opts.now ? { now: opts.now } : {}),
    ...(opts.fetchLimits ? { fetchLimits: opts.fetchLimits } : {}),
    ...(opts.openingBook ? { openingBook: opts.openingBook } : {}),
  });
  return { app, env, resolveLlm, db: handle.db, databaseKind: handle.kind, close: () => handle.close() };
}
