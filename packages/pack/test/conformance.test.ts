/**
 * Every example in every pack must give its expected value (a) from the pack evaluator and
 * (b) from the core's existing measure, where the core has one. A disagreement is a finding
 * (docs/spec/findings.md), recorded in KNOWN_FINDINGS rather than fudged on either side.
 */

import { describe, expect, it } from "vitest";
import { CORE, KNOWN_FINDINGS, packs } from "./packs.ts";
import { POSITION_SETS } from "./positions.ts";

/** The code of the error `run` throws: the pack's PackError and the board's BoardError have one. */
function errorCode(run: () => unknown): string | null {
  try {
    run();
    return null;
  } catch (err) {
    if (err instanceof Error && "code" in err && typeof err.code === "string") return err.code;
    throw err;
  }
}

/** The core's error as a pack names it: the board's `several_kings` is a pack's `eval_error`. */
function coreErrorCode(run: () => unknown): string | null {
  const code = errorCode(run);
  return code === "several_kings" ? "eval_error" : code;
}

for (const { file, pack } of packs) {
  describe(`packs/${file}`, () => {
    for (const feature of pack.features) {
      describe(feature.id, () => {
        for (const ex of feature.examples) {
          const label = `${ex.side} ${ex.fen}`;
          it(`pack gives the expected value: ${label}`, () => {
            if (typeof ex.expect === "number") expect(feature.measure(ex.fen, ex.side)).toBe(ex.expect);
            else expect(errorCode(() => feature.measure(ex.fen, ex.side))).toBe(ex.expect.error);
          });

          const core = CORE[feature.id];
          if (!core) continue;
          const known = KNOWN_FINDINGS[`${feature.id} ${label}`];
          if (known) {
            it(`core differs, finding ${known.finding}: ${label}`, () => {
              expect(core(ex.fen, ex.side)).toBe(known.core);
            });
          } else {
            it(`core agrees: ${label}`, () => {
              if (typeof ex.expect === "number") expect(core(ex.fen, ex.side)).toBe(ex.expect);
              else expect(coreErrorCode(() => core(ex.fen, ex.side))).toBe(ex.expect.error);
            });
          }
        }
      });
    }
  });
}

it("every known finding is still an example in a pack", () => {
  const labels = packs.flatMap(({ pack }) =>
    pack.features.flatMap((f) => f.examples.map((ex) => `${f.id} ${ex.side} ${ex.fen}`)),
  );
  expect(Object.keys(KNOWN_FINDINGS).filter((k) => !labels.includes(k))).toEqual([]);
});

describe.each(POSITION_SETS)("$name", ({ fens }) => {
  it("give the same feature values from the pack and the core", () => {
    const mismatches: string[] = [];
    for (const { pack } of packs) {
      for (const feature of pack.features) {
        const core = CORE[feature.id];
        if (!core) continue;
        for (const fen of fens) {
          for (const side of ["w", "b"] as const) {
            const ours = feature.measure(fen, side);
            const theirs = core(fen, side);
            if (ours !== theirs)
              mismatches.push(`${feature.id} ${side} ${fen}: pack ${ours}, core ${theirs}`);
          }
        }
      }
    }
    expect(mismatches).toEqual([]);
  });
});
