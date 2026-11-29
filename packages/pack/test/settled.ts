/**
 * The settled balance (`settled_balance` in docs/spec/primitives.md) for both sides of every
 * sweep position, compared with `settled.json`: values recorded from the core's
 * `settledBalance` before the capture search moved into `@chess-teacher/board`, so the move is
 * proven not to change a single value. Re-record
 * (`pnpm exec tsx packages/pack/test/record-settled.ts`) only for an intended change, and say
 * why in the PR.
 */

import { join } from "node:path";
import { settledBalance } from "@chess-teacher/core";

export const SETTLED = join(import.meta.dirname, "settled.json");

export interface SettledRow {
  fen: string;
  w: number;
  b: number;
}

/** `+ 0` turns −0 into 0, which JSON can't write anyway. */
export const settledRow = (fen: string): SettledRow => ({
  fen,
  w: settledBalance(fen, "w") + 0,
  b: settledBalance(fen, "b") + 0,
});
