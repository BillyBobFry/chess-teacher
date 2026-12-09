import { OPENING_CHOICES, STANDARD_START, identifyOpening, loadOpeningBook } from "@chess-teacher/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MovesPanel } from "../src/components/MovesPanel.tsx";
import { NewGame, openingOptions } from "../src/components/NewGame.tsx";
import { DEFAULT_NEW_GAME_SETTINGS, type NewGameSettings } from "../src/game/new-game-settings.ts";
import { newGameSession } from "../src/game/useGame.ts";

/** The text the markup reads as. */
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();

const newGame = (initial: Partial<NewGameSettings>) =>
  renderToStaticMarkup(
    createElement(NewGame, {
      onStart: () => {},
      busy: false,
      initial: { ...DEFAULT_NEW_GAME_SETTINGS, ...initial },
    }),
  );

describe("choosing an opening for a new game", () => {
  it("starts from no opening, as a game always did", () => {
    expect(DEFAULT_NEW_GAME_SETTINGS.opening).toBeNull();
    expect(text(newGame({}))).toContain("Opening No opening");
  });

  it("offers the openings of the colour the player plays, after no opening", () => {
    for (const colour of ["w", "b"] as const) {
      expect(openingOptions(colour).map((o) => o.value)).toEqual([
        "none",
        ...OPENING_CHOICES.filter((c) => c.colour === colour).map((c) => c.id),
      ]);
    }
    expect(openingOptions("b").find((o) => o.value === "sicilian")).toMatchObject({
      label: "Sicilian Defence",
      description: expect.stringMatching(/\S/),
    });
  });

  it("offers none with a random colour, and says to choose a colour for one", () => {
    expect(openingOptions("random").map((o) => o.value)).toEqual(["none"]);
    expect(text(newGame({ colour: "random" }))).toContain("Play as White or Black to choose an opening.");
  });

  it("shows the opening chosen last time, with its idea, when it is for the same colour", () => {
    const shown = text(newGame({ colour: "b", opening: "sicilian" }));
    expect(shown).toContain("Sicilian Defence");
    expect(shown).toContain(openingOptions("b").find((o) => o.value === "sicilian")?.description);
  });
});

const book = await loadOpeningBook();

describe("a new game's start", () => {
  it("has the chosen opening's moves played, and the review names it", () => {
    const s = newGameSession({ ...DEFAULT_NEW_GAME_SETTINGS, colour: "w", opening: "italian" }, "w", 10);
    expect(s.startFen).toBe(STANDARD_START);
    expect(s.moves).toEqual(OPENING_CHOICES.find((c) => c.id === "italian")?.moves);
    expect(identifyOpening(book, s.startFen, s.moves)?.name).toMatch(/^Italian Game/);
  });

  it("has no moves without an opening", () => {
    expect(newGameSession(DEFAULT_NEW_GAME_SETTINGS, "b", 10).moves).toEqual([]);
  });
});

describe("the moves beside the board", () => {
  const panel = (opening: Parameters<typeof MovesPanel>[0]["opening"]) =>
    text(
      renderToStaticMarkup(
        createElement(MovesPanel, {
          startFen: STANDARD_START,
          moves: [],
          orientation: "white",
          onUndo: () => {},
          onRedo: () => {},
          canUndo: false,
          canRedo: false,
          opening,
        }),
      ),
    );

  it("say which opening the game started from, and its idea", () => {
    expect(panel("italian")).toMatch(/Playing the Italian Game\. \S/);
    expect(panel(null)).not.toContain("Playing the");
  });
});
