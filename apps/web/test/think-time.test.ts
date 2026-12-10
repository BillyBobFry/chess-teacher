import { newSession, openingChoice, type SessionState } from "@chess-teacher/core";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { NewGame, newGameStart } from "../src/components/NewGame.tsx";
import { DEFAULT_NEW_GAME_SETTINGS } from "../src/game/new-game-settings.ts";
import { hasUserMoved, playsAt, secondsLeft, type ThinkTime } from "../src/game/think-time.ts";
import { withRegistry } from "./opening-registry.ts";

const after = (moves: string[], userColour: "w" | "b" = "w"): SessionState => ({
  ...newSession({ userColour }),
  moves,
});

describe("think time", () => {
  it("lets a move play at once when it is off", () => {
    expect(playsAt(after(["e2e4", "e7e5"]), 0, 1_000)).toBeNull();
  });

  it("holds a move until the time after the turn started", () => {
    expect(playsAt(after(["e2e4", "e7e5"]), 10, 1_000)).toBe(11_000);
  });

  it("never holds the player's first move, as White or as Black", () => {
    expect(playsAt(after([]), 30, 0)).toBeNull();
    // As Black, the reply to White's first move is the player's first.
    expect(playsAt(after(["e2e4"], "b"), 30, 0)).toBeNull();
    expect(playsAt(after(["e2e4", "e7e5", "g1f3"], "b"), 30, 0)).toBe(30_000);
  });

  it("counts none of an opening's moves as the player's", () => {
    const choice = openingChoice("italian");
    if (!choice) throw new Error("expected the Italian");
    const s = newSession({ userColour: choice.colour, openingChoice: choice });
    expect(hasUserMoved(s)).toBe(false);
    expect(playsAt(s, 10, 0)).toBeNull();
  });

  it("counts the seconds left up, and none once the time has come", () => {
    expect(secondsLeft(10_000, 0)).toBe(10);
    expect(secondsLeft(10_000, 2_001)).toBe(8);
    expect(secondsLeft(10_000, 9_999)).toBe(1);
    expect(secondsLeft(10_000, 10_000)).toBe(0);
    expect(secondsLeft(10_000, 60_000)).toBe(0);
  });
});

describe("choosing a think time for a new game", () => {
  const form = (thinkTime: ThinkTime) =>
    withRegistry(
      createElement(NewGame, {
        onStart: () => {},
        busy: false,
        initial: { ...DEFAULT_NEW_GAME_SETTINGS, thinkTime },
      }),
      "loaded",
    );

  /** The think time options, as the form offers them, and the one chosen. */
  const offered = (html: string) => {
    const group =
      /role="radiogroup"[^>]*>(?:(?!<\/div><\/div>).)*Think time before a move plays.*?<\/div><\/div>/s.exec(
        html,
      )?.[0];
    const options = [
      ...(group ?? "").matchAll(
        /<label[^>]*>(?:(?!<\/label>).)*?<input([^>]*)>(?:(?!<\/label>).)*?([^<>]+)<\/span><\/label>/gs,
      ),
    ];
    return {
      labels: options.map((o) => o[2]),
      chosen: options.filter((o) => /\schecked/.test(o[1] ?? "")).map((o) => o[2]),
    };
  };

  it("offers no think time or a few seconds, starting from the last game's", async () => {
    expect(offered(await form(0))).toEqual({ labels: ["Off", "5s", "10s", "20s", "30s"], chosen: ["Off"] });
    expect(offered(await form(20)).chosen).toEqual(["20s"]);
  });

  it("says the first move is not held", async () => {
    expect(await form(0)).toContain("Your first move plays at once.");
  });

  it("starts the game with the think time chosen, and remembers it", () => {
    const start = newGameStart({ ...DEFAULT_NEW_GAME_SETTINGS, thinkTime: 5, punish: true });
    expect(start.game.thinkTime).toBe(5);
    expect(start.remembered.thinkTime).toBe(5);
  });
});
