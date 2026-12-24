import { Game, newSession, resign, type SessionState } from "@chess-teacher/core";
import { describe, expect, it } from "vitest";
import { chartResult, chartResultText, resultText } from "../src/lib/result.ts";

const FOOLS_MATE = ["f2f3", "e7e5", "g2g4", "d8h4"];

const said = (state: SessionState) => resultText(new Game(state.startFen, state.moves), state);

describe("how a finished game ended, in a sentence", () => {
  it("says checkmate when the board ended it, and resigning when the player resigned", () => {
    const mated = { ...newSession({ userColour: "w" }), moves: FOOLS_MATE };
    expect(said(mated)).toBe("Checkmate. You lost this one.");
    expect(said({ ...mated, userColour: "b" })).toBe("Checkmate. You won!");
    expect(said(resign({ ...newSession({ userColour: "w" }), moves: ["e2e4"] }))).toBe("You resigned.");
  });

  it("says who won an imported game that didn't end on the board, and never that the player resigned", () => {
    const early = { ...newSession({ userColour: "w" }), moves: ["e2e4", "e7e5"] };
    expect(said({ ...early, result: "won" })).toBe("You won this game.");
    expect(said({ ...early, result: "lost" })).toBe("You lost this game.");
    expect(said({ ...early, result: "drawn" })).toBe("Draw.");
    expect(said(early)).toBe("Game ended.");
  });
});

describe("a game's result on a chart, in words", () => {
  it("is won, lost or drawn, or no result for a game stopped early or still being played", () => {
    const words = (["won", "lost", "drawn", "ended", null] as const).map((o) =>
      chartResultText(chartResult(o)),
    );
    expect(words).toEqual(["Won", "Lost", "Drawn", "No result", "No result"]);
  });
});
