import { newSession } from "@chess-teacher/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type * as client from "../src/api/client.ts";
import { configQuery } from "../src/api/queries.ts";
import { App } from "../src/App.tsx";
import type { SavedGame } from "../src/game/storage.ts";
import type * as useGameModule from "../src/game/useGame.ts";
import type * as router from "../src/lib/router.ts";
import { shownLesson } from "./lesson-fixture.ts";

// Signed in, on the board's page. The app is rendered to markup, where no effect runs, so the game
// is given to it rather than loaded.
vi.mock("../src/api/client.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof client>()),
  authClient: { useSession: () => ({ data: { user: { id: "u1", name: "Ada" } }, isPending: false }) },
}));
vi.mock("../src/lib/router.ts", async (importOriginal) => {
  const original = await importOriginal<typeof router>();
  return { ...original, usePathname: () => original.hrefOf({ page: "play" }) };
});
// The board asks whether motion is reduced as it renders.
vi.stubGlobal("matchMedia", () => ({ matches: true }));
const shown = vi.hoisted(() => ({ game: null as SavedGame | null }));
vi.mock("../src/game/useGame.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof useGameModule>()),
  useGame: () => ({ game: shown.game, load: "loaded", busy: null, held: null, toasts: [], thinkTime: 0 }),
}));

const IN_PROGRESS = ["e2e4", "e7e5"];
/** Fool's mate: the opponent's last move is checkmate. */
const MATED = ["f2f3", "e7e5", "g2g4", "d8h4"];

/** The app with these moves on the board, and the lesson open if there is a `reveal`. */
function render(moves: string[], reveal: SavedGame["reveal"]): string {
  const state = newSession({ userColour: "w" });
  shown.game = {
    version: 1,
    id: "g1",
    stateVersion: 1,
    state: { ...state, moves, lessons: [shownLesson(state.startFen, moves[0] ?? "", "d2d4")] },
    opponentRating: 1500,
    reveal,
    finished: false,
  };
  const queries = new QueryClient();
  queries.setQueryData(configQuery.queryKey, { googleEnabled: false, llmEnabled: false, signupMode: "open" });
  return renderToStaticMarkup(createElement(QueryClientProvider, { client: queries }, createElement(App)));
}

/** The opening tag of the header's Resign button. */
const resignButton = (html: string) => /<button[^>]*>(?=Resign<\/button>)/.exec(html)?.[0];

describe("Resign in the header", () => {
  it("can be pressed while a lesson is open, as during play", () => {
    const playing = render(IN_PROGRESS, null);
    const lesson = render(IN_PROGRESS, { lessonId: 1 });
    // The lesson's panel is what the second one shows.
    expect(playing).not.toContain("Rewind to before");
    expect(lesson).toContain("Rewind to before");
    for (const html of [playing, lesson]) {
      expect(resignButton(html)).toBeDefined();
      expect(resignButton(html)).not.toMatch(/\sdisabled(=|\s|>)/);
    }
  });

  it("is not offered while a lesson is open on a game that checkmate has ended", () => {
    const html = render(MATED, { lessonId: 1 });
    expect(html).toContain("Rewind to before");
    expect(resignButton(html)).toBeUndefined();
  });
});
