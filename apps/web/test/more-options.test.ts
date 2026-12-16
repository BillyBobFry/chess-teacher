import { describe, expect, it } from "vitest";
import { moreOptionsSummary } from "../src/game/more-options.ts";
import { DEFAULT_NEW_GAME_SETTINGS } from "../src/game/new-game-settings.ts";

/** The new game's defaults, a punishing game included, with `changed` on top. */
const summary = (changed: Partial<Parameters<typeof moreOptionsSummary>[0]>) =>
  moreOptionsSummary({ ...DEFAULT_NEW_GAME_SETTINGS, punish: true, ...changed });

describe("the More options summary", () => {
  it("is the label alone when every option is its default", () => {
    expect(summary({})).toBe("More options");
  });

  it("names a chosen opening before a think time", () => {
    expect(summary({ colour: "w", openingChoice: "italian", thinkTime: 10 })).toBe(
      "More options · Italian Game · 10s think time",
    );
    expect(summary({ colour: "b", openingChoice: "sicilian" })).toBe("More options · Sicilian Defence");
  });

  it("leaves out an opening the colour can't start from", () => {
    expect(summary({ colour: "random", openingChoice: "italian" })).toBe("More options");
    expect(summary({ colour: "b", openingChoice: "italian" })).toBe("More options");
  });

  it("says a game without punishing is a test game, and nothing about warnings then", () => {
    expect(summary({ punish: false })).toBe("More options · Test game (no progress)");
    expect(summary({ punish: false, easy: false })).toBe("More options · Test game (no progress)");
  });

  it("says warnings are off in a game that punishes", () => {
    expect(summary({ easy: false })).toBe("More options · Warnings off");
  });

  // First, so a phone that cuts the line short still shows them.
  it("puts a test game or warnings off before the opening and think time", () => {
    expect(summary({ colour: "w", openingChoice: "italian", thinkTime: 5, punish: false })).toBe(
      "More options · Test game (no progress) · Italian Game · 5s think time",
    );
    expect(summary({ colour: "w", openingChoice: "italian", thinkTime: 5, punish: false, easy: false })).toBe(
      "More options · Test game (no progress) · Italian Game · 5s think time",
    );
    expect(summary({ colour: "w", openingChoice: "italian", thinkTime: 5, easy: false })).toBe(
      "More options · Warnings off · Italian Game · 5s think time",
    );
  });
});
