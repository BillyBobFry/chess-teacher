import {
  PROGRESS_GAMES,
  type GameOutcome,
  type PrincipleDetailResponse,
  type ProgressResponse,
  type TrendGame,
} from "@chess-teacher/contract";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { principleQuery, progressQuery } from "../src/api/queries.ts";
import { Principle } from "../src/components/Principle.tsx";
import { Progress } from "../src/components/Progress.tsx";
import { axisScale, rollingAverage, TREND_WINDOW } from "../src/lib/trend.ts";

/** What a page shows with its query answered: its text, and its markup for roles and links. */
function render(element: ReactElement, key: readonly unknown[], data: unknown) {
  const client = new QueryClient();
  client.setQueryData(key, data);
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client }, element));
  const text = html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  return { html, text };
}

const id = (i: number) => `6f1c2a3e-1b2c-4d5e-8f90-${String(i).padStart(12, "0")}`;
/** Games a day apart in December 2026, at noon so no time zone moves their day. */
const day = (i: number) => new Date(Date.UTC(2026, 11, 1 + i, 12)).toISOString();

const trendGames = (losses: number[], dates = losses.map((_, i) => day(i))): TrendGame[] =>
  losses.map((loss, i) => ({
    id: id(i),
    source: "played",
    date: dates[i] ?? day(i),
    opponentRating: 1400,
    outcome: "won",
    loss,
    rewinds: 0,
    takebacks: 0,
    lessons: 0,
    lessonsFixed: 0,
    lossWithUndone: loss,
  }));

const progress = (games: TrendGame[], lessons = 2): ProgressResponse => ({
  games: Math.max(games.length, 1),
  lessons,
  principles:
    lessons > 0
      ? [
          {
            source: "rule",
            id: "pack/develop",
            title: { "en-GB": "Develop before you attack" },
            lessons,
            fixed: 0,
            recentGames: 1,
          },
        ]
      : [],
  trend: { games },
});

/** The marks a chart draws, oldest game first: how each game ended, and which one is picked. */
const marks = (html: string) =>
  [...html.matchAll(/<span[^>]*data-result="(\w+)"[^>]*>/g)].map(([tag, result]) =>
    tag.includes("data-picked") ? `${result} (picked)` : result,
  );
/** What a chart's key says, in words. */
const chartKey = (html: string) =>
  [
    ...(/<ul[^>]*aria-label="How each game ended"[^>]*>(.*?)<\/ul>/.exec(html)?.[1] ?? "").matchAll(
      /<li.*?<\/li>/g,
    ),
  ].map(([item]) => item.replace(/<[^>]+>/g, ""));
/** The paths a chart draws, in order: each one's points, and where it is in the markup. */
const paths = (html: string) =>
  [...html.matchAll(/<path[^>]*>/g)].map((match) => ({
    at: match.index,
    tag: match[0],
    points: (/ d="M([^"]*)"/.exec(match[0])?.[1] ?? "").split(" L").map((p) => p.split(" ").map(Number)),
  }));
/** Where the first and last of a chart's marks are in its markup. */
const marksAt = (html: string) => {
  const at = [...html.matchAll(/<span[^>]*data-result=/g)].map((match) => match.index);
  return { first: Math.min(...at), last: Math.max(...at) };
};
const OUTCOMES: (GameOutcome | null)[] = ["won", "lost", "drawn", "ended", null];

const page = () => createElement(Progress, { onBack: () => {}, onNewGame: () => {} });
const newGameButtons = (html: string) => html.match(/<button[^>]*>New game<\/button>/g) ?? [];

