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
const shown = vi.hoisted(() => ({
  game: null as SavedGame | null,
  busy: null as useGameModule.Busy,
  lasted: false,
}));
// No time passes in markup, so how long the board has been busy is given too; the count itself is
// tested in lasting.test.ts.
vi.mock("../src/lib/useLasting.ts", () => ({
  useLasting: (active: boolean, ms: number) => active && ms === 500 && shown.lasted,
}));
vi.mock("../src/game/useGame.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof useGameModule>()),
  useGame: () => ({
    game: shown.game,
    load: "loaded",
    busy: shown.busy,
    held: null,
    toasts: [],
    thinkTime: 0,
  }),
}));

/** What the board's status line holds, as markup: with a busy state that has `lasted` 500ms, or not yet. */
function statusLine(busy: useGameModule.Busy, lasted: boolean, over: Partial<SavedGame> = {}): string {
  shown.lasted = lasted;
  const state = newSession({ userColour: "w" });
  shown.busy = busy;
  shown.game = {
    version: 1,
    id: "g1",
    stateVersion: 1,
    state: { ...state, moves: ["e2e4", "e7e5"], lessons: [shownLesson(state.startFen, "e2e4", "d2d4")] },
    opponentRating: 1500,
    reveal: null,
    finished: false,
    ...over,
  };
  const queries = new QueryClient();
  queries.setQueryData(configQuery.queryKey, { googleEnabled: false, llmEnabled: false, signupMode: "open" });
  const html = renderToStaticMarkup(
    createElement(QueryClientProvider, { client: queries }, createElement(App)),
  );
  const status = /<div[^>]*role="status" aria-live="polite"[^>]*>(.*?)<\/div>/.exec(html)?.[1];
  if (status === undefined) throw new Error("no status line");
  return status;
}

const textOf = (html: string) => html.replace(/<[^>]*>/g, "");

const BUSY = [
  ["loading", "Loading your game…"],
  ["engine", "Getting your opponent ready…"],
  ["preparing", "Getting ready for your move…"],
  ["checking", "Thinking about your move…"],
  ["opponent", "Your opponent is thinking…"],
] as const;

describe("The mark beside the busy text", () => {
  it.each(BUSY)("waits at first while %s, with the words shown and its space kept", (busy, text) => {
    const status = statusLine(busy, false);
    expect(textOf(status)).toBe(text);
    expect(status).not.toContain("<svg");
    // The row is the same with the mark's stars taken out: nothing else comes with them.
    expect(status).toBe(statusLine(busy, true).replace(/<span[^>]*><svg.*<\/svg><\/span>/, ""));
  });

  it.each(BUSY)(
    "shows once %s has lasted, hidden from screen readers, after the same words",
    (busy, text) => {
      const status = statusLine(busy, true);
      expect(textOf(status)).toBe(text);
      expect(status.match(/<svg[^>]*>/g)?.every((svg) => svg.includes('aria-hidden="true"'))).toBe(true);
      expect(status.indexOf("<svg")).toBeGreaterThan(status.indexOf(text));
    },
  );

  it("is absent on the player's turn", () => {
    const status = statusLine(null, true);
    expect(textOf(status)).toMatch(/^Your move/);
    expect(status).not.toContain("<svg");
  });

  it("is absent when a lesson's status shows instead of the busy text", () => {
    expect(statusLine("checking", true, { reveal: { lessonId: 1 } })).not.toContain("<svg");
  });
});
