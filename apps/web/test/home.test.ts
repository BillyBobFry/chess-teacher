import type {
  GameSummary,
  PracticeSummaryResponse,
  PrincipleDetailResponse,
  ProgressResponse,
} from "@chess-teacher/contract";
import { QueryClient, QueryClientProvider, QueryObserver } from "@tanstack/react-query";
import { createElement, isValidElement, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  finishedGamesQuery,
  practiceSummaryQuery,
  principleQuery,
  progressQuery,
} from "../src/api/queries.ts";
import { ErrorAlert } from "../src/components/ErrorAlert.tsx";
import { GameLoadFailed, Home, type HomeGame } from "../src/components/Home.tsx";
import { focusOf, focusTrend, hasFailed, homeState, settled } from "../src/lib/home.ts";
import { m } from "../src/paraglide/messages.js";
import { Button } from "../src/ui/Button.tsx";

const GAME: HomeGame = { opponentRating: 1400, colour: "b", moveNumber: 12 };

const perGame = (...counts: number[]) => counts.map((count) => ({ count }));

describe("what Home offers first", () => {
  it("is the game in progress, even with positions to practise", () => {
    expect(homeState({ game: "inProgress", due: 6 })).toEqual({ kind: "resume" });
    expect(homeState({ game: "inProgress", due: 0 })).toEqual({ kind: "resume" });
  });

  it("is practice when no game is in progress and a position is due", () => {
    expect(homeState({ game: "none", due: 6 })).toEqual({ kind: "practice", due: 6 });
    expect(homeState({ game: "none", due: 1 })).toEqual({ kind: "practice", due: 1 });
  });

  it("is a new game when there is nothing to go on with", () => {
    expect(homeState({ game: "none", due: 0 })).toEqual({ kind: "new" });
  });

  it("is nothing when the game in progress didn't load, as there may be one", () => {
    expect(homeState({ game: "unknown", due: 0 })).toEqual({ kind: "unknown" });
    expect(homeState({ game: "unknown", due: 6 })).toEqual({ kind: "unknown" });
  });
});

describe("the positions ready, in words", () => {
  it.each([
    [1, "1 position from your own games is ready."],
    [6, "6 positions from your own games are ready."],
  ])("for %i", (count, line) => {
    expect(m.home_practice_ready({ count }, { locale: "en-GB" })).toBe(line);
  });

  it("aren't counted on the button, as one session may not have them all", () => {
    expect(m.home_practice_start({}, { locale: "en-GB" })).toBe("Practise now");
    expect(m.home_practice_start({}, { locale: "en-US" })).toBe("Practice now");
  });
});

describe("the direction of the focus", () => {
  it("compares the older half of the games with the newer", () => {
    expect(focusTrend(perGame(2, 2, 2, 2, 1, 1, 1, 1))).toBe("less");
    expect(focusTrend(perGame(0, 0, 0, 0, 1, 1, 1, 1))).toBe("more");
    expect(focusTrend(perGame(1, 0, 1, 0, 0, 1, 0, 1))).toBe("same");
  });

  it("claims none with too few games to compare", () => {
    expect(focusTrend(perGame(3, 2, 1, 0))).toBeNull();
    expect(focusTrend([])).toBeNull();
  });
});

const RULE = "chess-teacher/opening/early_queen";
const progress = (lessons: number): ProgressResponse => ({
  games: 8,
  lessons,
  principles:
    lessons === 0
      ? []
      : [
          {
            source: "rule",
            id: RULE,
            title: { "en-GB": "Develop before the queen" },
            lessons,
            fixed: 0,
            recentGames: 1,
          },
        ],
  trend: { games: [] },
});

describe("the focus", () => {
  it("is the lesson that came up most, once it has come up again", () => {
    expect(focusOf(progress(2), "en-GB")?.title).toBe("Develop before the queen");
    expect(focusOf(progress(1), "en-GB")).toBeNull();
    expect(focusOf(progress(0), "en-GB")).toBeNull();
  });

  it("passes over a lesson this version of the app doesn't know", () => {
    const unknown = { source: "rule", id: "pack/gone", lessons: 5, fixed: 0, recentGames: 1 } as const;
    const { principles, ...rest } = progress(2);
    expect(focusOf({ ...rest, principles: [unknown, ...principles] }, "en-GB")?.progress.id).toBe(RULE);
  });
});

