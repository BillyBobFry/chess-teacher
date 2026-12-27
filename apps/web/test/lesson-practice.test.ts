import type { PlayerSettings, PracticeResponse, PrincipleDetailResponse } from "@chess-teacher/contract";
import type { Lesson, RuleLesson } from "@chess-teacher/core";
import { conceptTitle } from "@chess-teacher/lesson-text";
import { QueryClient, QueryClientProvider, QueryObserver } from "@tanstack/react-query";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  nextPractice,
  playerSettingsQuery,
  practiceQuery,
  practiceResultMutation,
  practiceSummaryQuery,
  principleQuery,
  queryClient,
  runMutation,
} from "../src/api/queries.ts";
import { Practice } from "../src/components/Practice.tsx";
import { Principle } from "../src/components/Principle.tsx";
import { answered, moreDue, movedOn, NEW_PRACTICE } from "../src/lib/practice.ts";
import { hrefOf, type LessonScope } from "../src/lib/router.ts";
import { shownLesson } from "./lesson-fixture.ts";

/** What a page shows, as markup, with the queries given already answered, or failed for good. */
function markup(
  element: ReactElement,
  answers: [readonly unknown[], unknown][],
  failed: (readonly unknown[])[] = [],
) {
  const client = new QueryClient({ defaultOptions: { queries: { retryOnMount: false } } });
  for (const [key, data] of answers) client.setQueryData(key, data);
  for (const queryKey of failed)
    client
      .getQueryCache()
      .build(client, { queryKey })
      .setState({ status: "error", error: new Error("the request failed"), fetchStatus: "idle" });
  return renderToStaticMarkup(createElement(QueryClientProvider, { client }, element));
}

