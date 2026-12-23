/** Diagnosed lessons the player turned off: the concept a move is taught with, and none at all. */

import { describe, expect, it } from "vitest";
import {
  Game,
  MATE_SCORE,
  chooseConcepts,
  newSession,
  opponentMove,
  upgradeSession,
  userMove,
  type Candidate,
  type Claim,
  type Engines,
  type FiredRule,
  type LineOutcome,
  type SavedSessionState,
} from "../src/index.ts";

const line = (moves: string[]): LineOutcome => ({
  line: moves,
  side: "b",
  mates: false,
  balanceEnd: 0,
  captures: [],
  key: null,
  motifs: [],
});

// A quiet move that left the king in the centre, and a piece their reply chases.
const KING_AND_TIME: Claim[] = [
  { kind: "punishment", outcome: line(["g8f6"]), lost: 0 },
  { kind: "king_in_centre", king: "e1", checks: 1 },
  { kind: "tempo", move: "g8f6", target: "e4", by: "opponent" },
  { kind: "tempo", move: "d2d4", target: "e5", by: "user" },
];

describe("the concept a diagnosed lesson teaches", () => {
  it("is the one coaches reach for first when every lesson is on", () => {
    expect(chooseConcepts("positional", KING_AND_TIME, [])).toEqual({
      concept: "king_in_centre",
      secondary: "lost_time",
    });
  });

  it("is the next one the claims support when the first is turned off", () => {
    expect(chooseConcepts("positional", KING_AND_TIME, ["king_in_centre"])).toEqual({
      concept: "lost_time",
      secondary: "tempo_attack",
    });
  });

  it("skips a turned-off concept as the secondary one too", () => {
    expect(chooseConcepts("positional", KING_AND_TIME, ["lost_time"])).toEqual({
      concept: "king_in_centre",
      secondary: "tempo_attack",
    });
  });

  it("is untouched by turning off another concept of its family", () => {
    expect(chooseConcepts("positional", KING_AND_TIME, ["king_shelter", "back_rank"])).toEqual({
      concept: "king_in_centre",
      secondary: "lost_time",
    });
  });

  it("is untouched by turning off a rule's lesson of the same name", () => {
    const hanging: Claim[] = [
      { kind: "punishment", outcome: line(["d8h4"]), lost: 3 },
      { kind: "count", square: "h4", attackers: 1, defenders: 0, moved: true, capture: false },
    ];
    expect(chooseConcepts("loses_material", hanging, ["chess-teacher/material/hanging_piece"])).toEqual({
      concept: "hanging_piece",
      secondary: null,
    });
  });

  it("is none, and so is the lesson, when every concept the claims support is turned off", () => {
    expect(
      chooseConcepts("positional", KING_AND_TIME, ["king_in_centre", "lost_time", "tempo_attack"]),
    ).toBeNull();
  });

  it("is none, but the lesson stands, when the claims support no concept at all", () => {
    expect(chooseConcepts("positional", [], ["king_in_centre"])).toEqual({ concept: null, secondary: null });
  });
});

describe("a move whose every concept is turned off", () => {
  // White mates with Re8#; 1. h3 lets Black cover the back rank with Rb8 (core.test.ts, "a
  // missed checkmate"). Diagnosis names one concept for it: the player's own mate.
  const start = "6k1/5ppp/8/8/8/8/1r3PPP/2BRR1K1 w - - 0 1";
  const at = (moves: string[]) => new Game(start, moves).fen;
  const lines: Record<string, Candidate[]> = {
    [start]: [{ move: "e1e8", score: MATE_SCORE - 1, pv: ["e1e8"] }],
    [at(["h2h3"])]: [{ move: "b2b8", score: -900, pv: ["b2b8", "c1e3"] }],
    [at(["h2h3", "b2b8"])]: [{ move: "c1e3", score: 900, pv: ["c1e3"] }],
  };
  const rule: FiredRule = {
    rule: "chess-teacher/pieces/luft",
    packVersion: 1,
    squares: ["h3"],
    facts: {},
    text: { "en-GB": { title: "Make luft", text: "{move} gives the king air." } },
    engine: "ignored",
    maxPerGame: null,
    advice: null,
  };
  const engines = (fired: FiredRule[] = []): Engines => ({
    analyst: { analyse: (fen) => Promise.resolve(lines[fen] ?? []), play: () => Promise.reject(new Error()) },
    opponent: { analyse: () => Promise.reject(new Error()), play: () => Promise.resolve("b2b8") },
    rules: { judge: () => fired },
  });
  const played = async (disabledLessons: string[], fired: FiredRule[] = []) =>
    userMove(
      newSession({ userColour: "w", startFen: start, config: { disabledLessons } }),
      "h2h3",
      engines(fired),
    );

  it("is taught as ever when its concept is on", async () => {
    const { state } = await played([]);
    expect(state.lessons).toMatchObject([{ source: "diagnosis", concept: "missed_mate" }]);
  });

  it("gets no diagnosed lesson, and nothing is said about it", async () => {
    const { state, events } = await played(["missed_mate"]);
    expect(state.lessons).toEqual([]);
    expect(events).toEqual([]);
  });

  it("is still taught by a rule's lesson, shown on its own", async () => {
    const made = await played(["missed_mate"], [rule]);
    expect(made.state.lessons).toMatchObject([{ source: "rule", rule: rule.rule, deferred: false }]);
    const replied = await opponentMove(made.state, engines([rule]));
    expect(replied.state.lessons).toMatchObject([{ source: "rule", status: "triggered", deferred: false }]);
  });

  it("gets no rule's lesson either when that is turned off too", async () => {
    const { state } = await played(["missed_mate", rule.rule], [rule]);
    expect(state.lessons).toEqual([]);
  });
});

describe("a game saved with rules turned off (version 15)", () => {
  it("keeps them turned off, as lessons, with every concept on", () => {
    const s = newSession({ userColour: "w" });
    const saved: SavedSessionState = {
      ...s,
      version: 15,
      config: { ...s.config, disabledRules: ["chess-teacher/opening/early_queen"] },
    };
    delete saved.config.disabledLessons;
    expect(upgradeSession(saved)).toEqual({
      ...s,
      config: { ...s.config, disabledLessons: ["chess-teacher/opening/early_queen"] },
      takebacks: null,
      undone: null,
    });
  });
});
