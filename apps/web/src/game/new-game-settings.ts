/**
 * The new-game choices, remembered on this device so the next game starts from them (UX-18).
 * Only the choices are kept, never a game. Not whether the game punishes mistakes: a test game
 * is one the player asks for each time, so every new game punishes them until it's turned off.
 */

import { OPPONENT_RATING } from "@chess-teacher/contract";
import { openingChoice, type OpeningId } from "@chess-teacher/core";
import { z } from "zod";
import { isThinkTime, type ThinkTime } from "./think-time.ts";
import type { NewGameOptions } from "./useGame.ts";

export type NewGameSettings = Omit<NewGameOptions, "mode">;

/** Bump the version when the shape changes, so old values are ignored rather than misread. */
export const NEW_GAME_SETTINGS_KEY = "chess-teacher.new-game-settings.v1";

export const DEFAULT_NEW_GAME_SETTINGS: NewGameSettings = {
  colour: "w",
  opponentRating: OPPONENT_RATING.default,
  easy: true,
  openingChoice: null,
  thinkTime: 0,
};

/**
 * The opening a game as `colour` starts from, of the one chosen: an opening is for one colour, so
 * with another, or a random one, there's none.
 */
export const fittingOpening = (id: OpeningId | null, colour: NewGameSettings["colour"]): OpeningId | null =>
  id !== null && openingChoice(id)?.colour === colour ? id : null;

/** The part of `Storage` this needs, so tests can pass a stand-in. */
export type SettingsStorage = Pick<Storage, "getItem" | "setItem">;

// Each field falls back on its own, so one bad value doesn't lose the others.
const StoredSettings = z.object({
  colour: z.enum(["w", "b", "random"]).catch(DEFAULT_NEW_GAME_SETTINGS.colour),
  opponentRating: z
    .number()
    .int()
    .min(OPPONENT_RATING.min)
    .max(OPPONENT_RATING.max)
    .multipleOf(OPPONENT_RATING.step)
    .catch(DEFAULT_NEW_GAME_SETTINGS.opponentRating),
  easy: z.boolean().catch(DEFAULT_NEW_GAME_SETTINGS.easy),
  // Stored as `opening`, the name it was saved under, so saved choices keep loading. Absent from
  // choices saved before openings could be chosen: the next game starts from no opening.
  opening: z
    .custom<OpeningId>((id) => typeof id === "string" && openingChoice(id) !== undefined)
    .nullable()
    .catch(DEFAULT_NEW_GAME_SETTINGS.openingChoice),
  // Absent from choices saved before think time could be chosen: the next game has none.
  thinkTime: z.custom<ThinkTime>(isThinkTime).catch(DEFAULT_NEW_GAME_SETTINGS.thinkTime),
});

export function loadNewGameSettings(storage: SettingsStorage | null): NewGameSettings {
  try {
    const raw = storage?.getItem(NEW_GAME_SETTINGS_KEY);
    if (raw == null) return DEFAULT_NEW_GAME_SETTINGS;
    const parsed = StoredSettings.safeParse(JSON.parse(raw));
    if (!parsed.success) return DEFAULT_NEW_GAME_SETTINGS;
    const { opening: id, ...settings } = parsed.data;
    return { ...settings, openingChoice: fittingOpening(id, settings.colour) };
  } catch {
    return DEFAULT_NEW_GAME_SETTINGS;
  }
}

export function saveNewGameSettings(storage: SettingsStorage | null, settings: NewGameSettings): void {
  // The settings' own fields, whatever else the object passed has (a game's mode, say).
  const { colour, opponentRating, easy, openingChoice: id, thinkTime } = settings;
  try {
    storage?.setItem(
      NEW_GAME_SETTINGS_KEY,
      JSON.stringify({ colour, opponentRating, easy, opening: id, thinkTime }),
    );
  } catch {
    // Private browsing or a full quota: the next game starts from the defaults instead.
  }
}
