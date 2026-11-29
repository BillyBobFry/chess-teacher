/** The packs in packs/, and the core's own measure for each pack feature that has one. */

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { FEATURES_BY_NAME, Position, type FeatureName } from "@chess-teacher/core";
import type { Colour } from "@chess-teacher/board";
import { loadPack, type Pack } from "../src/index.ts";

const PACKS = join(import.meta.dirname, "..", "..", "..", "packs");

export const packs: { file: string; pack: Pack }[] = readdirSync(PACKS)
  .filter((f) => f.endsWith(".yaml"))
  .sort()
  .map((file) => ({ file, pack: loadPack(readFileSync(join(PACKS, file), "utf8")) }));

/** The core's value of one of its features; `+ 0` turns −0 into 0, which `toBe` would tell apart. */
const core = (name: FeatureName) => (fen: string, side: Colour) =>
  FEATURES_BY_NAME[name].measure(new Position(fen), side)[0] + 0;

/** Every core feature, and `isolated_pawns`, which is part of the core's `own_pawns`. */
export const CORE: Record<string, (fen: string, side: Colour) => number> = {
  material: core("material"),
  open_files: core("open_files"),
  own_pawns: core("own_pawns"),
  their_pawns: core("their_pawns"),
  passed_pawns: core("passed_pawns"),
  outposts: core("outposts"),
  centre: core("centre"),
  mobility: core("mobility"),
  king_safety: core("king_safety"),
  king_activity: core("king_activity"),
  development: core("development"),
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
 * Only F4 is open: the core and the pack share one board since F1 and F2 were resolved.
 */
export const KNOWN_FINDINGS: Record<string, { finding: string; core: number }> = {
  "material w 8/8/4k3/8/8/8/8/K3K3 w - - 0 1": { finding: "F4", core: 0 },
};
