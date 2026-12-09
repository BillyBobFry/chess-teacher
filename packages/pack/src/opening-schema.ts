/**
 * The shape of an entry of the opening registry (docs/spec/openings.md): one opening's page,
 * by locale, with its line, its sources and how far its text has been checked. What the schema
 * can't see (legal moves, ids that exist, the host's principles) the loader checks.
 */

import { z } from "zod";
import { OPENING_LIMITS } from "./limits.ts";
import { Locale } from "./schema.ts";

/** Text that isn't only spaces. */
const text = () => z.string().regex(/\S/, "not only spaces");

const id = z
  .string()
  .max(OPENING_LIMITS.id)
  .regex(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/, "a kebab-case id, such as queens-gambit");

/** A name of the opening table's, or the start of one: no spaces round it, as it is matched exactly. */
const tableName = z
  .string()
  .max(OPENING_LIMITS.name)
  .regex(/^\S(.*\S)?$/, "not empty, and no spaces at the start or end");

const line = text().max(OPENING_LIMITS.line);

/** A move in SAN. */
const san = z.string().min(2).max(8);

/** A line's name, which text binds to: kebab-case, like an id. */
const lineName = z
  .string()
  .max(OPENING_LIMITS.id)
  .regex(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/, "a kebab-case name, such as two-knights");

/**
 * A short paragraph, or a list of short items. Its length is what a reader sees, which only the
 * loader knows once it has read the markup (opening-text.ts), so the loader checks it.
 */
const Section = z.union([text(), z.array(text()).min(1).max(OPENING_LIMITS.items)]);

/** The page's text in one locale: every section, so a locale is either whole or left out. */
const Text = z.strictObject({
  /** What the opening is called in this locale. */
  title: text().max(OPENING_LIMITS.name),
  /** The idea behind it, in one line: the loader checks its length, as a section's. */
  idea: text(),
  what: Section,
  when: Section,
  strong: Section,
  weak: Section,
  /** Typical plans, pawn breaks and where the pieces go. */
  sets_up: Section,
  /** The ways it commonly goes wrong for a player of 600 to 1400. */
  mistakes: Section,
  /** If the opponent plays it: what they are aiming for, and what to hold on to. */
  against: Section,
});

/** Something by locale; en-GB, the app's source locale, is required. */
const byLocale = <T extends z.ZodType>(value: T) =>
  z
    .record(Locale, value)
    .refine((t) => "en-GB" in t, { message: "needs en-GB, the source locale" })
    .refine((t) => Object.keys(t).length <= OPENING_LIMITS.locales, {
      message: `at most ${OPENING_LIMITS.locales} locales`,
    });

const Principle = z.strictObject({
  /** One of the host's principles; the loader is told which. */
  principle: z.string().min(1).max(OPENING_LIMITS.id),
  /** Why the opening teaches it, in one line. */
  why: byLocale(line),
});

const sourceField = text().max(OPENING_LIMITS.sourceField);

/** A calendar day, YYYY-MM-DD, that exists. */
export const Day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "a day, YYYY-MM-DD")
  .refine((d) => !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d), {
    message: "a day that exists",
  });

const Citation = z.strictObject({
  title: sourceField,
  author: sourceField.optional(),
  url: z.url({ protocol: /^https$/ }).max(OPENING_LIMITS.sourceField),
  /** When it was read for the entry. */
  accessed: Day,
});

/** Claims in the text that no source backs, each in a short phrase. */
const unverified = z.array(text().max(OPENING_LIMITS.claim)).max(OPENING_LIMITS.unverified).default([]);

/** How far the text has been checked. Internal: never shown to the player. */
const Review = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("drafted"), unverified }),
  z.strictObject({
    status: z.literal("checked"),
    /** Who checked the text against its sources. */
    checked_by: sourceField,
    unverified,
  }),
]);

export const OpeningSchema = z.strictObject({
  id,
  /** The opening table's name for it (in English, US spelling), or the start of one. */
  name: tableName,
  /** The side the page is written for; the board is shown from that side. */
  colour: z.enum(["white", "black"]),
  /**
   * The starts of the table's names this page is for. A name is found the page whose prefix
   * is the longest that it starts with.
   */
  match: z.array(tableName).min(1).max(OPENING_LIMITS.match),
  /** The line that defines it, in SAN from the standard start. */
  moves: z.array(san).min(1).max(OPENING_LIMITS.moves),
  /**
   * Other lines its text is bound to, by name, each in SAN from the standard start. `main` is
   * the entry's own moves.
   */
  lines: z
    .record(lineName, z.array(san).min(1).max(OPENING_LIMITS.linePlies))
    .refine((lines) => !("main" in lines), {
      message: "main is the entry's own moves: name the line otherwise",
    })
    .refine((lines) => Object.keys(lines).length <= OPENING_LIMITS.lines, {
      message: `at most ${OPENING_LIMITS.lines} lines`,
    })
    .default({}),
  text: byLocale(Text),
  /** Principles of the curriculum it teaches. A page may have none. */
  principles: z.array(Principle).max(OPENING_LIMITS.principles).default([]),
  /** Other entries' ids worth reading with it. */
  related: z.array(id).max(OPENING_LIMITS.related).default([]),
  sources: z.array(Citation).min(1).max(OPENING_LIMITS.sources),
  review: Review,
});

export type OpeningSource = z.infer<typeof OpeningSchema>;
export type OpeningText = z.infer<typeof Text>;
