import {
  gameOf,
  loadOpeningBook,
  newSession,
  startUserTurn,
  takeBack,
  userMove,
  type OpeningBook,
  type SessionState,
} from "@chess-teacher/core";
import type * as core from "@chess-teacher/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SavedGame } from "../src/game/storage.ts";
import { REENABLE_CP, type ThinkTime } from "../src/game/think-time.ts";
import { useGame } from "../src/game/useGame.ts";
import { shownLesson } from "./lesson-fixture.ts";

/**
 * The web tests have no React renderer: each hook call gets its own cell, by the order of the
 * calls, so a "render" (a call of `useGame`) reads what the last one set. Effects run once,
 * after the first render, as on mount.
 */
const react = vi.hoisted(() => ({
  cells: [] as unknown[],
  next: 0,
  mounted: false,
  effects: [] as (() => void)[],
}));
vi.mock("react", () => {
  const isUpdate = (v: unknown): v is (previous: unknown) => unknown => typeof v === "function";
  const cell = (initial: () => unknown) => {
    const i = react.next++;
    if (!(i in react.cells)) react.cells[i] = initial();
    return i;
  };
  return {
    useState: (initial: unknown) => {
      const i = cell(() => initial);
      const set = (v: unknown) => {
        react.cells[i] = isUpdate(v) ? v(react.cells[i]) : v;
      };
      return [react.cells[i], set];
    },
    useRef: (initial: unknown) => react.cells[cell(() => ({ current: initial }))],
    useCallback: <F>(fn: F) => fn,
    useEffect: (effect: () => void) => {
      if (!react.mounted) react.effects.push(effect);
    },
  };
});
/** The opening book, as the query cache holds it: null while it loads. */
const cache = vi.hoisted(() => {
  const c = {
    book: null as OpeningBook | null,
    get: (queryKey: unknown) => (Array.isArray(queryKey) && queryKey[0] === "openingBook" ? c.book : null),
  };
  return c;
});
vi.mock("@tanstack/react-query", () => ({
  queryOptions: <T>(options: T) => options,
  useQuery: ({ queryKey }: { queryKey?: unknown }) => ({ data: cache.get(queryKey) }),
}));
vi.mock("../src/api/queries.ts", () => ({
  meQuery: {},
  queryClient: { prefetchQuery: () => Promise.resolve() },
  revealExplanationQuery: () => ({}),
}));
const engines = vi.hoisted(() => ({
  get: vi.fn<() => Promise<{ engines: object; depth: number }>>(),
}));
vi.mock("../src/engine/engines.ts", () => ({ startEngines: () => {}, getEngines: engines.get }));

/** The game the server hands back. */
const server = vi.hoisted(() => ({ active: null as SavedGame | null }));
vi.mock("../src/game/storage.ts", () => {
  class ConflictError extends Error {}
  class Saver {
    save() {}
    flush() {
      return Promise.resolve();
    }
  }
  return {
    ConflictError,
    Saver,
    loadActiveGame: () => Promise.resolve(server.active),
    createGame: (game: Omit<SavedGame, "id" | "stateVersion" | "version">) =>
      Promise.resolve({ ...game, id: "created", stateVersion: 0, version: 1 }),
  };
});

// The engine work is stubbed: these tests are about when the player's move plays.
vi.mock("@chess-teacher/core", async (importOriginal) => ({
  ...(await importOriginal<typeof core>()),
  startUserTurn: vi.fn(),
  userMove: vi.fn(),
  takeBack: vi.fn(),
}));

/** A position after `moves`, already analysed: the game waits there for the player's move. */
function ready(moves: string[]): SessionState {
  const s: SessionState = { ...newSession({ userColour: "w" }), moves };
  return { ...s, analysis: { fen: gameOf(s).fen, candidates: [] } };
}

/** As `ready`, with the player's score there, from their side, as the engine saw it. */
function scored(moves: string[], score: number): SessionState {
  const s = ready(moves);
  return { ...s, analysis: { fen: gameOf(s).fen, candidates: [{ move: "a2a3", score, pv: ["a2a3"] }] } };
}

