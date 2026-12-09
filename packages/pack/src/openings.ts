/**
 * Loads the opening registry (docs/spec/openings.md): a page for each opening, found for a
 * game by the opening table's name for what it played.
 */

import { Chess } from "chess.js";
import { parse as parseYaml } from "yaml";
import { z } from "zod";
import { PackError } from "./errors.ts";
import { OPENING_LIMITS } from "./limits.ts";
import { Day, OpeningSchema, type OpeningSource } from "./opening-schema.ts";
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

/**
 * Parses the `index`th entry. Until it has parsed, an entry is named by its place among the
 * sources, and by its id too if that much of it is good.
 */
function parse(yaml: string, index: number): OpeningSource {
  const place = `entry ${index + 1}`;
  const bytes = new TextEncoder().encode(yaml).length;
  if (bytes > OPENING_LIMITS.bytes)
    refuse(`${place}: ${bytes} bytes; an entry may have ${OPENING_LIMITS.bytes}`);
  let raw: unknown;
  try {
    raw = parseYaml(yaml);
  } catch (err) {
    return refuse(`${place}: not YAML: ${err instanceof Error ? err.message : String(err)}`);
  }
  const parsed = OpeningSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  const id = OpeningSchema.shape.id.safeParse(
    typeof raw === "object" && raw !== null && "id" in raw ? raw.id : undefined,
  );
  const named = id.success ? `${place} (${id.data})` : place;
  return refuse(`${named}: ${z.prettifyError(parsed.error)}`);
}

/** Refuses an entry that lists the same thing twice in one of its lists. */
function once(entry: OpeningSource, what: string, values: readonly string[]): void {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) refuse(`${entry.id}: ${what} ${value} twice`);
    seen.add(value);
  }
}

const sameLocales = (a: object, b: object): boolean => {
  const keys = Object.keys(b);
  return Object.keys(a).length === keys.length && keys.every((k) => k in a);
};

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
  const entries = sources.map((yaml, index): OpeningPage => {
    const entry = parse(yaml, index);
    checkText(entry);
    const lists = {
      match: entry.match.map((prefix) => `"${prefix}"`),
      related: entry.related,
      source: entry.sources.map((s) => s.url),
      principle: entry.principles.map((p) => p.principle),
    };
    for (const [what, values] of Object.entries(lists)) once(entry, what, values);
    for (const { principle, why } of entry.principles) {
      if (!principles.includes(principle)) refuse(`${entry.id}: no principle ${principle}`);
      // A host falls back to en-GB for the whole page, so a why must be in the text's locales.
      if (!sameLocales(why, entry.text))
        refuse(
          `${entry.id}: principle ${principle}'s why must be in the text's locales, no more and no fewer`,
        );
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

/**
 * Refuses an entry citing a source read after `today`, a day as YYYY-MM-DD. It isn't part of
 * loading, which a player's device does and whose clock may be wrong: a host's tests run it on
 * the entries it ships, with the real date.
 */
export function checkOpeningDates(registry: OpeningRegistry, today: string): void {
  if (!Day.safeParse(today).success) throw new RangeError(`today, "${today}", is not a day as YYYY-MM-DD`);
  for (const entry of registry.entries) {
    for (const { url, accessed } of entry.sources) {
      // Two days as YYYY-MM-DD compare as strings in the order of the calendar.
      if (accessed > today) refuse(`${entry.id}: source ${url} accessed on ${accessed}, after today`);
    }
  }
}

/** The entry format as JSON Schema, for editors and tools that don't run this package. */
export const openingJsonSchema = (): unknown => z.toJSONSchema(OpeningSchema, { io: "input" });
