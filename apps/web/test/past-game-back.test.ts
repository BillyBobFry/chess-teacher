import { describe, expect, it } from "vitest";
import { backFrom } from "../src/components/PastGame.tsx";
import type { Route } from "../src/lib/router.ts";

describe("the way back from a past game", () => {
  const principle: Route = { page: "principle", source: "features", id: "hanging" };

  it("is to Home when it was opened there", () => {
    expect(backFrom({ page: "home" }, null)).toEqual({ route: { page: "home" }, label: "Back to home" });
  });

  it("is to the principle's page when it was opened there", () => {
    expect(backFrom(principle, "Loose pieces")).toEqual({ route: principle, label: "Back to Loose pieces" });
  });

  it.each<[string, Route | null]>([
    ["the list of games", { page: "games" }],
    ["another page", { page: "progress" }],
    ["outside the app", null],
    ["a principle with no name", principle],
  ])("is to the player's games from %s", (_, previous) => {
    expect(backFrom(previous, null)).toEqual({ route: { page: "games" }, label: "Back to your games" });
  });
});
