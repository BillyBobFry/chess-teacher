/**
 * The OpenAPI document the contract generates. That its table of routes matches the API's real
 * routes is checked where the app is (apps/api/test/openapi-routes.test.ts).
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { API_ROUTES, API_VERSION, buildOpenApi } from "../src/openapi.ts";

/** Every `$ref` in a value, wherever it is nested. */
function refsIn(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(refsIn);
  if (value === null || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, v]) =>
    key === "$ref" && typeof v === "string" ? [v] : refsIn(v),
  );
}

/** What a local `$ref` (`#/a/b`) points at in the document, or undefined. */
function resolve(doc: unknown, pointer: string): unknown {
  let at: unknown = doc;
  for (const part of pointer.replace(/^#\//, "").split("/")) {
    if (at === null || typeof at !== "object" || !(part in at)) return undefined;
    at = Object.entries(at).find(([key]) => key === part)?.[1];
  }
  return at;
}

describe("the OpenAPI document", () => {
  it("is the same every time it is built", () => {
    expect(JSON.stringify(buildOpenApi())).toBe(JSON.stringify(buildOpenApi()));
  });

  it("is versioned as the contract package", () => {
    const pkg: unknown = JSON.parse(readFileSync(join(import.meta.dirname, "..", "package.json"), "utf8"));
    expect(pkg).toMatchObject({ version: API_VERSION });
  });

  it("says in words the checks JSON Schema can't hold", () => {
    const { schemas } = buildOpenApi().components;
    expect(schemas.SessionState?.description).toMatch(/source` is "rule"/);
    expect(schemas.SessionStateInput?.description).toMatch(/source` is "rule"/);
    expect(schemas.CreateGameBody?.description).toMatch(/year 1000/);
    expect(schemas.FetchGamesBody?.description).toMatch(/trimmed/);
    expect(schemas.PlayerNameBody?.description).toMatch(/"\?"/);
    expect(schemas.ExplanationParts?.description).toMatch(/never blank/);
  });

  it("lets a lesson carry the fields of the core's lesson it doesn't describe", () => {
    const { schemas } = buildOpenApi().components;
    const lesson = { $ref: "#/components/schemas/Lesson" };
    expect(schemas.PrincipleLesson?.properties?.lesson).toEqual(lesson);
    expect(schemas.PracticeItem?.properties?.lesson).toEqual(lesson);
    expect(schemas.Lesson?.additionalProperties).toEqual({});
  });

  it("is a well-formed OpenAPI 3.1 document", () => {
    const doc = buildOpenApi();
    expect(doc.openapi).toBe("3.1.0");
    expect(doc.info.title).not.toBe("");

    const refs = refsIn(doc);
    expect(refs.length).toBeGreaterThan(0);
    for (const ref of refs) {
      expect(ref, ref).toMatch(/^#\//);
      expect(resolve(doc, ref), ref).toBeDefined();
    }

    // A component's `$id` or `$schema` would change how its `$ref`s resolve.
    for (const [name, schema] of Object.entries(doc.components.schemas)) {
      expect(schema, name).not.toHaveProperty("$id");
      expect(schema, name).not.toHaveProperty("$schema");
    }

    const ids = new Set<string>();
    for (const [path, item] of Object.entries(doc.paths)) {
      const inPath = [...path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
      for (const [method, op] of Object.entries(item)) {
        const at = `${method} ${path}`;
        expect(ids.has(op.operationId), at).toBe(false);
        ids.add(op.operationId);

        const params = op.parameters ?? [];
        expect(new Set(params.map((p) => `${p.in} ${p.name}`)).size, at).toBe(params.length);
        const declared = params.filter((p) => p.in === "path");
        expect(declared.map((p) => p.name).sort(), at).toEqual(inPath);
        expect(
          declared.every((p) => p.required),
          at,
        ).toBe(true);

        const statuses = Object.keys(op.responses);
        expect(
          statuses.filter((s) => /^2\d\d$/.test(s)),
          at,
        ).toHaveLength(1);
        expect(
          statuses.every((s) => s === "default" || /^[1-5]\d\d$/.test(s)),
          at,
        ).toBe(true);
        for (const response of Object.values(op.responses))
          if (!("$ref" in response)) expect(response.description, at).not.toBe("");

        for (const requirement of op.security ?? [])
          for (const scheme of Object.keys(requirement))
            expect(doc.components.securitySchemes, at).toHaveProperty(scheme);
      }
    }
    expect(ids.size).toBe(API_ROUTES.length);
  });
});
