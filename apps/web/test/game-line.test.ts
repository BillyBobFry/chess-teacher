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
  userColour: "w",
  moves: 40,
  finished: true,
  outcome: "won",
  lessons: 2,
  updatedAt: "2026-11-15T12:00:00Z",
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
  it("lists the date, then the player's colour, the result and the lessons, in the games list", () => {
    const text = pageText(
      createElement(Games, { onNewGame: () => {}, onBackToGame: null, onBack: () => {} }),
      (c) =>
        c.setQueryData(finishedGamesQuery.queryKey, [
          game({ id: "g1" }),
          game({ id: "g2", userColour: "b", outcome: "drawn", lessons: 1 }),
          game({ id: "g3", outcome: null, lessons: 0 }),
        ]),
    );
    expect(text).toMatch(
      new RegExp(
        `${WHEN} As White · Won · 2 lessons ${WHEN} As Black · Drawn · 1 lesson ${WHEN} As White · 0 lessons`,
      ),
    );
  });

  it("lists the date, then the player's colour and the result, on a principle's page", () => {
    const data: PrincipleDetailResponse = {
      games: 3,
      progress: null,
      occurrences: [
        { game: game({ id: "g1", userColour: "b", outcome: "lost" }), lessons: [] },
        { game: game({ id: "g2", finished: false, outcome: null }), lessons: [] },
      ],
    };
    const text = pageText(createElement(Principle, { source: "features", id: "hanging" }), (c) =>
      c.setQueryData(principleQuery("features", "hanging").queryKey, data),
    );
    expect(text).toMatch(
      new RegExp(`${WHEN} See the whole game As Black · Lost Your current game Go to your game As White$`),
    );
  });
});