const savedGame = (state: SessionState): SavedGame => ({
  version: 1,
  id: "g1",
  stateVersion: 1,
  state,
  opponentRating: 1500,
  reveal: null,
  finished: false,
});

function render(thinkTime: ThinkTime) {
  react.next = 0;
  const game = useGame({ llmEnabled: false, resumedThinkTime: thinkTime });
  if (!react.mounted) {
    react.mounted = true;
    for (const effect of react.effects.splice(0)) effect();
  }
  return game;
}

/** Let `ms` pass, and the promises due by then (loading, saving, the engine stubs) run. */
const wait = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

/** Out of the opening book since Black's first move, 1... b5, so the player's moves wait. */
const GAME = ["e2e4", "b7b5", "g1f3", "b8c6"];
const ITALIAN = ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "f8c5"];
/** Out of the book after 2. a3 or 2. d4. 1. f3 e5 2. a3 Qh4+: only 3. g3 gets out of check; after 2. d4 Qh4+, 3. Kd2 does too. */
const ONE_REPLY = ["f2f3", "e7e5", "a2a3", "d8h4"];
const TWO_REPLIES = ["f2f3", "e7e5", "d2d4", "d8h4"];

/** A game in progress, loaded with the player to move and a think time of 10 seconds. */
async function loaded(moves = GAME) {
  server.active = savedGame(ready(moves));
  render(10);
  await wait();
}

beforeEach(async () => {
  cache.book = await loadOpeningBook();
  vi.useFakeTimers();
  react.cells = [];
  react.mounted = false;
  react.effects = [];
  vi.mocked(userMove).mockClear();
  engines.get.mockReset().mockResolvedValue({ engines: {}, depth: 1 });
  vi.mocked(takeBack).mockImplementation((s) => ready(s.moves.slice(0, -2)));
  vi.mocked(startUserTurn).mockImplementation((s) =>
    Promise.resolve({ state: { ...s, analysis: { fen: gameOf(s).fen, candidates: [] } }, events: [] }),
  );
  // The opponent's reply comes with the player's move.
  vi.mocked(userMove).mockImplementation((s, uci) =>
    Promise.resolve({ state: ready([...s.moves, uci, "d7d5"]), events: [] }),
  );
});

afterEach(() => {
  vi.useRealTimers();
});