describe("How your moves are changing, on the progress page", () => {
  it("compares the last 10 games with the 10 before, in words, and shows the latest game", () => {
    const losses = [9, 9, ...Array<number>(10).fill(5), ...Array<number>(9).fill(3), 3];
    const { html, text } = render(page(), progressQuery.queryKey, progress(trendGames(losses)));
    expect(text).toContain("How your moves are changing");
    expect(text).toContain(
      "Last 10 games: 3.0 points lost per move. The 10 before that: 5.0. Better by 2.0.",
    );
    expect(text).toContain("Lower is better");
    // The latest game is picked to start with, and its review is a link away.
    expect(text).toContain("Game 22 of 22, 22 Dec, rated 1400");
    expect(text).toContain("Lost 3.0 points per move");
    expect(html).toContain(`href="/games/${id(21)}"`);
    expect(text).toContain("Review this game");
    expect(html).toContain('aria-label="Points lost per move in each game"');
    expect(text).toContain("Games before the move marks aren't included.");
  });

  it("says when the last 10 games were worse, or about the same", () => {
    const before = Array<number>(10).fill(2);
    const worse = render(
      page(),
      progressQuery.queryKey,
      progress(trendGames([...before, ...Array<number>(10).fill(2.44)])),
    );
    expect(worse.text).toContain(
      "Last 10 games: 2.4 points lost per move. The 10 before that: 2.0. Worse by 0.4.",
    );
    const same = render(
      page(),
      progressQuery.queryKey,
      progress(trendGames([...before, ...Array<number>(10).fill(2.04)])),
    );
    expect(same.text).toContain(
      "Last 10 games: 2.0 points lost per move. The 10 before that: 2.0. About the same.",
    );
  });

  it("shows a game against an opponent with no rating by its place and date", () => {
    const games = trendGames([2, 3, 4]).map((g) => ({ ...g, opponentRating: null }));
    const { text } = render(page(), progressQuery.queryKey, progress(games));
    expect(text).toContain("Game 3 of 3, 3 Dec Won Lost 4.0 points per move");
    expect(text).not.toContain("rated");
  });

  it("names the ends of the chart by game, not by date", () => {
    const { text } = render(page(), progressQuery.queryKey, progress(trendGames([2, 3, 4])));
    expect(text).toContain("Oldest game Latest game");
    // The first game's date is nowhere: only the picked game, the latest, is dated.
    expect(text).not.toContain("1 Dec");
  });

  it("dates the picked game without the year, unless the games span more than one", () => {
    const twoYears = trendGames([2, 3, 4], [day(0), day(20), day(40)]);
    const { text } = render(page(), progressQuery.queryKey, progress(twoYears));
    expect(text).toContain("Game 3 of 3, 10 Jan 2027, rated 1400");
  });

  it("draws the rolling average from 11 games, when it has a second point", () => {
    const ten = render(page(), progressQuery.queryKey, progress(trendGames(Array<number>(10).fill(2))));
    expect(ten.text).toContain("2.0 points lost per move over 10 games.");
    expect(ten.html).not.toContain("<path");
    const eleven = render(page(), progressQuery.queryKey, progress(trendGames(Array<number>(11).fill(2))));
    expect(eleven.html).toContain("<path");
  });

  it("draws the average's line under the dots", () => {
    const { html } = render(page(), progressQuery.queryKey, progress(trendGames(Array<number>(11).fill(2))));
    const lines = paths(html);
    expect(lines).toHaveLength(1);
    for (const { at } of lines) expect(at).toBeLessThan(marksAt(html).first);
  });

  it("gives the average over a few games, with no comparison", () => {
    const { text } = render(page(), progressQuery.queryKey, progress(trendGames([2, 3, 4.6])));
    expect(text).toContain("3.2 points lost per move over 3 games.");
    expect(text).not.toContain("Last 10 games");
  });

  it("says how many more games a trend needs, with New game as the way to play them", () => {
    const { html, text } = render(page(), progressQuery.queryKey, progress(trendGames([2, 3])));
    expect(text).toContain("Play 1 more game with move marks and a trend appears here.");
    expect(newGameButtons(html)).toHaveLength(1);
    expect(html).not.toContain('role="slider"');
  });

  it("shows the trend with no lessons yet, and New game only once", () => {
    const none = render(page(), progressQuery.queryKey, progress([], 0));
    expect(none.text).toContain("Nothing yet.");
    expect(none.text).toContain("Play 3 games with move marks and a trend appears here.");
    expect(newGameButtons(none.html)).toHaveLength(1);

    // Games without a lesson still have a score.
    const some = render(page(), progressQuery.queryKey, progress(trendGames([1, 1, 1]), 0));
    expect(some.text).toContain("1.0 points lost per move over 3 games.");
    expect(newGameButtons(some.html)).toHaveLength(1);
  });
});