const finished = (id: string, over: Partial<GameSummary> = {}): GameSummary => ({
  id,
  source: "played",
  mode: "standard",
  userColour: "w",
  moves: 40,
  finished: true,
  outcome: "won",
  opponentRating: 1400,
  lessons: 3,
  rewinds: 0,
  updatedAt: "2026-11-02T10:00:00.000Z",
  playedAt: null,
  playedTimeKnown: false,
  opening: null,
  ...over,
});

interface Answers {
  due?: number;
  games?: GameSummary[];
  progress?: ProgressResponse;
  perGame?: number[];
  /** Failed on an earlier visit, so asked for again as Home opens. */
  failedBefore?: "due" | "games";
}

/** What Home is told beside the server's answers. */
type Props = Partial<Pick<ComponentProps<typeof Home>, "load" | "error" | "starting">>;

/** Home with these answers from the server, and the rest still loading. */
function render(answers: Answers, game: HomeGame | null = null, props: Props = {}) {
  const client = new QueryClient();
  const { due, games } = answers;
  if (due !== undefined) client.setQueryData<PracticeSummaryResponse>(practiceSummaryQuery.queryKey, { due });
  if (games) client.setQueryData<GameSummary[]>(finishedGamesQuery({}).queryKey, games);
  if (answers.progress) client.setQueryData<ProgressResponse>(progressQuery().queryKey, answers.progress);
  if (answers.perGame)
    client.setQueryData<PrincipleDetailResponse>(principleQuery("rule", RULE).queryKey, {
      games: answers.perGame.length,
      progress: null,
      occurrences: [],
      perGame: answers.perGame.map((count, i) => ({
        id: String(i),
        date: "2026-11-02T10:00:00.000Z",
        outcome: "won",
        count,
      })),
    });
  if (answers.failedBefore) {
    const { queryKey } = answers.failedBefore === "due" ? practiceSummaryQuery : finishedGamesQuery({});
    client
      .getQueryCache()
      .build(client, { queryKey })
      .setState({ status: "error", error: new TypeError("offline"), errorUpdateCount: 1 });
  }
  return read(
    createElement(
      QueryClientProvider,
      { client },
      createElement(Home, {
        load: "loaded",
        onRetryLoad: () => {},
        game,
        error: null,
        onDismissError: () => {},
        starting: false,
        onResume: () => {},
        onNewGame: () => {},
        onStart: () => {},
        ...props,
      }),
    ),
  );
}

