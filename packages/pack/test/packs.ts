/** The packs in packs/, and the core's own measure for each pack feature that has one. */

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { FEATURES_BY_NAME, Position } from "@chess-teacher/core";
import type { Colour } from "@chess-teacher/board";
import { loadPack, type Pack } from "../src/index.ts";

const PACKS = join(import.meta.dirname, "..", "..", "..", "packs");

export const packs: { file: string; pack: Pack }[] = readdirSync(PACKS)
  .filter((f) => f.endsWith(".yaml"))
  .sort()
  .map((file) => ({ file, pack: loadPack(readFileSync(join(PACKS, file), "utf8")) }));

/** `+ 0` turns the core's −0 into 0, which `toBe` would otherwise tell apart. */
export const CORE: Record<string, (fen: string, side: Colour) => number> = {
  open_files: (fen, side) => FEATURES_BY_NAME.open_files.measure(new Position(fen), side)[0] + 0,
  isolated_pawns: (fen, side) => {
    const [, detail] = FEATURES_BY_NAME.own_pawns.measure(new Position(fen), side);
    if (detail.kind !== "pawns") throw new Error(`own_pawns gave a ${detail.kind} detail`);
    return -detail.isolated.length + 0;
  },
};

/**
 * Vectors where the core is known to disagree with the pack, by feature, side and FEN, with
 * the value the core gives. Each is written up in docs/spec/findings.md. The test pins the
 * core's value, so a change to the core shows up here and the finding can be revisited.
 * None is open: the core and the pack share one board since F1 and F2 were resolved.
 */
export const KNOWN_FINDINGS: Record<string, { finding: string; core: number }> = {};