describe("How each game ended, on the progress page's chart", () => {
  const ended = (outcomes: (GameOutcome | null)[]) =>
    trendGames(outcomes.map(() => 2)).map((g, i) => ({ ...g, outcome: outcomes[i] ?? null }));

  it("marks each game by its result, the picked one too, with a key in words", () => {
    const { html } = render(page(), progressQuery.queryKey, progress(ended([...OUTCOMES, "lost"])));
    // A game stopped early, or with no outcome, has no result.
    expect(marks(html)).toEqual(["won", "lost", "drawn", "none", "none", "lost (picked)"]);
    expect(chartKey(html)).toEqual(["Won", "Lost", "Drawn", "No result"]);
  });

  it("leaves No result out of the key when every game has one", () => {
    const { html } = render(page(), progressQuery.queryKey, progress(ended(["won", "won", "won"])));
    expect(chartKey(html)).toEqual(["Won", "Lost", "Drawn"]);
  });

  it.each([
    ["won", "Won"],
    ["lost", "Lost"],
    ["drawn", "Drawn"],
    ["ended", "No result"],
  ] as const)("says in words that the picked game was %s", (outcome, words) => {
    const { text } = render(page(), progressQuery.queryKey, progress(ended(["won", "won", outcome])));
    expect(text).toContain(`Game 3 of 3, 3 Dec, rated 1400 ${words} Lost 2.0 points per move`);
  });

  it("keeps the ring on a game that went back, whatever its result", () => {
    const games = ended(["lost", "ended", "won"]).map((g, i) => ({ ...g, takebacks: i < 2 ? 1 : 0 }));
    const { html } = render(page(), progressQuery.queryKey, progress(games));
    expect(marks(html)).toEqual(["lost", "none", "won (picked)"]);
    expect(html.match(/data-mark="went-back"/g)).toHaveLength(2);
  });
});

describe("How the player went back in each game, on the progress page", () => {
  /** Three games: the middle one rewound and took back, the latest picked to start with. */
  const games = (latest: Partial<TrendGame>): TrendGame[] => {
    const [a, b, c] = trendGames([2, 3, 1.5]);
    if (!a || !b || !c) throw new Error("expected three games");
    return [a, { ...b, rewinds: 1, takebacks: 4 }, { ...c, ...latest }];
  };
  const rings = (html: string) => html.match(/data-mark="went-back"/g) ?? [];

  it("says how the picked game went: rewinds, take-backs, lessons and the loss with undone moves", () => {
    const latest = { rewinds: 2, takebacks: 3, lessons: 2, lessonsFixed: 1, lossWithUndone: 4.5 };
    const { text } = render(page(), progressQuery.queryKey, progress(games(latest)));
    expect(text).toContain("Lost 1.5 points per move");
    expect(text).toContain("Rewinds 2");
    expect(text).toContain("Undos 3");
    expect(text).toContain("Lessons 2 shown, 1 fixed");
    expect(text).toContain("Points lost per move including undone moves 4.5");
  });

  it("says what a game saved before take-backs were counted didn't record", () => {
    const { text } = render(
      page(),
      progressQuery.queryKey,
      progress(games({ rewinds: 1, takebacks: null, lossWithUndone: null })),
    );
    expect(text).toContain("Rewinds 1");
    expect(text).toContain("Undos Not recorded");
    expect(text).toContain("Points lost per move including undone moves Not recorded");
  });

  it("leaves out what an imported game can't have: rewinds, undos, lessons shown and undone moves", () => {
    const { text } = render(page(), progressQuery.queryKey, progress(games({ source: "lichess" })));
    expect(text).toContain("Lost 1.5 points per move");
    expect(text).toContain("Review this game");
    for (const row of ["Rewinds", "Undos", "Lessons 0 shown", "including undone moves"])
      expect(text).not.toContain(row);
  });

  it("rings the games that went back, and says so in words", () => {
    const { html, text } = render(page(), progressQuery.queryKey, progress(games({ takebacks: 1 })));
    expect(rings(html)).toHaveLength(2);
    expect(text).toContain("A ring means rewinds or undos were recorded.");
  });

  it("has no rings, and no key for them, when no game went back", () => {
    const { html, text } = render(page(), progressQuery.queryKey, progress(trendGames([2, 3, 4])));
    expect(rings(html)).toHaveLength(0);
    expect(text).not.toContain("A ring means");
  });
});

