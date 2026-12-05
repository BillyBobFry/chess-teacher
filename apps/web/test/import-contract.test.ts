import { CreateGameBody, PLAYED_FROM_YEAR, SessionStateSchema } from "@chess-teacher/contract";
import { playedAtOf, resultOf } from "@chess-teacher/core";
import { describe, expect, it } from "vitest";

// The core reads an imported game's date and result from its PGN; the contract checks them when
// the game is saved. Each side declares its own limits, so these tests hold the pairs together:
// a game the core takes that the contract refuses would fail to import after its analysis.

/** What the server takes as an imported game's played date. */
const playedAt = CreateGameBody.options[1].shape.playedAt;

const yearOf = (year: number) => String(year).padStart(4, "0");

describe("what an imported game sends, the server takes", () => {
  it("dates a game from the contract's earliest year, and not one from the year before", () => {
    const now = Date.UTC(2026, 11, 5);
    const first = playedAtOf({ UTCDate: `${yearOf(PLAYED_FROM_YEAR)}.01.01` }, now);
    expect(first).not.toBeNull();
    expect(playedAt.safeParse(first?.at).success).toBe(true);
    expect(playedAtOf({ UTCDate: `${yearOf(PLAYED_FROM_YEAR - 1)}.12.31` }, now)).toBeNull();
    expect(playedAt.safeParse(`${yearOf(PLAYED_FROM_YEAR - 1)}-12-31T23:59:59.999Z`).success).toBe(false);
  });

  it("records the results the contract has, and only those", () => {
    const results = new Set(
      ["1-0", "0-1", "1/2-1/2"].flatMap((Result) => [resultOf({ Result }, "w"), resultOf({ Result }, "b")]),
    );
    expect([...results].sort()).toEqual([...SessionStateSchema.shape.result.unwrap().options].sort());
  });
});
