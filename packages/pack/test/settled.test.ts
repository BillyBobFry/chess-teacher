/**
 * The core's settled balance, both sides, on 4,678 valid positions, gives exactly what it gave
 * before the capture search moved into the shared board (settled.ts says how it's recorded).
 */

import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { POSITION_SETS } from "./positions.ts";
import { SETTLED, settledRow, type SettledRow } from "./settled.ts";

const recorded = JSON.parse(readFileSync(SETTLED, "utf8")) as SettledRow[];

it("sweeps the same positions the settled balances were recorded on", () => {
  expect(recorded.map((r) => r.fen)).toEqual(POSITION_SETS.flatMap(({ fens }) => fens));
});

it("gives the recorded settled balance for both sides on every position", () => {
  const changed = recorded.filter((row) => JSON.stringify(settledRow(row.fen)) !== JSON.stringify(row));
  expect(changed.map((r) => r.fen)).toEqual([]);
});
