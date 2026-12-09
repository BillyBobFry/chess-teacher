import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { finishedGamesQuery } from "../src/api/queries.ts";
import { OpeningFilter } from "../src/components/Games.tsx";
import { searchOf } from "../src/lib/filters.ts";

const FAMILIES = [
  { family: "Sicilian Defense", games: 3 },
  { family: "Italian Game", games: 1 },
];

const filter = (value: string | undefined, families: typeof FAMILIES | null) =>
  renderToStaticMarkup(createElement(OpeningFilter, { value, families, onChange: () => {} }));

const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();

describe("the games list's Opening filter", () => {
  it("offers any opening, then each family played", () => {
    const html = filter(undefined, FAMILIES);
    expect(text(html)).toMatch(/^Opening Any opening .*Each opening includes its variations\./);
    for (const label of ["Any opening", "Sicilian Defense", "Italian Game"])
      expect(html).toContain(`>${label}</option>`);
  });

  it("isn't there when the player has no opening to narrow to", () => {
    expect(filter(undefined, [])).toBe("");
  });

  it("holds its place, saying nothing, while the families load", () => {
    const html = filter(undefined, null);
    expect(html).toMatch(/^<div aria-hidden/);
    expect(text(html)).toBe("");
  });

  it("shows a family it has no games of, from the page's URL, so it can be changed back", () => {
    for (const families of [FAMILIES, [], null]) {
      const html = filter("Grob Opening", families);
      expect(text(html)).toMatch(/^Opening Grob Opening/);
      expect(html).toContain(">Any opening</option>");
    }
  });

  it("asks for the family's games, by name, in the list's URL and its query", () => {
    expect(searchOf({ status: "finished", opening: "Sicilian Defense" }).toString()).toBe(
      "status=finished&opening=Sicilian+Defense",
    );
    expect(finishedGamesQuery({ opening: "Sicilian Defense" }).queryKey).toEqual([
      "games",
      { status: "finished", opening: "Sicilian Defense" },
    ]);
  });
});