describe("think time before a move plays", () => {
  it("plays a move at once when the game has none", async () => {
    server.active = savedGame(ready(GAME));
    render(0);
    await wait();
    expect(render(0).move("d2d4")).toBe(true);
    expect(render(0).held).toBeNull();
    await wait();
    expect(vi.mocked(userMove)).toHaveBeenCalledTimes(1);
    expect(render(0).game?.state.moves).toEqual([...GAME, "d2d4", "d7d5"]);
  });

  it("plays the player's first move of a new game at once", async () => {
    render(10);
    await wait();
    await render(10).newGame({
      colour: "w",
      opponentRating: 1500,
      easy: false,
      openingChoice: null,
      thinkTime: 10,
      mode: "standard",
    });
    await wait();
    expect(render(10).thinkTime).toBe(10);
    expect(render(10).move("e2e4")).toBe(true);
    expect(render(10).held).toBeNull();
    await wait();
    expect(vi.mocked(userMove)).toHaveBeenCalledTimes(1);
  });

  it("plays a move at once while the game is in the opening book, and holds one once it has left", async () => {
    await loaded(ITALIAN);
    expect(render(10).move("h2h4")).toBe(true);
    expect(render(10).held).toBeNull();
    await wait();
    expect(vi.mocked(userMove)).toHaveBeenCalledTimes(1);
    expect(render(10).move("c2c3")).toBe(true);
    expect(render(10).held?.uci).toBe("c2c3");
  });

  it("plays the only legal move at once", async () => {
    await loaded(ONE_REPLY);
    expect(render(10).move("g2g3")).toBe(true);
    expect(render(10).held).toBeNull();
    await wait();
    expect(vi.mocked(userMove)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(userMove)).toHaveBeenCalledWith(expect.anything(), "g2g3", expect.anything());
  });

  it("holds a move where there are two legal moves", async () => {
    await loaded(TWO_REPLIES);
    expect(render(10).move("g2g3")).toBe(true);
    expect(render(10).held?.uci).toBe("g2g3");
    await wait(9_999);
    expect(vi.mocked(userMove)).not.toHaveBeenCalled();
  });

  it("holds a move in a book position while the book is still loading", async () => {
    cache.book = null;
    await loaded(ITALIAN);
    expect(render(10).move("c2c3")).toBe(true);
    expect(render(10).held?.uci).toBe("c2c3");
  });

  it("holds a move made early, without playing it, and plays it once the time is up", async () => {
    await loaded();
    await wait(3_000);
    expect(render(10).move("d2d4")).toBe(true);
    expect(render(10).held?.uci).toBe("d2d4");
    expect(render(10).game?.state.moves).toEqual(GAME);
    await wait(6_999);
    expect(vi.mocked(userMove)).not.toHaveBeenCalled();
    await wait(1);
    expect(vi.mocked(userMove)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(userMove)).toHaveBeenCalledWith(expect.anything(), "d2d4", expect.anything());
    expect(render(10).held).toBeNull();
    expect(render(10).game?.state.moves).toEqual([...GAME, "d2d4", "d7d5"]);
  });

  it("plays a move made after the time is up at once", async () => {
    await loaded();
    await wait(10_000);
    expect(render(10).move("d2d4")).toBe(true);
    expect(render(10).held).toBeNull();
    await wait();
    expect(vi.mocked(userMove)).toHaveBeenCalledTimes(1);
  });

  it("cancels a held move, and the turn's time keeps running", async () => {
    await loaded();
    await wait(2_000);
    render(10).move("d2d4");
    await wait(2_000);
    render(10).cancelHeld();
    expect(render(10).held).toBeNull();
    await wait(20_000);
    expect(vi.mocked(userMove)).not.toHaveBeenCalled();
    // The time ran out while nothing was held, so the next move plays at once.
    render(10).move("f1c4");
    expect(render(10).held).toBeNull();
    await wait();
    expect(vi.mocked(userMove)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(userMove)).toHaveBeenCalledWith(expect.anything(), "f1c4", expect.anything());
  });

  it("replaces a held move with another, which plays when the first would have", async () => {
    await loaded();
    await wait(2_000);
    render(10).move("d2d4");
    await wait(5_000);
    expect(render(10).move("f1c4")).toBe(true);
    expect(render(10).held?.uci).toBe("f1c4");
    await wait(2_999);
    expect(vi.mocked(userMove)).not.toHaveBeenCalled();
    await wait(1);
    expect(vi.mocked(userMove)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(userMove)).toHaveBeenCalledWith(expect.anything(), "f1c4", expect.anything());
  });

  it("plays the better move a lesson showed at once, in place of a held move, after going back to it", async () => {
    const s = ready(GAME);
    server.active = savedGame({ ...s, lessons: [shownLesson(gameOf(s).fen, "d2d4", "f1b5")] });
    render(10);
    await wait(2_000);
    render(10).move("d2d4");
    expect(render(10).held?.uci).toBe("d2d4");
    expect(render(10).move("f1b5")).toBe(true);
    expect(render(10).held).toBeNull();
    await wait(20_000);
    expect(vi.mocked(userMove)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(userMove)).toHaveBeenCalledWith(expect.anything(), "f1b5", expect.anything());
  });

  it("starts the time again when the opponent's reply is on the board", async () => {
    await loaded();
    await wait(10_000);
    render(10).move("d2d4");
    await wait();
    await wait(9_000);
    render(10).move("f1d3");
    expect(render(10).held?.uci).toBe("f1d3");
  });

  it("starts the time again after an undo, and offers no undo while a move is held", async () => {
    await loaded();
    await wait(8_000);
    render(10).undo();
    await wait();
    expect(render(10).game?.state.moves).toEqual(GAME.slice(0, 2));
    await wait(4_000);
    render(10).move("d2d4");
    expect(render(10).held?.uci).toBe("d2d4");
    expect(render(10).canUndo).toBe(false);
    render(10).undo();
    expect(render(10).game?.state.moves).toEqual(GAME.slice(0, 2));
    expect(render(10).held?.uci).toBe("d2d4");
  });

  it("drops a held move when a new game starts", async () => {
    await loaded();
    render(10).move("d2d4");
    await render(10).newGame({
      colour: "w",
      opponentRating: 1500,
      easy: false,
      openingChoice: null,
      thinkTime: 10,
      mode: "standard",
    });
    expect(render(10).held).toBeNull();
    await wait(20_000);
    expect(vi.mocked(userMove)).not.toHaveBeenCalled();
    expect(render(10).held).toBeNull();
  });

  it("drops a held move when the game is resigned", async () => {
    await loaded();
    render(10).move("d2d4");
    render(10).resign();
    expect(render(10).held).toBeNull();
    await wait(20_000);
    expect(vi.mocked(userMove)).not.toHaveBeenCalled();
  });
});

