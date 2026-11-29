/** The packs in packs/, and the core's own measure for each pack feature that has one. */

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { FEATURES_BY_NAME, Position as CorePosition } from "@chess-teacher/core";
import { loadPack, type Pack, type Side } from "../src/index.ts";

const PACKS = join(import.meta.dirname, "..", "..", "..", "packs");

export const packs: { file: string; pack: Pack }[] = readdirSync(PACKS)
  .filter((f) => f.endsWith(".yaml"))
  .sort()
  .map((file) => ({ file, pack: loadPack(readFileSync(join(PACKS, file), "utf8")) }));

/** `+ 0` turns the core's −0 into 0, which `toBe` would otherwise tell apart. */
export const CORE: Record<string, (fen: string, side: Side) => number> = {
  open_files: (fen, side) => FEATURES_BY_NAME.open_files.measure(new CorePosition(fen), side)[0] + 0,
  isolated_pawns: (fen, side) => {
    const [, detail] = FEATURES_BY_NAME.own_pawns.measure(new CorePosition(fen), side);
    if (detail.kind !== "pawns") throw new Error(`own_pawns gave a ${detail.kind} detail`);
    return -detail.isolated.length + 0;
  },
};

/**
 * Vectors where the core is known to disagree with the pack, by feature, side and FEN, with
 * the value the core gives. Each is written up in docs/spec/findings.md. The test pins the
 * core's value, so a change to the core shows up here and the finding can be revisited.
 */
export const KNOWN_FINDINGS: Record<string, { finding: string; core: number }> = {
  "open_files w 4k3/8/8/8/8/8/8/R3K2RR w - - 0 1": { finding: "F1", core: 3 },
  "open_files w 4k3/8/8/8/8/8/8/R3K3 w": { finding: "F1", core: 1 },
  "isolated_pawns w rnbqkbnr/pppppppp/9/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1": { finding: "F1", core: 0 },
  "isolated_pawns w rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR x KQkq - 0 1": { finding: "F1", core: 0 },
};
