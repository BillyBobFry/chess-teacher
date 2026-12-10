import { newSession, openingChoice, type SessionState } from "@chess-teacher/core";
import { Fragment, createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { NewGame, newGameStart } from "../src/components/NewGame.tsx";
import { DEFAULT_NEW_GAME_SETTINGS } from "../src/game/new-game-settings.ts";
import { hasUserMoved, playsAt, secondsLeft, type ThinkTime } from "../src/game/think-time.ts";
import type { RadioGroup } from "../src/ui/RadioGroup.tsx";
import { withRegistry } from "./opening-registry.ts";

type RadioGroupProps = Parameters<typeof RadioGroup<string>>[0];

/** The choices the form offers, as it passes them to the radio group. */
const seen = vi.hoisted(() => ({ groups: [] as RadioGroupProps[] }));
vi.mock("../src/ui/RadioGroup.tsx", () => ({
  RadioGroup: (props: RadioGroupProps) => {
    seen.groups.push(props);
    return null;
  },
}));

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
  const form = async (thinkTime: ThinkTime) => {
    seen.groups = [];
    await withRegistry(
      createElement(NewGame, {
        onStart: () => {},
        busy: false,
        initial: { ...DEFAULT_NEW_GAME_SETTINGS, thinkTime },
      }),
      "loaded",
    );
    const group = seen.groups.find((g) => g.label === "Think time before a move plays");
    if (!group) throw new Error("no think time choice");
    return group;
  };

  /** An option's label as shown, and as a screen reader names it. */
  const label = (node: ReactNode) => {
    const html = renderToStaticMarkup(createElement(Fragment, null, node));
    const text = (h: string) => h.replace(/<[^>]*>/g, "");
    return {
      shown: text(html.replace(/<span class="sr-only">[^<]*<\/span>/g, "")),
      name: text(html.replace(/<span aria-hidden="true">[^<]*<\/span>/g, "")),
    };
  };

  it("offers no think time or a few seconds, starting from the last game's", async () => {
    const group = await form(0);
    expect(group.options.map((o) => label(o.label))).toEqual([
      { shown: "Off", name: "Off" },
      { shown: "5s", name: "5 seconds" },
      { shown: "10s", name: "10 seconds" },
      { shown: "20s", name: "20 seconds" },
      { shown: "30s", name: "30 seconds" },
    ]);
    expect(group.value).toBe("0");
    expect((await form(20)).value).toBe("20");
  });

  it("says the first move is not held", async () => {
    expect((await form(0)).description).toContain("Your first move plays at once.");
  });

  it("starts the game with the think time chosen, and remembers it", () => {
    const start = newGameStart({ ...DEFAULT_NEW_GAME_SETTINGS, thinkTime: 5, punish: true });
    expect(start.game.thinkTime).toBe(5);
    expect(start.remembered.thinkTime).toBe(5);
  });
});
