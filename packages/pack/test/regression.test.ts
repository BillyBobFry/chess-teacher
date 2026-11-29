/**
 * The board primitives and every feature, on 4,678 valid positions, give exactly what the
 * core gave before its board was replaced by the shared one (golden.ts says how it's recorded).
 */

import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { GOLDEN, goldenRow, type GoldenRow } from "./golden.ts";
import { POSITION_SETS } from "./positions.ts";

const golden = JSON.parse(readFileSync(GOLDEN, "utf8")) as GoldenRow[];

it("sweeps the same positions the golden values were recorded on", () => {
  expect(golden.map((r) => r.fen)).toEqual(POSITION_SETS.flatMap(({ fens }) => fens));
});

it("gives the recorded primitives and feature outputs on every position", () => {
  const changed = golden.filter((row) => JSON.stringify(goldenRow(row.fen)) !== JSON.stringify(row));
  expect(changed.map((r) => r.fen)).toEqual([]);
});
