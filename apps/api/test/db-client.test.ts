/** Which database driver the server picks, and what a Postgres connection does before it is used. */

import { describe, expect, it } from "vitest";
import { connect, pickDriver } from "../src/db/client.ts";

const NEON = "postgresql://user:pw@ep-cool-name-123456.eu-central-1.aws.neon.tech/chess?sslmode=require";
const NEON_POOLER = "postgresql://user:pw@ep-cool-name-123456-pooler.eu-central-1.aws.neon.tech/chess";
const RDS = "postgres://user:pw@chess.abc123.eu-west-1.rds.amazonaws.com:5432/chess";
const LOCAL = "postgres://postgres:pw@localhost:5432/chess";

describe("pickDriver", () => {
  it("uses Neon's HTTP driver for a Neon host, so the Vercel and Neon deploy works as before", () => {
    expect(pickDriver(NEON, undefined)).toBe("neon");
    expect(pickDriver(NEON_POOLER, undefined)).toBe("neon");
    expect(pickDriver(NEON.replace("neon.tech", "NEON.TECH"), undefined)).toBe("neon");
  });

  it("uses standard Postgres for any other host", () => {
    for (const url of [
      RDS,
      LOCAL,
      "postgres://user@neon.tech.example.com/chess",
      "postgres://user@notneon.tech/chess",
    ])
      expect(pickDriver(url, undefined)).toBe("postgres");
  });

  it("follows DATABASE_DRIVER over the host when it is set", () => {
    expect(pickDriver(NEON, "postgres")).toBe("postgres");
    expect(pickDriver(LOCAL, "neon")).toBe("neon");
  });

  it("treats an empty DATABASE_DRIVER as unset", () => {
    expect(pickDriver(NEON, "")).toBe("neon");
    expect(pickDriver(LOCAL, "")).toBe("postgres");
  });

  it("refuses a DATABASE_DRIVER other than neon or postgres, naming the variable", () => {
    for (const value of ["mysql", "Neon", "pglite"])
      expect(() => pickDriver(LOCAL, value)).toThrow("DATABASE_DRIVER");
  });
});

describe("connect", () => {
  it("with the postgres driver, fails the query, not the connect, when the server is unreachable", async () => {
    const handle = await connect({
      databaseUrl: "postgres://user:pw@127.0.0.1:1/chess",
      databaseDriver: "postgres",
    });
    expect(handle.kind).toBe("postgres");
    await expect(handle.db.execute("select 1")).rejects.toThrow();
    await handle.close();
  });
});
