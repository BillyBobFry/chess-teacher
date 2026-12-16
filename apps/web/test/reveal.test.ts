import type { GameRecord } from "@chess-teacher/contract";
import { STANDARD_START, newSession, type Lesson, type SessionState } from "@chess-teacher/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { contractState, sessionState } from "../src/api/client.ts";
import { configQuery } from "../src/api/queries.ts";
import { LessonRow } from "../src/components/LessonRow.tsx";
import { Reveal } from "../src/components/Reveal.tsx";
import { shownLesson } from "./lesson-fixture.ts";

// 1. e4 e5 2. Nf3 Nc6, and 1. e4 is the lesson's move: two of the player's moves ago.
const MOVES = ["e2e4", "e7e5", "g1f3", "b8c6"];
const lesson = shownLesson(STANDARD_START, "e2e4", "d2d4");
const state: SessionState = { ...newSession({ userColour: "w" }), moves: MOVES, lessons: [lesson] };

/** Some markup's text, as it reads on screen. */
function textOf(element: ReactElement): string {
  const client = new QueryClient();
  client.setQueryData(configQuery.queryKey, { googleEnabled: false, llmEnabled: false, signupMode: "open" });
  return renderToStaticMarkup(createElement(QueryClientProvider, { client }, element))
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

describe("the reveal", () => {
  beforeEach(() => {
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows the lesson straight away, naming the move that caused it", () => {
    const text = textOf(
      createElement(Reveal, {
        gameId: "g",
        state,
        lesson,
        explanation: null,
        onRewind: () => {},
        onContinue: () => {},
      }),
    );
    expect(text).toMatch(/It was your move 1\. e4 .*, 2 moves ago\./);
    expect(text).not.toContain("Can you find");
    expect(text).toContain("Rewind to before 1. e4");
    expect(text).toContain("Carry on");
  });
});

describe("a played game's review", () => {
  const row = (l: Lesson) =>
    textOf(
      createElement(LessonRow, {
        id: l.id,
        lesson: l,
        source: "played",
        mode: "standard",
        played: [],
        gameId: "g",
        disabledLessons: [],
        open: false,
        note: null,
        fullStrength: null,
      }),
    );

  it("says a lesson was revealed during the game when it was", () => {
    expect(row({ ...lesson, revealed: true })).toContain("Revealed during the game");
    expect(row(lesson)).toContain("Not shown during the game");
  });
});

describe("a game saved while the player was asked to find a lesson's cause", () => {
  it("loads with the lesson revealed", () => {
    // As version 13 saved it: the reveal on its "find" step, the lesson's cause not yet found.
    const { revealed: _revealed, ...asked } = lesson; // eslint-disable-line @typescript-eslint/no-unused-vars
    const saved: unknown = JSON.parse(
      JSON.stringify({ ...contractState(state), version: 13, lessons: [{ ...asked, foundCause: null }] }),
    );
    const loaded = sessionState({
      id: "6b1f6f4e-1c5c-4a51-9d55-0a2b8f6b2c11",
      source: "played",
      externalId: null,
      state: saved as GameRecord["state"],
      stateVersion: 3,
      opponentRating: 1000,
      reveal: JSON.parse(
        '{ "lessonId": 1, "step": "find", "attempts": 1, "wrong": [2] }',
      ) as GameRecord["reveal"],
      finished: false,
      createdAt: "2026-11-02T18:00:00.000Z",
      updatedAt: "2026-11-02T18:30:00.000Z",
      playedAt: null,
      playedTimeKnown: false,
      opening: null,
    });
    expect(loaded.lessons.map((l) => l.revealed)).toEqual([true]);
  });
});
