import { SessionStateSchema } from "@chess-teacher/contract";
import { OPENING_CHOICES, STANDARD_START, analyseGame, newSession } from "@chess-teacher/core";
import { describe, expect, it } from "vitest";
import { contractState } from "../src/api/client.ts";
import { SCHOLARS, scholarsEngines } from "./scholars.ts";

describe("the session state sent to the API", () => {
  it("is the core's state itself, not a copy", () => {
    const state = newSession({ userColour: "w" });
    expect(contractState(state)).toBe(state);
  });

  it("is one the contract accepts: a new game, one from an opening, a game with a lesson, an import with its result", async () => {
    const analysed = await analyseGame(
      { startFen: STANDARD_START, moves: SCHOLARS.slice(0, 6), userColour: "b" },
      scholarsEngines,
    );
    expect(analysed.lessons.length).toBeGreaterThan(0);
    const italian = OPENING_CHOICES.find((c) => c.id === "italian");
    const opened = italian ? [newSession({ userColour: "w", openingChoice: italian })] : [];
    expect(opened).toHaveLength(1);
    for (const state of [
      newSession({ userColour: "w" }),
      ...opened,
      analysed,
      { ...analysed, result: "lost" as const },
    ])
      expect(SessionStateSchema.safeParse(contractState(state)).success).toBe(true);
  });
});
