import { STANDARD_START, loadOpeningBook } from "@chess-teacher/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OpeningName } from "../src/components/Review.tsx";
import { openingBookQuery } from "../src/lib/openings.ts";

// 1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. Be2
const NAJDORF = ["e2e4", "c7c5", "g1f3", "d7d6", "d2d4", "c5d4", "f3d4", "g8f6", "b1c3", "a7a6", "f1e2"];
const AFTER_E4 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
const book = await loadOpeningBook();

/** The review's opening line as it reads, with the book loaded or (`loaded: false`) on its way. */
function opening(startFen: string, moves: string[], loaded = true): string {
  const client = new QueryClient();
  if (loaded) client.setQueryData(openingBookQuery.queryKey, book);
  return renderToStaticMarkup(
    createElement(QueryClientProvider, { client }, createElement(OpeningName, { startFen, moves })),
  );
}

describe("OpeningName", () => {
  it("names the game's opening by its ECO code and name", () => {
    expect(opening(STANDARD_START, NAJDORF)).toBe(
      '<p class="m-0">B92 · Sicilian Defense: Najdorf Variation, Opocensky Variation</p>',
    );
  });

  it("names nothing for a game from another start", () => {
    expect(opening(AFTER_E4, ["c7c5", "g1f3"])).toBe("");
    expect(opening(AFTER_E4, ["c7c5", "g1f3"], false)).toBe("");
  });

  it("holds the name's line, out of screen readers' way, while the book loads", () => {
    const html = opening(STANDARD_START, NAJDORF, false);
    expect(html).toMatch(/^<div aria-hidden="true">/);
    expect(html.replace(/<[^>]+>/g, "")).toBe("");
  });
});
