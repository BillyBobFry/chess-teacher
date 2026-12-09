import { STANDARD_START, loadOpeningBook } from "@chess-teacher/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { queryClient } from "../src/api/queries.ts";
import { OpeningName } from "../src/components/Review.tsx";
import { openingRegistryQuery } from "../src/lib/opening-pages.ts";
import { openingBookQuery } from "../src/lib/openings.ts";
import { hrefOf } from "../src/lib/router.ts";
import { registry } from "./opening-registry.ts";

// 1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. Be2
// 1. e4 e5 2. Bc4: the Bishop's Opening, which has no page.
const BISHOPS_OPENING = ["e2e4", "e7e5", "f1c4"];
const NAJDORF = ["e2e4", "c7c5", "g1f3", "d7d6", "d2d4", "c5d4", "f3d4", "g8f6", "b1c3", "a7a6", "f1e2"];
const AFTER_E4 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
const book = await loadOpeningBook();

type Book = "loaded" | "loading" | "failed";

/**
 * The review's opening line, with the book loaded, on its way or failed to load, and the opening
 * registry loaded with `pages`.
 */
async function render(
  startFen: string,
  moves: string[],
  state: Book = "loaded",
  pages: "pages" | "no pages" = "no pages",
): Promise<string> {
  // The app's options: a failed load mounting again tries again, which shows as loading.
  const client = new QueryClient({ defaultOptions: queryClient.getDefaultOptions() });
  if (state === "loaded") client.setQueryData(openingBookQuery.queryKey, book);
  if (pages === "pages") client.setQueryData(openingRegistryQuery.queryKey, registry);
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

  it("links the name to its opening's page, the ECO code staying text", async () => {
    expect(await render(STANDARD_START, NAJDORF, "loaded", "pages")).toMatch(
      new RegExp(
        `^<p class="m-0">B92 · <a [^>]*href="${hrefOf({ page: "opening", id: "sicilian" })}"[^>]*>Sicilian Defense: Najdorf Variation, Opocensky Variation</a></p>$`,
      ),
    );
  });

  it("names an opening without a page in plain text", async () => {
    const html = await render(STANDARD_START, BISHOPS_OPENING, "loaded", "pages");
    expect(html).not.toContain("<a");
    expect(await opening(STANDARD_START, BISHOPS_OPENING, "loaded", "pages")).toBe(
      "C23 · Bishop&#x27;s Opening",
    );
  });

  it("names nothing for a game from another start", async () => {
    expect(await opening(AFTER_E4, ["c7c5", "g1f3"])).toBe("");
    expect(await opening(AFTER_E4, ["c7c5", "g1f3"], "loading")).toBe("");
  });

  it("holds the name's line, one line of skeleton, while the book loads", async () => {
    const held = await render(STANDARD_START, NAJDORF, "loading");
    expect(held).toContain("h-lh");
    expect(held.replace(/<[^>]+>/g, "")).toBe("");
  });

  // Shown again after the load failed, the book is fetched again: the line stays gone, so the
  // page doesn't move each time.
  it("shows nothing, not a line still loading, once the book has failed to load", async () => {
    expect(await render(STANDARD_START, NAJDORF, "failed")).toBe("");
  });
});
