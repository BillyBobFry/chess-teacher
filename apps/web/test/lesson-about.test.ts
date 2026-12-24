import {
  LESSON_CONCEPTS,
  LESSON_RULES,
  type PrincipleDetailResponse,
  type PrincipleProgress,
} from "@chess-teacher/contract";
import { PRINCIPLE_IDS } from "@chess-teacher/core";
import { locales } from "@chess-teacher/lesson-text";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { principleQuery } from "../src/api/queries.ts";
import { Principle } from "../src/components/Principle.tsx";
import { lessonAbout } from "../src/lib/principles.ts";
import type { LessonScope } from "../src/lib/router.ts";

const BUILT_IN: LessonScope[] = [
  ...PRINCIPLE_IDS.map((id) => ({ source: "features" as const, id })),
  ...LESSON_CONCEPTS.map((id) => ({ source: "diagnosis" as const, id })),
  ...LESSON_RULES.map((id) => ({ source: "rule" as const, id })),
];
const CUSTOM: LessonScope = { source: "rule", id: "my-club/openings/early_queen" };

describe("what a lesson is and why it matters", () => {
  it.each(BUILT_IN)("is written for $source $id, in every locale", ({ source, id }) => {
    for (const locale of locales) {
      const about = lessonAbout({ source, id }, locale);
      expect(about?.what.trim(), locale).toBeTruthy();
      expect(about?.why.trim(), locale).toBeTruthy();
      expect(about?.why, locale).not.toBe(about?.what);
    }
  });

  it("isn't made up for a lesson the app has no text for", () => {
    expect(lessonAbout(CUSTOM, "en-GB")).toBeNull();
    expect(lessonAbout({ source: "diagnosis", id: "unknown" }, "en-GB")).toBeNull();
    expect(lessonAbout({ source: "features", id: "unknown" }, "en-GB")).toBeNull();
  });
});

describe("A lesson's page", () => {
  const TITLE = "The lesson's own title";

  /** The page's paragraphs as text, with its data arrived, or still on its way. */
  const paragraphs = (scope: LessonScope, arrived: boolean) => {
    const client = new QueryClient();
    const progress: PrincipleProgress = {
      ...scope,
      title: { "en-GB": TITLE },
      lessons: 1,
      fixed: 0,
      recentGames: 1,
    };
    const detail: PrincipleDetailResponse = { games: 1, progress, occurrences: [], perGame: [] };
    if (arrived) client.setQueryData(principleQuery(scope.source, scope.id).queryKey, detail);
    const html = renderToStaticMarkup(
      createElement(QueryClientProvider, { client }, createElement(Principle, scope)),
    );
    return [...html.matchAll(/<p\b[^>]*>(.*?)<\/p>/gs)].map(([, inner = ""]) =>
      inner.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'"),
    );
  };

  it.each<LessonScope>([
    { source: "features", id: "develop" },
    { source: "diagnosis", id: "fork" },
    { source: "rule", id: "chess-teacher/opening/early_queen" },
  ])("says both in one paragraph, from the first paint: $source $id", (scope) => {
    const about = lessonAbout(scope, "en-GB");
    // The data brings a rule's title, never the paragraph: it can't push the page down (UX-27).
    for (const arrived of [false, true])
      expect(paragraphs(scope, arrived)[0]).toBe(`${about?.what} ${about?.why}`);
  });

  it("adds no paragraph for a custom lesson, which has no such text", () => {
    // The stats, and that no recent game had it.
    expect(paragraphs(CUSTOM, true)).toHaveLength(2);
    expect(paragraphs(CUSTOM, false)).toHaveLength(0);
  });
});
