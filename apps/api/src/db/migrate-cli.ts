/** Apply migrations: `pnpm --filter @chess-teacher/api db:migrate` (uses DATABASE_URL and DATABASE_DRIVER if set). */

import "dotenv/config";
import { readDatabaseEnv } from "../env.ts";
import { connect, MIGRATIONS } from "./client.ts";

const handle = await connect(readDatabaseEnv(process.env));
await handle.migrate(MIGRATIONS);
await handle.close();
console.log(`Migrations applied (${handle.kind}).`);
