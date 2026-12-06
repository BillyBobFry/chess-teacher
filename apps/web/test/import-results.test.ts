import type { PlayerName } from "@chess-teacher/contract";
import { parsePgn, type PgnGame } from "@chess-teacher/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Analysing, Results, type ImportRow } from "../src/components/ImportGames.tsx";
import type { ImportOutcome, ImportProgress } from "../src/lib/import.ts";
import { hrefOf } from "../src/lib/router.ts";

function game(pgn: string): PgnGame {
  const parsed = parsePgn(pgn);
  const [first] = parsed.kind === "games" ? parsed.games : [];
  if (!first) throw new Error("expected a game");
  return first;
}

const SCHOLARS = '[White "alice"]\n[Black "bob"]\n\n1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0';
const ILLEGAL = '[White "carol"]\n[Black "dave"]\n\n1. e4 e5 2. Ke3 *';
const OTHER = '[White "erin"]\n[Black "bob"]\n\n1. d4 d5 *';
const THIRD = '[White "frank"]\n[Black "bob"]\n\n1. c4 e5 *';

const row = (number: number, pgn: string, chosen = true): ImportRow => {
  const g = game(pgn);
  return { number, game: g, chosen: chosen && g.ok, side: "b", already: null };
};

const analysing = (rows: ImportRow[], progress: ImportProgress | null, stopping = false) =>
  renderToStaticMarkup(
    createElement(Analysing, {
      stage: { kind: "analysing", rows, fetchedFrom: null, progress, stopping },
      onStop: () => {},
    }),
  );

const results = (rows: ImportRow[], outcomes: [number, ImportOutcome][], remembered: PlayerName[] = []) =>
  renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(Results, {
        stage: { kind: "done", rows, fetchedFrom: null, outcomes: new Map(outcomes) },
        remembered,
        locale: "en-GB",
        onRetry: () => {},
        onMore: () => {},
      }),
    ),
  );

const review = (id: string) => `href="${hrefOf({ page: "pastGame", id })}"`;

describe("analysing the games chosen", () => {
  it("counts the games chosen before the first one starts, then says which game and move it is on", () => {
    const rows = [row(1, SCHOLARS), row(2, OTHER), row(3, THIRD, false)];
    expect(analysing(rows, null)).toContain("Analysing game 1 of 2, move 0 of 0");
    const html = analysing(rows, { game: 2, games: 2, ply: 3, plies: 4 });
    expect(html).toContain("Analysing game 2 of 2, move 3 of 4");
    expect(html).toMatch(/<progress value="3" max="4" aria-label="Analysing game 2 of 2, move 3 of 4"/);
    expect(html).toContain("Each game is saved as soon as it&#x27;s analysed");
    expect(html).toMatch(/<button[^>]*>Stop importing<\/button>/);
    expect(html).not.toContain(' disabled=""');
  });

  it("says it is stopping, and Stop can't be pressed again", () => {
    const html = analysing([row(1, SCHOLARS)], { game: 1, games: 1, ply: 2, plies: 7 }, true);
    expect(html).toContain("Stopping after this move. The games already analysed are kept.");
    expect(html).toMatch(/<button[^>]* disabled=""[^>]*>Stop importing<\/button>/);
  });
});

describe("the import's results", () => {
  it("sums up, and lists each game read or analysed with what happened to it", () => {
    const html = results(
      [row(1, SCHOLARS), row(2, ILLEGAL), row(3, OTHER), row(4, THIRD, false)],
      [
        [1, { kind: "imported", gameId: "game-1" }],
        [3, { kind: "cancelled" }],
      ],
    );
    expect(html).toContain("Results");
    expect(html).toContain("1 game imported.");
    expect(html).toContain("1 game couldn&#x27;t be read.");
    expect(html).toContain("Game 1: alice against bob");
    expect(html).toContain("Imported");
    expect(html).toContain("Couldn&#x27;t be read: 2. Ke3 isn&#x27;t a legal move in its position.");
    expect(html).toContain("Game 3: erin against bob");
    expect(html).toContain("Not analysed");
    // A game not chosen, with no outcome, isn't listed.
    expect(html).not.toContain("frank");
  });

  it("links to the review of each game saved, now or before, and only those", () => {
    const html = results(
      [row(1, SCHOLARS), row(2, OTHER), row(3, THIRD)],
      [
        [1, { kind: "imported", gameId: "game-1" }],
        [2, { kind: "already", gameId: "game-2" }],
        [3, { kind: "failed", error: new Error("offline") }],
      ],
    );
    expect(html.match(/See the review/g)).toHaveLength(2);
    expect(html).toContain(review("game-1"));
    expect(html).toContain(review("game-2"));
    expect(html).toContain("Already imported");
  });

  it("offers to practise once a game is saved, and to try again the games that weren't", () => {
    const saved = results(
      [row(1, SCHOLARS), row(2, OTHER)],
      [
        [1, { kind: "imported", gameId: "game-1" }],
        [2, { kind: "unanalysed", error: new Error("worker") }],
      ],
    );
    expect(saved).toContain("Practise from these games");
    expect(saved).toContain("Try the remaining games again");
    expect(saved).toContain("Import more games");
    expect(saved).toContain(`href="${hrefOf({ page: "games" })}"`);

    const allSaved = results([row(1, SCHOLARS)], [[1, { kind: "already", gameId: "game-1" }]]);
    expect(allSaved).toContain("Practise from these games");
    expect(allSaved).not.toContain("Try the remaining games again");

    const noneSaved = results([row(1, SCHOLARS)], [[1, { kind: "cancelled" }]]);
    expect(noneSaved).not.toContain("Practise from these games");
    expect(noneSaved).toContain("Try the remaining games again");
  });

  it("says which names the import remembered, each with Forget", () => {
    const html = results(
      [row(1, SCHOLARS)],
      [[1, { kind: "imported", gameId: "game-1" }]],
      [
        { service: "other", name: "bob" },
        { service: "lichess", name: "bob_l" },
      ],
    );
    expect(html).toContain("Remembered bob_l as your Lichess name.");
    expect(html.match(/<button[^>]*>Forget<\/button>/g)).toHaveLength(2);
  });
});
