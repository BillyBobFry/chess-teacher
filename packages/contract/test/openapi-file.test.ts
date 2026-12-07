/**
 * CI fails when the committed OpenAPI document and the contract differ (D9): changing a schema
 * or a route's row without rerunning the generator is caught here.
 */

import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { describe, expect, it } from "vitest";
import { buildOpenApi } from "../src/openapi.ts";
import { OPENAPI_FILE, openApiText } from "../scripts/openapi-file.ts";

const REGENERATE =
  "docs/spec/openapi.json is not what the contract generates. Run `pnpm --filter @chess-teacher/contract openapi` and commit docs/spec/openapi.json.";

describe("docs/spec/openapi.json", () => {
  const text = readFileSync(OPENAPI_FILE, "utf8");

  it("says what the contract's schemas and routes say", () => {
    const parsed: unknown = JSON.parse(text);
    expect(isDeepStrictEqual(parsed, buildOpenApi()), REGENERATE).toBe(true);
  });

  it("is exactly the text the generator writes", async () => {
    expect(text === (await openApiText()), REGENERATE).toBe(true);
  });
});
