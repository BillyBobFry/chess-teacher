/**
 * The allowlist (D22): the emails, and whole domains, that may create an account while the
 * instance's sign-ups are invite-only. It gates creating an account only: taking an entry off
 * leaves the accounts it let in as they are.
 */

import {
  ALLOWLIST_MAX_ENTRIES,
  ALLOWLIST_PER_REQUEST,
  allowlistEntriesOf,
  allowlistEntryOf,
  type AllowlistAddResponse,
  type AllowlistEntry,
  type AllowlistKind,
} from "@chess-teacher/contract";
import { count, desc, eq, inArray } from "drizzle-orm";
import type { Db } from "./db/client.ts";
import { signupAllowlist } from "./db/schema.ts";

const entryOf = (row: typeof signupAllowlist.$inferSelect): AllowlistEntry => ({
  id: row.id,
  entry: row.entry,
  kind: row.kind,
  createdAt: row.createdAt.toISOString(),
});

/** Whether an email is on the allowlist, by its address or by its domain (exactly: not a subdomain). */
export async function isAllowlisted(db: Db, email: string): Promise<boolean> {
  const address = email.trim().toLowerCase();
  const domain = `@${address.slice(address.lastIndexOf("@") + 1)}`;
  const [row] = await db
    .select({ id: signupAllowlist.id })
    .from(signupAllowlist)
    .where(inArray(signupAllowlist.entry, [address, domain]))
    .limit(1);
  return !!row;
}

/** The list, newest first. */
export async function listAllowlist(db: Db): Promise<AllowlistEntry[]> {
  const rows = await db
    .select()
    .from(signupAllowlist)
    .orderBy(desc(signupAllowlist.createdAt), signupAllowlist.entry);
  return rows.map(entryOf);
}

/**
 * Adds what the admin typed: each entry an address or a domain is added, unless listed already
 * or the list is full; the rest are skipped, with why. "invalid_request" for no entry or more
 * than `ALLOWLIST_PER_REQUEST`; "allowlist_entry_invalid" when none is an address or a domain.
 * Two requests at once may take the list a little past its size: a bound on the table, not a
 * quota.
 */
export async function addToAllowlist(
  db: Db,
  addedBy: string,
  text: string,
): Promise<AllowlistAddResponse | "invalid_request" | "allowlist_entry_invalid"> {
  const sent = allowlistEntriesOf(text);
  if (sent.length === 0 || sent.length > ALLOWLIST_PER_REQUEST) return "invalid_request";
  const parsed = sent.map((entry) => ({ sent: entry, valid: allowlistEntryOf(entry) }));
  if (parsed.every((p) => p.valid === null)) return "allowlist_entry_invalid";

  const skipped: AllowlistAddResponse["skipped"] = [];
  const wanted = new Map<string, { sent: string; kind: AllowlistKind }>();
  for (const { sent: entry, valid } of parsed) {
    if (!valid) skipped.push({ entry, reason: "invalid" });
    else if (wanted.has(valid.entry)) skipped.push({ entry, reason: "duplicate" });
    else wanted.set(valid.entry, { sent: entry, kind: valid.kind });
  }
  const listed = await db
    .select({ entry: signupAllowlist.entry })
    .from(signupAllowlist)
    .where(inArray(signupAllowlist.entry, [...wanted.keys()]));
  for (const { entry } of listed) {
    const known = wanted.get(entry);
    if (known) skipped.push({ entry: known.sent, reason: "duplicate" });
    wanted.delete(entry);
  }
  const [size] = await db.select({ entries: count() }).from(signupAllowlist);
  const room = Math.max(0, ALLOWLIST_MAX_ENTRIES - (size?.entries ?? 0));
  const fresh = [...wanted];
  for (const [, { sent: entry }] of fresh.slice(room)) skipped.push({ entry, reason: "list_full" });
  const toAdd = fresh.slice(0, room);
  const rows = toAdd.length
    ? await db
        .insert(signupAllowlist)
        .values(toAdd.map(([entry, { kind }]) => ({ entry, kind, addedBy })))
        // Added by another request since the check above.
        .onConflictDoNothing()
        .returning()
    : [];
  const added = new Set(rows.map((r) => r.entry));
  for (const [entry, { sent: typed }] of toAdd)
    if (!added.has(entry)) skipped.push({ entry: typed, reason: "duplicate" });
  return { added: toAdd.flatMap(([entry]) => rows.filter((r) => r.entry === entry).map(entryOf)), skipped };
}

/** Takes an entry off the list; false when there is none by that id. */
export async function removeFromAllowlist(db: Db, id: string): Promise<boolean> {
  const rows = await db
    .delete(signupAllowlist)
    .where(eq(signupAllowlist.id, id))
    .returning({ id: signupAllowlist.id });
  return rows.length > 0;
}
