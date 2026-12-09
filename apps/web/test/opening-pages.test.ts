import { isPrincipleId } from "@chess-teacher/core";
import type { OpeningPage as Entry } from "@chess-teacher/pack";
import { principleTitle } from "@chess-teacher/lesson-text";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { OpeningPage } from "../src/components/OpeningPage.tsx";
import { OpeningPageLink } from "../src/components/OpeningPageLink.tsx";
import { isOpeningPageId, openingPageFor, openingPageText } from "../src/lib/opening-pages.ts";
import { hrefOf } from "../src/lib/router.ts";
import { getLocale, overwriteGetLocale } from "../src/paraglide/runtime.js";
import { registry, withRegistry, type Registry } from "./opening-registry.ts";

const entry = (id: string): Entry => {
  const found = registry.byId(id);
  if (!found) throw new Error(`no entry ${id}`);
  return found;
};

/** An entry's text in en-GB, which every entry has. */
const enGB = (e: Entry) => {
  const found = e.text["en-GB"];
  if (!found) throw new Error(`${e.id} has no en-GB text`);
  return found;
};

/** An entry's en-GB text in segments, which every entry has. */
const gbSegments = (e: Entry) => {
  const found = e.segments["en-GB"];
  if (!found) throw new Error(`${e.id} has no en-GB text`);
  return found;
};

/** An entry's first principle, with its title in en-GB. */
const firstPrinciple = (e: Entry) => {
  const first = e.principles[0];
  if (!first || !isPrincipleId(first.principle)) throw new Error(`${e.id} teaches no principle`);
  return { ...first, title: principleTitle(first.principle, "en-GB") };
};

/** A string matched as it is, in a regular expression. */
const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The text the markup reads as. */
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();

describe("the opening registry", () => {
  it("loads every entry the app ships, each with a page", () => {
    const ids = registry.entries.map((e) => e.id);
    expect(ids).toEqual(expect.arrayContaining(["italian", "queens-gambit", "sicilian"]));
    expect(new Set(ids).size).toBe(ids.length);
    for (const e of registry.entries) expect(isOpeningPageId(e.id)).toBe(true);
    expect(isOpeningPageId("nowhere")).toBe(false);
  });

  it("finds a name's page by the most specific entry, and none for a name without one", () => {
    expect(openingPageFor(registry, "Sicilian Defense: Najdorf Variation")?.id).toBe("sicilian");
    expect(openingPageFor(registry, "Italian Game: Giuoco Piano")?.id).toBe("italian");
    // No entry is the Bishop's Opening's.
    expect(openingPageFor(registry, "Bishop's Opening")).toBeUndefined();
    // Until the registry has loaded, nothing has a page.
    expect(openingPageFor(null, "Italian Game")).toBeUndefined();
  });
});

describe("a name that may have a page", () => {
  const link = (name: string, state: Registry = "loaded") =>
    withRegistry(createElement(OpeningPageLink, { name, children: name }), state);

  it("is a link to the page when there is one", async () => {
    expect(await link("Sicilian Defense: Najdorf Variation")).toMatch(
      new RegExp(
        `^<a [^>]*href="${hrefOf({ page: "opening", id: "sicilian" })}"[^>]*>Sicilian Defense: Najdorf Variation</a>$`,
      ),
    );
  });

  it("is plain text without a page, and until the registry has loaded or if it failed", async () => {
    expect(await link("Bishop's Opening")).toBe("Bishop&#x27;s Opening");
    expect(await link("Italian Game", "loading")).toBe("Italian Game");
    expect(await link("Italian Game", "failed")).toBe("Italian Game");
  });
});

