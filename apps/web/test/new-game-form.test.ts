import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { NewGame } from "../src/components/NewGame.tsx";
import { DEFAULT_NEW_GAME_SETTINGS } from "../src/game/new-game-settings.ts";
import { withRegistry } from "./opening-registry.ts";

/** The form's last button, which starts the game. */
async function startButton(busy: boolean) {
  const html = await withRegistry(
    createElement(NewGame, { onStart: () => {}, busy, initial: DEFAULT_NEW_GAME_SETTINGS }),
    "loaded",
  );
  const [, attrs = "", inner = ""] = [...html.matchAll(/<button([^>]*)>(.*?)<\/button>/g)].at(-1) ?? [];
  return { name: inner.replace(/<[^>]+>/g, "").trim(), waiting: attrs.includes("data-pending") };
}

describe("the new game form's start button", () => {
  it("keeps its name while the game starts, showing that it is waiting (UX-12)", async () => {
    expect(await startButton(false)).toEqual({ name: "Start game", waiting: false });
    expect(await startButton(true)).toEqual({ name: "Start game", waiting: true });
  });
});
