import { gameOf, newSession, type SessionState } from "@chess-teacher/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadActiveGame, type SavedGame } from "../src/game/storage.ts";
import { useGame } from "../src/game/useGame.ts";
import { playView } from "../src/lib/play.ts";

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
vi.mock("../src/game/storage.ts", () => ({
  ConflictError: class extends Error {},
  Saver: class {
    save() {}
    flush() {
      return Promise.resolve();
    }
  },
  loadActiveGame: vi.fn(),
}));

/** A game waiting for the player's move, already analysed. */
function savedGame(): SavedGame {
  const s: SessionState = { ...newSession({ userColour: "w" }), moves: ["e2e4", "e7e5"] };
  return {
    version: 1,
    id: "g1",
    stateVersion: 1,
    state: { ...s, analysis: { fen: gameOf(s).fen, candidates: [] } },
    opponentRating: 1500,
    reveal: null,
    finished: false,
  };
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

beforeEach(() => {
  react.cells = [];
  react.mounted = false;
  react.effects = [];
  vi.mocked(loadActiveGame).mockReset();
});

describe("loading the game in progress", () => {
  it("is over with no game when the player has none", async () => {
    vi.mocked(loadActiveGame).mockResolvedValue(null);
    expect(render().load).toBe("loading");
    await settle();
    expect(render()).toMatchObject({ load: "loaded", game: null, error: null });
  });

  it("that fails is told apart from having none, and tried again shows the game", async () => {
    vi.mocked(loadActiveGame).mockRejectedValueOnce(new TypeError("offline"));
    render();
    await settle();
    expect(render()).toMatchObject({ load: "failed", game: null });

    vi.mocked(loadActiveGame).mockResolvedValueOnce(savedGame());
    render().retryLoad();
    // Still the failure's screen, so its Try again stays, and keeps the focus.
    expect(render().load).toBe("retrying");
    await settle();
    expect(render()).toMatchObject({ load: "loaded", game: { id: "g1" } });
  });

  it("tried again can fail again", async () => {
    vi.mocked(loadActiveGame).mockRejectedValue(new TypeError("offline"));
    render();
    await settle();
    render().retryLoad();
    await settle();
    expect(render().load).toBe("failed");
  });
});

describe("the board's address", () => {
  it("shows the game there is", () => {
    expect(playView({ load: "loaded", hasGame: true, starting: false })).toBe("game");
  });

  it("leads to Home only when there is known to be no game, and none on its way", () => {
    expect(playView({ load: "loaded", hasGame: false, starting: false })).toBe("home");
    expect(playView({ load: "loaded", hasGame: false, starting: true })).toBe("loading");
    expect(playView({ load: "loading", hasGame: false, starting: false })).toBe("loading");
  });

  it("stays put when the game didn't load", () => {
    expect(playView({ load: "failed", hasGame: false, starting: false })).toBe("failed");
    expect(playView({ load: "retrying", hasGame: false, starting: false })).toBe("failed");
  });
});