describe("an opening page's text", () => {
  const italian = entry("italian");
  const withUs: Entry = {
    ...italian,
    text: { ...italian.text, "en-US": { ...enGB(italian), title: "Italian Game (en-US)" } },
    segments: {
      ...italian.segments,
      "en-US": { ...gbSegments(italian), idea: [{ text: "An idea (en-US)" }] },
    },
    principles: italian.principles.map((p) => ({
      ...p,
      why: { ...p.why, "en-US": `${p.principle} (en-US)` },
    })),
  };

  it("is the player's locale where the entry has it, the whole page at once", () => {
    const shown = openingPageText(withUs, "en-US");
    expect(shown.text.title).toBe("Italian Game (en-US)");
    expect(shown.segments.idea).toEqual([{ text: "An idea (en-US)" }]);
    const first = firstPrinciple(withUs);
    expect(shown.why(first)).toBe(`${first.principle} (en-US)`);
  });

  it("is en-GB, the whole page, where the entry doesn't have the player's locale", () => {
    const shown = openingPageText(italian, "en-US");
    expect(shown.text).toEqual(enGB(italian));
    const first = firstPrinciple(italian);
    expect(shown.why(first)).toBe(first.why["en-GB"]);
  });
});

describe("an opening's page in a locale its entry doesn't have", () => {
  it("is en-GB throughout: its text, its principles' titles and its related openings", async () => {
    const before = getLocale;
    overwriteGetLocale(() => "en-US");
    try {
      const html = await withRegistry(
        createElement(OpeningPage, { id: "italian", signedIn: false, onBack: () => {} }),
      );
      const read = text(html);
      expect(read).toContain(enGB(entry("italian")).idea);
      // en-US spells it "center".
      expect(read).toContain("Control the centre");
      expect(read).not.toContain("Control the center");
      expect(read).toContain(enGB(entry("sicilian")).title);
    } finally {
      overwriteGetLocale(before);
    }
  });
});

