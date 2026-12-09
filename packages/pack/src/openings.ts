/**
 * Loads the opening registry (docs/spec/openings.md): a page for each opening, found for a
 * game by the opening table's name for what it played.
 */

import { Chess } from "chess.js";
import { parse as parseYaml } from "yaml";
import { z } from "zod";
import { PackError } from "./errors.ts";
import { OPENING_LIMITS } from "./limits.ts";
import { Day, OpeningSchema, type OpeningSource, type OpeningText } from "./opening-schema.ts";
import { MarkupError, parseMarkup, plainText, type OpeningSegment } from "./opening-text.ts";
import { FORBIDDEN_IN_TEXT } from "./rule.ts";

/** The sections of a page's text. */
type SectionKey = Exclude<keyof OpeningText, "title" | "idea">;

/** A line of moves from the standard start, as written and as the core keeps a game's. */
export interface OpeningLine {
  san: string[];
  uci: string[];
}

/** A section in segments: a paragraph, or a list whose items are each in segments. */
export type OpeningSection =
  { kind: "paragraph"; segments: OpeningSegment[] } | { kind: "list"; items: OpeningSegment[][] };

/** A locale's idea and sections in segments, plain text and the spans bound to a line. */
export type OpeningSegments = { idea: OpeningSegment[] } & Record<SectionKey, OpeningSection>;

export interface OpeningPage extends Omit<OpeningSource, "lines"> {
  /** Its moves in UCI, as the core keeps a game's. */
  uci: string[];
  /**
   * By locale, its text as plain text: what a reader sees, without the markup that binds words
   * to a line, for wherever it is shown without the board.
   */
  text: Record<string, OpeningText>;
  /** By locale, its idea and sections with the words bound to a line marked out. */
  segments: Record<string, OpeningSegments>;
  /** The lines its text is bound to, by name: its own moves as `main`, and its `lines`. */
  lines: Record<string, OpeningLine>;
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

/**
 * A line's moves in UCI, refusing one that isn't legal SAN where it is played. `name` is the
 * line's, or null for the entry's own moves.
 */
function replay(entry: OpeningSource, name: string | null, moves: readonly string[]): OpeningLine {
  const chess = new Chess();
  const uci = moves.map((san, i) => {
    try {
      const move = chess.move(san, { strict: true });
      return move.lan;
    } catch {
      const line = name === null ? "" : `line ${name}, `;
      return refuse(`${entry.id}: ${line}move ${i + 1}, ${san}, is not a legal move in SAN there`);
    }
  });
  return { san: [...moves], uci };
}

/** A string's segments, each span bound to a line the entry has and a ply on it. */
function segmentsOf(place: string, source: string, lines: Record<string, OpeningLine>): OpeningSegment[] {
  let parsed;
  try {
    parsed = parseMarkup(source);
  } catch (err) {
    if (err instanceof MarkupError) return refuse(`${place}: ${err.message}`);
    throw err;
  }
  return parsed.map((segment) => {
    if (!("span" in segment)) return segment;
    const named = `${place}: span "${segment.span}"`;
    const plies = (Object.hasOwn(lines, segment.line) ? lines[segment.line] : undefined)?.san.length;
    if (plies === undefined) return refuse(`${named}: no line ${segment.line}`);
    const ply = segment.ply ?? plies;
    if (ply < 1 || ply > plies)
      refuse(`${named}: ${segment.line} has ${plies} moves, so its ply is 1 to ${plies}, not ${ply}`);
    return { ...segment, ply };
  });
}

/**
 * Its text by locale in segments, and as the plain text a reader sees, refusing markup that
 * doesn't read or names a line the entry hasn't, text over its limits, and an em dash or emoji.
 */
function readText(
  entry: OpeningSource,
  lines: Record<string, OpeningLine>,
): Pick<OpeningPage, "text" | "segments"> {
  const text: OpeningPage["text"] = {};
  const segments: OpeningPage["segments"] = {};
  for (const [locale, written] of Object.entries(entry.text)) {
    const where = (key: string) => `${entry.id}: ${locale} ${key}`;
    const idea = segmentsOf(where("idea"), written.idea, lines);
    const plain: OpeningText = { ...written, idea: plainText(idea) };
    if (plain.idea.length > OPENING_LIMITS.line)
      refuse(`${where("idea")}: ${plain.idea.length} characters; an idea may have ${OPENING_LIMITS.line}`);
    const section = (key: SectionKey): OpeningSection => {
      const source = written[key];
      const read: OpeningSection =
        typeof source === "string"
          ? { kind: "paragraph", segments: segmentsOf(where(key), source, lines) }
          : {
              kind: "list",
              items: source.map((item, i) => segmentsOf(`${where(key)} item ${i + 1}`, item, lines)),
            };
      plain[key] = read.kind === "paragraph" ? plainText(read.segments) : read.items.map(plainText);
      // Spread counts code points, so a letter outside the BMP is one character, as a reader sees it.
      const length = [...[plain[key]].flat().join("")].length;
      if (length > OPENING_LIMITS.section)
        refuse(`${where(key)}: ${length} characters; a section may have ${OPENING_LIMITS.section}`);
      return read;
    };
    segments[locale] = {
      idea,
      what: section("what"),
      when: section("when"),
      strong: section("strong"),
      weak: section("weak"),
      sets_up: section("sets_up"),
      mistakes: section("mistakes"),
      against: section("against"),
    };
    text[locale] = plain;
  }
  const strings = [
    ...Object.values(text).flatMap((t) => Object.values(t).flat()),
    ...entry.principles.flatMap((p) => Object.values(p.why)),
  ];
  if (strings.some((s) => FORBIDDEN_IN_TEXT.test(s)))
    refuse(`${entry.id}: no em dashes or emoji in its text`);
  return { text, segments };
}

export function loadOpeningRegistry(
  sources: readonly string[],
  { principles }: OpeningRegistryOptions,
): OpeningRegistry {
  const entries = sources.map((yaml, index): OpeningPage => {
    const entry = parse(yaml, index);
    const main = replay(entry, null, entry.moves);
    const lines: Record<string, OpeningLine> = { main };
    for (const [name, moves] of Object.entries(entry.lines)) lines[name] = replay(entry, name, moves);
    const { text, segments } = readText(entry, lines);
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
    return { ...entry, uci: main.uci, text, segments, lines };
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
