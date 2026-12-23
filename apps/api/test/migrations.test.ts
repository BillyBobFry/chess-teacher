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
      .select({ id: user.id, disabledLessons: user.disabledLessons })
      .from(user)
      .orderBy(asc(user.id));
    expect(rows).toEqual([
      {
        id: "a",
        disabledLessons: [
          "chess-teacher/material/hanging_piece",
          "chess-teacher/material/missed_free_piece",
          "chess-teacher/opening/early_queen",
          "chess-teacher/opening/same_piece_twice",
          "chess-teacher/opening/castling_delayed",
          // 0025: the hanging piece rule's switch turns diagnosis's lesson of that title off too.
          "hanging_piece",
        ],
      },
      { id: "b", disabledLessons: ["chess-teacher/pieces/bishop_pair_given_up"] },
      { id: "c", disabledLessons: [] },
    ]);
  });
});

describe("turning diagnosed lessons off too", () => {
  it("keeps the rules each player had turned off, in their order, as lessons turned off, with the diagnosed lesson their switch now turns off too", async () => {
    const { db, rest } = await migratedTo("0024_player_disabled_rules");
    await db.execute(sql`insert into "user" (id, name, email, disabled_rules) values
      ('a', 'A', 'a@example.com', array['chess-teacher/opening/early_queen', 'chess-teacher/material/hanging_piece']),
      ('b', 'B', 'b@example.com', array['chess-teacher/opening/retired']),
      ('c', 'C', 'c@example.com', '{}'),
      ('e', 'E', 'e@example.com', array['chess-teacher/material/hanging_piece', 'hanging_piece', 'fork'])`);
    await db.execute(sql`insert into "user" (id, name, email) values ('d', 'D', 'd@example.com')`);
    await rest();
    const rows = await db
      .select({ id: user.id, disabledLessons: user.disabledLessons })
      .from(user)
      .orderBy(asc(user.id));
    expect(rows).toEqual([
      // The rule's switch is diagnosis's too now (one title, one switch): turned off, it was
      // meant to turn that lesson off, so the diagnosed lesson is turned off too, after them.
      {
        id: "a",
        disabledLessons: [
          "chess-teacher/opening/early_queen",
          "chess-teacher/material/hanging_piece",
          "hanging_piece",
        ],
      },
      // Kept as it was: reading the settings leaves out a lesson the app no longer has.
      { id: "b", disabledLessons: ["chess-teacher/opening/retired"] },
      { id: "c", disabledLessons: [] },
      { id: "d", disabledLessons: [] },
      // Already off: not turned off twice.
      {
        id: "e",
        disabledLessons: ["chess-teacher/material/hanging_piece", "hanging_piece", "fork"],
      },
    ]);
  });
});

describe("a new rule under the Count attackers and defenders switch", () => {
  it("is off for a player who had that switch off, and on for everyone else", async () => {
    const { db, rest } = await migratedTo("0025_player_disabled_lessons");
    await db.execute(sql`insert into "user" (id, name, email, disabled_lessons) values
      ('a', 'A', 'a@example.com', array['fork', 'count_attackers', 'pin']),
      ('b', 'B', 'b@example.com', array['count_attackers', 'chess-teacher/material/lost_in_exchanges']),
      ('c', 'C', 'c@example.com', array['chess-teacher/material/hanging_piece', 'hanging_piece']),
      ('d', 'D', 'd@example.com', '{}')`);
    await rest();
    const rows = await db
      .select({ id: user.id, disabledLessons: user.disabledLessons })
      .from(user)
      .orderBy(asc(user.id));
    expect(rows).toEqual([
      {
        id: "a",
        disabledLessons: ["fork", "count_attackers", "pin", "chess-teacher/material/lost_in_exchanges"],
      },
      // Already off: not turned off twice.
      { id: "b", disabledLessons: ["count_attackers", "chess-teacher/material/lost_in_exchanges"] },
      // Keep your pieces defended off leaves the new rule on (docs/decisions.md, open).
      { id: "c", disabledLessons: ["chess-teacher/material/hanging_piece", "hanging_piece"] },
      { id: "d", disabledLessons: [] },
    ]);
  });
});
