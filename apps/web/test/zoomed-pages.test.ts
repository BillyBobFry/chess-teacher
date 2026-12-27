import type {
  PrincipleDetailResponse,
  PrincipleGame,
  ProgressGames,
  ProgressResponse,
  TrendGame,
} from "@chess-teacher/contract";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { playerSettingsQuery, principleQuery, progressQuery } from "../src/api/queries.ts";
import { Principle } from "../src/components/Principle.tsx";
import { Progress } from "../src/components/Progress.tsx";
import { gamesSearch } from "../src/lib/chart-zoom.ts";
import { ChartZoom } from "../src/ui/ChartZoom.tsx";
import { shownLesson } from "./lesson-fixture.ts";

// A static render has no address bar: the zoom the page's URL would name.
const url = vi.hoisted(() => ({ search: "" }));
vi.mock(import("../src/lib/router.ts"), async (original) => ({
  ...(await original()),
  useSearch: () => url.search,
}));
afterEach(() => {
  url.search = "";
});

function render(
  element: ReactElement,
  answers: [readonly unknown[], unknown][] = [],
  failed?: readonly unknown[],
) {
  const client = new QueryClient({ defaultOptions: { queries: { retryOnMount: false } } });
  for (const [key, data] of answers) client.setQueryData(key, data);
  if (failed)
    client
      .getQueryCache()
      .build(client, { queryKey: failed })
      .setState({ status: "error", error: new Error("offline"), fetchStatus: "idle" });
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client }, element));
  const text = html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  return { html, text };
}

const IN = "Zoom in to fewer games";
const OUT = "Zoom out to more games";
/** Whether a button with this name is there, and can be pressed. */
function buttonState(html: string, name: string): "enabled" | "disabled" | "missing" {
  const tag = [...html.matchAll(/<button[^>]*>/g)].map(([t]) => t).find((t) => t.includes(`"${name}"`));
  if (!tag) return "missing";
  return / disabled=""/.test(tag) ? "disabled" : "enabled";
}
const zoomOf = (html: string) => ({ in: buttonState(html, IN), out: buttonState(html, OUT) });

describe("A chart's zoom buttons", () => {
  const zoom = (steps: { in: ProgressGames | null; out: ProgressGames | null }, games = 50) =>
    render(createElement(ChartZoom, { games, steps, onZoom: () => {} }));

  it("say how many games are shown, between a way in and a way out", () => {
    const { html, text } = zoom({ in: 20, out: 100 });
    expect(text).toContain("50 games");
    expect(zoomOf(html)).toEqual({ in: "enabled", out: "enabled" });
    expect(html).toContain('aria-label="Games shown"');
    expect(zoom({ in: null, out: null }, 1).text).toMatch(/\b1 game(?!s)/);
  });

  it("are disabled where there is nowhere further to go", () => {
    expect(zoomOf(zoom({ in: null, out: 20 }).html)).toEqual({ in: "disabled", out: "enabled" });
    expect(zoomOf(zoom({ in: 100, out: null }).html)).toEqual({ in: "enabled", out: "disabled" });
  });
});

const id = (i: number) => `6f1c2a3e-1b2c-4d5e-8f90-${String(i).padStart(12, "0")}`;
const date = "2026-12-01T12:00:00.000Z";
const RULE = { source: "rule", id: "pack/develop" } as const;
const counts = (lessons: number) => ({
  ...RULE,
  title: { "en-GB": "Develop before you attack" },
  lessons,
  fixed: 0,
  recentGames: 0,
});

describe("The progress page, zoomed", () => {
  const scored = (n: number): TrendGame[] =>
    Array.from({ length: n }, (_, i) => ({
      id: id(i),
      source: "lichess",
      date,
      outcome: "won",
      opponentRating: 1400,
      loss: 2,
      rewinds: 0,
      takebacks: 0,
      lessons: 0,
      lessonsFixed: 0,
      lossWithUndone: 2,
    }));
  const page = (window: ProgressGames, games: number, lessons: number, scoredGames = 0) => {
    url.search = gamesSearch(window);
    const data: ProgressResponse = {
      games,
      lessons,
      principles: lessons > 0 ? [counts(lessons)] : [],
      trend: { games: scored(scoredGames) },
    };
    return render(createElement(Progress, { onBack: () => {}, onNewGame: () => {} }), [
      [progressQuery(window).queryKey, data],
    ]);
  };

  it("keeps a pinch from the axis, as from the plot, from zooming the browser's page", () => {
    // The plot's track, and the axis's column beside it.
    expect(page(50, 50, 3, 20).html.match(/class="[^"]*\btouch-none\b/g)).toHaveLength(2);
  });

  it("shows the figures of the games the URL's zoom loads", () => {
    const { html, text } = page(100, 100, 7, 90);
    expect(text).toContain("7 lessons across your last 100 games.");
    expect(text).toContain("Latest 45 games with move marks:");
    // Every game loaded, those without a score too.
    expect(text).toMatch(/(?<!last )100 games/);
    expect(zoomOf(html)).toEqual({ in: "enabled", out: "enabled" });
  });

  it("can zoom back out with too few scored games for a chart", () => {
    for (const lessons of [0, 3]) {
      const { html } = page(10, 10, lessons, 2);
      expect(html).not.toContain('type="range"');
      expect(zoomOf(html)).toEqual({ in: "disabled", out: "enabled" });
    }
  });

  it("points to zooming out, not to a new game, while the games zoomed to have too few move marks", () => {
    const { text } = page(10, 10, 3, 2);
    expect(text).toContain(
      "Too few of the games shown have move marks for a trend. Zoom out to show more games.",
    );
    expect(text).not.toMatch(/Play \d/);
    expect(text).not.toContain("New game");
  });

  it("offers a new game too from the usual zoom out, as older games are the likeliest to lack move marks", () => {
    for (const window of [50, 100] as const) {
      const { text } = page(window, window, 3, 2);
      expect(text).toContain(
        "Too few of the games shown have move marks for a trend. Zoom out to show more games.",
      );
      expect(text.match(/New game/g)).toHaveLength(1);
    }
    // With no lesson either, still only once.
    expect(page(50, 50, 0, 2).text.match(/New game/g)).toHaveLength(1);
  });

  it("offers a new game, and doesn't point to zooming out, at the furthest zoom", () => {
    const { text } = page(200, 200, 3, 2);
    expect(text).toContain("Too few of the games shown have move marks for a trend.");
    expect(text).not.toContain("Zoom out to show");
    expect(text.match(/New game/g)).toHaveLength(1);
  });

  it("asks for more games once every game is shown", () => {
    const { text } = page(20, 12, 3, 2);
    expect(text).toContain("Play 1 more game with move marks and a trend appears here.");
    expect(text).toContain("New game");
    expect(text).not.toContain("Too few");
  });

  it("doesn't say there is nothing yet when only the games zoomed to have no lesson", () => {
    const { text } = page(10, 10, 0, 5);
    expect(text).toContain("No lessons in your last 10 games.");
    expect(text).not.toContain("Nothing yet.");
    expect(text).not.toContain("New game");
    // Fewer games than asked for: those are all of them.
    expect(page(50, 9, 0, 5).text).toContain("Nothing yet.");
  });

  it("opens a principle at the same zoom", () => {
    expect(page(200, 200, 3).html).toContain("pack%2Fdevelop?games=200");
    expect(page(50, 50, 3).html).not.toContain("?games=");
  });
});

