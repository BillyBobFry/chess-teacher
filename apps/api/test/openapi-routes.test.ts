/**
 * The contract's OpenAPI document describes the API from a hand-written table of routes
 * (packages/contract/src/openapi.ts). These keep the table and the app from drifting apart.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { API_ROUTES } from "@chess-teacher/contract/openapi";
import { readEnv } from "../src/env.ts";
import { createServer } from "../src/server.ts";

// Migrated: `/config` reads the instance's settings and whether it has accounts.
const server = await createServer({ env: readEnv({}), llm: null, migrate: true });
afterAll(() => server.close());

/** `GET /games/{id}`, as the table writes a route, from Hono's `/api/games/:id`. */
const routeOf = (method: string, path: string) =>
  `${method.toUpperCase()} ${path.replace(/^\/api/, "").replace(/:(\w+)/g, "{$1}")}`;

/** The app's routes but Better Auth's, without the middleware `app.use` adds to every method. */
const appRoutes = server.app.routes.filter((r) => r.method !== "ALL" && !r.path.startsWith("/api/auth/"));

const sorted = (routes: Iterable<string>) => [...new Set(routes)].sort();

describe("the OpenAPI document's table of routes", () => {
  it("has a row for every route of the app, and no other", () => {
    expect(sorted(API_ROUTES.map((r) => routeOf(r.method, r.path)))).toEqual(
      sorted(appRoutes.map((r) => routeOf(r.method, r.path))),
    );
  });

  it("says 413 for exactly the routes with a body limit", () => {
    const limited = appRoutes.filter((r) => r.handler.name === "bodyLimit");
    expect(limited.length).toBeGreaterThan(0);
    expect(sorted(API_ROUTES.filter((r) => r.errors[413]).map((r) => routeOf(r.method, r.path)))).toEqual(
      sorted(limited.map((r) => routeOf(r.method, r.path))),
    );
  });

  it("says sign-in for exactly the routes that refuse a request without a session", async () => {
    const answers = await Promise.all(
      API_ROUTES.map(async (r) => {
        const path = r.path
          .replace("{source}/{id}", "principle/x")
          .replace("{id}", "00000000-0000-4000-8000-000000000000")
          .replace("{lessonId}", "1");
        const res = await server.app.request(`http://localhost/api${path}`, {
          method: r.method.toUpperCase(),
          ...(r.body ? { headers: { "content-type": "application/json" }, body: "{}" } : {}),
        });
        const body: unknown = await res.json();
        return { route: r, status: res.status, body };
      }),
    );
    for (const { route, status, body } of answers) {
      const name = routeOf(route.method, route.path);
      if (route.signedIn)
        expect({ name, status, body }).toEqual({ name, status: 401, body: { error: "not_signed_in" } });
      else expect({ name, status }).toEqual({ name, status: route.success.status });
    }
  });

  // The app keeps no name for a route's validator (Hono's `app.routes` holds anonymous
  // middleware), so which schema validates what is read from the source of the files that add routes.
  it("names the schema each route validates its body and query with", () => {
    const source = [
      "app.ts",
      "explanations.ts",
      "game-explanation-routes.ts",
      "debug-routes.ts",
      "admin-routes.ts",
    ]
      .map((file) => readFileSync(join(import.meta.dirname, "..", "src", file), "utf8"))
      .join("\n");
    const declared = [...source.matchAll(/app\.(get|post|put|delete)\("([^"]+)"([^\n]*)/g)];
    expect(declared).toHaveLength(API_ROUTES.length);
    const validated = (target: string, rest: string | undefined) =>
      rest?.match(new RegExp(`zValidator\\("${target}", (\\w+)\\)`))?.[1];
    const fromApp = declared.map(([, method = "", path = "", rest]) => ({
      route: routeOf(method, `/api${path}`),
      body: validated("json", rest),
      query: validated("query", rest),
    }));
    const fromTable = API_ROUTES.map((r) => ({
      route: routeOf(r.method, r.path),
      body: r.body,
      query: r.queryFrom,
    }));
    const byRoute = (a: { route: string }, b: { route: string }) => a.route.localeCompare(b.route);
    expect(fromTable.sort(byRoute)).toEqual(fromApp.sort(byRoute));
  });
});
