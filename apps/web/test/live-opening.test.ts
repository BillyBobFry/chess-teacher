import { STANDARD_START, loadOpeningBook } from "@chess-teacher/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { queryClient } from "../src/api/queries.ts";
import type { Orientation } from "../src/components/Board.tsx";
import { MovesPanel } from "../src/components/MovesPanel.tsx";
import { openingRegistryQuery } from "../src/lib/opening-pages.ts";
import { openingBookQuery } from "../src/lib/openings.ts";
import { hrefOf } from "../src/lib/router.ts";
import { registry } from "./opening-registry.ts";

const book = await loadOpeningBook();

const ITALIAN = ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4"];
const GIUOCO_PIANO = [...ITALIAN, "f8c5"];
// 4. h4 leaves the book; the game goes on.
const OUT_OF_BOOK = [...GIUOCO_PIANO, "h2h4", "h7h5", "a2a4"];
// 3. Ng1 leaves the Petrov's Defense; both knights go home and the game reaches the Italian Game.
const TRANSPOSED = ["e2e4", "e7e5", "g1f3", "g8f6", "f3g1", "f6g8", "g1f3", "b8c6", "f1c4"];
const SICILIAN = ["e2e4", "c7c5"];
// 1. e4 e5 2. Bc4: the Bishop's Opening, which has no page.
const BISHOPS_OPENING = ["e2e4", "e7e5", "f1c4"];
const AFTER_E4 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";

/** The moves beside the board of a game in progress, with the opening book loaded or not. */
function panel(
  moves: string[],
  {
    orientation = "white",
    startFen = STANDARD_START,
    bookLoaded = true,
  }: {
    orientation?: Orientation;
    startFen?: string;
    bookLoaded?: boolean;
  } = {},
): string {
  const client = new QueryClient({ defaultOptions: queryClient.getDefaultOptions() });
  if (bookLoaded) client.setQueryData(openingBookQuery.queryKey, book);
  client.setQueryData(openingRegistryQuery.queryKey, registry);
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(MovesPanel, {
        startFen,
        moves,
        orientation,
        onUndo: () => {},
        onRedo: () => {},
        canUndo: false,
        canRedo: false,
        mode: "standard",
      }),
    ),
  );
}

/** The opening's line, as it reads, or null when there is none. */
function openingLine(html: string): string | null {
  const line = /<p[^>]*data-live-opening[^>]*>(.*?)<\/p>/.exec(html)?.[1];
  return line === undefined
    ? null
    : line
        .replace(/<[^>]+>/g, " ")
        .replace(/&#x27;/g, "'")
        .replace(/\s+/g, " ")
        .trim();
}

describe("the opening of a game in progress", () => {
  it("is named from the moves both sides played, and changes as the game goes", () => {
    expect(openingLine(panel(ITALIAN))).toBe("Italian Game (opens in a new tab)");
    expect(openingLine(panel(GIUOCO_PIANO))).toBe("Italian Game: Giuoco Piano (opens in a new tab)");
  });

  it("links to its page in a new tab, where it has one", () => {
    expect(panel(ITALIAN)).toMatch(
      new RegExp(
        `<a [^>]*href="${hrefOf({ page: "opening", id: "italian" })}"[^>]*target="_blank"[^>]*rel="noopener"[^>]*>Italian Game`,
      ),
    );
    const bishops = panel(BISHOPS_OPENING);
    expect(openingLine(bishops)).toBe("Bishop's Opening");
    expect(bishops).not.toMatch(/data-live-opening[^>]*>.*<a /);
  });

  it("says whose opening it is when it is one side's, in words", () => {
    expect(openingLine(panel(SICILIAN, { orientation: "white" }))).toMatch(
      / Opponent \(your opponent's opening\)$/,
    );
    expect(openingLine(panel(SICILIAN, { orientation: "black" }))).toMatch(/ You \(your opening\)$/);
    expect(openingLine(panel(ITALIAN))).not.toMatch(/You|Opponent/);
  });

  it("keeps the last name once the game has left the book, and says at which move", () => {
    expect(openingLine(panel(OUT_OF_BOOK))).toBe(
      "Italian Game: Giuoco Piano (opens in a new tab) Left the opening book at move 4.",
    );
    // A later transposition doesn't rename it.
    expect(openingLine(panel(TRANSPOSED))).toBe(
      "Petrov's Defense Opponent (your opponent's opening) Left the opening book at move 3.",
    );
  });

  it("is not there until a name is found, nor for a game from another start", () => {
    expect(openingLine(panel([]))).toBeNull();
    expect(openingLine(panel(ITALIAN, { bookLoaded: false }))).toBeNull();
    expect(openingLine(panel(["c7c5", "g1f3"], { startFen: AFTER_E4 }))).toBeNull();
  });

  // The list scrolls to its last move as the game goes; the name stays where it can be read.
  it("stays outside the scrolling list of moves", () => {
    const html = panel(ITALIAN);
    expect(html.indexOf("data-live-opening")).toBeGreaterThan(-1);
    expect(html.indexOf("data-live-opening")).toBeLessThan(html.indexOf("data-drawer-scroller"));
  });
});
