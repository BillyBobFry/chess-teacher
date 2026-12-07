import { describe, expect, it } from "vitest";
import { applyRows, withChoose, type ImportRow, type Stage } from "../src/lib/import.ts";
import { OTHER, game, scholarsPgn } from "./pgn.ts";

const row = (number: number, pgn: string): ImportRow => ({
  number,
  game: game(pgn),
  chosen: true,
  side: "w",
  already: null,
});

// The stage the last render showed, and the stage set since: the server said game 2 was imported
// before, which unticked it, and React hasn't rendered that yet.
const rendered: Stage = {
  kind: "choose",
  rows: [row(1, scholarsPgn("alice")), row(2, OTHER)],
  showErrors: false,
  fetched: null,
  waiting: false,
};
const latest: Stage =
  rendered.kind === "choose"
    ? {
        ...rendered,
        rows: rendered.rows.map((r) => (r.number === 2 ? { ...r, already: "game-2", chosen: false } : r)),
      }
    : rendered;

const rowOf = (stage: Stage, number: number) =>
  stage.kind === "choose" ? stage.rows.find((r) => r.number === number) : undefined;

describe("changing the games to choose from while a mark is on its way", () => {
  it("keeps a game found imported before when the player changes another", () => {
    // As the handler did: the rows ChooseGames built from the stage it rendered.
    const next =
      rendered.kind === "choose"
        ? applyRows(
            rendered,
            rendered.rows.map((r) => (r.number === 1 ? { ...r, side: "b" as const } : r)),
          )
        : rendered;
    expect(rowOf(next, 1)?.side).toBe("b");
    expect(rowOf(next, 2)).toMatchObject({ already: "game-2", chosen: false });
  });

  it("keeps a game found imported before when Analyse shows what's missing or waits", () => {
    for (const patch of [{ showErrors: true }, { waiting: true }]) {
      // As the handlers did: from the stage the last render closed over.
      const next = withChoose(rendered, patch);
      expect(next).toMatchObject(patch);
      expect(rowOf(next, 2)).toMatchObject({ already: "game-2", chosen: false });
    }
  });

  it("leaves a stage that isn't choosing as it is", () => {
    const edit: Stage = { kind: "edit", error: null };
    expect(applyRows(edit, [])).toBe(edit);
    expect(withChoose(edit, { waiting: true })).toBe(edit);
  });
});
