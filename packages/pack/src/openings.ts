/**
 * Loads the opening registry (docs/spec/openings.md): a page for each opening, found for a
 * game by the opening table's name for what it played.
 */

import { Chess } from "chess.js";
import { parse as parseYaml } from "yaml";
import { z } from "zod";
import { PackError } from "./errors.ts";
import { OPENING_LIMITS } from "./limits.ts";
import { OpeningSchema, type OpeningSource } from "./opening-schema.ts";
import { FORBIDDEN_IN_TEXT } from "./rule.ts";

export interface OpeningPage extends OpeningSource {
  /** Its moves in UCI, as the core keeps a game's. */
  uci: string[];
}

export interface OpeningRegistry {
  /** In the order they were given. */
  entries: readonly OpeningPage[];
  byId(id: string): OpeningPage | undefined;
  /** The page for a name of the opening table's: the one whose prefix of the name is longest. */
  findOpeningPage(tableName: string): OpeningPage | undefined;
}

export interface OpeningRegistryOptions {
  /** The host's principles: an entry may name only these. */
  principles: readonly string[];
}

const refuse = (message: string): never => {
  throw new PackError("invalid_opening", message);
};

/**
 * Whether `prefix` is the start of the table's `name`: all of it, or up to where the name goes
 * on with a new word, so "Queen's Gambit" is the start of "Queen's Gambit Declined" but
 * "Sicilian Defense" isn't the start of "Sicilian Defenses".
 */
function startsName(name: string, prefix: string): boolean {
  if (!name.startsWith(prefix)) return false;
  const next = name.charAt(prefix.length);
  return next === "" || next === " " || next === ":" || next === ",";
}

function parse(yaml: string): OpeningSource {
  const bytes = new TextEncoder().encode(yaml).length;
  if (bytes > OPENING_LIMITS.bytes) refuse(`${bytes} bytes; an entry may have ${OPENING_LIMITS.bytes}`);
  let raw: unknown;
  try {
    raw = parseYaml(yaml);
  } catch (err) {
    return refuse(`not YAML: ${err instanceof Error ? err.message : String(err)}`);
  }
  const parsed = OpeningSchema.safeParse(raw);
  if (!parsed.success) return refuse(parsed.error.message);
  return parsed.data;
}

/** Its moves in UCI, refusing one that isn't legal SAN where it is played. */
function replay(entry: OpeningSource): string[] {
  const chess = new Chess();
  return entry.moves.map((san, i) => {
    try {
      const move = chess.move(san, { strict: true });
      return move.lan;
    } catch {
      return refuse(`${entry.id}: move ${i + 1}, ${san}, is not a legal move in SAN there`);
    }
  });
}

function checkText(entry: OpeningSource): void {
  const strings = [
    ...Object.values(entry.text).flatMap((t) => Object.values(t).flat()),
    ...entry.principles.flatMap((p) => Object.values(p.why)),
  ];
  if (strings.some((s) => FORBIDDEN_IN_TEXT.test(s)))
    refuse(`${entry.id}: no em dashes or emoji in its text`);
}

export function loadOpeningRegistry(
  sources: readonly string[],
  { principles }: OpeningRegistryOptions,
): OpeningRegistry {
  const entries = sources.map((yaml): OpeningPage => {
    const entry = parse(yaml);
    checkText(entry);
    const named = new Set<string>();
    for (const { principle } of entry.principles) {
      if (!principles.includes(principle)) refuse(`${entry.id}: no principle ${principle}`);
      if (named.has(principle)) refuse(`${entry.id}: principle ${principle} twice`);
      named.add(principle);
    }
    return { ...entry, uci: replay(entry) };
  });

  const byId = new Map<string, OpeningPage>();
  const byPrefix = new Map<string, OpeningPage>();
  for (const entry of entries) {
    if (byId.has(entry.id)) refuse(`two entries are ${entry.id}`);
    byId.set(entry.id, entry);
    for (const prefix of entry.match) {
      const other = byPrefix.get(prefix);
      if (other) refuse(`${other.id} and ${entry.id} both match "${prefix}"`);
      byPrefix.set(prefix, entry);
    }
  }
  for (const entry of entries) {
    for (const related of entry.related) {
      if (!byId.has(related) || related === entry.id) refuse(`${entry.id}: no other entry ${related}`);
    }
  }

  return {
    entries,
    byId: (id) => byId.get(id),
    findOpeningPage(tableName) {
      let best: string | undefined;
      for (const prefix of byPrefix.keys()) {
        if (startsName(tableName, prefix) && (best === undefined || prefix.length > best.length))
          best = prefix;
      }
      return best === undefined ? undefined : byPrefix.get(best);
    },
  };
}

/**
 * Refuses an entry whose name, or a prefix it matches, starts none of `tableNames`. The table
 * is large and loaded on its own, so this isn't part of loading: a host's tests run it on the
 * entries it ships, as they run a pack's examples.
 */
export function checkOpeningNames(registry: OpeningRegistry, tableNames: Iterable<string>): void {
  const names = [...tableNames];
  for (const entry of registry.entries) {
    for (const prefix of [entry.name, ...entry.match]) {
      if (!names.some((name) => startsName(name, prefix)))
        refuse(`${entry.id}: "${prefix}" starts no name in the opening table`);
    }
  }
}

/** The entry format as JSON Schema, for editors and tools that don't run this package. */
export const openingJsonSchema = (): unknown => z.toJSONSchema(OpeningSchema, { io: "input" });
