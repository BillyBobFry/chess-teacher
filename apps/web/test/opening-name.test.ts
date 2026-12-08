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

type Book = "loaded" | "loading" | "failed";

/** The review's opening line, with the book loaded, on its way or failed to load. */
async function render(startFen: string, moves: string[], state: Book = "loaded"): Promise<string> {
  // A failed query mounting again would try again, and show as loading: this is after that.
  const client = new QueryClient({ defaultOptions: { queries: { retryOnMount: state !== "failed" } } });
  if (state === "loaded") client.setQueryData(openingBookQuery.queryKey, book);
  if (state === "failed")
    await client.prefetchQuery({
      ...openingBookQuery,
      queryFn: () => Promise.reject(new Error("offline")),
      retry: false,
    });
  return renderToStaticMarkup(
    createElement(QueryClientProvider, { client }, createElement(OpeningName, { startFen, moves })),
  );
}

/** The line as it reads. */
const opening = async (...args: Parameters<typeof render>) => (await render(...args)).replace(/<[^>]+>/g, "");

describe("OpeningName", () => {
  it("names the game's opening by its ECO code and name", async () => {
    expect(await opening(STANDARD_START, NAJDORF)).toBe(
      "B92 · Sicilian Defense: Najdorf Variation, Opocensky Variation",
    );
  });

  it("names nothing for a game from another start", async () => {
    expect(await opening(AFTER_E4, ["c7c5", "g1f3"])).toBe("");
    expect(await opening(AFTER_E4, ["c7c5", "g1f3"], "loading")).toBe("");
  });

  it("holds the name's line, wordless, while the book loads", async () => {
    expect(await render(STANDARD_START, NAJDORF, "loading")).not.toBe("");
    expect(await opening(STANDARD_START, NAJDORF, "loading")).toBe("");
  });

  it("shows nothing, not a line still loading, when the book can't be loaded", async () => {
    expect(await render(STANDARD_START, NAJDORF, "failed")).toBe("");
  });
});