describe("stopping the wait for the rest of the game", () => {
  /** A game in progress where the player has a lead the engine scores at `score`. */
  async function ahead(score: number) {
    server.active = savedGame(scored(GAME, score));
    render(10);
    await wait();
  }

  it("is offered while the player is clearly winning and the turn's time runs, and not after", async () => {
    await ahead(600);
    expect(render(10).skipOffered).toBe(true);
    await wait(10_000);
    expect(render(10).skipOffered).toBe(false);
  });

  it("is not offered in the opening book, where no move waits", async () => {
    server.active = savedGame(scored(ITALIAN, 600));
    render(10);
    await wait();
    expect(render(10).skipOffered).toBe(false);
  });

  it("is not offered when the player has only one legal move, which doesn't wait", async () => {
    server.active = savedGame(scored(ONE_REPLY, 600));
    render(10);
    await wait();
    expect(render(10).skipOffered).toBe(false);
  });

  it("is not offered while the game is close, or with no think time", async () => {
    await ahead(400);
    expect(render(10).skipOffered).toBe(false);
    render(10).move("d2d4");
    expect(render(10).skipOffered).toBe(false);
  });

  it("plays a held move at once, and the moves after it too", async () => {
    await ahead(600);
    await wait(2_000);
    render(10).move("d2d4");
    expect(render(10).skipOffered).toBe(true);
    render(10).skipWait();
    expect(render(10).held).toBeNull();
    expect(render(10).skipOffered).toBe(false);
    await wait();
    expect(vi.mocked(userMove)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(userMove)).toHaveBeenCalledWith(expect.anything(), "d2d4", expect.anything());
    vi.mocked(userMove).mockImplementationOnce((s, uci) =>
      Promise.resolve({ state: scored([...s.moves, uci, "g8f6"], REENABLE_CP + 100), events: [] }),
    );
    // The reply is on the board, and the engine has given no score there: the wait stays off.
    expect(render(10).move("f1c4")).toBe(true);
    expect(render(10).held).toBeNull();
    await wait();
    expect(vi.mocked(userMove)).toHaveBeenCalledTimes(2);
    // Still ahead, if no longer clearly winning: the wait stays off.
    expect(render(10).error).toBeNull();
    vi.mocked(userMove).mockImplementationOnce((s, uci) =>
      Promise.resolve({ state: ready([...s.moves, uci, "h7h6"]), events: [] }),
    );
    expect(render(10).move("b1c3")).toBe(true);
    expect(render(10).held).toBeNull();
    await wait();
    expect(vi.mocked(userMove)).toHaveBeenCalledTimes(3);
    expect(render(10).game?.state.moves).toEqual([...GAME, "d2d4", "d7d5", "f1c4", "g8f6", "b1c3", "h7h6"]);
  });

  it("is not reset by a take-back", async () => {
    await ahead(600);
    render(10).skipWait();
    // Taken back to a position the player still leads in, if not clearly. Taken back to one
    // under REENABLE_CP, the wait comes back and "Waiting is back" is said, as for any turn:
    // the hysteresis at work, not a reset.
    vi.mocked(takeBack).mockImplementationOnce((s) => scored(s.moves.slice(0, -2), REENABLE_CP + 50));
    render(10).undo();
    await wait();
    expect(render(10).game?.state.moves).toEqual(GAME.slice(0, 2));
    expect(render(10).waitBack).toBe(false);
    expect(render(10).move("d2d4")).toBe(true);
    expect(render(10).held).toBeNull();
  });

  it("says the wait is back once, not again when a move held in that turn is cancelled", async () => {
    await ahead(600);
    render(10).skipWait();
    vi.mocked(userMove).mockImplementationOnce((s, uci) =>
      Promise.resolve({ state: scored([...s.moves, uci, "d7d5"], REENABLE_CP - 200), events: [] }),
    );
    render(10).move("d2d4");
    await wait();
    expect(render(10).waitBack).toBe(true);
    render(10).move("f1c4");
    expect(render(10).waitBack).toBe(false);
    render(10).cancelHeld();
    expect(render(10).waitBack).toBe(false);
  });

  it("with nothing held, lets the next move play at once", async () => {
    await ahead(600);
    render(10).skipWait();
    expect(render(10).skipOffered).toBe(false);
    expect(vi.mocked(userMove)).not.toHaveBeenCalled();
    expect(render(10).move("d2d4")).toBe(true);
    expect(render(10).held).toBeNull();
  });

  it("comes back, and says so once, when the player's lead falls away", async () => {
    await ahead(600);
    render(10).skipWait();
    vi.mocked(userMove).mockImplementationOnce((s, uci) =>
      Promise.resolve({ state: scored([...s.moves, uci, "d7d5"], 100), events: [] }),
    );
    render(10).move("d2d4");
    await wait();
    expect(render(10).waitBack).toBe(true);
    expect(render(10).skipOffered).toBe(false);
    vi.mocked(userMove).mockImplementationOnce((s, uci) =>
      Promise.resolve({ state: ready([...s.moves, uci, "g8f6"]), events: [] }),
    );
    // Moved once the time is up, so it plays at once and nothing held clears the line.
    await wait(10_000);
    expect(render(10).move("f1c4")).toBe(true);
    expect(render(10).held).toBeNull();
    expect(render(10).waitBack).toBe(true);
    await wait();
    expect(vi.mocked(userMove)).toHaveBeenCalledTimes(2);
    // Said for the turn it came back in, not the next, though the wait is still on there.
    expect(render(10).waitBack).toBe(false);
    expect(render(10).move("b1c3")).toBe(true);
    expect(render(10).held?.uci).toBe("b1c3");
  });

  it("is reset by a new game", async () => {
    await ahead(600);
    render(10).skipWait();
    await render(10).newGame({
      colour: "w",
      opponentRating: 1500,
      easy: false,
      openingChoice: null,
      thinkTime: 10,
      mode: "standard",
    });
    await wait();
    // Out of the book at once, so the player's second move would wait.
    vi.mocked(userMove).mockImplementationOnce((s, uci) =>
      Promise.resolve({ state: ready([...s.moves, uci, "b7b5"]), events: [] }),
    );
    render(10).move("e2e4");
    await wait();
    // The player's second move of the new game waits again.
    expect(render(10).move("g1f3")).toBe(true);
    expect(render(10).held?.uci).toBe("g1f3");
  });
});

