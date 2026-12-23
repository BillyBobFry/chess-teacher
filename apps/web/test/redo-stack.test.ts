import {
  DEFAULT_CONFIG,
  Game,
  detectMistake,
  gameOf,
  newSession,
  rewind,
  startUserTurn,
  takeBack,
  userMove,
  type Lesson,
  type SessionState,
} from "@chess-teacher/core";
import type * as core from "@chess-teacher/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConflictError, loadActiveGame, type SavedGame } from "../src/game/storage.ts";
import { useGame } from "../src/game/useGame.ts";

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
vi.mock("@tanstack/react-query", () => ({
  queryOptions: <T>(options: T) => options,
  useQuery: () => ({ data: null }),
}));
vi.mock("../src/api/queries.ts", () => ({
  meQuery: {},
  queryClient: { prefetchQuery: () => Promise.resolve() },
  revealExplanationQuery: () => ({}),
}));
vi.mock("../src/engine/engines.ts", () => ({
  startEngines: () => {},
  getEngines: () => Promise.resolve({ engines: {}, depth: 1 }),
}));

/** The server: the game it hands back, and the saver's error handler, to report a conflict. */
const server = vi.hoisted(() => ({
  active: null as SavedGame | null,
  onError: (_err: Error) => {},
}));
vi.mock("../src/game/storage.ts", () => {
  class ConflictError extends Error {}
  class Saver {
    constructor(_version: number, _onSaved: unknown, onError: (err: Error) => void) {
      server.onError = onError;
    }
    save() {}
    flush() {
      return Promise.resolve();
    }
  }
  return {
    ConflictError,
    Saver,
    loadActiveGame: vi.fn(() => Promise.resolve(server.active)),
    createGame: (game: Omit<SavedGame, "id" | "stateVersion" | "version">) =>
      Promise.resolve({ ...game, id: "created", stateVersion: 0, version: 1 }),
  };
});

// The engine work is stubbed: these tests are about which positions redo can go back to.
vi.mock("@chess-teacher/core", async (importOriginal) => ({
  ...(await importOriginal<typeof core>()),
  startUserTurn: vi.fn(),
  userMove: vi.fn(),
  takeBack: vi.fn(),
  rewind: vi.fn(),
}));

/** A position after `moves`, already analysed: the game waits there for the player's move. */
function ready(moves: string[], lessons: Lesson[] = []): SessionState {
  const s: SessionState = { ...newSession({ userColour: "w" }), moves, lessons };
  return { ...s, analysis: { fen: gameOf(s).fen, candidates: [] } };
}

const savedGame = (id: string, state: SessionState): SavedGame => ({
  version: 1,
  id,
  stateVersion: 1,
  state,
  opponentRating: 1500,
  reveal: null,
  finished: false,
});

/** A real lesson for 2. Ng5, revealed when the next step reports it triggered. */
function triggeredLesson(): Lesson {
  const fen = "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 2";
  const base = detectMistake(
    1,
    0,
    fen,
    "f3g5",
    new Game(fen, ["f3g5"]),
    [{ move: "b1c3", score: 30, pv: ["b1c3", "b8c6", "f1c4", "g8f6"] }],
    [{ move: "d8g5", score: 300, pv: ["d8g5", "d2d4", "g5g6"] }],
    DEFAULT_CONFIG,
  );
  if (!base) throw new Error("expected a lesson");
  return { ...base, id: 7, ply: 2, status: "triggered" };
}

function render() {
  react.next = 0;
  const game = useGame({ llmEnabled: false, resumedThinkTime: 0 });
  if (!react.mounted) {
    react.mounted = true;
    for (const effect of react.effects.splice(0)) effect();
  }
  return game;
}

/** Let the pending promises (loading, saving, the engine stubs) run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const GAME = ["e2e4", "e7e5", "g1f3", "b8c6"];

/** The game loaded with two moves each, and the last pair undone: one state to redo. */
async function afterAnUndo() {
  server.active = savedGame("g1", ready(GAME));
  render();
  await settle();
  render().undo();
  await settle();
  expect(render().canRedo).toBe(true);
}

