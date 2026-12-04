#!/usr/bin/env node
/**
 * Fails when an environment variable the API reads has a bad value, naming it. Run by
 * build-vercel.mjs before anything else: on Vercel the API reads its environment only on a
 * function's cold start, after the deploy has gone green, so a bad value must fail the build.
 */

import { tsImport } from "tsx/esm/api";

const { validateEnv } = await tsImport("../apps/api/src/env.ts", import.meta.url);
const problems = validateEnv(process.env);
if (problems.length > 0) {
  console.error(`Bad environment variables:\n${problems.map((p) => `  ${p}`).join("\n")}`);
  process.exit(1);
}
