import type { PracticeResponse, PrincipleDetailResponse } from "@chess-teacher/contract";
import { conceptTitle } from "@chess-teacher/lesson-text";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { practiceQuery, principleQuery } from "../src/api/queries.ts";
import { Practice } from "../src/components/Practice.tsx";
import { Principle } from "../src/components/Principle.tsx";
import type { LessonScope } from "../src/lib/router.ts";

/** What a page shows, as text, with the queries given already answered. */
function render(element: ReactElement, answered: [readonly unknown[], unknown][]) {
  const client = new QueryClient();
  for (const [key, data] of answered) client.setQueryData(key, data);
  return renderToStaticMarkup(createElement(QueryClientProvider, { client }, element))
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
  const page = createElement(Principle, CONCEPT);
  const key = principleQuery(CONCEPT.source, CONCEPT.id).queryKey;

  it("is offered when the player's games have the lesson", () => {
    const occurrences: PrincipleDetailResponse["occurrences"] = [
      {
        game: {
          id: "6f1c2a3e-1b2c-4d5e-8f90-123456789abc",
          source: "played",
          mode: "standard",
          userColour: "w",
          moves: 40,
          finished: true,
          outcome: "won",
          opponentRating: 1200,
          lessons: 1,
          rewinds: 0,
          updatedAt: "2026-11-02T10:00:00.000Z",
          playedAt: null,
          playedTimeKnown: false,
          opening: null,
        },
        lessons: [],
        disabledLessons: [],
      },
    ];
    expect(render(page, [[key, detail(CONCEPT, occurrences)]])).toContain("Practise this lesson");
  });

  it("isn't offered when none of the games has the lesson", () => {
    const text = render(page, [[key, detail(CONCEPT, [])]]);
    expect(text).toContain("None of your recent games had a lesson on this.");
    expect(text).not.toContain("Practise this lesson");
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
