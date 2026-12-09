/** The opening registry (docs/spec/openings.md): what it refuses, and the entries in openings/. */

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PRINCIPLE_IDS, STANDARD_START, identifyOpening, loadOpeningBook } from "@chess-teacher/core";
import { describe, expect, it } from "vitest";
import {
  OPENING_LIMITS,
  PackError,
  checkOpeningDates,
  checkOpeningNames,
  loadOpeningRegistry,
  openingJsonSchema,
} from "../src/index.ts";

const OPENINGS = join(import.meta.dirname, "..", "..", "..", "openings");
const files = readdirSync(OPENINGS)
  .filter((f) => f.endsWith(".yaml"))
  .sort();
const sources = files.map((f) => readFileSync(join(OPENINGS, f), "utf8"));
const ours = loadOpeningRegistry(sources, { principles: PRINCIPLE_IDS });

const book = await loadOpeningBook();
const tableNames = new Set(
  [...book.positions.values()].flatMap(({ named }) => (named === null ? [] : [named.name])),
);

const SECTIONS = {
  title: "Test Opening",
  idea: "An idea.",
  what: "What it is.",
  when: "When to play it.",
  strong: "What it is good at.",
  weak: "What it is bad at.",
  sets_up: ["A plan.", "A pawn break."],
  mistakes: "How it goes wrong.",
  against: "If your opponent plays it.",
};

/** One entry, as JSON (which is YAML); `fields` overrides those of a good one. */
const entry = (fields: Record<string, unknown> = {}) =>
  JSON.stringify({
    id: "sicilian",
    name: "Sicilian Defense",
    colour: "black",
    match: ["Sicilian Defense"],
    moves: ["e4", "c5"],
    text: { "en-GB": SECTIONS },
    sources: [{ title: "A book", url: "https://example.org/book", accessed: "2026-12-09" }],
    review: { status: "drafted" },
    ...fields,
  });

const load = (...entries: string[]) => loadOpeningRegistry(entries, { principles: PRINCIPLE_IDS });

function errorOf(run: () => unknown): { code: string; message: string } | null {
  try {
    run();
    return null;
  } catch (err) {
    if (err instanceof PackError) return { code: err.code, message: err.message };
    throw err;
  }
}

const refusal = (run: () => unknown) => {
  const error = errorOf(run);
  expect(error?.code).toBe("invalid_opening");
  return error?.message;
};

