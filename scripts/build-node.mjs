#!/usr/bin/env node
/**
 * Builds the whole site as one plain Node server, for self-hosting (D12), in dist-node/:
 *   server.mjs         the landing page, the SPA and the API (apps/api/src/node.ts), bundled
 *   static/            landing page at /, the SPA under /app/
 *   drizzle/           the database migrations, applied when the server starts
 *   node_modules/      the embedded Postgres (PGlite), which can't be bundled
 * Run it with `node dist-node/server.mjs`: it needs nothing else, not pnpm nor the repo.
 */

import { execSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";

const root = join(import.meta.dirname, "..");
const out = join(root, "dist-node");
const run = (cmd) => execSync(cmd, { cwd: root, stdio: "inherit" });

run("node scripts/check-env.mjs");
run("pnpm --filter @chess-teacher/lesson-text i18n");
run("pnpm --filter @chess-teacher/web build");

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "static"), { recursive: true });

cpSync(join(root, "apps/web/dist/app"), join(out, "static/app"), { recursive: true });
cpSync(join(root, "apps/web/landing/index.html"), join(out, "static/index.html"));
cpSync(join(root, "apps/web/landing/landing.css"), join(out, "static/landing.css"));
cpSync(join(root, "apps/api/drizzle"), join(out, "drizzle"), { recursive: true });
// PGlite loads its WebAssembly and data files from beside its own code, so it stays a package.
// pnpm links it into the store; copy the files themselves.
cpSync(
  join(root, "apps/api/node_modules/@electric-sql/pglite"),
  join(out, "node_modules/@electric-sql/pglite"),
  { recursive: true, dereference: true },
);

await build({
  entryPoints: [join(root, "apps/api/src/node.ts")],
  outfile: join(out, "server.mjs"),
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  external: ["@electric-sql/pglite"],
  banner: {
    js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);",
  },
  legalComments: "none",
  logLevel: "warning",
});

console.log(`Node server written to ${out}: run it with node dist-node/server.mjs`);
