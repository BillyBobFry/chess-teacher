/**
 * Database connection. With DATABASE_URL set: Neon's serverless HTTP driver or a standard
 * Postgres connection pool (node-postgres), chosen by `pickDriver`. Otherwise PGlite, a real
 * Postgres compiled to WebAssembly that runs in-process. That means local development and
 * tests need no database setup at all.
 */

import { join } from "node:path";
import { neon } from "@neondatabase/serverless";
import { drizzle as drizzleNeon } from "drizzle-orm/neon-http";
import { migrate as migrateNeon } from "drizzle-orm/neon-http/migrator";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { DATABASE_DRIVERS, type DatabaseDriver } from "../env.ts";
import * as schema from "./schema.ts";

/** Here, not in server.ts, so the migrate CLI loads only database code: the Vercel build migrates before generating i18n. */
export const MIGRATIONS = join(import.meta.dirname, "..", "..", "drizzle");

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

/**
 * Kept small because on serverless every warm instance holds its own pool, and the instances
 * together must stay under the server's connection limit. Idle connections close after 10 s so
 * a quiet instance gives its connections back.
 */
const POOL_MAX = 5;
const POOL_IDLE_TIMEOUT_MS = 10_000;

export interface DbHandle {
  db: Db;
  kind: DatabaseDriver | "pglite";
  migrate(migrationsFolder: string): Promise<void>;
  close(): Promise<void>;
}

/**
 * The driver for `databaseUrl`: `override` (DATABASE_DRIVER) when set; otherwise Neon's HTTP
 * driver for a Neon host, so a Vercel and Neon deploy needs no new setting, and a standard
 * Postgres connection for any other (RDS, Supabase, a Postgres in Docker). A Neon database
 * reached through an alias or a proxy has no *.neon.tech host: DATABASE_DRIVER=neon is the way
 * to keep it on the HTTP driver.
 */
export function pickDriver(databaseUrl: string, override: string | undefined): DatabaseDriver {
  if (override) {
    const driver = DATABASE_DRIVERS.find((d) => d === override);
    if (!driver) throw new Error(`DATABASE_DRIVER must be one of ${DATABASE_DRIVERS.join(", ")}.`);
    return driver;
  }
  return URL.canParse(databaseUrl) && new URL(databaseUrl).hostname.toLowerCase().endsWith(".neon.tech")
    ? "neon"
    : "postgres";
}

/**
 * `databaseDriver`: DATABASE_DRIVER, unchecked when it comes straight from the environment
 * (the migrate CLI); `pickDriver` rejects a bad one.
 * `pgliteDir`: a folder to persist to; omit for an in-memory database (tests).
 * node-postgres and PGlite are imported lazily so a Neon deploy never loads them.
 */
export async function connect(opts: {
  databaseUrl?: string;
  databaseDriver: string | undefined;
  pgliteDir?: string;
}): Promise<DbHandle> {
  if (opts.databaseUrl && pickDriver(opts.databaseUrl, opts.databaseDriver) === "neon") {
    const db = drizzleNeon(neon(opts.databaseUrl), { schema });
    return {
      db: db as unknown as Db,
      kind: "neon",
      migrate: (migrationsFolder) => migrateNeon(db, { migrationsFolder }),
      close: async () => {},
    };
  }
  if (opts.databaseUrl) {
    const { Pool } = await import("pg");
    const { drizzle: drizzlePostgres } = await import("drizzle-orm/node-postgres");
    const { migrate: migratePostgres } = await import("drizzle-orm/node-postgres/migrator");
    // Connects on the first query, not here.
    const pool = new Pool({
      connectionString: opts.databaseUrl,
      max: POOL_MAX,
      idleTimeoutMillis: POOL_IDLE_TIMEOUT_MS,
    });
    // An idle connection the server drops (a restart, a failover) is reported on the pool; with
    // no listener Node would treat it as unhandled and stop the API. The next query reconnects.
    pool.on("error", (error) => console.error(`Postgres connection lost: ${error.message}`));
    const db = drizzlePostgres(pool, { schema });
    return {
      db,
      kind: "postgres",
      migrate: (migrationsFolder) => migratePostgres(db, { migrationsFolder }),
      close: () => pool.end(),
    };
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle: drizzlePglite } = await import("drizzle-orm/pglite");
  const { migrate: migratePglite } = await import("drizzle-orm/pglite/migrator");
  if (opts.pgliteDir) {
    const { mkdirSync } = await import("node:fs");
    mkdirSync(opts.pgliteDir, { recursive: true });
  }
  const client = new PGlite(opts.pgliteDir);
  const db = drizzlePglite(client, { schema });
  return {
    db: db as unknown as Db,
    kind: "pglite",
    migrate: (migrationsFolder) => migratePglite(db, { migrationsFolder }),
    close: () => client.close(),
  };
}

export { schema };
