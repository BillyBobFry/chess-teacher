/**
 * Writes the API's OpenAPI document, `docs/spec/openapi.json`, from the contract
 * (`pnpm --filter @chess-teacher/contract openapi`).
 */

import { writeFileSync } from "node:fs";
import { OPENAPI_FILE, openApiText } from "./openapi-file.ts";

writeFileSync(OPENAPI_FILE, await openApiText());
console.log(`Wrote ${OPENAPI_FILE}`);
