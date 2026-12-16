/** What the migrations do to rows already kept, which a fresh database in the other tests never has. */

import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { asc, sql } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { connect, MIGRATIONS, type DbHandle } from "../src/db/client.ts";
import { user } from "../src/db/schema.ts";

interface Journal {
  entries: { tag: string }[];
}

const dirs: string[] = [];
const handles: DbHandle[] = [];
afterEach(async () => {
  for (const handle of handles.splice(0)) await handle.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A database migrated up to and including `tag`, and a way to run the rest. */
async function migratedTo(tag: string) {
  const dir = mkdtempSync(join(tmpdir(), "chess-teacher-migrations-"));
  dirs.push(dir);
  cpSync(MIGRATIONS, dir, { recursive: true });
  const journal = JSON.parse(readFileSync(join(MIGRATIONS, "meta", "_journal.json"), "utf8")) as Journal;
  const upTo = journal.entries.findIndex((e) => e.tag === tag) + 1;
  writeFileSync(
    join(dir, "meta", "_journal.json"),
    JSON.stringify({ ...journal, entries: journal.entries.slice(0, upTo) }),
  );
  const handle = await connect({ databaseDriver: undefined });
  handles.push(handle);
  await handle.migrate(dir);
  return { db: handle.db, rest: () => handle.migrate(MIGRATIONS) };
}

describe("turning lessons off one by one", () => {
  it("turns off every lesson of each kind a player had turned off whole", async () => {
    const { db, rest } = await migratedTo("0023_player_disabled_packs");
    await db.execute(sql`insert into "user" (id, name, email, disabled_packs) values
      ('a', 'A', 'a@example.com', array['chess-teacher/material', 'chess-teacher/opening']),
      ('b', 'B', 'b@example.com', array['chess-teacher/pieces', 'chess-teacher/retired']),
      ('c', 'C', 'c@example.com', '{}')`);
    await rest();
    const rows = await db
      .select({ id: user.id, disabledRules: user.disabledRules })
      .from(user)
      .orderBy(asc(user.id));
    expect(rows).toEqual([
      {
        id: "a",
        disabledRules: [
          "chess-teacher/material/hanging_piece",
          "chess-teacher/material/missed_free_piece",
          "chess-teacher/opening/early_queen",
          "chess-teacher/opening/same_piece_twice",
          "chess-teacher/opening/castling_delayed",
        ],
      },
      { id: "b", disabledRules: ["chess-teacher/pieces/bishop_pair_given_up"] },
      { id: "c", disabledRules: [] },
    ]);
  });
});
