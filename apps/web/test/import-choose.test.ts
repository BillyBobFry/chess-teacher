import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ChooseGames, importStatus } from "../src/components/ImportGames.tsx";
import type { ImportRow } from "../src/lib/import.ts";
import { ILLEGAL, OTHER, game, scholarsPgn } from "./pgn.ts";

const row = (number: number, pgn: string, already: string | null = null): ImportRow => {
  const g = game(pgn);
  return { number, game: g, chosen: g.ok && already === null, side: "b", already };
};

const SCHOLARS = scholarsPgn("alice");

const choose = (rows: ImportRow[]) =>
  renderToStaticMarkup(
    createElement(ChooseGames, {
      stage: { kind: "choose", rows, showErrors: false, fetched: null, waiting: false },
      locale: "en-GB",
      onChange: () => {},
      onEdit: () => {},
      onAnalyse: async () => {},
      onFetchMore: () => {},
    }),
  );

describe("choosing games to import", () => {
  it("doesn't offer to analyse when every game that reads was imported before, and says so", () => {
    const html = choose([row(1, SCHOLARS, "game-1"), row(2, ILLEGAL)]);
    expect(html).not.toContain("Analyse and import");
    expect(html).toContain("Nothing new to import: every game here that reads was imported before.");
    expect(html).toContain("Change the games");
  });

  it("offers to analyse the games still new", () => {
    const html = choose([row(1, SCHOLARS, "game-1"), row(2, OTHER)]);
    expect(html).toContain("Analyse and import");
    expect(html).not.toContain("Nothing new to import");
  });

  it("announces the games found imported before, once the server says", () => {
    const stage = (rows: ImportRow[]) =>
      importStatus({ kind: "choose", rows, showErrors: false, fetched: null, waiting: false });
    expect(stage([row(1, SCHOLARS), row(2, OTHER)])).toBe("");
    expect(stage([row(1, SCHOLARS, "game-1"), row(2, OTHER)])).toBe("1 game was imported before.");
    expect(stage([row(1, SCHOLARS, "game-1"), row(2, OTHER, "game-2")])).toBe(
      "2 games were imported before.",
    );
  });
});
