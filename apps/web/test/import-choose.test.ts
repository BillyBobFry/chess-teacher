import { parsePgn, type PgnGame } from "@chess-teacher/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ChooseGames, importStatus } from "../src/components/ImportGames.tsx";
import type { ImportRow } from "../src/lib/import.ts";

function game(pgn: string): PgnGame {
  const parsed = parsePgn(pgn);
  const [first] = parsed.kind === "games" ? parsed.games : [];
  if (!first) throw new Error("expected a game");
  return first;
}

const row = (number: number, pgn: string, already: string | null = null): ImportRow => {
  const g = game(pgn);
  return { number, game: g, chosen: g.ok && already === null, side: "b", already };
};

const SCHOLARS = '[White "alice"]\n[Black "bob"]\n\n1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0';
const ILLEGAL = '[White "carol"]\n[Black "dave"]\n\n1. e4 e5 2. Ke3 *';
const OTHER = '[White "erin"]\n[Black "bob"]\n\n1. d4 d5 *';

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
