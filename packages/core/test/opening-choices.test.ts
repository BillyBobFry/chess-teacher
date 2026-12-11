import { describe, expect, it } from "vitest";
import {
  OPENING_CHOICES,
  STANDARD_START,
  Game,
  canTakeBack,
  identifyOpening,
  isUserTurn,
  loadOpeningBook,
  newSession,
  opponentMove,
  startUserTurn,
  takeBack,
  userMove,
  openingChoices,
  type Engine,
  type Engines,
  type OpeningChoice,
  type SavedSessionState,
  type SessionState,
  upgradeSession,
} from "../src/index.ts";

const book = await loadOpeningBook();

const choice = (id: string): OpeningChoice => {
  const found = OPENING_CHOICES.find((c) => c.id === id);
  if (!found) throw new Error(`No opening ${id}`);
  return found;
};

/** An engine that sees nothing to teach, and an opponent that must not be asked. */
const quiet: Engine = {
  analyse: () => Promise.resolve([]),
  play: () => Promise.reject(new Error("the opponent was asked to move")),
};
const engines: Engines = { analyst: quiet, opponent: quiet };

describe("the openings a player can choose", () => {
  it("has about a dozen for each colour, each id once", () => {
    for (const colour of ["w", "b"] as const) {
      expect(openingChoices(colour).length).toBeGreaterThanOrEqual(10);
      expect(openingChoices(colour).every((c) => c.colour === colour)).toBe(true);
    }
    expect(new Set(OPENING_CHOICES.map((c) => c.id)).size).toBe(OPENING_CHOICES.length);
  });

  it("gives White lines after 1. e4 and others, and Black replies to 1. e4 and to 1. d4", () => {
    const first = (colour: "w" | "b", move: string) =>
      openingChoices(colour).filter((c) => c.moves[0] === move).length;
    expect(first("w", "e2e4")).toBeGreaterThanOrEqual(5);
    expect(openingChoices("w").length - first("w", "e2e4")).toBeGreaterThanOrEqual(5);
    expect(first("b", "e2e4")).toBeGreaterThanOrEqual(5);
    expect(first("b", "d2d4")).toBeGreaterThanOrEqual(5);
  });

  it.each(OPENING_CHOICES.map((c) => [c.id, c] as const))(
    "%s is a short legal line from the start, leaving the player to move, named as it says",
    (_id, c) => {
      expect(c.moves.length).toBeGreaterThanOrEqual(2);
      expect(c.moves.length).toBeLessThanOrEqual(8);
      const game = new Game(STANDARD_START, c.moves);
      expect(game.turn).toBe(c.colour);
      expect(game.isGameOver()).toBe(false);
      expect(identifyOpening(book, STANDARD_START, c.moves)?.name).toMatch(new RegExp(`^${c.name}`));
    },
  );
});

describe("a game started from a chosen opening", () => {
  const italian = choice("italian");
  const sicilian = choice("sicilian");

  it("starts from the standard position with the line already played, the player to move", () => {
    const s = newSession({ userColour: "w", openingChoice: italian });
    expect(s.startFen).toBe(STANDARD_START);
    expect(s.moves).toEqual(italian.moves);
    expect(s.openingChoice).toEqual({ id: "italian", plies: italian.moves.length });
    expect(s.lessons).toEqual([]);
    expect(s.bestLines).toEqual(italian.moves.map(() => null));
    expect(isUserTurn(s)).toBe(true);
    expect(identifyOpening(book, s.startFen, s.moves)?.name).toMatch(/^Italian Game/);
  });

  it("has nothing of an opening when none was chosen", () => {
    expect(newSession({ userColour: "w" }).openingChoice).toBeUndefined();
    expect(newSession({ userColour: "w" }).moves).toEqual([]);
  });

  it("refuses an opening for the other colour", () => {
    expect(() => newSession({ userColour: "b", openingChoice: italian })).toThrow();
  });

  it("goes on with the player's move, without asking the opponent for the line's moves", async () => {
    let s = newSession({ userColour: "b", openingChoice: sicilian });
    s = (await startUserTurn(s, engines)).state;
    s = (await userMove(s, "d7d6", engines)).state;
    expect(s.moves).toEqual([...sicilian.moves, "d7d6"]);
    await expect(opponentMove(s, engines)).rejects.toThrow("the opponent was asked to move");
  });

  /** The player's move and the opponent's reply, played on after the line. */
  const playedOn = (s: SessionState, moves: string[]): SessionState => ({
    ...s,
    moves: [...s.moves, ...moves],
  });

  it("can't be taken back into the line: undo stops at the game's start", () => {
    for (const c of [italian, sicilian]) {
      const start = newSession({ userColour: c.colour, openingChoice: c });
      expect(canTakeBack(start)).toBe(false);
      expect(takeBack(start)).toBeNull();
    }
    const black = playedOn(newSession({ userColour: "b", openingChoice: sicilian }), ["d7d6", "d2d4"]);
    expect(canTakeBack(black)).toBe(true);
    expect(takeBack(black)?.moves).toEqual(sicilian.moves);
    const white = playedOn(newSession({ userColour: "w", openingChoice: italian }), ["c2c3", "g8f6"]);
    expect(takeBack(white)?.moves).toEqual(italian.moves);
  });

  it("still can't be taken back into the line once saved and resumed", () => {
    const played = playedOn(newSession({ userColour: "b", openingChoice: sicilian }), ["d7d6", "d2d4"]);
    const saved: unknown = JSON.parse(JSON.stringify(played));
    const resumed = upgradeSession(saved as SavedSessionState);
    const back = takeBack(resumed);
    expect(back?.moves).toEqual(sicilian.moves);
    if (!back) throw new Error("the player's own move was not taken back");
    expect(canTakeBack(back)).toBe(false);
  });
});
