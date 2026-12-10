import { OPPONENT_RATING } from "@chess-teacher/contract";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_NEW_GAME_SETTINGS,
  loadNewGameSettings,
  NEW_GAME_SETTINGS_KEY,
  saveNewGameSettings,
  type NewGameSettings,
} from "../src/game/new-game-settings.ts";
import type { NewGameOptions } from "../src/game/useGame.ts";

/** An in-memory stand-in for localStorage. */
function memoryStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  };
}

const throwing = {
  getItem: (): string | null => {
    throw new Error("SecurityError");
  },
  setItem: (): void => {
    throw new Error("QuotaExceededError");
  },
};

describe("new-game settings", () => {
  it("defaults when nothing is stored", () => {
    expect(loadNewGameSettings(memoryStorage())).toEqual(DEFAULT_NEW_GAME_SETTINGS);
  });

  it("comes back as it was saved", () => {
    const storage = memoryStorage();
    const settings: NewGameSettings = {
      colour: "b",
      opponentRating: 1400,
      easy: false,
      openingChoice: "sicilian",
    };
    saveNewGameSettings(storage, settings);
    expect(loadNewGameSettings(storage)).toEqual(settings);
  });

  it("defaults when the stored value is not JSON", () => {
    expect(loadNewGameSettings(memoryStorage({ [NEW_GAME_SETTINGS_KEY]: "{not json" }))).toEqual(
      DEFAULT_NEW_GAME_SETTINGS,
    );
  });

  it("defaults when the stored value is not an object", () => {
    for (const raw of ["null", "42", '"w"', "[1,2]"]) {
      expect(loadNewGameSettings(memoryStorage({ [NEW_GAME_SETTINGS_KEY]: raw }))).toEqual(
        DEFAULT_NEW_GAME_SETTINGS,
      );
    }
  });

  it("keeps the valid fields and defaults each invalid one", () => {
    const stored = { colour: "b", opponentRating: 9999, easy: "yes" };
    expect(loadNewGameSettings(memoryStorage({ [NEW_GAME_SETTINGS_KEY]: JSON.stringify(stored) }))).toEqual({
      ...DEFAULT_NEW_GAME_SETTINGS,
      colour: "b",
    });
  });

  it("defaults a rating the slider cannot show", () => {
    for (const opponentRating of [OPPONENT_RATING.min - OPPONENT_RATING.step, 1050, Number.NaN, "1200"]) {
      const stored = JSON.stringify({ colour: "w", opponentRating, easy: true });
      expect(loadNewGameSettings(memoryStorage({ [NEW_GAME_SETTINGS_KEY]: stored })).opponentRating).toBe(
        DEFAULT_NEW_GAME_SETTINGS.opponentRating,
      );
    }
  });

  it("defaults a colour it does not know", () => {
    const stored = JSON.stringify({ colour: "green", opponentRating: 1200, easy: true });
    expect(loadNewGameSettings(memoryStorage({ [NEW_GAME_SETTINGS_KEY]: stored }))).toEqual({
      ...DEFAULT_NEW_GAME_SETTINGS,
      opponentRating: 1200,
    });
  });

  it("forgets an opening it does not know, or one for another colour", () => {
    for (const [colour, openingChoice] of [
      ["w", "no-such-opening"],
      ["w", "sicilian"],
      ["random", "italian"],
    ]) {
      const stored = JSON.stringify({ colour, opponentRating: 1200, easy: true, opening: openingChoice });
      expect(
        loadNewGameSettings(memoryStorage({ [NEW_GAME_SETTINGS_KEY]: stored })).openingChoice,
      ).toBeNull();
    }
  });

  it("keeps the choices made before openings could be chosen, with no opening", () => {
    const stored = JSON.stringify({ colour: "b", opponentRating: 1200, easy: false });
    expect(loadNewGameSettings(memoryStorage({ [NEW_GAME_SETTINGS_KEY]: stored }))).toEqual({
      colour: "b",
      opponentRating: 1200,
      easy: false,
      openingChoice: null,
    });
  });

  it("loads an opening saved under the stored name `opening`, and saves it under that name", () => {
    const stored = JSON.stringify({ colour: "b", opponentRating: 1200, easy: false, opening: "sicilian" });
    const storage = memoryStorage({ [NEW_GAME_SETTINGS_KEY]: stored });
    const loaded = loadNewGameSettings(storage);
    expect(loaded.openingChoice).toBe("sicilian");
    saveNewGameSettings(storage, loaded);
    expect(JSON.parse(storage.getItem(NEW_GAME_SETTINGS_KEY) ?? "{}")).toEqual({
      colour: "b",
      opponentRating: 1200,
      easy: false,
      opening: "sicilian",
    });
  });

  it("never keeps whether the game punishes mistakes: each new game does, until it's turned off", () => {
    const storage = memoryStorage();
    // The new game's options, as the form starts it with, are saved as its settings.
    const options: NewGameOptions = { ...DEFAULT_NEW_GAME_SETTINGS, mode: "test" };
    saveNewGameSettings(storage, options);
    expect(JSON.parse(storage.getItem(NEW_GAME_SETTINGS_KEY) ?? "{}")).not.toHaveProperty("mode");
    const stored = JSON.stringify({ ...DEFAULT_NEW_GAME_SETTINGS, mode: "test" });
    expect(loadNewGameSettings(memoryStorage({ [NEW_GAME_SETTINGS_KEY]: stored }))).not.toHaveProperty(
      "mode",
    );
  });

  it("defaults, and saves nothing, when storage throws", () => {
    expect(loadNewGameSettings(throwing)).toEqual(DEFAULT_NEW_GAME_SETTINGS);
    expect(() => saveNewGameSettings(throwing, DEFAULT_NEW_GAME_SETTINGS)).not.toThrow();
  });

  it("defaults when there is no storage", () => {
    expect(loadNewGameSettings(null)).toEqual(DEFAULT_NEW_GAME_SETTINGS);
    expect(() => saveNewGameSettings(null, DEFAULT_NEW_GAME_SETTINGS)).not.toThrow();
  });
});
