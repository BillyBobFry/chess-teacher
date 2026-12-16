import type {
  ConfigResponse,
  GameExplanationResponse,
  GameSummary,
  PracticeResponse,
  ProgressResponse,
} from "@chess-teacher/contract";
import { newSession } from "@chess-teacher/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  configQuery,
  finishedGamesQuery,
  gameExplanationQuery,
  practiceQuery,
  progressQuery,
} from "../src/api/queries.ts";
import { GameExplanation } from "../src/components/GameExplanation.tsx";
import { Games } from "../src/components/Games.tsx";
import { Practice } from "../src/components/Practice.tsx";
import { Principle } from "../src/components/Principle.tsx";
import { Progress } from "../src/components/Progress.tsx";

const VOID = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "source",
  "wbr",
]);

/**
 * What each live region (`role="status"`) on the page reads out: its text, less anything hidden
 * from screen readers, as a screen reader finds it in the rendered markup.
 */
function statusesOf(html: string): string[] {
  const statuses: string[] = [];
  // Each open element: whether it is a status, and whether it is hidden from screen readers.
  const open: { status: string[] | null; hidden: boolean }[] = [];
  for (const [, close, name = "", attrs = "", text] of html.matchAll(/<(\/?)([a-z0-9]+)([^>]*)>|([^<]+)/g)) {
    if (text !== undefined) {
      if (open.some((e) => e.hidden)) continue;
      for (const e of open) e.status?.push(text);
      continue;
    }
    if (close) {
      const done = open.pop();
      if (done?.status) statuses.push(done.status.join("").replace(/\s+/g, " ").trim());
      continue;
    }
    if (VOID.has(name) || attrs.endsWith("/")) continue;
    open.push({
      status: /\brole="status"/.test(attrs) ? [] : null,
      hidden: /\baria-hidden(="true")?(\s|$)/.test(attrs),
    });
  }
  return statuses;
}

/** What a page shows with the queries given already answered, and the rest still loading. */
function render(element: ReactElement, answered: [readonly unknown[], unknown][] = []) {
  const client = new QueryClient();
  for (const [key, data] of answered) client.setQueryData(key, data);
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client }, element));
  const text = html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  return { html, statuses: statusesOf(html), text };
}

const GAME: GameSummary = {
  id: "6f1c2a3e-1b2c-4d5e-8f90-123456789abc",
  source: "played",
  mode: "standard",
  userColour: "w",
  moves: 40,
  finished: true,
  outcome: "won",
  opponentRating: 1200,
  lessons: 3,
  rewinds: 1,
  updatedAt: "2026-11-02T10:00:00.000Z",
  playedAt: null,
  playedTimeKnown: false,
  opening: null,
};

describe("Your games while the list loads", () => {
  const games = () =>
    createElement(Games, { onNewGame: () => {}, onBackToGame: null, onBack: () => {}, toast: () => {} });

  it("holds the list's place with a skeleton, read out as loading", () => {
    const { statuses, text } = render(games());
    expect(statuses).toEqual(["Loading…"]);
    expect(text).toContain("Your games");
  });

  it("shows the games, and no skeleton, once they arrive", () => {
    const { statuses, text } = render(games(), [[finishedGamesQuery({}).queryKey, [GAME]]]);
    expect(statuses).toEqual([]);
    expect(text).toContain("3 lessons");
  });
});

describe("Progress while it loads", () => {
  const progress = () => createElement(Progress, { onBack: () => {}, onNewGame: () => {} });

  it("holds the summary, focus and principles' place with a skeleton, read out as loading", () => {
    const { statuses, text } = render(progress());
    expect(statuses).toEqual(["Loading…"]);
    expect(text).not.toContain("Your focus");
  });

  it("shows the focus, and no skeleton, once the progress arrives", () => {
    const data: ProgressResponse = {
      games: 4,
      lessons: 2,
      principles: [
        {
          source: "rule",
          id: "pack/develop",
          title: { "en-GB": "Develop before you attack" },
          lessons: 2,
          foundYourself: 1,
          revealed: 2,
          fixed: 0,
          recentGames: 2,
        },
      ],
      trend: { games: [] },
    };
    const { statuses, text } = render(progress(), [[progressQuery.queryKey, data]]);
    expect(statuses).toEqual([]);
    expect(text).toContain("Your focus");
    expect(text).toContain("Develop before you attack");
  });
});

describe("Practice while its positions load", () => {
  const practice = () =>
    createElement(Practice, {
      frame: (layout: "page" | "game", view) => createElement("div", { "data-layout": layout }, view),
      onNewGame: () => {},
      onBackToGame: null,
      onProgress: () => {},
    });

  it("shows a game screen's skeleton: the board's place, read out as loading, beside the panel", () => {
    const { html, statuses, text } = render(practice());
    expect(statuses).toEqual(["Loading…"]);
    // The layout a position comes in, so the board doesn't jump when it arrives.
    expect(html).toContain('data-layout="game"');
    expect(html).toContain('aria-label="Practice"');
    expect(text).toContain("Practice");
  });

  it("shows what there is to practise, and no skeleton, once it arrives", () => {
    const data: PracticeResponse = { items: [], positions: 0, nextDue: null };
    const { statuses, text } = render(practice(), [[practiceQuery.queryKey, data]]);
    expect(statuses).toEqual([]);
    expect(text).toContain("Nothing to practise yet.");
  });
});

describe("A principle's page while it loads", () => {
  const principle = () => createElement(Principle, { source: "rule", id: "pack/develop" });

  it("holds the stats' and lessons' place with a skeleton, read out as loading", () => {
    const { statuses, text } = render(principle());
    expect(statuses).toEqual(["Loading…"]);
    expect(text).not.toContain("None of your recent games");
  });

  it("holds a rule's heading's line with a bar until its title arrives", () => {
    const { html } = render(principle());
    expect(html).not.toContain("<h1");
    expect(html).toMatch(/<div aria-hidden="true"><div class="[^"]*text-\[2em\]/);
  });
});

describe("Explain this game while the stored explanation loads", () => {
  const CONFIG: ConfigResponse = {
    googleEnabled: false,
    llmEnabled: true,
    signupMode: "open",
  };
  const GAME_ID = GAME.id;
  const explanation = () =>
    createElement(GameExplanation, {
      gameId: GAME_ID,
      state: newSession({ userColour: "w" }),
      onShowMove: () => {},
    });

  it("holds the place of the usual offer under its heading, read out once as loading", () => {
    const { statuses, text } = render(explanation(), [[configQuery.queryKey, CONFIG]]);
    expect(statuses).toEqual(["Loading…"]);
    expect(text).toContain("Your coach on this game");
    expect(text).not.toContain("Explain this game");
    // The offer's shape (its words and a button), not a written explanation's coach box.
    expect(text.replace("Your coach on this game", "")).not.toContain("Your coach");
  });

  it("offers the explanation, and no skeleton, once none is stored", () => {
    const none: GameExplanationResponse = {
      status: "none",
      lessons: [],
      notes: [],
      coachedGamesRemaining: 29,
      canRegenerate: false,
    };
    const { statuses, html } = render(explanation(), [
      [configQuery.queryKey, CONFIG],
      [gameExplanationQuery(GAME_ID).queryKey, none],
    ]);
    expect(statuses).toEqual([]);
    expect(html).toMatch(/<button[^>]*>[^<]*Explain this game[^<]*<\/button>/);
  });
});
