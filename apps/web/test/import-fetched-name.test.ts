import type { PlayerName } from "@chess-teacher/contract";
import { parsePgn } from "@chess-teacher/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Results } from "../src/components/ImportResults.tsx";
import { FetchedName, type ImportOutcome, type ImportRow } from "../src/lib/import.ts";

// The page has no DOM to render in here, so this drives what the page does with the fetch's
// remember request: it starts the request when the fetch finds games, and Analyse reads it.

const parsed = parsePgn('[White "alice"]\n[Black "bob"]\n\n1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0');
const [game] = parsed.kind === "games" ? parsed.games : [];

const results = (remembered: PlayerName[]) => {
  if (!game) throw new Error("expected a game");
  const rows: ImportRow[] = [{ number: 1, game, chosen: true, side: "w", already: null }];
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(Results, {
        stage: {
          kind: "done",
          rows,
          fetchedFrom: "lichess",
          outcomes: new Map<number, ImportOutcome>([[1, { kind: "imported", gameId: "game-1" }]]),
        },
        remembered,
        locale: "en-GB",
        onRetry: () => {},
        onMore: () => {},
      }),
    ),
  );
};

describe("a username a fetch remembered", () => {
  it("is shown with Forget even when the request to remember it ends after Analyse", async () => {
    let answer: (created: boolean) => void = () => {};
    const request = new Promise<boolean>((resolve) => (answer = resolve));
    const fetched = new FetchedName();
    fetched.remember(1, { service: "lichess", name: "alice" }, request);

    const analysed = fetched.read(1);
    answer(true);

    const html = results(await analysed);
    expect(html).toContain("Remembered alice as your Lichess name.");
    expect(html.match(/<button[^>]*>Forget<\/button>/g)).toHaveLength(1);
  });
});