beforeEach(() => {
  react.cells = [];
  react.mounted = false;
  react.effects = [];
  vi.mocked(loadActiveGame).mockClear();
  vi.mocked(takeBack).mockImplementation((s) => ready(s.moves.slice(0, -2), s.lessons));
  vi.mocked(startUserTurn).mockImplementation((s) =>
    Promise.resolve({ state: { ...s, analysis: { fen: gameOf(s).fen, candidates: [] } }, events: [] }),
  );
  vi.mocked(userMove).mockImplementation((s, uci) =>
    Promise.resolve({ state: ready([...s.moves, uci, "d7d5"]), events: [] }),
  );
  vi.mocked(rewind).mockImplementation(() => ready(GAME.slice(0, 2)));
});

describe("the redo stack", () => {
  it("is empty when a game is loaded", async () => {
    server.active = savedGame("g1", ready(GAME));
    render();
    await settle();
    expect(render().canRedo).toBe(false);
  });

  it("gives back the undone states, latest first, until none is left", async () => {
    server.active = savedGame("g1", ready(GAME));
    render();
    await settle();
    render().undo();
    await settle();
    render().undo();
    await settle();
    expect(render().game?.state.moves).toEqual([]);
    render().redo();
    await settle();
    expect(render().game?.state.moves).toEqual(GAME.slice(0, 2));
    expect(render().canRedo).toBe(true);
    render().redo();
    await settle();
    expect(render().game?.state.moves).toEqual(GAME);
    expect(render().canRedo).toBe(false);
    render().redo();
    await settle();
    expect(render().game?.state.moves).toEqual(GAME);
  });

  it("gives back the count of undos from before the undo, so an undo then a redo counts as none", async () => {
    const { takeBack: realTakeBack } = await vi.importActual<typeof core>("@chess-teacher/core");
    vi.mocked(takeBack).mockImplementation(realTakeBack);
    server.active = savedGame("g1", ready(GAME));
    render();
    await settle();
    const before = render().game?.state;
    render().undo();
    await settle();
    expect(render().game?.state.takebacks).toBe(1);
    render().redo();
    await settle();
    expect(render().game?.state.takebacks).toBe(0);
    expect(render().game?.state.undone).toEqual(before?.undone);
  });

  it("is emptied by a new move", async () => {
    await afterAnUndo();
    expect(render().move("d2d4")).toBe(true);
    await settle();
    expect(render().game?.state.moves).toEqual([...GAME.slice(0, 2), "d2d4", "d7d5"]);
    expect(render().canRedo).toBe(false);
  });

  it("is emptied when a lesson is revealed", async () => {
    const lesson = triggeredLesson();
    // The undone position is analysed again, and that step reveals the lesson.
    vi.mocked(takeBack).mockImplementation((s) => ({ ...ready(s.moves.slice(0, -2)), analysis: null }));
    vi.mocked(startUserTurn).mockImplementation((s) =>
      Promise.resolve({
        state: ready(s.moves, [lesson]),
        events: [{ kind: "triggered", lessonId: lesson.id }],
      }),
    );
    server.active = savedGame("g1", ready(GAME));
    render();
    await settle();
    render().undo();
    await settle();
    expect(render().game?.reveal?.lessonId).toBe(lesson.id);
    render().closeReveal();
    await settle();
    expect(render().game?.reveal).toBeNull();
    expect(render().canRedo).toBe(false);
  });

  it("is emptied by rewinding to a lesson", async () => {
    await afterAnUndo();
    render().rewindTo(7);
    await settle();
    // The stubbed rewind returns the position the undo left, so the call itself shows it ran.
    expect(vi.mocked(rewind)).toHaveBeenCalledWith(expect.anything(), 7);
    expect(render().canRedo).toBe(false);
  });

  it("is emptied by a new game", async () => {
    await afterAnUndo();
    await render().newGame({
      colour: "w",
      opponentRating: 1500,
      easy: false,
      openingChoice: null,
      thinkTime: 0,
      mode: "standard",
    });
    await settle();
    expect(render().game?.id).toBe("created");
    expect(render().canRedo).toBe(false);
  });

  it("is emptied when another device's version of the game is loaded", async () => {
    await afterAnUndo();
    server.active = savedGame("g1", ready(GAME));
    server.onError(new ConflictError("moved on elsewhere"));
    await settle();
    expect(vi.mocked(loadActiveGame)).toHaveBeenCalledTimes(2);
    expect(render().game?.state.moves).toEqual(GAME);
    expect(render().canRedo).toBe(false);
  });
});