describe("when a game ended", () => {
  it("keeps the time it ended, however long it stays on screen after", async () => {
    vi.setSystemTime(new Date(2026, 11, 21, 23, 0));
    await loaded();
    expect(render(10).finishedAt).toBeNull();
    vi.setSystemTime(new Date(2026, 11, 21, 23, 10));
    render(10).resign();
    // Past midnight, the finished game still on screen.
    vi.setSystemTime(new Date(2026, 11, 22, 0, 5));
    await wait();
    expect(render(10).finishedAt).toEqual(new Date(2026, 11, 21, 23, 10));
  });

  it("has no end for the next game, until it ends", async () => {
    await loaded();
    render(10).resign();
    await render(10).newGame({
      colour: "w",
      opponentRating: 1500,
      easy: false,
      openingChoice: null,
      thinkTime: 10,
      mode: "standard",
    });
    await wait();
    expect(render(10).finishedAt).toBeNull();
  });
});

describe("resigning with a lesson open", () => {
  it("ends the game with the lesson closed but kept, and nothing left waiting for the player", async () => {
    const s = ready(GAME);
    const open = { ...shownLesson(gameOf(s).fen, "d2d4", "f1b5"), revealed: true };
    const lessons = [open, { ...open, id: 2, status: "pending" as const, revealed: false }];
    server.active = { ...savedGame({ ...s, lessons }), reveal: { lessonId: 1 } };
    render(0);
    await wait();
    expect(render(0).game?.reveal).toEqual({ lessonId: 1 });

    render(0).resign();
    await wait();
    const { game, busy, pendingMove, canUndo, canRedo } = render(0);
    expect(game).toMatchObject({ finished: true, reveal: null, state: { resigned: true, moves: GAME } });
    expect(game?.state.lessons.map((l) => l.status)).toEqual(["triggered", "expired"]);
    expect({ busy, pendingMove, canUndo, canRedo }).toEqual({
      busy: null,
      pendingMove: null,
      canUndo: false,
      canRedo: false,
    });
  });
});

