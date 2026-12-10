import { OPENING_CHOICES, STANDARD_START, identifyOpening, loadOpeningBook } from "@chess-teacher/core";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { MovesPanel } from "../src/components/MovesPanel.tsx";
import { NewGame, newGameStart, openingOptions } from "../src/components/NewGame.tsx";
import {
  DEFAULT_NEW_GAME_SETTINGS,
  loadNewGameSettings,
  saveNewGameSettings,
  type NewGameSettings,
} from "../src/game/new-game-settings.ts";
import { newGameSession } from "../src/game/useGame.ts";
import { hrefOf } from "../src/lib/router.ts";
import { withRegistry, type Registry } from "./opening-registry.ts";

/** The text the markup reads as. */
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();

const newGame = (initial: Partial<NewGameSettings>, registry: Registry = "loaded", without?: string) =>
  withRegistry(
    createElement(NewGame, {
      onStart: () => {},
      busy: false,
      initial: { ...DEFAULT_NEW_GAME_SETTINGS, ...initial },
    }),
    registry,
    { without },
  );

describe("choosing an opening for a new game", () => {
  it("starts from no opening, as a game always did", async () => {
    expect(DEFAULT_NEW_GAME_SETTINGS.openingChoice).toBeNull();
    expect(text(await newGame({}))).toContain("Opening No opening");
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

  it("offers none with a random colour, and says to choose a colour for one", async () => {
    expect(openingOptions("random").map((o) => o.value)).toEqual(["none"]);
    expect(text(await newGame({ colour: "random" }))).toContain(
      "Play as White or Black to choose an opening.",
    );
  });

  it("shows the opening chosen last time, with its idea, when it is for the same colour", async () => {
    const shown = text(await newGame({ colour: "b", openingChoice: "sicilian" }));
    expect(shown).toContain("Sicilian Defence");
    expect(shown).toContain(openingOptions("b").find((o) => o.value === "sicilian")?.description);
  });

  it("offers to read more about the chosen opening, in a new tab, when it has a page", async () => {
    const html = await newGame({ colour: "w", openingChoice: "italian" });
    const link = html.match(/<a [^>]*>.*?<\/a>/)?.[0] ?? "";
    expect(link).toContain(`href="${hrefOf({ page: "opening", id: "italian" })}"`);
    expect(link).toContain('target="_blank"');
    expect(link).toContain('rel="noopener"');
    expect(text(link)).toBe("Read more (opens in a new tab)");
  });

  it("keeps a line for Read more while the pages load, so nothing under it moves when it comes", async () => {
    const loaded = await newGame({ colour: "w", openingChoice: "italian" });
    const link = loaded.match(/<a [^>]*>.*?<\/a>/)?.[0] ?? "";
    expect(link).not.toBe("");
    expect(await newGame({ colour: "w", openingChoice: "italian" }, "loading")).toBe(
      loaded.replace(link, ""),
    );
  });

  it("offers nothing more to read for an opening without a page, or until the pages load", async () => {
    // Every opening offered has a page, so the Ruy Lopez's is left out of the registry here.
    const ruy = await newGame({ colour: "w", openingChoice: "ruy-lopez" }, "loaded", "ruy-lopez");
    expect(text(ruy)).toContain("Ruy Lopez");
    expect(ruy).not.toContain("Read more");
    expect(await newGame({ colour: "w", openingChoice: null })).not.toContain("Read more");
    expect(await newGame({ colour: "w", openingChoice: "italian" }, "loading")).not.toContain("Read more");
  });
});

const book = await loadOpeningBook();

describe("a new game's start", () => {
  it("has the chosen opening's moves played, and the review names it", () => {
    const s = newGameSession(
      { ...DEFAULT_NEW_GAME_SETTINGS, colour: "w", openingChoice: "italian", mode: "standard" },
      "w",
      10,
    );
    expect(s.startFen).toBe(STANDARD_START);
    expect(s.moves).toEqual(OPENING_CHOICES.find((c) => c.id === "italian")?.moves);
    expect(identifyOpening(book, s.startFen, s.moves)?.name).toMatch(/^Italian Game/);
  });

  it("has no moves without an opening", () => {
    expect(newGameSession({ ...DEFAULT_NEW_GAME_SETTINGS, mode: "standard" }, "b", 10).moves).toEqual([]);
  });

  it("has no moves when the colour drawn is not the opening's", () => {
    const options = {
      ...DEFAULT_NEW_GAME_SETTINGS,
      colour: "random",
      openingChoice: "italian",
      mode: "standard",
    } as const;
    expect(newGameSession(options, "b", 10).moves).toEqual([]);
  });

  it("remembers the opening it started from, so the next game offers it again", () => {
    const items = new Map<string, string>();
    const storage = { getItem: (key: string) => items.get(key) ?? null, setItem: items.set.bind(items) };
    const start = newGameStart({
      ...DEFAULT_NEW_GAME_SETTINGS,
      colour: "b",
      openingChoice: "sicilian",
      punish: true,
    });
    saveNewGameSettings(storage, start.remembered);
    expect(loadNewGameSettings(storage)).toMatchObject({ colour: "b", openingChoice: "sicilian" });
    expect(newGameSession(start.game, "b", 10).moves).toEqual(
      OPENING_CHOICES.find((c) => c.id === "sicilian")?.moves,
    );
  });
});

describe("the moves beside the board", () => {
  const panel = (openingChoiceId: Parameters<typeof MovesPanel>[0]["openingChoiceId"], without?: string) =>
    withRegistry(
      createElement(MovesPanel, {
        startFen: STANDARD_START,
        moves: [],
        orientation: "white",
        onUndo: () => {},
        onRedo: () => {},
        canUndo: false,
        canRedo: false,
        openingChoiceId,
        mode: "standard",
      }),
      "loaded",
      { without },
    );

  it("say which opening the game started from, and its idea", async () => {
    expect(text(await panel("italian"))).toMatch(/Playing the Italian Game ?\. \S/);
    expect(text(await panel(null))).not.toContain("Playing the");
  });

  it("link the opening's name to its page when it has one", async () => {
    expect(await panel("italian")).toMatch(
      new RegExp(
        `Playing the <a [^>]*href="${hrefOf({ page: "opening", id: "italian" })}"[^>]*>Italian Game</a>\\.`,
      ),
    );
    // Every opening offered has a page, so the Ruy Lopez's is left out of the registry here.
    const ruy = await panel("ruy-lopez", "ruy-lopez");
    expect(text(ruy)).toMatch(/Playing the Ruy Lopez ?\. \S/);
    expect(ruy).not.toContain("<a");
  });
});
