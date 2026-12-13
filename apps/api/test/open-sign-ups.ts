/**
 * For tests that sign up several players on a fresh database: a new instance is invite-only,
 * with no limit on coached games (D22), so its second sign-up is refused. This makes it an
 * instance as one from before invite-only: open, with the default allowance, as the migration
 * leaves an instance that has users. The tests of who may sign up start from a new one instead.
 */

import type { Db } from "../src/db/client.ts";
import { instanceSettings } from "../src/db/schema.ts";

export async function openSignUps(db: Db): Promise<void> {
  await db.update(instanceSettings).set({ signupMode: "open", coachedGamesUnlimited: false });
}
