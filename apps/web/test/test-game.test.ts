import type { GameMode } from "@chess-teacher/core";
import { STANDARD_START, analyseGame, isTestGame, type Lesson } from "@chess-teacher/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { configQuery } from "../src/api/queries.ts";
import { LessonRow } from "../src/components/LessonRow.tsx";
import { MovesPanel } from "../src/components/MovesPanel.tsx";
import { NewGame, newGameStart } from "../src/components/NewGame.tsx";
import { DEFAULT_NEW_GAME_SETTINGS } from "../src/game/new-game-settings.ts";
import { newGameSession } from "../src/game/useGame.ts";
import { gameFacts } from "../src/lib/result.ts";
import { withRegistry } from "./opening-registry.ts";
import { SCHOLARS, scholarsEngines } from "./scholars.ts";

/** The text the markup reads as. */
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();

describe("choosing a test game", () => {
  const form = () =>
    withRegistry(
      createElement(NewGame, { onStart: () => {}, busy: false, initial: DEFAULT_NEW_GAME_SETTINGS }),
      "loaded",
    );

  it("punishes mistakes unless the player turns it off, and says what turning it off does", async () => {
    const html = await form();
    const punish =
      /<label[^>]*>(?:(?!<\/label>).)*<input([^>]*)>(?:(?!<\/label>).)*Punish me for my mistakes<\/label>/s.exec(
        html,
      );
    expect(punish?.[1]).toMatch(/type="checkbox"/);
    expect(punish?.[1]).toMatch(/\schecked/);
    const described = /aria-describedby="([^"]+)"/.exec(punish?.[1] ?? "")?.[1]?.split(" ") ?? [];
    const help = described.map((id) => new RegExp(`id="${id}"[^>]*>([^<]*)<`).exec(html)?.[1]);
    expect(help).toContainEqual(
      expect.stringMatching(/^Turn off to play a test game: .*practice or progress\.$/),
    );
  });

  it("starts a test game when the player turns punishing off, and a standard game otherwise", () => {
    const options = { ...DEFAULT_NEW_GAME_SETTINGS };
    expect(isTestGame(newGameSession({ ...options, mode: "test" }, "w", 12))).toBe(true);
    expect(isTestGame(newGameSession({ ...options, mode: "standard" }, "w", 12))).toBe(false);
  });

  it("starts a test game without warnings, but remembers the player's choice of them for the next game", () => {
    const choices = { ...DEFAULT_NEW_GAME_SETTINGS, easy: true };
    const test = newGameStart({ ...choices, punish: false });
    expect(test.game).toMatchObject({ mode: "test", easy: false });
    expect(test.remembered).toEqual(choices);
    expect(newGameSession(test.game, "w", 12).config.easy).toBe(false);
    expect(newGameStart({ ...choices, punish: true })).toEqual({
      game: { ...choices, mode: "standard" },
      remembered: choices,
    });
  });
});

describe("a test game in progress", () => {
  const panel = (mode: GameMode) =>
    withRegistry(
      createElement(MovesPanel, {
        startFen: STANDARD_START,
        moves: ["e2e4"],
        orientation: "white",
        onUndo: () => {},
        onRedo: () => {},
        canUndo: false,
        canRedo: false,
        openingChoiceId: null,
        mode,
      }),
      "loaded",
    );

  it("offers no undo or redo, and says it is a test game in place of how lessons pause the game", async () => {
    const buttons = (html: string) =>
      [...html.matchAll(/<button[^>]*aria-label="([^"]+)"/g)].map((b) => b[1]);
    const test = await panel("test");
    expect(buttons(test)).not.toContain("Undo");
    expect(buttons(test)).not.toContain("Redo");
    expect(text(test)).toContain("Test game");
    expect(text(test)).not.toContain("the game will pause");
    const standard = await panel("standard");
    expect(buttons(standard)).toEqual(expect.arrayContaining(["Undo", "Redo"]));
    expect(text(standard)).toContain("the game will pause");
  });
});

describe("a test game afterwards", () => {
  it("is tagged in words in a list of games", () => {
    expect(gameFacts({ userColour: "w", outcome: "won", source: "played", mode: "test" })).toContain(
      "Test game",
    );
    expect(gameFacts({ userColour: "w", outcome: "won", source: "played", mode: "standard" })).not.toContain(
      "Test game",
    );
  });

  it("says in its review what the opponent did, as nothing was shown during the game", async () => {
    const s = await analyseGame(
      { startFen: STANDARD_START, moves: SCHOLARS, userColour: "b" },
      scholarsEngines,
    );
    const lesson: Lesson | undefined = s.lessons[0];
    if (!lesson) throw new Error("expected a lesson");
    const row = (mode: GameMode) => {
      const client = new QueryClient();
      client.setQueryData(configQuery.queryKey, {
        googleEnabled: false,
        llmEnabled: false,
        signupMode: "open",
      });
      return text(
        renderToStaticMarkup(
          createElement(
            QueryClientProvider,
            { client },
            createElement(LessonRow, {
              id: lesson.id,
              lesson,
              source: "played",
              mode,
              played: [],
              gameId: "g",
              disabledLessons: [],
              open: false,
              note: null,
              fullStrength: null,
            }),
          ),
        ),
      );
    };
    expect(row("standard")).toContain("Not shown during the game");
    expect(row("test")).toContain("Your opponent punished it in this game");
  });
});
