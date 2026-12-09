/** No lessons on book moves (architecture §5.1): a move into the opening book is never taught. */

import { describe, expect, it } from "vitest";
import {
  Game,
  STANDARD_START,
  loadOpeningBook,
  newSession,
  userMove,
  type Candidate,
  type Engine,
  type Engines,
  type FiredRule,
  type SessionState,
} from "../src/index.ts";

const book = await loadOpeningBook();

/** A rule that fires on every move it is asked about, as the opening pack's early_queen would on these. */
const earlyQueen: FiredRule = {
  rule: "chess-teacher/opening/early_queen",
  packVersion: 1,
  squares: ["h5"],
  facts: {},
  text: { "en-GB": { title: "Develop before you bring the queen out", text: "{move} moves your queen." } },
  engine: "required",
  maxPerGame: null,
  advice: null,
};

/** Engines whose analysis is `lines[fen]` (nothing elsewhere), with the rule above. */
const engines = (lines: Record<string, Candidate[]>, withBook: boolean): Engines => {
  const analyst: Engine = {
    analyse: (fen) => Promise.resolve(lines[fen] ?? []),
    play: () => Promise.reject(new Error("the analyst doesn't play")),
  };
  return {
    analyst,
    opponent: analyst,
    rules: { judge: () => [earlyQueen] },
    ...(withBook ? { book } : {}),
  };
};

const at = (moves: string[], start = STANDARD_START) => new Game(start, moves).fen;
const played = (moves: string[], userColour: "w" | "b", startFen = STANDARD_START): SessionState => ({
  ...newSession({ userColour, startFen }),
  moves,
});

// 1. e4 e5, and 2. Qh5: the Wayward Queen Attack, a named line the queen rule fires on.
const OPENING = ["e2e4", "e7e5"];
const QUEEN_LINES: Record<string, Candidate[]> = {
  [at(OPENING)]: [{ move: "g1f3", score: 30, pv: ["g1f3", "b8c6"] }],
  [at([...OPENING, "d1h5"])]: [{ move: "b8c6", score: 30, pv: ["b8c6", "f1c4"] }],
  // 2... Nc6 3. Qf3, which no named line plays.
  [at([...OPENING, "d1h5", "b8c6"])]: [{ move: "f1c4", score: 0, pv: ["f1c4", "g7g6"] }],
  [at([...OPENING, "d1h5", "b8c6", "h5f3"])]: [{ move: "g8f6", score: 60, pv: ["g8f6", "b1c3"] }],
};

// 1. e4 e5 2. Nf3, and 2... f6: the Damiano Defence, a named line that loses a pawn at once.
const DAMIANO = ["e2e4", "e7e5", "g1f3"];
const DAMIANO_LINES: Record<string, Candidate[]> = {
  [at(DAMIANO)]: [{ move: "b8c6", score: -30, pv: ["b8c6", "f1b5"] }],
  [at([...DAMIANO, "f7f6"])]: [
    { move: "f3e5", score: 170, pv: ["f3e5", "f6e5", "d1h5", "e8e7", "h5e5", "e7f7", "f1c4"] },
  ],
};

const taught = (s: SessionState) =>
  s.lessons.map((l) => (l.source === "rule" ? l.rule : l.source === "diagnosis" ? l.mistake : l.feature));

describe("a move into the opening book", () => {
  it("gets no rule's lesson", async () => {
    const made = await userMove(played(OPENING, "w"), "d1h5", engines(QUEEN_LINES, true));
    expect([taught(made.state), made.events]).toEqual([[], []]);
  });

  it("gets no diagnosed lesson", async () => {
    const noRules = (withBook: boolean) => ({
      ...engines(DAMIANO_LINES, withBook),
      rules: { judge: () => [] },
    });
    // Without the book, diagnose finds the mistake.
    const without = await userMove(played(DAMIANO, "b"), "f7f6", noRules(false));
    expect(without.state.lessons.map((l) => l.source)).toEqual(["diagnosis"]);
    const made = await userMove(played(DAMIANO, "b"), "f7f6", noRules(true));
    expect(made.state.lessons).toEqual([]);
  });

  it("still records the move's evaluation", async () => {
    const made = await userMove(played(OPENING, "w"), "d1h5", engines(QUEEN_LINES, true));
    expect(made.state.scores).toEqual([null, 30, -30]);
  });
});

describe("a move that leaves the book", () => {
  it("is taught as before, in a game whose earlier book move wasn't", async () => {
    const e = engines(QUEEN_LINES, true);
    const inBook = await userMove(played(OPENING, "w"), "d1h5", e);
    const replied = { ...inBook.state, moves: [...inBook.state.moves, "b8c6"] };
    const made = await userMove(replied, "h5f3", e);
    expect(taught(made.state)).toEqual(["chess-teacher/opening/early_queen"]);
    expect(made.state.lessons[0]?.userMove).toBe("h5f3");
  });
});

describe("the same move", () => {
  it("is taught in a game set up from a position, book or not", async () => {
    const start = at(OPENING);
    const made = await userMove(played([], "w", start), "d1h5", engines(QUEEN_LINES, true));
    expect(taught(made.state)).toEqual(["chess-teacher/opening/early_queen"]);
  });

  it("is taught when no book is given", async () => {
    const made = await userMove(played(OPENING, "w"), "d1h5", engines(QUEEN_LINES, false));
    expect(taught(made.state)).toEqual(["chess-teacher/opening/early_queen"]);
  });
});