describe("Lessons per game, on a principle's page", () => {
  const detail = (counts: number[], outcomes: (GameOutcome | null)[] = []): PrincipleDetailResponse => ({
    games: counts.length,
    progress: {
      source: "rule",
      id: "pack/develop",
      title: { "en-GB": "Develop before you attack" },
      lessons: counts.reduce((a, b) => a + b, 0),
      fixed: 0,
      recentGames: 1,
    },
    occurrences: [],
    perGame: counts.map((count, i) => ({ id: id(i), date: day(i), outcome: outcomes[i] ?? null, count })),
  });
  const principle = () => createElement(Principle, { source: "rule", id: "pack/develop" });
  const key = principleQuery("rule", "pack/develop").queryKey;
  const bars = (html: string) => html.match(/data-mark="bar"/g) ?? [];

  it("compares the older half of the games with the newer, and shows the latest game", () => {
    const { html, text } = render(principle(), key, detail([2, 1, 2, 1, 0, 1, 0, 0]));
    expect(text).toContain("Lessons per game, last 8");
    expect(text).toContain("Was 1.5 a game, now 0.3.");
    expect(text).toContain("Game 8 of 8, 8 Dec: 0 lessons");
    expect(html).toContain('aria-label="Lessons on this in each game"');
  });

  it("names the ends of the chart by game, so games on one day don't read as one", () => {
    const sameDay = detail([1, 0, 2]);
    const { text } = render(principle(), key, {
      ...sameDay,
      perGame: sameDay.perGame.map((g) => ({ ...g, date: day(2) })),
    });
    expect(text).toContain("Oldest game Latest game");
    expect(text).toContain("Game 3 of 3, 3 Dec: 2 lessons");
  });

  it("marks each game by its result, one with no lesson too, with a key in words", () => {
    const { html, text } = render(principle(), key, detail([1, 0, 2, 1, 3], OUTCOMES));
    expect(marks(html)).toEqual(["won", "lost", "drawn", "none", "none (picked)"]);
    expect(chartKey(html)).toEqual(["Won", "Lost", "Drawn", "No result"]);
    expect(text).toContain("Game 5 of 5, 5 Dec: 3 lessons No result");
  });

  it("says in words how the picked game ended", () => {
    const { text } = render(principle(), key, detail([1, 0, 2], ["won", "won", "lost"]));
    expect(text).toContain("Game 3 of 3, 3 Dec: 2 lessons Lost");
  });

  it("says one lesson in the singular", () => {
    const { text } = render(principle(), key, detail([0, 0, 1]));
    expect(text).toMatch(/Game 3 of 3, 3 Dec: 1 lesson(?!s)/);
  });

  it("draws a bar for each of 30 games", () => {
    const { html, text } = render(principle(), key, detail(Array<number>(30).fill(1)));
    expect(text).toContain("Lessons per game, last 30");
    expect(bars(html)).toHaveLength(30);
  });

  it("draws the rolling average from 11 games, when it has a second point", () => {
    const ten = render(principle(), key, detail(Array<number>(10).fill(1)));
    expect(bars(ten.html)).toHaveLength(10);
    expect(ten.html).not.toContain("<path");
    // The last 10 games' mean falls from 2 to 1.6, on an axis from 0 to 5.
    const counts = [4, 0, 3, 1, 2, 0, 4, 1, 3, 2, 0, 0];
    const { html } = render(principle(), key, detail(counts));
    const { max } = axisScale(4, true);
    expect(max).toBe(5);
    const expected = rollingAverage(counts, TREND_WINDOW).flatMap((v, i) =>
      v === null ? [] : [[i, 1 - v / max]],
    );
    expect(expected).toHaveLength(3);
    const lines = paths(html);
    expect(lines).toHaveLength(2);
    for (const { points } of lines) {
      expect(points).toEqual(expected);
      const [game, down] = points.at(-1) ?? [];
      expect(game).toBe(11);
      expect(down).toBeCloseTo(1 - 1.6 / 5);
    }
  });

  it("draws the average's line over the bars, on a halo of the background", () => {
    const { html } = render(principle(), key, detail(Array<number>(11).fill(1)));
    const lines = paths(html);
    expect(lines.map(({ tag }) => /stroke-(?:canvas|fg-muted)/.exec(tag)?.[0])).toEqual([
      "stroke-canvas",
      "stroke-fg-muted",
    ]);
    for (const { at } of lines) expect(at).toBeGreaterThan(marksAt(html).last);
  });

  it("shows every game the server counts, and no more", () => {
    const { html, text } = render(
      principle(),
      key,
      detail([...Array<number>(5).fill(3), ...Array<number>(PROGRESS_GAMES).fill(1)]),
    );
    expect(PROGRESS_GAMES).toBe(50);
    expect(text).toContain("Lessons per game, last 50");
    expect(bars(html)).toHaveLength(50);
    expect(text).toContain("About 1.0 a game, no change.");
    expect(text).not.toContain("Was ");
  });

  it("counts the lessons in a few games, with no comparison", () => {
    const { text } = render(principle(), key, detail([0, 2, 1]));
    expect(text).toContain("3 lessons in 3 games.");
    expect(text).not.toContain("Was ");
  });
});
