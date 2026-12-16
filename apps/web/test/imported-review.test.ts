import type { GameSource } from "@chess-teacher/contract";
import { STANDARD_START, analyseGame, type Lesson } from "@chess-teacher/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { configQuery } from "../src/api/queries.ts";
import { LessonRow } from "../src/components/LessonRow.tsx";
import { SCHOLARS, at, scholarsEngines } from "./scholars.ts";

/** The lesson of a game analysed from `moves`, as the player who had `userColour`. */
async function lessonOf(moves: string[], userColour: "w" | "b"): Promise<Lesson> {
  const s = await analyseGame({ startFen: STANDARD_START, moves, userColour }, scholarsEngines);
  const [lesson] = s.lessons;
  if (!lesson) throw new Error("expected a lesson");
  return lesson;
}

/** A review row's text, as it reads on screen. */
function rowText(lesson: Lesson, source: GameSource): string {
  const client = new QueryClient();
  client.setQueryData(configQuery.queryKey, {
    googleEnabled: false,
    llmEnabled: false,
    signupMode: "open",
  });
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(LessonRow, {
        id: lesson.id,
        lesson,
        source,
        mode: "standard",
        played: [],
        gameId: "g",
        disabledLessons: [],
        open: false,
        note: null,
        fullStrength: null,
      }),
    ),
  )
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

describe("an imported game's review", () => {
  it("says the opponent punished a mistake in the game, not that it went unshown", async () => {
    const lesson = await lessonOf(SCHOLARS, "b");
    expect(lesson).toMatchObject({ status: "triggered", revealed: false, deferred: false });
    expect(rowText(lesson, "played")).toContain("Not shown during the game");
    const text = rowText(lesson, "pgn");
    expect(text).toContain("Your opponent punished it in this game");
    expect(text).not.toContain("during the game");
  });

  it("is worded alike whichever way the game was imported: pasted, or fetched from a site", async () => {
    const lesson = await lessonOf(SCHOLARS, "b");
    for (const source of ["lichess", "chesscom"] as const)
      expect(rowText(lesson, source)).toBe(rowText(lesson, "pgn"));
  });

  it("says a mistake didn't lead to a quick punishment, with no claim about a stronger player", async () => {
    // 4. d3 instead of the mate, and the game stops there.
    const lesson = await lessonOf([...SCHOLARS.slice(0, 6), "d2d3"], "b");
    expect(lesson).toMatchObject({ status: "expired", kind: "consequence" });
    expect(rowText(lesson, "played")).toContain("a stronger player would have punished it");
    const text = rowText(lesson, "pgn");
    expect(text).toContain("This didn't lead to a quick punishment in this game");
    expect(text).not.toMatch(/stronger player|got away/);
  });

  it("says a missed chance went in the game", async () => {
    // White misses the mate with 4. d3, and Black's reply leaves no mate.
    const s = await analyseGame(
      { startFen: at(SCHOLARS.slice(0, 6)), moves: ["d2d3", "a7a6"], userColour: "w" },
      scholarsEngines,
    );
    const [lesson] = s.lessons;
    if (!lesson) throw new Error("expected a lesson");
    expect(lesson).toMatchObject({ kind: "missed_chance", status: "triggered", revealed: false });
    expect(rowText(lesson, "played")).toContain("Shown during the game");
    expect(rowText(lesson, "pgn")).toContain("The chance had gone by your next move");
  });
});