describe("the warning that the opponent has spotted something", () => {
  const WARNING = { text: "Your opponent has spotted something…", tone: "info" };
  const shown = () => render(0).toasts.map(({ text, tone }) => ({ text, tone }));

  /** The player's next move, answered by `reply`, brings `events` about lessons 1 and 2. */
  const nextMoveBrings = (reply: string, events: core.GameEvent[]) =>
    vi.mocked(userMove).mockImplementationOnce((s, uci) => {
      const lesson = shownLesson(gameOf(ready(GAME)).fen, "d2d4", "f1b5");
      const state = { ...ready([...s.moves, uci, reply]), lessons: [lesson, { ...lesson, id: 2 }] };
      return Promise.resolve({ state, events });
    });

  beforeEach(async () => {
    server.active = savedGame(ready(GAME));
    render(0);
    await wait();
  });

  it("goes when a lesson opens, and other toasts stay", async () => {
    nextMoveBrings("d7d5", [
      { kind: "warning", lessonId: 1 },
      { kind: "fixed", lessonId: 2 },
    ]);
    render(0).move("d2d4");
    await wait();
    expect(render(0).game?.reveal).toBeNull();
    expect(shown()).toEqual([WARNING, expect.objectContaining({ tone: "success" })]);

    nextMoveBrings("g8f6", [{ kind: "triggered", lessonId: 1 }]);
    render(0).move("f1c4");
    await wait();
    expect(render(0).game?.reveal).toEqual({ lessonId: 1 });
    expect(shown()).toEqual([expect.objectContaining({ tone: "success" })]);
  });

  it("isn't left over a lesson that opens on the same move", async () => {
    nextMoveBrings("d7d5", [
      { kind: "triggered", lessonId: 1 },
      { kind: "warning", lessonId: 2 },
    ]);
    render(0).move("d2d4");
    await wait();
    expect(render(0).game?.reveal).toEqual({ lessonId: 1 });
    expect(shown()).toEqual([]);
  });
});

describe("what the board is busy with once the player's move is checked", () => {
  /** The player's move is checked, and the engines for the reply take a second to come. */
  async function checkedWithSlowEngines() {
    server.active = savedGame(ready(GAME));
    render(0);
    await wait();
    engines.get.mockResolvedValueOnce({ engines: {}, depth: 1 }).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve({ engines: {}, depth: 1 }), 1000);
        }),
    );
    render(0).move("d2d4");
    await wait();
  }

  it("stays busy while the engines are fetched again, then is done", async () => {
    await checkedWithSlowEngines();
    expect(render(0).pendingMove).toBeNull();
    expect(render(0).busy).not.toBeNull();
    await wait(999);
    expect(render(0).busy).not.toBeNull();
    await wait(1);
    expect(render(0).busy).toBeNull();
  });

  it("is not left busy when the engines can't be fetched again", async () => {
    server.active = savedGame(ready(GAME));
    render(0);
    await wait();
    engines.get
      .mockResolvedValueOnce({ engines: {}, depth: 1 })
      .mockRejectedValueOnce(new Error("No engines"));
    render(0).move("d2d4");
    await wait();
    expect(render(0).busy).toBeNull();
    expect(render(0).error).not.toBeNull();
  });
});
