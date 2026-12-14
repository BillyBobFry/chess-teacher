/** Move verdicts on the recorded games, as the review lists them (architecture §5.4). */

import { describe, expect, it } from "vitest";
import { COSTLY_THRESHOLD, finish, moveVerdicts, turnOf, type MoveVerdict } from "@chess-teacher/core";
import { enginesFor, loadGames, startOf, step } from "./games.ts";

/** How many of the player's moves have each verdict, as recorded on 2026-12-14. */
const EXPECTED: Record<string, Record<MoveVerdict["kind"], number>> = {
  "game-01.json": { best: 16, costly: 2, silent: 22, notJudged: 0 },
  "game-02.json": { best: 17, costly: 5, silent: 18, notJudged: 0 },
  "game-03.json": { best: 14, costly: 3, silent: 23, notJudged: 0 },
  "game-04.json": { best: 16, costly: 4, silent: 20, notJudged: 0 },
  "game-05.json": { best: 11, costly: 0, silent: 29, notJudged: 0 },
  "game-06.json": { best: 14, costly: 4, silent: 22, notJudged: 0 },
  "game-07.json": { best: 8, costly: 2, silent: 30, notJudged: 0 },
  "game-08.json": { best: 11, costly: 4, silent: 25, notJudged: 0 },
};

describe("move verdicts on the recorded games", () => {
  for (const { name, game: g } of loadGames()) {
    it(`judges every move the player made in ${name}, best only when it was the engine's`, async () => {
      const e = enginesFor(g);
      let state = startOf(g);
      for (const s of g.steps) state = (await step(state, s, e)).state;
      state = finish(state);
      const verdicts = moveVerdicts(state, state);

      const players = state.moves.flatMap((_, i) =>
        (i % 2 === 0) === (turnOf(state.startFen) === state.userColour) ? [i] : [],
      );
      expect(verdicts.map((v) => v.index)).toEqual(players);
      for (const v of verdicts) {
        const engineMove = state.bestLines[v.index]?.move;
        expect(v.kind === "best", `move ${v.index}`).toBe(engineMove === state.moves[v.index]);
        if (v.kind === "costly") expect(v.cost).toBeGreaterThanOrEqual(COSTLY_THRESHOLD);
        if (v.kind === "silent") expect(v.cost).toBeLessThan(COSTLY_THRESHOLD);
      }
      const counts = { best: 0, costly: 0, silent: 0, notJudged: 0 };
      for (const v of verdicts) counts[v.kind]++;
      expect(counts).toEqual(EXPECTED[name]);
    });
  }
});
