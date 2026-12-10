/**
 * The whole site from one Node process, for self-hosting (D12): the landing page at /, the
 * SPA under /app/ and the API under /api, as the Vercel build lays them out (§7.1).
 */

import { join } from "node:path";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { z } from "zod";
import { type Env, readEnv, validateEnv } from "./env.ts";
import { createServer } from "./server.ts";

/**
 * Cached for good, as the Vercel build does: Vite names assets by their content, and the
 * Stockfish files' names carry its version.
 */
const HASHED = /^\/app\/(assets|stockfish)\//;
/** The last segment names a file (`favicon.ico`, `server.mjs`), not a page of the app. */
const FILE_NAME = /\.[^/]*$/;
/** A hidden file or folder (`.env`) anywhere in the path. */
const HIDDEN = /\/\./;

/**
 * Long enough for any request but a stuck one, and short of the 10 seconds `docker stop` waits
 * before it kills the process.
 */
const SHUTDOWN_DEADLINE_MS = 8_000;

const DEFAULT_PORT = 8787;
const PORT_MESSAGE = "must be a whole number from 0 to 65535";
const NodeEnvSchema = z.object({
  PORT: z
    .string()
    .optional()
    .transform((v) => v || String(DEFAULT_PORT))
    .pipe(
      z
        .string()
        .regex(/^\d{1,5}$/, PORT_MESSAGE)
        .transform(Number)
        .refine((n) => n <= 65535, PORT_MESSAGE),
    ),
  STATIC_DIR: z.string().optional(),
  // Only "0" turns migration off: any other value, "false" included, migrates.
  MIGRATE: z
    .string()
    .optional()
    .transform((v) => v !== "0"),
});

export interface NodeServerOptions {
  env: Env;
  /** The built site: index.html (the landing page) and app/ (the SPA). */
  staticDir: string;
  /** 0 → any free port. */
  port: number;
  migrate: boolean;
  /** Where the migrations are: the source tree's (`MIGRATIONS`), or a copy next to a bundle. */
  migrationsFolder: string;
}

/**
 * The self-hosted server's options from its environment, or everything wrong with it, one line
 * per problem. `dir` is the folder the bundle is in, with static/ and drizzle/ beside it.
 * Unless NODE_ENV says otherwise it runs as production: someone who runs `node server.mjs` is
 * hosting the site, so it must not fall back to the development secret or trust localhost.
 */
export function nodeServerOptions(
  e: Record<string, string | undefined>,
  dir: string,
): { ok: true; options: NodeServerOptions } | { ok: false; problems: string[] } {
  const withMode = { ...e, NODE_ENV: e.NODE_ENV || "production" };
  const node = NodeEnvSchema.safeParse(withMode);
  const problems = [
    ...validateEnv(withMode),
    ...(node.success ? [] : node.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`)),
  ];
  if (problems.length > 0 || !node.success) return { ok: false, problems };
  let env: Env;
  try {
    env = readEnv(withMode);
  } catch (err) {
    return { ok: false, problems: [err instanceof Error ? err.message : String(err)] };
  }
  return {
    ok: true,
    options: {
      env,
      staticDir: node.data.STATIC_DIR || join(dir, "static"),
      port: node.data.PORT,
      migrate: node.data.MIGRATE,
      migrationsFolder: join(dir, "drizzle"),
    },
  };
}

export async function startNodeServer(opts: NodeServerOptions) {
  const api = await createServer({
    env: opts.env,
    migrate: opts.migrate,
    migrationsFolder: opts.migrationsFolder,
  });

  const site = new Hono();
  site.all("/api", (c) => api.app.fetch(c.req.raw));
  site.all("/api/*", (c) => api.app.fetch(c.req.raw));
  site.get("/app", (c) => c.redirect("/app/", 308));
  site.use("*", async (c, next) => {
    if (HIDDEN.test(c.req.path)) return c.notFound();
    await next();
  });
  // serveStatic refuses a path with a `..` segment, a backslash or an encoded slash.
  site.use(
    "*",
    serveStatic({
      root: opts.staticDir,
      onFound: (_, c) => {
        c.header(
          "Cache-Control",
          HASHED.test(c.req.path) ? "public, max-age=31536000, immutable" : "no-cache",
        );
      },
    }),
  );
  // Client-side routing: every other page of the app is the app's index.html. A missing file
  // is a 404: an old asset answered with the page would fail as a script, not as missing.
  site.get(
    "/app/*",
    (c, next) => (HASHED.test(c.req.path) || FILE_NAME.test(c.req.path) ? c.notFound() : next()),
    serveStatic({
      root: opts.staticDir,
      path: "app/index.html",
      onFound: (_, c) => {
        c.header("Cache-Control", "no-cache");
      },
    }),
  );

  const { server, port } = await new Promise<{ server: ReturnType<typeof serve>; port: number }>(
    (resolve) => {
      const s = serve({ fetch: site.fetch, port: opts.port }, (info) =>
        resolve({ server: s, port: info.port }),
      );
    },
  );

  return {
    port,
    env: api.env,
    /**
     * Stops taking requests and lets those in progress finish, cutting off any still open at
     * the deadline, then closes the database.
     */
    close: async (deadlineMs = SHUTDOWN_DEADLINE_MS) => {
      const closed = new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
      const deadline = setTimeout(() => {
        if ("closeAllConnections" in server) server.closeAllConnections();
      }, deadlineMs);
      try {
        await closed;
      } finally {
        clearTimeout(deadline);
        await api.close();
      }
    },
  };
}