describe("an opening's page", () => {
  const page = (id: string, signedIn: boolean, state: Registry = "loaded") =>
    withRegistry(createElement(OpeningPage, { id, signedIn, onBack: () => {} }), state);

  it("has its title, its idea, the board, then each section in order", async () => {
    const html = await page("italian", false);
    const gb = enGB(entry("italian"));
    expect(html).toContain(`<h1>${gb.title}</h1>`);
    const headings = [...html.matchAll(/<h2[^>]*>([^<]*)<\/h2>/g)].map((h) => text(h[1] ?? ""));
    expect(headings).toEqual([
      "What it is",
      "When to play it",
      "What it's good at",
      "Where it's weak",
      "What it sets up",
      "Common mistakes",
      "If your opponent plays it",
      "Principles it teaches",
      "Related openings",
      "Sources",
    ]);
    const read = text(html);
    expect(read.indexOf(gb.idea)).toBeGreaterThan(read.indexOf(gb.title));
    expect(html.indexOf('role="grid"')).toBeGreaterThan(html.indexOf(gb.idea.slice(0, 20)));
    expect(html.indexOf('role="grid"')).toBeLessThan(html.indexOf("What it is"));
  });

  it("steps through the entry's moves on a board shown from its side", async () => {
    for (const id of ["italian", "sicilian"]) {
      const html = await page(id, false);
      // Each move as a screen reader hears it: its letters, then whose move it is.
      const moves = [...text(html).matchAll(/(\S+) \(\w+'s move \d+: /g)].map((mv) => mv[1]);
      expect(moves).toEqual(entry(id).moves);
      expect(html).toContain('aria-label="Step through the opening"');
    }
    // The Sicilian is Black's: a8 is at the bottom right, so h1 comes first.
    const sicilian = await page("sicilian", false);
    expect(sicilian.indexOf('data-square="h1"')).toBeLessThan(sicilian.indexOf('data-square="a8"'));
  });

  it("shows a section that is a list as a list, and a paragraph as a paragraph", async () => {
    const html = await page("italian", false);
    const gb = enGB(entry("italian"));
    const strong = gb.strong;
    if (typeof strong === "string") throw new Error("the Italian's strengths are a list");
    const section = html.slice(html.indexOf("What it&#x27;s good at"), html.indexOf("Where it&#x27;s weak"));
    expect([...section.matchAll(/<li>/g)]).toHaveLength(strong.length);
    if (typeof gb.what !== "string") throw new Error("the Italian's what is a paragraph");
    const what = html.slice(html.indexOf("What it is"), html.indexOf("When to play it"));
    expect(what).toContain("<p");
    expect(what).not.toContain("<li>");
  });

  it("links a principle it teaches to the principle's page only when signed in", async () => {
    const first = firstPrinciple(entry("italian"));
    const title = first.title;
    const href = hrefOf({ page: "principle", source: "features", id: first.principle });
    const signedIn = await page("italian", true);
    expect(signedIn).toMatch(new RegExp(`<a [^>]*href="${href}"[^>]*>${title}</a>`));
    expect(text(signedIn)).toContain(first.why["en-GB"]);
    const signedOut = await page("italian", false);
    expect(signedOut).not.toContain(`href="${href}"`);
    expect(text(signedOut)).toContain(title);
  });

  it("links its related openings to their pages", async () => {
    const html = await page("italian", false);
    expect(html).toMatch(
      new RegExp(`<a [^>]*href="${hrefOf({ page: "opening", id: "sicilian" })}"[^>]*>Sicilian Defence</a>`),
    );
  });

  it("opens each source in a new tab, and says so", async () => {
    const html = await page("italian", false);
    for (const source of entry("italian").sources) {
      const link = html.match(new RegExp(`<a [^>]*href="${literal(source.url)}"[^>]*>.*?</a>`))?.[0] ?? "";
      expect(link).not.toBe("");
      expect(link).toContain('target="_blank"');
      expect(link).toContain('rel="noopener"');
      expect(text(link)).toBe(`${source.title} (opens in a new tab)`);
    }
    expect(text(html)).toContain("Wikipedia contributors. Read on 9 Dec 2026.");
  });

  it("makes the words its author bound to a line a button to see it, the rest plain text", async () => {
    const html = await page("ruy-lopez", false);
    const what = html.slice(html.indexOf("What it is"), html.indexOf("When to play it"));
    expect(text(what)).toContain(
      "White brings out the king's knight, then puts the bishop on b5, where it attacks the knight " +
        "on c6: the piece that defends Black's pawn on e5 (show on the board) . It is one of the oldest",
    );
    expect(what.match(/role="button"/g)).toHaveLength(1);
    // A span in a list's item is its own button too.
    const mistakes = html.slice(html.indexOf("Common mistakes"), html.indexOf("If your opponent plays it"));
    expect(mistakes.match(/role="button"/g)).toHaveLength(1);
    expect(text(mistakes)).toContain("after 3...a6 4.Bxc6 dxc6 5.Nxe5, 5...Qd4 (show on the board) attacks");
  });

  it("shows the text as written, with no markup, on a page and in its plain text", async () => {
    for (const e of registry.entries) {
      const html = await page(e.id, false);
      expect(text(html)).not.toMatch(/[{}]/);
      // The plain text, for the title and anywhere else without a board, has none either.
      const plain = Object.values(e.text).flatMap((t) => Object.values(t).flat());
      expect(plain.filter((s) => /[{}]/.test(s))).toEqual([]);
    }
    // Every board button in a page's text is a span the entry declares: its words are in the
    // entry's plain text, and it says what it does for a screen reader.
    for (const e of registry.entries) {
      const html = await page(e.id, false);
      const sections = html.slice(html.indexOf("What it is"), html.indexOf("Principles it teaches"));
      const buttons = sections.match(/role="button"/g)?.length ?? 0;
      const cues = sections.match(/\(show on the board\)/g)?.length ?? 0;
      expect(cues, e.id).toBe(buttons);
      expect(buttons, e.id).toBeGreaterThan(0);
    }
  });

  it("never shows how far its text has been checked", async () => {
    expect(text(await page("sicilian", true))).not.toMatch(/drafted|checked|unverified/i);
  });

  it("says calmly that it didn't load, with a way to try again", async () => {
    const html = await page("italian", false, "failed");
    expect(text(html)).toContain("This opening didn't load. Check your connection and try again.");
    expect(text(html)).toContain("Try again");
  });
});
