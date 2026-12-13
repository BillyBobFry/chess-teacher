/**
 * Local API server on http://localhost:8787 (the web app's dev server proxies /api to it).
 * With no DATABASE_URL it uses an embedded Postgres stored in apps/api/.data, migrated on start.
 */

import "dotenv/config";
import { serve } from "@hono/node-server";
import { join } from "node:path";
import { createServer } from "./server.ts";

process.env.PGLITE_DIR ??= join(import.meta.dirname, "..", ".data", "pglite");
const { app, env, resolveLlm, databaseKind } = await createServer({ migrate: true });
const DATABASE_LABELS = {
  neon: "Neon (DATABASE_URL)",
  postgres: "Postgres (DATABASE_URL)",
  pglite: `embedded Postgres in ${env.pgliteDir}`,
} satisfies Record<typeof databaseKind, string>;
const port = Number(process.env.API_PORT ?? process.env.PORT ?? 8787);
const llm = await resolveLlm();
serve({ fetch: app.fetch, port }, () => {
  console.log(`API on http://localhost:${port}/api`);
  console.log(`  database: ${DATABASE_LABELS[databaseKind]}`);
  console.log(`  sign-in: email + password${env.google ? " + Google" : ""}`);
  // The coach is set on the instance settings page (D23); never print its key.
  console.log(
    `  AI explanations: ${
      !llm
        ? "off until an admin sets the coach on the Instance settings page, using templates"
        : llm.source === "fake"
          ? "fake (FAKE_LLM=1) until an admin sets the coach on the Instance settings page"
          : `${llm.model}, set on the Instance settings page`
    }`,
  );
});