/** What a player finds in the markup. */
function read(element: ReactElement) {
  const html = renderToStaticMarkup(element);
  const strip = (s: string) =>
    s
      .replace(/<[^>]+>/g, " ")
      .replace(/&#x27;/g, "'")
      .replace(/\s+/g, " ")
      .trim();
  const all = (tag: RegExp) => [...html.matchAll(tag)].map(([, inner = ""]) => strip(inner));
  return {
    text: strip(html),
    h1: all(/<h1[^>]*>(.*?)<\/h1>/g),
    h2: all(/<h2[^>]*>(.*?)<\/h2>/g),
    loading: /role="status"/.test(html),
    alerts: all(/<div role="alert"[^>]*>(.*?)<\/div>/g),
    /** Each button's name, and whether it is waiting for what it started. */
    buttons: [...html.matchAll(/<button([^>]*)>(.*?)<\/button>/g)].map(([, attrs = "", inner = ""]) => ({
      name: strip(inner),
      waiting: attrs.includes("data-pending"),
    })),
    links: [...html.matchAll(/href="([^"]*)"/g)].map(([, href]) => href),
  };
}

describe("Home", () => {
  it("shows a new player how to start, and no empty cards", () => {
    const page = render({ due: 0, games: [], progress: progress(0) });
    expect(page.h1).toEqual(["Learn from your own mistakes"]);
    expect(page.h2).toEqual([]);
    expect(page.text).toContain("Start a game");
    expect(page.text).toContain("Change options");
    expect(page.links).toEqual(["/new"]);
    expect(page.loading).toBe(false);
  });

  it("offers the game in progress first, saying which it is", () => {
    const page = render({ due: 6, games: [], progress: progress(0) }, GAME);
    expect(page.h1).toEqual(["Game in progress"]);
    expect(page.text).toContain("vs 1400 · you are Black · move 12");
    expect(page.text).toContain("Resume game");
    expect(page.text).toContain("New game");
    expect(page.text).not.toContain("Practise");
  });

  it("offers practice when positions are due", () => {
    const page = render({ due: 9, games: [], progress: progress(0) });
    expect(page.h1).toEqual(["Practise your mistakes"]);
    expect(page.text).toContain("9 positions from your own games are ready.");
    expect(page.text).toContain("Practise now");
    expect(page.text).toContain("New game");
    expect(page.links).toEqual(["/practice"]);
  });

  it("lists the last three finished games, each leading to its review, and the way to all of them", () => {
    const games = [
      finished("a"),
      finished("b", { outcome: "lost", lessons: 1 }),
      finished("c", { opponentRating: null, source: "pgn", outcome: "drawn", lessons: 0 }),
      finished("d"),
    ];
    const page = render({ due: 0, games, progress: progress(0) });
    expect(page.h2).toEqual(["Recent games"]);
    expect(page.text).toContain("vs 1400 · Won 3 lessons");
    expect(page.text).toContain("vs 1400 · Lost 1 lesson");
    expect(page.text).toContain("Drawn 0 lessons");
    expect(page.text).toContain("See all games");
    expect(page.links).toEqual(["/new", "/games/a", "/games/b", "/games/c", "/games"]);
  });

  it("says in words which way the focus is going, with the way to its page", () => {
    const answers = { due: 0, games: [], progress: progress(4) };
    const page = render({ ...answers, perGame: [1, 1, 1, 1, 0, 0, 0, 0] });
    expect(page.h2).toEqual(["Your focus"]);
    expect(page.text).toContain("Develop before the queen This comes up less often than it used to.");
    expect(page.links).toContain(`/progress/rule/${encodeURIComponent(RULE)}`);
    expect(render({ ...answers, perGame: [2, 2] }).text).toContain(
      "This comes up most in your recent games.",
    );
  });

  it("waits for the game in progress before offering anything", () => {
    const page = render({ due: 6, games: [], progress: progress(0) }, null, { load: "loading" });
    expect(page.loading).toBe(true);
    expect(page.h1).toEqual([]);
  });

  it("offers the game in progress without waiting for the rest of the page", () => {
    const page = render({}, GAME);
    expect(page.h1).toEqual(["Game in progress"]);
    expect(page.loading).toBe(true);
  });

  it("keeps the button's name while a game starts, showing that it is waiting", () => {
    const page = render({ due: 0, games: [], progress: progress(0) }, null, { starting: true });
    expect(page.buttons).toEqual([{ name: "Start a game", waiting: true }]);
    expect(page.text).toContain("Change options");
  });

  it("offers to try again, and no game to start, when the game in progress didn't load", () => {
    const page = render({ due: 0, games: [finished("a")], progress: progress(0) }, null, { load: "failed" });
    expect(page.alerts).toEqual([
      "Couldn't check for a game in progress. Check your connection and try again. Try again",
    ]);
    expect(page.buttons).toEqual([{ name: "Try again", waiting: false }]);
    expect(page.links).not.toContain("/new");
    expect(page.h1).toHaveLength(1);
    // What did load still shows.
    expect(page.h2).toEqual(["Recent games"]);
  });

  it("says what went wrong, until it is dismissed", () => {
    const page = render({ due: 0, games: [], progress: progress(0) }, GAME, { error: "It broke." });
    expect(page.alerts).toEqual(["It broke. Dismiss"]);
  });

  it("keeps what it shows, and the button pressed, while it looks for the game again", () => {
    const page = render({ due: 0, games: [finished("a")], progress: progress(0) }, null, {
      load: "retrying",
    });
    expect(page.buttons).toEqual([{ name: "Try again", waiting: true }]);
    expect(page.h1).toEqual(["Chess Teacher"]);
    expect(page.h2).toEqual(["Recent games"]);
    expect(page.loading).toBe(false);
  });

  it("waits for what chooses its first action when that failed on an earlier visit", () => {
    const page = render({ games: [finished("a")], progress: progress(0), failedBefore: "due" });
    expect(page.loading).toBe(true);
    expect(page.h1).toEqual([]);
    expect(page.alerts).toEqual([]);
    expect(page.buttons).toEqual([]);
  });

  it("waits for the games that failed on an earlier visit, with no Try again nobody pressed", () => {
    const page = render({ due: 6, progress: progress(4), failedBefore: "games" });
    expect(page.h1).toEqual(["Practise your mistakes"]);
    expect(page.loading).toBe(true);
    expect(page.alerts).toEqual([]);
    expect(page.buttons.map((b) => b.name)).toEqual(["New game"]);
  });
});

describe("a request that failed", () => {
  /** A request that fails or answers when told to, and a visit to a page that makes it. */
  function request() {
    const client = new QueryClient();
    let settle: { answer: () => void; fail: () => void } | undefined;
    const options = {
      queryKey: ["request"],
      queryFn: () =>
        new Promise<string>((resolve, reject) => {
          settle = { answer: () => resolve("answer"), fail: () => reject(new TypeError("offline")) };
        }),
      retry: false,
    };
    const visit = () => {
      const observer = new QueryObserver(client, options);
      const leave = observer.subscribe(() => {});
      const shows = () => {
        const q = observer.getCurrentResult();
        return { failed: hasFailed(q), settled: settled(q), fetching: q.isFetching };
      };
      const ends = async (how: "answer" | "fail") => {
        settle?.[how]();
        await vi.waitFor(() => expect(shows().fetching).toBe(false));
      };
      return { leave, shows, ends, retry: () => void observer.refetch() };
    };
    return visit;
  }

  it("still counts while Try again asks again, until the answer comes", async () => {
    const page = request()();
    expect(page.shows()).toEqual({ failed: false, settled: false, fetching: true });
    await page.ends("fail");
    expect(page.shows()).toEqual({ failed: true, settled: true, fetching: false });
    page.retry();
    expect(page.shows()).toEqual({ failed: true, settled: true, fetching: true });
    await page.ends("answer");
    expect(page.shows()).toEqual({ failed: false, settled: true, fetching: false });
  });

  it("doesn't count on the next visit, unless it fails there too", async () => {
    const visit = request();
    const first = visit();
    await first.ends("fail");
    first.leave();
    const next = visit();
    expect(next.shows()).toEqual({ failed: false, settled: false, fetching: true });
    await next.ends("fail");
    expect(next.shows()).toEqual({ failed: true, settled: true, fetching: false });
  });

  it("doesn't count on the next visit when an earlier answer is there to show", async () => {
    const visit = request();
    const first = visit();
    await first.ends("answer");
    first.retry();
    await first.ends("fail");
    expect(first.shows().failed).toBe(true);
    first.leave();
    expect(visit().shows()).toEqual({ failed: false, settled: true, fetching: true });
  });
});

describe("the board's page and the new game form, when the game in progress didn't load", () => {
  it("have a heading, and a Try again that stays while it tries", () => {
    const page = (retrying: boolean) =>
      read(createElement(GameLoadFailed, { title: "New game", retrying, onRetry: () => {} }));
    expect(page(false).h1).toEqual(["New game"]);
    expect(page(false).buttons).toEqual([{ name: "Try again", waiting: false }]);
    expect(page(true).h1).toEqual(["New game"]);
    expect(page(true).buttons).toEqual([{ name: "Try again", waiting: true }]);
  });
});

/** Presses the one button in what a component returned: there is no DOM here to press it in. */
function pressButton(node: ReactNode) {
  if (Array.isArray(node)) return node.forEach(pressButton);
  if (!isValidElement<{ onPress?: () => void; children?: ReactNode }>(node)) return;
  if (node.type === Button) node.props.onPress?.();
  else pressButton(node.props.children);
}

describe("what went wrong with a game", () => {
  it("can be dismissed", () => {
    const page = read(createElement(ErrorAlert, { error: "It broke.", onDismiss: () => {} }));
    expect(page.alerts).toEqual(["It broke. Dismiss"]);
    expect(page.buttons).toEqual([{ name: "Dismiss", waiting: false }]);
  });

  describe("once dismissed", () => {
    afterEach(() => vi.unstubAllGlobals());

    it.each([
      ["the page's heading", ["main h1", "main"], "main h1"],
      ["the page, when it has no heading", ["main"], "main"],
    ])("leaves the focus on %s, as its button goes", (_, onPage, expected) => {
      let focused: string | null = null;
      vi.stubGlobal("document", {
        querySelector: (selector: string) =>
          onPage.includes(selector) ? { hasAttribute: () => true, focus: () => (focused = selector) } : null,
      });
      const onDismiss = vi.fn();
      pressButton(ErrorAlert({ error: "It broke.", onDismiss }));
      expect(onDismiss).toHaveBeenCalledOnce();
      expect(focused).toBe(expected);
    });
  });
});
