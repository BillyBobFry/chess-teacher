/**
 * The response schemas describe what the server sends. The API's tests check every answer they
 * get against them (apps/api/test/api.test.ts); these pin the cases its answers don't reach.
 */

import { describe, expect, it } from "vitest";
import {
  ApiErrorSchema,
  ExplanationResponseSchema,
  GameSummarySchema,
  GamesQuery,
  OkResponseSchema,
  OpeningFamiliesResponseSchema,
  PracticeResponseSchema,
  PrincipleDetailResponseSchema,
  SessionStateSchema,
} from "../src/index.ts";

const ID = "3f1c2a4e-8b7d-4c6a-9e5f-1a2b3c4d5e6f";

const summary = {
  id: ID,
  source: "pgn",
  mode: "standard",
  userColour: "b",
  moves: 7,
  finished: true,
  outcome: "lost",
  opponentRating: null,
  lessons: 1,
  rewinds: 0,
  updatedAt: "2026-12-07T09:30:00.000Z",
  playedAt: "2026-12-01T00:00:00.000Z",
  playedTimeKnown: false,
  opening: "Sicilian Defense: Najdorf Variation",
};

describe("response schemas", () => {
  it("take a game's summary, and refuse an outcome or a date the server never sends", () => {
    expect(GameSummarySchema.safeParse(summary).success).toBe(true);
    expect(GameSummarySchema.safeParse({ ...summary, outcome: "resigned" }).success).toBe(false);
    expect(GameSummarySchema.safeParse({ ...summary, updatedAt: "7 December 2026" }).success).toBe(false);
    expect(GameSummarySchema.safeParse({ ...summary, moves: -1 }).success).toBe(false);
    expect(GameSummarySchema.safeParse({ ...summary, mode: undefined }).success).toBe(false);
  });

  it("take a game's summary with no opening as null, never left out", () => {
    expect(GameSummarySchema.safeParse({ ...summary, opening: null }).success).toBe(true);
    expect(GameSummarySchema.safeParse({ ...summary, opening: undefined }).success).toBe(false);
  });

  it("take the opening families played, each with a count of games", () => {
    const families = { openings: [{ family: "Sicilian Defense", games: 3 }] };
    expect(OpeningFamiliesResponseSchema.safeParse(families).success).toBe(true);
    expect(OpeningFamiliesResponseSchema.safeParse({ openings: [] }).success).toBe(true);
    expect(
      OpeningFamiliesResponseSchema.safeParse({ openings: [{ family: "Sicilian Defense" }] }).success,
    ).toBe(false);
  });

  it("take an explanation with parts, with old plain text, or with neither, but only a status it has", () => {
    const parts = { headline: "A", what_it_allowed: "B", why_better: "C" };
    expect(
      ExplanationResponseSchema.safeParse({ status: "ready", parts, coachedGamesRemaining: 3 }).success,
    ).toBe(true);
    expect(
      ExplanationResponseSchema.safeParse({ status: "ready", text: "Old", coachedGamesRemaining: 3 }).success,
    ).toBe(true);
    expect(
      ExplanationResponseSchema.safeParse({ status: "error", coachedGamesRemaining: 0, canRetry: false })
        .success,
    ).toBe(true);
    expect(ExplanationResponseSchema.safeParse({ status: "done", coachedGamesRemaining: 0 }).success).toBe(
      false,
    );
    expect(ExplanationResponseSchema.safeParse({ status: "pending" }).success).toBe(false);
  });

  it("take an error only with a code the client words", () => {
    expect(ApiErrorSchema.safeParse({ error: "conflict", stateVersion: 2 }).success).toBe(true);
    expect(ApiErrorSchema.safeParse({ error: "already_imported", gameId: ID }).success).toBe(true);
    expect(ApiErrorSchema.safeParse({ error: "upstream_rate_limited", retryAfterSeconds: 60 }).success).toBe(
      true,
    );
    expect(ApiErrorSchema.safeParse({ error: "Not Found" }).success).toBe(false);
  });

  it("take a principle's page with no counts, and a practice session with nothing due", () => {
    expect(
      PrincipleDetailResponseSchema.safeParse({ games: 0, progress: null, occurrences: [], perGame: [] })
        .success,
    ).toBe(true);
    expect(PracticeResponseSchema.safeParse({ items: [], positions: 0, nextDue: null }).success).toBe(true);
    expect(
      PracticeResponseSchema.safeParse({
        items: [{ id: ID, gameId: ID, lesson: { id: 1 }, history: null }],
        positions: 1,
        nextDue: "2026-12-08T09:30:00.000Z",
      }).success,
    ).toBe(true);
    expect(PracticeResponseSchema.safeParse({ items: [], positions: 0 }).success).toBe(false);
  });

  it("take a game on a principle's chart with how it ended, or null while it is played", () => {
    const perGame = (game: object) =>
      PrincipleDetailResponseSchema.safeParse({
        games: 1,
        progress: null,
        occurrences: [],
        perGame: [{ id: ID, date: "2026-12-08T09:30:00.000Z", count: 0, ...game }],
      }).success;
    for (const outcome of ["won", "lost", "drawn", "ended", null]) expect(perGame({ outcome })).toBe(true);
    expect(perGame({ outcome: "resigned" })).toBe(false);
    expect(perGame({})).toBe(false);
  });

  it("take only `ok: true` as done", () => {
    expect(OkResponseSchema.safeParse({ ok: true }).success).toBe(true);
    expect(OkResponseSchema.safeParse({ ok: false }).success).toBe(false);
  });

  it("take a saved game's opening only up to the 8 plies a chosen line may have", () => {
    const openingChoice = SessionStateSchema.shape.openingChoice;
    expect(openingChoice.safeParse({ id: "nimzo-indian", plies: 8 }).success).toBe(true);
    expect(openingChoice.safeParse({ id: "nimzo-indian", plies: 9 }).success).toBe(false);
  });
});

describe("a list of games' query", () => {
  it("takes an opening family by name, but not an empty or overlong one", () => {
    expect(GamesQuery.safeParse({ family: "Sicilian Defense" }).data).toEqual({
      family: "Sicilian Defense",
    });
    expect(GamesQuery.safeParse({ family: "" }).success).toBe(false);
    expect(GamesQuery.safeParse({ family: "x".repeat(201) }).success).toBe(false);
  });
});