describe("A principle's page, zoomed", () => {
  const lesson = shownLesson("4k3/8/8/8/8/8/4P3/4K3 w - - 0 1", "e2e3", "e2e4");
  const occurrence: PrincipleGame = {
    game: {
      id: id(0),
      source: "played",
      mode: "standard",
      userColour: "w",
      moves: 40,
      finished: true,
      outcome: "won",
      opponentRating: 1200,
      lessons: 1,
      rewinds: 0,
      updatedAt: date,
      playedAt: null,
      playedTimeKnown: false,
      opening: null,
    },
    lessons: [{ lesson, played: [], onGameLine: true }],
    disabledLessons: [],
  };
  const detail = (games: number, withLesson: boolean): PrincipleDetailResponse => ({
    games,
    progress: withLesson ? counts(1) : null,
    occurrences: withLesson ? [occurrence] : [],
    perGame: Array.from({ length: games }, (_, i) => ({
      id: id(i),
      date,
      outcome: "won",
      count: withLesson && i === 0 ? 1 : 0,
    })),
  });
  const page = (
    window: ProgressGames,
    answers: [ProgressGames, PrincipleDetailResponse][],
    failed?: ProgressGames,
  ) => {
    url.search = gamesSearch(window);
    return render(
      createElement(Principle, RULE),
      [
        [playerSettingsQuery.queryKey, { disabledLessons: [] }],
        ...answers.map(([games, data]): [readonly unknown[], unknown] => [
          principleQuery(RULE.source, RULE.id, games).queryKey,
          data,
        ]),
      ],
      failed && principleQuery(RULE.source, RULE.id, failed).queryKey,
    );
  };
  const PRACTISE = "Practise this lesson";

  it("keeps its title, practice and zoom when the games zoomed to have none of its lessons", () => {
    const { html, text } = page(10, [
      [10, detail(10, false)],
      [50, detail(50, true)],
    ]);
    expect(html).toMatch(/<h1[^>]*>Develop before you attack<\/h1>/);
    expect(text).toContain(PRACTISE);
    expect(text).toContain("10 games");
    expect(zoomOf(html)).toEqual({ in: "disabled", out: "enabled" });
  });

  it("doesn't offer practice for a lesson only games beyond practice's 50 have", () => {
    const { text } = page(200, [
      [200, detail(200, true)],
      [50, detail(50, false)],
    ]);
    expect(text).toContain("Lessons per game, last 200");
    expect(text).not.toContain(PRACTISE);
  });

  const HELD = /<div[^>]*class="[^"]*h-11 w-44/;

  it("holds the practise button's place until practice's own games are read", () => {
    const waiting = page(100, [[100, detail(100, true)]]);
    expect(waiting.html).toMatch(HELD);
    expect(waiting.text).not.toContain(PRACTISE);
    expect(waiting.text).toContain("Lessons per game, last 100");
    const read = page(100, [
      [100, detail(100, true)],
      [50, detail(50, true)],
    ]);
    expect(read.html).not.toMatch(HELD);
    expect(read.text).toContain(PRACTISE);
  });

  it("says when practice's own games didn't load, and keeps the page", () => {
    const { html, text } = page(100, [[100, detail(100, true)]], 50);
    expect(html).toContain('role="alert"');
    expect(text).toContain(
      "Couldn't check whether you can practise this lesson. Check your connection and try again. Try again",
    );
    expect(html).not.toMatch(HELD);
    expect(text).toContain("Lessons per game, last 100");
    expect(zoomOf(html)).toEqual({ in: "enabled", out: "enabled" });
  });

  it("shows the zoom with one or two games", () => {
    for (const games of [1, 2])
      expect(zoomOf(page(50, [[50, detail(games, true)]]).html)).toEqual({ in: "disabled", out: "disabled" });
  });
});