/** What a page shows, as text (`markup`). */
function render(...page: Parameters<typeof markup>) {
  return markup(...page)
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

const CONCEPT: LessonScope = { source: "diagnosis", id: "lost_time" };
const TITLE = conceptTitle("lost_time", "en-GB");
const RULE: LessonScope = { source: "rule", id: "pack/develop" };

const detail = (scope: LessonScope, occurrences: PrincipleDetailResponse["occurrences"]) => ({
  games: 1,
  progress: { ...scope, title: { "en-GB": "Develop first" }, lessons: 1, fixed: 0, recentGames: 1 },
  occurrences,
  perGame: [],
});

describe("Practise this lesson, on a lesson's page", () => {
  const OFFER = "Practise this lesson";
  const TURN_ON = "Turn it on in Settings";
  const LESSON: Lesson = shownLesson("4k3/8/8/8/8/8/4P3/4K3 w - - 0 1", "e2e3", "e2e4");

  /** A game with the lesson: finished, or the one being played. */
  const game = (finished: boolean, lesson = LESSON): PrincipleDetailResponse["occurrences"][number] => ({
    game: {
      id: "6f1c2a3e-1b2c-4d5e-8f90-123456789abc",
      source: "played",
      mode: "standard",
      userColour: "w",
      moves: 40,
      finished,
      outcome: finished ? "won" : null,
      opponentRating: 1200,
      lessons: 1,
      rewinds: 0,
      updatedAt: "2026-11-02T10:00:00.000Z",
      playedAt: null,
      playedTimeKnown: false,
      opening: null,
    },
    lessons: [{ lesson, played: [], onGameLine: true }],
    disabledLessons: [],
  });

  const answersOf = (
    scope: LessonScope,
    occurrences: PrincipleDetailResponse["occurrences"],
    disabledLessons: PlayerSettings["disabledLessons"],
  ): [readonly unknown[], unknown][] => [
    [principleQuery(scope.source, scope.id).queryKey, detail(scope, occurrences)],
    [playerSettingsQuery.queryKey, { disabledLessons }],
  ];
  const page = (...args: Parameters<typeof answersOf>) =>
    markup(createElement(Principle, args[0]), answersOf(...args));

  it("is offered when a finished game has the lesson and it is on", () => {
    const html = page(CONCEPT, [game(false), game(true)], ["fork"]);
    expect(html).toContain(OFFER);
    expect(html).not.toContain(TURN_ON);
  });

  it("isn't offered when none of the games has the lesson", () => {
    const html = page(CONCEPT, [], []);
    expect(html).toContain("None of your recent games had a lesson on this.");
    expect(html).not.toContain(OFFER);
  });

  it("isn't offered when only the game being played has the lesson", () => {
    expect(page(CONCEPT, [game(false)], [])).not.toContain(OFFER);
    // Turning it on would give nothing to practise either.
    expect(page(CONCEPT, [game(false)], ["lost_time"])).not.toContain(TURN_ON);
  });

  it("isn't offered when the lesson has no better move to look for", () => {
    const none = { ...LESSON, bestMove: LESSON.userMove };
    expect(page(CONCEPT, [game(true, none)], [])).not.toContain(OFFER);
  });

  it.each([
    [CONCEPT, "lost_time"],
    [{ source: "rule", id: "chess-teacher/opening/early_queen" }, "chess-teacher/opening/early_queen"],
  ] as const)("for a lesson turned off, leads to the Lessons settings instead: %o", (scope, id) => {
    const html = page(scope, [game(true)], [id]);
    expect(html).not.toContain(OFFER);
    expect(html).toContain(TURN_ON);
    expect(html).toContain(`href="${hrefOf({ page: "settings", area: "lessons" })}"`);
  });

  it("waits to know whether the lesson is on, and is offered if that can't be read", () => {
    const answers = answersOf(CONCEPT, [game(true)], []).slice(0, 1);
    const element = createElement(Principle, CONCEPT);
    expect(render(element, answers)).not.toContain(OFFER);
    expect(render(element, answers, [playerSettingsQuery.queryKey])).toContain(OFFER);
  });
});

describe("Practice of one lesson", () => {
  const practice = (lesson: LessonScope | null) =>
    createElement(Practice, {
      lesson,
      frame: (_layout, view) => view,
      onNewGame: () => {},
      onBackToGame: null,
      onProgress: () => {},
    });
  const none: PracticeResponse = { items: [], positions: 0, nextDue: null };
  const done: PracticeResponse = { items: [], positions: 2, nextDue: "2026-12-24T09:00:00.000Z" };

  it("names the lesson, with the ways back to it and to every lesson", () => {
    const text = render(practice(CONCEPT), [[practiceQuery(CONCEPT).queryKey, none]]);
    expect(text).toContain(TITLE);
    expect(text).toContain("Back to this lesson");
    expect(text).toContain("Practise all lessons");
  });

  it("names a rule by the title its lessons came with", () => {
    const text = render(practice(RULE), [
      [practiceQuery(RULE).queryKey, none],
      [principleQuery(RULE.source, RULE.id).queryKey, detail(RULE, [])],
    ]);
    expect(text).toContain("Develop first");
  });

  it("names a rule whose page didn't load by its positions' own title", () => {
    const lesson: RuleLesson = {
      ...shownLesson("4k3/8/8/8/8/8/4P3/4K3 w - - 0 1", "e2e3", "e2e4"),
      source: "rule",
      rule: RULE.id,
      packVersion: 1,
      squares: [],
      engine: "ignored",
      text: { "en-GB": { title: "Develop first", text: "Bring your pieces out." } },
      facts: {},
    };
    const id = "6f1c2a3e-1b2c-4d5e-8f90-123456789abc";
    const served: PracticeResponse = {
      items: [{ id, gameId: id, lesson, history: null }],
      positions: 1,
      nextDue: null,
    };
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    const text = render(
      practice(RULE),
      [[practiceQuery(RULE).queryKey, served]],
      [principleQuery(RULE.source, RULE.id).queryKey],
    );
    expect(text).toContain("Develop first");
    expect(text).toContain("Practise all lessons");
  });

  it("never leaves the lesson unnamed when nothing has its title", () => {
    const answers: [readonly unknown[], unknown][] = [[practiceQuery(RULE).queryKey, none]];
    const key = principleQuery(RULE.source, RULE.id).queryKey;
    expect(render(practice(RULE), answers, [key])).toContain("This lesson");
    // Loaded, but none of the recent games has the lesson any more.
    const empty = { ...detail(RULE, []), progress: null };
    expect(render(practice(RULE), [...answers, [key, empty]])).toContain("This lesson");
  });

  it("with no positions, says so for the lesson and how to get some", () => {
    const text = render(practice(CONCEPT), [[practiceQuery(CONCEPT).queryKey, none]]);
    expect(text).toContain("Nothing to practise for this lesson yet.");
    expect(text).toContain("New game");
    expect(text).toContain("Import games");
  });

  it("with every position done, says when the lesson's next one comes back", () => {
    const text = render(practice(CONCEPT), [[practiceQuery(CONCEPT).queryKey, done]]);
    expect(text).toContain("Nothing to practise for this lesson right now");
    expect(text).toContain("24 Dec 2026");
  });

  it("isn't shown what general practice was served, and the other way round", () => {
    expect(render(practice(CONCEPT), [[practiceQuery(null).queryKey, none]])).not.toContain("Nothing to");
    expect(render(practice(null), [[practiceQuery(CONCEPT).queryKey, none]])).not.toContain("Nothing to");
  });

  it("leaves general practice with no lesson named", () => {
    const text = render(practice(null), [[practiceQuery(null).queryKey, none]]);
    expect(text).toContain("Nothing to practise yet.");
    expect(text).not.toContain("Practise all lessons");
  });
});

describe("Practise more positions", () => {
  afterEach(() => {
    queryClient.clear();
    vi.unstubAllGlobals();
  });

  it("goes on to the lesson's other due positions from the first, until none is due", async () => {
    const SERVED_AT = Date.parse("2026-12-23T09:00:00.000Z");
    const LATER = "2026-12-24T09:00:00.000Z";
    const due = ["1", "2", "3", "4", "5", "6", "7"];
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      asked.push(url);
      const items = due.slice(0, 5).map((id) => ({ id, gameId: id, lesson: { id: 1 }, history: null }));
      const nextDue = due.length > 5 ? new Date(SERVED_AT).toISOString() : LATER;
      return Response.json({ items, positions: 7, nextDue } satisfies PracticeResponse);
    });

    // The practice screen: it shows what the query has, and stays on it throughout.
    const screen = new QueryObserver(queryClient, practiceQuery(CONCEPT));
    const leave = screen.subscribe(() => {});
    /** Answers every position served, as the screen does, and returns the session at its end. */
    const practise = async () => {
      await vi.waitFor(() => expect(screen.getCurrentResult().data).toBeDefined());
      const data = screen.getCurrentResult().data;
      if (!data) throw new Error("no session was served");
      let session = NEW_PRACTICE;
      const shown: string[] = [];
      for (let item = data.items[session.index]; item; item = data.items[session.index]) {
        shown.push(item.id);
        session = movedOn(answered(session, "first_try"), SERVED_AT + 60_000);
        due.splice(due.indexOf(item.id), 1);
      }
      expect(session.results).toHaveLength(shown.length);
      return { shown, more: moreDue(data, session) };
    };

    expect(await practise()).toEqual({ shown: ["1", "2", "3", "4", "5"], more: true });
    await nextPractice(CONCEPT);
    expect(await practise()).toEqual({ shown: ["6", "7"], more: false });
    // Asked for once per session, of this lesson alone.
    expect(asked).toHaveLength(2);
    for (const url of asked) expect(url).toContain("/me/practice/next?source=diagnosis&id=lost_time");
    leave();
  });

  it("isn't offered while the next position is still to come back, or none is waiting", () => {
    const session = movedOn(NEW_PRACTICE, Date.parse("2026-12-23T09:00:00.000Z"));
    const data: PracticeResponse = { items: [], positions: 1, nextDue: "2026-12-23T09:00:01.000Z" };
    expect(moreDue(data, session)).toBe(false);
    expect(moreDue({ ...data, nextDue: null }, session)).toBe(false);
  });
});

describe("a practice result saved", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    queryClient.clear();
  });

  const summaryIsStale = () => queryClient.getQueryState(practiceSummaryQuery.queryKey)?.isInvalidated;

  it("has the number due counted again, and leaves the session under way as it is", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ ok: true }));
    queryClient.setQueryData(practiceSummaryQuery.queryKey, { due: 6 });
    queryClient.setQueryData(practiceQuery(null).queryKey, { items: [], positions: 6, nextDue: null });
    await runMutation(practiceResultMutation("p1"), "first_try");
    expect(summaryIsStale()).toBe(true);
    expect(queryClient.getQueryState(practiceQuery(null).queryKey)?.isInvalidated).toBe(false);
  });

  it("changes nothing when the save fails", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ error: "internal" }, { status: 500 }));
    queryClient.setQueryData(practiceSummaryQuery.queryKey, { due: 6 });
    await expect(runMutation(practiceResultMutation("p1"), "missed")).rejects.toThrow();
    expect(summaryIsStale()).toBe(false);
  });
});
