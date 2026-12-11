/**
 * The self-hosted server (D12): one Node process serving the landing page at /, the SPA under
 * /app/ and the API under /api, booted on an ephemeral port with PGlite in memory.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MIGRATIONS } from "../src/db/client.ts";
import { readEnv } from "../src/env.ts";
import { nodeServerOptions, startNodeServer } from "../src/node-server.ts";

interface Reply {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

/** A raw request, so a path like /app/../secret.txt reaches the server as written. */
function get(port: number, path: string): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path, method: "GET" }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => (body += chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on("error", reject);
    req.end();
  });
}

describe("node server", () => {
  let dir: string;
  let server: Awaited<ReturnType<typeof startNodeServer>>;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "ct-node-server-"));
    const site = join(dir, "static");
    mkdirSync(join(site, "app", "assets"), { recursive: true });
    writeFileSync(join(site, "index.html"), "<p>landing</p>");
    writeFileSync(join(site, "landing.css"), "p{}");
    writeFileSync(join(site, "app", "index.html"), "<p>spa</p>");
    writeFileSync(join(site, "app", "assets", "index-abc123.js"), "console.log(1)");
    writeFileSync(join(site, ".env"), "top secret");
    writeFileSync(join(site, "app", ".env"), "top secret");
    writeFileSync(join(dir, "secret.txt"), "top secret");
    writeFileSync(join(dir, "server.mjs"), "top secret");
    server = await startNodeServer({
      env: readEnv({}),
      staticDir: site,
      port: 0,
      migrate: true,
      migrationsFolder: MIGRATIONS,
    });
  });

  afterAll(async () => {
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("serves the landing page at /", async () => {
    const r = await get(server.port, "/");
    expect(r.status).toBe(200);
    expect(r.headers["content-type"]).toMatch(/^text\/html/);
    expect(r.body).toBe("<p>landing</p>");
    expect((await get(server.port, "/landing.css")).headers["content-type"]).toMatch(/^text\/css/);
  });

  it("serves the app at /app/, and redirects /app there", async () => {
    const r = await get(server.port, "/app/");
    expect(r.status).toBe(200);
    expect(r.headers["content-type"]).toMatch(/^text\/html/);
    expect(r.body).toBe("<p>spa</p>");
    const bare = await get(server.port, "/app");
    expect(bare.status).toBe(308);
    expect(bare.headers.location).toBe("/app/");
  });

  it("answers a deep link into the app with the app, so a refresh stays put", async () => {
    const r = await get(server.port, "/app/games/1");
    expect(r.status).toBe(200);
    expect(r.headers["content-type"]).toMatch(/^text\/html/);
    expect(r.body).toBe("<p>spa</p>");
  });

  it("serves the app's hashed assets with their type, cached for good", async () => {
    const r = await get(server.port, "/app/assets/index-abc123.js");
    expect(r.status).toBe(200);
    expect(r.headers["content-type"]).toMatch(/^text\/javascript/);
    expect(r.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
    expect(r.body).toBe("console.log(1)");
    // The app's page changes with every release, so it is checked each time.
    expect((await get(server.port, "/app/")).headers["cache-control"]).toBe("no-cache");
  });

  it("answers /api with the API, not the app", async () => {
    const health = await get(server.port, "/api/health");
    expect(health.status).toBe(200);
    expect(JSON.parse(health.body)).toEqual({ ok: true });
    const me = await get(server.port, "/api/me");
    expect(me.status).toBe(401);
    expect(JSON.parse(me.body)).toEqual({ error: "not_signed_in" });
    expect((await get(server.port, "/api/no-such-route")).body).not.toContain("spa");
  });

  it("never serves a file outside the static folder", async () => {
    for (const path of [
      "/../secret.txt",
      "/app/../../secret.txt",
      "/app/%2e%2e/%2e%2e/secret.txt",
      "/app/..%2f..%2fsecret.txt",
      "/%2e%2e%2fsecret.txt",
      "/app/assets/..\\..\\..\\secret.txt",
    ]) {
      const r = await get(server.port, path);
      expect(r.body, path).not.toContain("top secret");
    }
  });

  it("answers 404 for a file that isn't there outside the app", async () => {
    expect((await get(server.port, "/nothing-here.html")).status).toBe(404);
  });

  it("answers 404 for a missing file in the app, rather than the app's page", async () => {
    for (const path of [
      "/app/assets/index-old999.js",
      "/app/assets/no-such-thing",
      "/app/stockfish/stockfish-0.wasm",
      "/app/favicon.ico",
      "/app/games/1/picture.png",
    ]) {
      const r = await get(server.port, path);
      expect(r.status, path).toBe(404);
      expect(r.body, path).not.toContain("spa");
    }
  });

  it("answers 404 for a hidden file, and for the server itself", async () => {
    for (const path of ["/.env", "/app/.env", "/server.mjs", "/app/server.mjs"]) {
      const r = await get(server.port, path);
      expect(r.status, path).toBe(404);
      expect(r.body, path).not.toContain("top secret");
    }
  });
});

describe("shutting the node server down", () => {
  it("cuts off a request still open at the deadline, then stops", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ct-node-server-"));
    const server = await startNodeServer({
      env: readEnv({}),
      staticDir: dir,
      port: 0,
      migrate: false,
      migrationsFolder: MIGRATIONS,
    });
    try {
      // A client that sends half a request and waits.
      const socket = connect(server.port, "127.0.0.1");
      await new Promise<void>((resolve) => socket.once("connect", resolve));
      socket.write("GET /api/health HTTP/1.1\r\nHost: localhost\r\n");
      const cutOff = new Promise<number>((resolve) => socket.once("close", () => resolve(Date.now())));
      const started = Date.now();
      await server.close(300);
      // Timed to the cut-off, not to close() resolving: closing the in-memory database after it
      // takes seconds on its own, longer on a busy machine. The bound still tells this 300 ms
      // deadline apart from the 8 s default and from Node's own 60 s headers timeout.
      expect((await cutOff) - started).toBeLessThan(5_000);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("nodeServerOptions", () => {
  const SECRET = "a-long-production-secret-for-tests-0123456789";

  it("runs as production unless told otherwise, so it refuses to start without a secret", () => {
    const result = nodeServerOptions({}, "/srv");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problems.join("\n")).toContain("BETTER_AUTH_SECRET");
  });

  it("with a secret, is not local, on port 8787 with the site beside the server", () => {
    const result = nodeServerOptions({ BETTER_AUTH_SECRET: SECRET }, "/srv");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.options.env.local).toBe(false);
    expect(result.options.env.authSecret).toBe(SECRET);
    expect(result.options.port).toBe(8787);
    expect(result.options.staticDir).toBe(join("/srv", "static"));
    expect(result.options.migrationsFolder).toBe(join("/srv", "drizzle"));
    expect(result.options.migrate).toBe(true);
  });

  it("runs locally only when NODE_ENV says so", () => {
    const result = nodeServerOptions({ NODE_ENV: "development" }, "/srv");
    expect(result.ok && result.options.env.local).toBe(true);
  });

  it("takes the port, the site and MIGRATE=0 from the environment", () => {
    const result = nodeServerOptions(
      { BETTER_AUTH_SECRET: SECRET, PORT: "3000", STATIC_DIR: "/site", MIGRATE: "0" },
      "/srv",
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.options.port).toBe(3000);
    expect(result.options.staticDir).toBe("/site");
    expect(result.options.migrate).toBe(false);
  });

  it("migrates for any MIGRATE but 0", () => {
    for (const MIGRATE of ["", "1", "false", "no"]) {
      const result = nodeServerOptions({ BETTER_AUTH_SECRET: SECRET, MIGRATE }, "/srv");
      expect(result.ok && result.options.migrate, MIGRATE).toBe(true);
    }
  });

  it("reports a port that is not a whole number from 0 to 65535, naming the variable", () => {
    for (const PORT of ["http", "-1", "65536", "80.5", " 80"]) {
      const result = nodeServerOptions({ BETTER_AUTH_SECRET: SECRET, PORT }, "/srv");
      expect(result.ok, PORT).toBe(false);
      if (!result.ok) expect(result.problems.join("\n"), PORT).toMatch(/^PORT: /m);
    }
  });

  it("reports every bad variable at once", () => {
    const result = nodeServerOptions(
      { PORT: "x", FREE_COACHED_GAMES_PER_MONTH: "lots", BETTER_AUTH_SECRET: SECRET },
      "/srv",
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.problems.join("\n")).toMatch(/^PORT: /m);
      expect(result.problems.join("\n")).toMatch(/^FREE_COACHED_GAMES_PER_MONTH: /m);
    }
  });
});