describe("loading the opening registry", () => {
  it("accepts a minimal entry, with no principles and nothing related", () => {
    const registry = load(entry());
    expect(registry.entries.map((e) => e.id)).toEqual(["sicilian"]);
    expect(registry.byId("sicilian")?.uci).toEqual(["e2e4", "c7c5"]);
  });

  it("refuses two entries with one id", () => {
    expect(refusal(() => load(entry(), entry({ match: ["Sicilian Defense: Najdorf Variation"] })))).toMatch(
      /sicilian/,
    );
  });

  it("refuses two entries that match the same name, which would leave the page to pick ambiguous", () => {
    expect(refusal(() => load(entry(), entry({ id: "other" })))).toBe(
      'sicilian and other both match "Sicilian Defense"',
    );
  });

  it("names the entry it refuses: by its place before its id is known, by its id after", () => {
    expect(refusal(() => load(entry(), "id: [unclosed"))).toMatch(/^entry 2: not YAML/);
    expect(refusal(() => load(entry(), entry({ id: "Bad Id" })))).toMatch(/^entry 2: /);
    const message = refusal(() => load(entry({ colour: "red" })));
    expect(message).toMatch(/^entry 1 \(sicilian\): /);
    expect(message).toMatch(/at colour/);
  });

  it("refuses the same prefix, related entry or source twice in one entry", () => {
    expect(refusal(() => load(entry({ match: ["Sicilian Defense", "Sicilian Defense"] })))).toBe(
      'sicilian: match "Sicilian Defense" twice',
    );
    const najdorf = entry({ id: "najdorf", match: ["Sicilian Defense: Najdorf Variation"] });
    expect(refusal(() => load(entry({ related: ["najdorf", "najdorf"] }), najdorf))).toBe(
      "sicilian: related najdorf twice",
    );
    const source = { title: "A book", url: "https://example.org/book", accessed: "2026-12-09" };
    expect(refusal(() => load(entry({ sources: [source, { ...source, title: "Again" }] })))).toBe(
      "sicilian: source https://example.org/book twice",
    );
  });

  it("refuses a string that is only spaces, and a prefix with spaces round it", () => {
    refusal(() => load(entry({ text: { "en-GB": { ...SECTIONS, idea: "   " } } })));
    refusal(() => load(entry({ text: { "en-GB": { ...SECTIONS, weak: ["A weakness.", " "] } } })));
    refusal(() => load(entry({ match: ["Sicilian Defense "] })));
    refusal(() => load(entry({ match: [" Sicilian Defense"] })));
  });

  it("refuses a principle that isn't one of the host's", () => {
    const principles = [{ principle: "develop_fast", why: { "en-GB": "Why." } }];
    expect(refusal(() => load(entry({ principles })))).toMatch(/develop_fast/);
  });

  it("refuses the same principle twice", () => {
    const why = { "en-GB": "Why." };
    const principles = [
      { principle: "centre", why },
      { principle: "centre", why },
    ];
    expect(refusal(() => load(entry({ principles })))).toBe("sicilian: principle centre twice");
  });

  it("refuses a principle's why in other locales than the text's", () => {
    const text = { "en-GB": SECTIONS, "en-US": SECTIONS };
    const extra = [{ principle: "centre", why: { "en-GB": "Why.", "en-US": "Why." } }];
    expect(refusal(() => load(entry({ principles: extra })))).toMatch(/centre/);
    const missing = [{ principle: "centre", why: { "en-GB": "Why." } }];
    expect(refusal(() => load(entry({ text, principles: missing })))).toMatch(/centre/);
    expect(load(entry({ text, principles: extra })).entries).toHaveLength(1);
  });

  it("accepts a principle the host has, with a line on why", () => {
    const principles = [{ principle: "centre", why: { "en-GB": "It fights for d4." } }];
    expect(load(entry({ principles })).byId("sicilian")?.principles).toEqual(principles);
  });

  it("refuses a related opening that isn't in the registry", () => {
    expect(refusal(() => load(entry({ related: ["najdorf"] })))).toMatch(/najdorf/);
  });

  it("accepts a related opening that is", () => {
    const najdorf = entry({ id: "najdorf", match: ["Sicilian Defense: Najdorf Variation"] });
    expect(load(entry({ related: ["najdorf"] }), najdorf).byId("sicilian")?.related).toEqual(["najdorf"]);
  });

  it("refuses a source that isn't https", () => {
    refusal(() =>
      load(entry({ sources: [{ title: "A page", url: "http://example.org", accessed: "2026-12-09" }] })),
    );
  });

  it("refuses an entry with no sources", () => {
    refusal(() => load(entry({ sources: [] })));
  });

  it("refuses a source accessed on a day that doesn't exist", () => {
    refusal(() =>
      load(entry({ sources: [{ title: "A page", url: "https://example.org", accessed: "2026-02-30" }] })),
    );
  });

  it("accepts a source accessed on any day, so a device's wrong clock can't refuse the registry", () => {
    const sources = [{ title: "A page", url: "https://example.org", accessed: "2999-01-01" }];
    expect(load(entry({ sources })).entries).toHaveLength(1);
  });

  it("refuses a move that isn't legal, naming it", () => {
    expect(refusal(() => load(entry({ moves: ["e4", "c5", "Ke3"] })))).toMatch(/Ke3/);
  });

  it("refuses a section longer than the limit", () => {
    const what = "x".repeat(OPENING_LIMITS.section + 1);
    refusal(() => load(entry({ text: { "en-GB": { ...SECTIONS, what } } })));
  });

  it("counts a section's characters as code points, so a letter outside the BMP is one", () => {
    // U+1D465, mathematical italic x: two UTF-16 code units, one code point.
    const what = "\u{1D465}".repeat(OPENING_LIMITS.section);
    expect(load(entry({ text: { "en-GB": { ...SECTIONS, what } } })).entries).toHaveLength(1);
    refusal(() => load(entry({ text: { "en-GB": { ...SECTIONS, what: `${what}x` } } })));
  });

  it("counts a list's items together against the limit", () => {
    const item = "x".repeat(OPENING_LIMITS.section / 2);
    refusal(() => load(entry({ text: { "en-GB": { ...SECTIONS, mistakes: [item, item, "x"] } } })));
  });

  it("refuses an em dash or an emoji in the text", () => {
    refusal(() => load(entry({ text: { "en-GB": { ...SECTIONS, weak: "Sharp — very sharp." } } })));
    refusal(() => load(entry({ text: { "en-GB": { ...SECTIONS, weak: "Sharp 🔥" } } })));
  });

  it("refuses text without en-GB, the source locale", () => {
    refusal(() => load(entry({ text: { "en-US": SECTIONS } })));
  });

  it("refuses a locale missing a section: a locale is whole, or falls back to en-GB whole", () => {
    const partial: Partial<typeof SECTIONS> = { ...SECTIONS };
    delete partial.against;
    refusal(() => load(entry({ text: { "en-GB": SECTIONS, "en-US": partial } })));
  });

  it("refuses a checked entry that doesn't say who checked it", () => {
    refusal(() => load(entry({ review: { status: "checked" } })));
    expect(load(entry({ review: { status: "checked", checked_by: "Will" } })).entries).toHaveLength(1);
  });

  it("refuses YAML that doesn't parse, or an unknown key", () => {
    refusal(() => load("id: [unclosed"));
    refusal(() => load(entry({ difficulty: "easy" })));
  });

  it("publishes its schema as docs/spec/opening.schema.json", () => {
    const file = join(import.meta.dirname, "..", "..", "..", "docs", "spec", "opening.schema.json");
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(openingJsonSchema());
  });
});

