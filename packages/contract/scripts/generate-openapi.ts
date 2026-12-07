/**
 * Writes the API's OpenAPI document, `docs/spec/openapi.json`, from the contract
 * (`pnpm --filter @chess-teacher/contract openapi`). Formatted by prettier, as `pnpm format`
 * would, so running it twice changes nothing.
 */

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { format, resolveConfig } from "prettier";
import { buildOpenApi } from "../src/openapi.ts";

const file = join(import.meta.dirname, "..", "..", "..", "docs", "spec", "openapi.json");
const options = await resolveConfig(file);
writeFileSync(file, await format(JSON.stringify(buildOpenApi(), null, 2), { ...options, filepath: file }));
console.log(`Wrote ${file}`);
