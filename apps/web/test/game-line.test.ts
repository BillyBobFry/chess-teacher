import type { GameSummary, PrincipleDetailResponse } from "@chess-teacher/contract";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { finishedGamesQuery, principleQuery } from "../src/api/queries.ts";
import { Games } from "../src/components/Games.tsx";
import { Principle } from "../src/components/Principle.tsx";

const game = (summary: Partial<GameSummary>): GameSummary => ({
  id: "g1",
  source: "played",
  mode: "standard",
  userColour: "w",
  moves: 40,
  finished: true,
  outcome: "won",
  opponentRating: 1400,
  lessons: 2,
  rewinds: 1,
  updatedAt: "2026-11-15T12:00:00Z",
  playedAt: null,
  playedTimeKnown: false,
  opening: null,
  ...summary,
});

/** The page's text, as it reads on screen, with what the server sent already loaded. */
function pageText(element: ReactElement, load: (client: QueryClient) => void): string {
  const client = new QueryClient();
  load(client);
  return renderToStaticMarkup(createElement(QueryClientProvider, { client }, element))
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// The time depends on the machine's time zone, so only its shape is pinned.
const WHEN = String.raw`\d{1,2} Nov 2026, \d{2}:\d{2}`;

describe("a game's line", () => {
  it("lists the date, then the player's colour, the result, where an imported game came from, the opponent rating when known, the lessons and a played game's rewinds, in the games list", () => {
    const text = pageText(
      createElement(Games, { onNewGame: () => {}, onBackToGame: null, onBack: () => {}, toast: () => {} }),
      (c) =>
        c.setQueryData(finishedGamesQuery({}).queryKey, [
          game({ id: "g1" }),
          game({ id: "g2", userColour: "b", outcome: "drawn", opponentRating: 1000, lessons: 1, rewinds: 3 }),
          game({ id: "g3", outcome: null, opponentRating: 600, lessons: 0, rewinds: 0 }),
          game({ id: "g4", source: "pgn", outcome: "lost", opponentRating: null, lessons: 1, rewinds: 0 }),
          game({ id: "g5", source: "lichess", outcome: "won", opponentRating: 1650, lessons: 2, rewinds: 0 }),
          game({
            id: "g6",
            source: "chesscom",
            outcome: "drawn",
            opponentRating: null,
            lessons: 0,
            rewinds: 0,
          }),
        ]),
    );
    expect(text).toMatch(
      new RegExp(
        [
          `${WHEN} As White · Won · Opponent rating 1400 · 2 lessons · 1 rewind`,
          `${WHEN} As Black · Drawn · Opponent rating 1000 · 1 lesson · 3 rewinds`,
          `${WHEN} As White · Opponent rating 600 · 0 lessons · 0 rewinds`,
          // An imported game was played elsewhere: it has no rewinds to count.
          `${WHEN} As White · Lost · PGN · 1 lesson`,
          `${WHEN} As White · Won · Lichess · Opponent rating 1650 · 2 lessons`,
          `${WHEN} As White · Drawn · Chess.com · 0 lessons`,
          "Back$",
        ].join(" "),
      ),
    );
  });

  it("names the opening a game played after its result, as plain text in the game's link", () => {
    const client = new QueryClient();
    client.setQueryData(finishedGamesQuery({}).queryKey, [
      game({ id: "g1", opening: "Sicilian Defense: Najdorf Variation" }),
    ]);
    const html = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client },
        createElement(Games, { onNewGame: () => {}, onBackToGame: null, onBack: () => {}, toast: () => {} }),
      ),
    );
    // The row is the game's link (a grid row that opens its review): nothing in it is a link of its own.
    // From the row to the page's Back button, the one thing after the list.
    const row = html.slice(html.indexOf('data-href="/games/g1"'), html.lastIndexOf("<button"));
    expect(row).toContain("As White · Won · Sicilian Defense: Najdorf Variation · Opponent rating 1400");
    expect(row).not.toMatch(/<a\b|\shref=/);
  });

  it("dates an imported game by when it was played, and by its day alone when its time isn't known", () => {
    const imported = { source: "pgn", outcome: "lost", lessons: 0, rewinds: 0 } as const;
    const text = pageText(
      createElement(Games, { onNewGame: () => {}, onBackToGame: null, onBack: () => {}, toast: () => {} }),
      (c) =>
        c.setQueryData(finishedGamesQuery({}).queryKey, [
          game({ id: "g1", ...imported, playedAt: "2024-03-09T12:30:00.000Z", playedTimeKnown: true }),
          game({ id: "g2", ...imported, playedAt: "2024-03-09T00:00:00.000Z", playedTimeKnown: false }),
        ]),
    );
    expect(text).toMatch(
      new RegExp(
        [
          String.raw`\d{1,2} Mar 2024, \d{2}:\d{2} As White · Lost · PGN`,
          // Midnight UTC is the 9th wherever the player is: a day is shown as the PGN gives it.
          "9 Mar 2024 As White · Lost · PGN",
        ].join(".* "),
      ),
    );
  });

  it("lists the date, then the player's colour and the result, on a principle's page", () => {
    const data: PrincipleDetailResponse = {
      games: 3,
      progress: null,
      occurrences: [
        { game: game({ id: "g1", userColour: "b", outcome: "lost" }), lessons: [], disabledLessons: [] },
        { game: game({ id: "g2", finished: false, outcome: null }), lessons: [], disabledLessons: [] },
      ],
      perGame: [],
    };
    const text = pageText(createElement(Principle, { source: "features", id: "hanging" }), (c) =>
      c.setQueryData(principleQuery("features", "hanging").queryKey, data),
    );
    expect(text).toMatch(
      new RegExp(`${WHEN} See the whole game As Black · Lost Your current game Go to your game As White$`),
    );
  });
});

describe("the games page's Filter button", () => {
  const gamesPage = (games: GameSummary[]) =>
    pageText(
      createElement(Games, { onNewGame: () => {}, onBackToGame: null, onBack: () => {}, toast: () => {} }),
      (c) => c.setQueryData(finishedGamesQuery({}).queryKey, games),
    );

  it("isn't there when the player has no finished games, who is offered a game instead", () => {
    const text = gamesPage([]);
    expect(text).toContain("No finished games yet.");
    expect(text).toContain("New game");
    expect(text).not.toContain("Filter");
  });

  it("is there once the player has a finished game", () => {
    expect(gamesPage([game({})])).toContain("Filter");
  });
});