describe("text bound to a line of moves", () => {
  const TWO_KNIGHTS = ["e4", "e5", "Nf3", "Nc6", "Bc4", "Nf6", "Ng5", "d5", "exd5"];
  const ITALIAN = { moves: ["e4", "e5", "Nf3", "Nc6", "Bc4"], lines: { "two-knights": TWO_KNIGHTS } };
  /** An entry whose en-GB text has `sections` in place of a good one's. */
  const marked = (sections: Partial<Record<keyof typeof SECTIONS, unknown>>, fields = {}) =>
    entry({ ...ITALIAN, text: { "en-GB": { ...SECTIONS, ...sections } }, ...fields });
  const page = (...args: Parameters<typeof marked>) => load(marked(...args)).byId("sicilian");

  it("reads spans out of a section, bound to a line and to how far along it", () => {
    const loaded = page({ what: "After {4.Ng5 d5 5.exd5|two-knights}, {the bishop|main@5} is out." });
    expect(loaded?.segments["en-GB"]?.what).toEqual({
      kind: "paragraph",
      segments: [
        { text: "After " },
        { span: "4.Ng5 d5 5.exd5", line: "two-knights", ply: 9 },
        { text: ", " },
        { span: "the bishop", line: "main", ply: 5 },
        { text: " is out." },
      ],
    });
  });

  it("reads spans in a list's items and in the idea", () => {
    const loaded = page({
      idea: "{Develop|two-knights@3} quickly.",
      sets_up: ["A plan.", "Then {exd5|two-knights}."],
    });
    const gb = loaded?.segments["en-GB"];
    expect(gb?.idea).toEqual([{ span: "Develop", line: "two-knights", ply: 3 }, { text: " quickly." }]);
    expect(gb?.sets_up).toEqual({
      kind: "list",
      items: [
        [{ text: "A plan." }],
        [{ text: "Then " }, { span: "exd5", line: "two-knights", ply: 9 }, { text: "." }],
      ],
    });
  });

  it("gives the text without its markup to everything that shows it as plain text", () => {
    const loaded = page({
      idea: "{Develop|main} quickly.",
      what: "Braces {{like these}} stay, {once|main}.",
    });
    expect(loaded?.text["en-GB"]?.idea).toBe("Develop quickly.");
    expect(loaded?.text["en-GB"]?.what).toBe("Braces {like these} stay, once.");
    expect(loaded?.segments["en-GB"]?.what).toEqual({
      kind: "paragraph",
      segments: [
        { text: "Braces {like these} stay, " },
        { span: "once", line: "main", ply: 5 },
        { text: "." },
      ],
    });
  });

  it("gives each line, the entry's own moves as main, in SAN and UCI", () => {
    const loaded = page({});
    expect(loaded?.lines.main).toEqual({ san: ITALIAN.moves, uci: ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4"] });
    expect(loaded?.lines["two-knights"]?.san).toEqual(TWO_KNIGHTS);
    expect(loaded?.lines["two-knights"]?.uci.at(-1)).toBe("e4d5");
  });

  it("leaves the title and a principle's why as they are written", () => {
    const why = { "en-GB": "It {stays} as written." };
    const loaded = page({ title: "A {title}" }, { principles: [{ principle: "centre", why }] });
    expect(loaded?.text["en-GB"]?.title).toBe("A {title}");
    expect(loaded?.principles[0]?.why).toEqual(why);
  });

  it("refuses a line with a move that isn't legal, naming the line and the move", () => {
    const lines = { "two-knights": ["e4", "e5", "Nf3", "Nc6", "Bc4", "Nf6", "Ng5", "d5", "exd6"] };
    expect(refusal(() => load(marked({}, { lines })))).toBe(
      "sicilian: line two-knights, move 9, exd6, is not a legal move in SAN there",
    );
  });

  it("refuses a line called main, which is the entry's own moves", () => {
    expect(refusal(() => load(marked({}, { lines: { main: ["e4"] } })))).toMatch(/main/);
  });

  it("refuses more lines than the limit, a line too long, and a name that isn't kebab-case", () => {
    const many = Object.fromEntries(
      Array.from({ length: OPENING_LIMITS.lines + 1 }, (_, i) => [`line-${i}`, ["e4"]]),
    );
    refusal(() => load(marked({}, { lines: many })));
    const shuffle = ["Nf3", "Nf6", "Ng1", "Ng8"];
    const long = Array.from({ length: OPENING_LIMITS.linePlies / 4 + 1 }, () => shuffle).flat();
    refusal(() => load(marked({}, { lines: { long } })));
    refusal(() => load(marked({}, { lines: { Two_Knights: ["e4"] } })));
  });

  it("refuses a span bound to a line the entry doesn't have, naming the entry and the span", () => {
    expect(refusal(() => load(marked({ what: "After {4.Ng5|fried-liver}." })))).toBe(
      'sicilian: en-GB what: span "4.Ng5": no line fried-liver',
    );
  });

  it("refuses a span's ply of 0, or past the end of its line", () => {
    expect(refusal(() => load(marked({ what: "{Start|main@0}." })))).toMatch(/"Start".*main has 5 moves/);
    expect(refusal(() => load(marked({ what: "{End|main@6}." })))).toMatch(/"End".*main has 5 moves/);
    expect(load(marked({ what: "{End|main@5}." })).entries).toHaveLength(1);
  });

  it("refuses spans inside spans, braces that don't pair, and a span with no text or no line", () => {
    const refused = (what: string) => refusal(() => load(marked({ what })));
    expect(refused("{Out {in|main} out|main}.")).toMatch(/^sicilian: en-GB what: .*inside/);
    expect(refused("An {open span.")).toMatch(/^sicilian: en-GB what: .*\{/);
    expect(refused("A close} alone.")).toMatch(/^sicilian: en-GB what: .*\}/);
    expect(refused("Empty {   |main}.")).toMatch(/^sicilian: en-GB what: /);
    expect(refused("No line {here}.")).toMatch(/^sicilian: en-GB what: span "here"/);
    expect(refused("Bad ply {here|main@two}.")).toMatch(/^sicilian: en-GB what: span "here"/);
    expect(refused("Spaces { here |main}.")).toMatch(/^sicilian: en-GB what: span " here "/);
    expect(refusal(() => load(marked({ sets_up: ["Fine.", "Not {fine."] })))).toMatch(
      /^sicilian: en-GB sets_up item 2: /,
    );
  });

  it("refuses a locale whose spans name a line the entry doesn't have", () => {
    const text = {
      "en-GB": { ...SECTIONS, what: "{Out|two-knights}." },
      "en-US": { ...SECTIONS, what: "{Out|two-knight}." },
    };
    expect(refusal(() => load(entry({ ...ITALIAN, text })))).toBe(
      'sicilian: en-US what: span "Out": no line two-knight',
    );
  });

  it("counts only the text a reader sees against a section's and an idea's limits", () => {
    const what = `{${"x".repeat(OPENING_LIMITS.section)}|two-knights@9}`;
    expect(load(marked({ what })).entries).toHaveLength(1);
    refusal(() => load(marked({ what: `${what}x` })));
    const idea = `{${"x".repeat(OPENING_LIMITS.line)}|main}`;
    expect(load(marked({ idea })).entries).toHaveLength(1);
    refusal(() => load(marked({ idea: `${idea}x` })));
  });

  it("refuses an em dash in a span's text", () => {
    refusal(() => load(marked({ what: "{Sharp — very|main}." })));
  });
});

describe("checkOpeningNames", () => {
  const names = new Set(["Sicilian Defense", "Sicilian Defense: Najdorf Variation"]);

  it("accepts a name and prefixes the table uses", () => {
    expect(() => checkOpeningNames(load(entry()), names)).not.toThrow();
  });

  it("refuses a name that matches no name in the table", () => {
    const registry = load(entry({ name: "Sicilian Defence" }));
    expect(refusal(() => checkOpeningNames(registry, names))).toMatch(/Sicilian Defence/);
  });

  it("refuses a match prefix that matches no name in the table", () => {
    const registry = load(entry({ match: ["Sicilian Defense", "Sicilian Defense: Dragon Variation"] }));
    expect(refusal(() => checkOpeningNames(registry, names))).toMatch(/Dragon/);
  });
});

describe("checkOpeningDates", () => {
  const source = (accessed: string) => [{ title: "A page", url: "https://example.org", accessed }];

  it("accepts a source accessed today or before", () => {
    const registry = load(
      entry({
        sources: [
          ...source("2026-12-09"),
          ...source("2020-01-01").map((s) => ({ ...s, url: "https://example.org/old" })),
        ],
      }),
    );
    expect(() => checkOpeningDates(registry, "2026-12-09")).not.toThrow();
  });

  it("refuses a source accessed after today, naming the day", () => {
    const registry = load(entry({ sources: source("2026-12-10") }));
    expect(refusal(() => checkOpeningDates(registry, "2026-12-09"))).toMatch(/2026-12-10/);
  });

  it("refuses a today that isn't a day, rather than comparing it", () => {
    const registry = load(entry());
    for (const today of ["2026-02-30", "9 December 2026", "2026-12-9", ""])
      expect(() => checkOpeningDates(registry, today)).toThrow(/today/);
  });
});

describe("findOpeningPage", () => {
  const registry = load(
    entry(),
    entry({ id: "najdorf", match: ["Sicilian Defense: Najdorf Variation"] }),
    entry({
      id: "queens-gambit",
      name: "Queen's Gambit",
      match: ["Queen's Gambit"],
      moves: ["d4", "d5", "c4"],
    }),
  );
  const page = (name: string) => registry.findOpeningPage(name)?.id;

  it("picks the most specific entry whose prefix the name starts with", () => {
    expect(page("Sicilian Defense: Najdorf Variation, English Attack")).toBe("najdorf");
    expect(page("Sicilian Defense: Najdorf Variation")).toBe("najdorf");
    expect(page("Sicilian Defense: Dragon Variation")).toBe("sicilian");
    expect(page("Sicilian Defense")).toBe("sicilian");
  });

  it("matches a prefix only where the table's name goes on with a new word", () => {
    expect(page("Queen's Gambit Declined: Ragozin Defense")).toBe("queens-gambit");
    expect(page("Queen's Gambit: Exchange Variation")).toBe("queens-gambit");
    expect(page("Queen's Gambit, Something")).toBe("queens-gambit");
    expect(page("Queen's Gambits")).toBeUndefined();
    expect(page("Sicilian Defenses")).toBeUndefined();
  });

  it("has no page for an opening no entry covers", () => {
    expect(page("Italian Game: Giuoco Piano")).toBeUndefined();
  });
});

describe("the openings in openings/", () => {
  it("loads, each file named after its entry", () => {
    expect(files).toEqual(ours.entries.map((e) => `${e.id}.yaml`).sort());
  });

  it("uses names and prefixes the opening table has", () => {
    expect(() => checkOpeningNames(ours, tableNames)).not.toThrow();
  });

  it("cites no source read after today", () => {
    expect(() => checkOpeningDates(ours, new Date().toISOString().slice(0, 10))).not.toThrow();
  });

  it.each(ours.entries.map((e) => [e.id, e] as const))(
    "%s's moves reach an opening the entry's page is found for",
    (_id, e) => {
      const name = identifyOpening(book, STANDARD_START, e.uci)?.name;
      expect(name).toBeDefined();
      expect(ours.findOpeningPage(name ?? "")?.id).toBe(e.id);
    },
  );
});
