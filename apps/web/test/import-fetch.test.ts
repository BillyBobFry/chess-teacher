import type { PlayerName } from "@chess-teacher/contract";
import { PGN_LIMITS, parsePgn, type PgnGame } from "@chess-teacher/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HttpError } from "../src/api/client.ts";
import { ChooseGames, type ImportRow } from "../src/components/ImportGames.tsx";
import { fetchErrorText, latestName, noGamesText, sideOf, unreadText } from "../src/lib/import.ts";
import { gameFacts } from "../src/lib/result.ts";

function game(pgn: string): PgnGame {
  const parsed = parsePgn(pgn);
  const [first] = parsed.kind === "games" ? parsed.games : [];
  if (!first) throw new Error("expected a game");
  return first;
}

const SCHOLARS = '[White "Alice"]\n[Black "bob"]\n\n1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0';

describe("the side a fetched game's player had", () => {
  it("is the side whose name is the username asked for, whatever its case", () => {
    const { headers } = game(SCHOLARS);
    expect(sideOf(headers, "alice")).toBe("w");
    expect(sideOf(headers, "BOB")).toBe("b");
  });

  it("is left for the player to choose when neither side, or both, is that name", () => {
    expect(sideOf(game(SCHOLARS).headers, "carol")).toBeNull();
    expect(sideOf(game('[White "dan"]\n[Black "Dan"]\n\n1. e4 *').headers, "dan")).toBeNull();
    expect(sideOf(game("1. e4 *").headers, "dan")).toBeNull();
  });
});

describe("the username offered for a site", () => {
  const names: PlayerName[] = [
    { service: "lichess", name: "old_alice" },
    { service: "chesscom", name: "AliceC" },
    { service: "other", name: "alice" },
    { service: "lichess", name: "alice_new" },
  ];

  it("is the name most recently remembered for that site", () => {
    expect(latestName(names, "lichess")).toBe("alice_new");
    expect(latestName(names, "chesscom")).toBe("AliceC");
  });

  it("is none when no name is remembered for it", () => {
    expect(latestName(names.slice(2, 3), "chesscom")).toBeNull();
    expect(latestName([], "lichess")).toBeNull();
  });
});

describe("a fetch that failed", () => {
  const error = (status: number, body: ConstructorParameters<typeof HttpError>[1]) =>
    new HttpError(status, body);

  it("says the site has no such player, by name", () => {
    expect(fetchErrorText(error(404, { error: "user_not_found" }), "lichess", "alice")).toBe(
      "Lichess has no player called alice. Check the spelling and try again.",
    );
    expect(fetchErrorText(error(404, { error: "user_not_found" }), "chesscom", "alice")).toBe(
      "Chess.com has no player called alice. Check the spelling and try again.",
    );
  });

  it("says how long a busy site asked to wait, in minutes, or that it didn't say", () => {
    expect(
      fetchErrorText(error(429, { error: "upstream_rate_limited", retryAfterSeconds: 60 }), "lichess", "a"),
    ).toBe("Lichess is busy and asked to wait. Try again in 1 minute.");
    expect(
      fetchErrorText(error(429, { error: "upstream_rate_limited", retryAfterSeconds: 150 }), "lichess", "a"),
    ).toBe("Lichess is busy and asked to wait. Try again in 3 minutes.");
    expect(fetchErrorText(error(429, { error: "upstream_rate_limited" }), "chesscom", "a")).toBe(
      "Chess.com is busy and asked to wait. Try again in a few minutes.",
    );
  });

  it("says the site didn't answer, or the connection dropped", () => {
    expect(fetchErrorText(error(502, { error: "upstream_unavailable" }), "chesscom", "a")).toBe(
      "Chess.com didn't answer. Try again in a moment.",
    );
    expect(fetchErrorText(new TypeError("Failed to fetch"), "lichess", "a")).toMatch(/connection/i);
  });

  it("says when the player has no games to fetch, for what each site is asked for", () => {
    expect(noGamesText("lichess", "alice", false)).toBe(
      "No rated rapid or classical games found for alice on Lichess.",
    );
    expect(noGamesText("chesscom", "alice", false)).toBe(
      "No rated rapid games found for alice on Chess.com.",
    );
  });

  it("says only recent months were looked at when Chess.com has older ones", () => {
    expect(noGamesText("chesscom", "alice", true)).toBe(
      "No rated rapid games found in the last few months for alice on Chess.com.",
    );
    expect(noGamesText("lichess", "alice", true)).toBe(
      "No rated rapid or classical games found for alice on Lichess.",
    );
  });
});

describe("games, pasted or fetched, that can't be read", () => {
  it("say why as a paste does: nothing that reads, too much text, or too many games", () => {
    expect(unreadText({ kind: "empty" })).toBe(
      "Nothing here reads as a game. Paste a game in PGN, or choose a .pgn file.",
    );
    expect(unreadText({ kind: "too_long" })).toBe(
      `That's too much text to read at once. Paste up to ${PGN_LIMITS.games} games at a time.`,
    );
    expect(unreadText({ kind: "too_many", count: 120 })).toBe(
      `That's 120 games. Paste up to ${PGN_LIMITS.games} at a time.`,
    );
  });
});

describe("fetched games all imported before", () => {
  const row = (number: number): ImportRow => ({
    number,
    game: game(SCHOLARS),
    chosen: false,
    side: "w",
    already: `game-${number}`,
  });
  const choose = (fetched: { count: 10 | 25 | 50; more: boolean }) =>
    renderToStaticMarkup(
      createElement(ChooseGames, {
        stage: {
          kind: "choose",
          rows: [row(1), row(2)],
          showErrors: false,
          fetched: { service: "lichess", username: "alice", ...fetched },
        },
        locale: "en-GB",
        onChange: () => {},
        onEdit: () => {},
        onAnalyse: () => {},
        onFetchMore: () => {},
      }),
    );

  it("says so, and offers to fetch more games to look further back", () => {
    const html = choose({ count: 10, more: true });
    expect(html).toContain("Everything fetched was imported before. Fetch more games to look further back.");
    expect(html).toContain("Fetch more games");
    expect(html).toContain("25 games");
    expect(html).toContain("50 games");
    expect(html).not.toContain("Analyse and import");
  });

  it("doesn't offer more when there's no more to find, or no bigger fetch", () => {
    for (const fetched of [
      { count: 10, more: false },
      { count: 50, more: true },
    ] as const) {
      const html = choose(fetched);
      expect(html).toContain("Nothing new to import: every game here that reads was imported before.");
      expect(html).not.toContain("Fetch more games");
    }
  });
});

describe("a list's fact about where an imported game came from", () => {
  const facts = (source: "played" | "pgn" | "lichess" | "chesscom") =>
    gameFacts({ userColour: "b", outcome: "lost", source });

  it("names the site a game was fetched from, and says only Imported for a pasted one", () => {
    expect(facts("lichess")).toEqual(["As Black", "Lost", "Imported from Lichess"]);
    expect(facts("chesscom")).toEqual(["As Black", "Lost", "Imported from Chess.com"]);
    expect(facts("pgn")).toEqual(["As Black", "Lost", "Imported"]);
    expect(facts("played")).toEqual(["As Black", "Lost"]);
  });
});
