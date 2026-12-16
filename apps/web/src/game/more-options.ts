import { openingText } from "../lib/openings.ts";
import { secondsText } from "../lib/seconds.ts";
import { m } from "../paraglide/messages.js";
import { fittingOpening, type NewGameSettings } from "./new-game-settings.ts";

/**
 * The new-game form's "More options" row, with the options under it that differ from their
 * defaults, so a changed one is seen without opening the section. The line is cut short where it
 * doesn't fit, so the options that cost the player most (no progress, no warnings) come first.
 */
export function moreOptionsSummary(
  choices: Pick<NewGameSettings, "colour" | "openingChoice" | "thinkTime" | "easy"> & { punish: boolean },
): string {
  const id = fittingOpening(choices.openingChoice, choices.colour);
  const opening = id === null ? null : openingText(id)?.name;
  return [
    // A test game warns of nothing, so whether warnings are on doesn't matter in one.
    ...(!choices.punish ? [m.new_game_more_options_test_game()] : []),
    ...(choices.punish && !choices.easy ? [m.new_game_more_options_warnings_off()] : []),
    ...(opening ? [opening] : []),
    ...(choices.thinkTime === 0
      ? []
      : [m.new_game_more_options_think_time({ time: secondsText(choices.thinkTime) })]),
  ].reduce((start, next) => m.new_game_more_options_join({ start, next }), m.new_game_more_options());
}
