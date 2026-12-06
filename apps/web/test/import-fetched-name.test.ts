import type { PlayerName } from "@chess-teacher/contract";
import { parsePgn } from "@chess-teacher/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChooseGames } from "../src/components/ImportGames.tsx";
import { Results } from "../src/components/ImportResults.tsx";
import {
  FETCHED_NAME_WAIT_MS,
  FetchedName,
  rowsToAnalyse,
  type ImportOutcome,
  type ImportRow,
} from "../src/lib/import.ts";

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
  afterEach(() => {
    vi.useRealTimers();
  });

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

  it("isn't waited for longer than the limit when the request never answers", async () => {
    vi.useFakeTimers();
    const fetched = new FetchedName();
    fetched.remember(1, { service: "lichess", name: "alice" }, new Promise<boolean>(() => {}));

    const analysed = fetched.read(1);
    await vi.advanceTimersByTimeAsync(FETCHED_NAME_WAIT_MS);

    expect(await analysed).toEqual([]);
  });

  it("isn't said when another fetch came since", async () => {
    const fetched = new FetchedName();
    fetched.remember(1, { service: "lichess", name: "alice" }, Promise.resolve(true));

    expect(await fetched.read(2)).toEqual([]);
  });
});

describe("Analyse while it waits for the remembered username", () => {
  it("shows it is waiting, and nothing can be pressed or changed meanwhile", () => {
    if (!game) throw new Error("expected a game");
    const html = renderToStaticMarkup(
      createElement(ChooseGames, {
        stage: {
          kind: "choose",
          rows: [{ number: 1, game, chosen: true, side: "w", already: null }],
          showErrors: false,
          fetched: { service: "lichess", username: "alice", count: 10, more: false },
          waiting: true,
        },
        locale: "en-GB",
        onChange: () => {},
        onEdit: () => {},
        onAnalyse: async () => {},
        onFetchMore: () => {},
      }),
    );
    expect(html).toContain("Starting the analysis…");
    const controls = html.match(/<(input|button)[^>]*>/g) ?? [];
    expect(controls.length).toBeGreaterThan(0);
    // Analyse is pending (aria-disabled, so it keeps focus); the rest are disabled.
    for (const control of controls) expect(control).toMatch(/ (aria-)?disabled="(true)?"/);
  });

  it("analyses only what is still chosen when it ends, and not a game found imported before meanwhile", () => {
    if (!game) throw new Error("expected a game");
    const pressed: ImportRow[] = [
      { number: 1, game, chosen: true, side: "w", already: null },
      { number: 2, game, chosen: true, side: "b", already: null },
    ];
    expect(rowsToAnalyse(pressed).targets.map((row) => row.number)).toEqual([1, 2]);

    // While it waited, the server said game 2 was imported before, which unticks it.
    const [first, second] = pressed;
    if (!first || !second) throw new Error("expected two rows");
    const { targets, before } = rowsToAnalyse([first, { ...second, already: "game-2", chosen: false }]);

    expect(targets.map((row) => row.number)).toEqual([1]);
    expect(before).toEqual(new Map([[2, { kind: "already", gameId: "game-2" }]]));
  });
});
