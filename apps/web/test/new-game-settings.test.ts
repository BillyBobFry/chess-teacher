import { OPPONENT_RATING } from "@chess-teacher/contract";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_NEW_GAME_SETTINGS,
  loadNewGameSettings,
  NEW_GAME_SETTINGS_KEY,
  saveNewGameSettings,
  type NewGameSettings,
} from "../src/game/new-game-settings.ts";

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
    const settings: NewGameSettings = { colour: "random", opponentRating: 1400, easy: false };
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

  it("defaults, and saves nothing, when storage throws", () => {
    expect(loadNewGameSettings(throwing)).toEqual(DEFAULT_NEW_GAME_SETTINGS);
    expect(() => saveNewGameSettings(throwing, DEFAULT_NEW_GAME_SETTINGS)).not.toThrow();
  });

  it("defaults when there is no storage", () => {
    expect(loadNewGameSettings(null)).toEqual(DEFAULT_NEW_GAME_SETTINGS);
    expect(() => saveNewGameSettings(null, DEFAULT_NEW_GAME_SETTINGS)).not.toThrow();
  });
});
