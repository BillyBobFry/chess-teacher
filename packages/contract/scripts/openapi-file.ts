/**
 * Where the API's OpenAPI document is committed, and its text exactly as the `openapi` script
 * writes it: the generator and the test that the committed file is current share it.
 */

import { join } from "node:path";
import { format, resolveConfig } from "prettier";
import { buildOpenApi } from "../src/openapi.ts";

export const OPENAPI_FILE = join(import.meta.dirname, "..", "..", "..", "docs", "spec", "openapi.json");

/** `buildOpenApi()` formatted by prettier, as `pnpm format` would, so a rerun changes nothing. */
export async function openApiText(): Promise<string> {
  const options = await resolveConfig(OPENAPI_FILE);
  return format(JSON.stringify(buildOpenApi(), null, 2), { ...options, filepath: OPENAPI_FILE });
}
