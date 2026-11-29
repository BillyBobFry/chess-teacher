/** What the evaluator refuses, at load time and while measuring. */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PackError, loadPack, packJsonSchema } from "../src/index.ts";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

/** A pack with one feature; `defs` is YAML indented under `defs:`. */
const pack = (measure: string, defs = "{}") => `
pack: test/pack
version: 1
primitives: chess-teacher/primitives@2
defs: ${defs}
features:
  - id: f
    principle: p
    unit: 1
    measure: ${JSON.stringify(measure)}
    examples: [{ fen: "${START}", side: w, expect: 0 }]
`;

function errorOf(run: () => unknown): { code: string; message: string } | null {
  try {
    run();
    return null;
  } catch (err) {
    if (err instanceof PackError) return { code: err.code, message: err.message };
    throw err;
  }
}

const measure = (yaml: string, fen = START) => loadPack(yaml).features[0]?.measure(fen, "w");

describe("loading a pack", () => {
  it("rejects a pack that doesn't match the schema", () => {
    expect(errorOf(() => loadPack(pack("1").replace("unit: 1", "unit: 0")))?.code).toBe("invalid_pack");
  });

  it("rejects a measure that isn't a number", () => {
    expect(errorOf(() => loadPack(pack("me == 'w'")))?.message).toMatch(/has type bool/);
  });

  it("rejects a def whose body doesn't have the type it declares", () => {
    const defs = `\n  d: { params: [], returns: int, body: "count(pos, 'w', 'p') > 0" }`;
    expect(errorOf(() => loadPack(pack("d()", defs)))?.message).toMatch(/def d: has type bool/);
  });

  it("rejects a def that calls a def written below it, so defs cannot recurse", () => {
    const defs = `
  a: { params: [], returns: int, body: "b()" }
  b: { params: [], returns: int, body: "1" }`;
    expect(errorOf(() => loadPack(pack("a()", defs)))?.message).toMatch(/def a:/);
  });

  it("rejects a def that reads me or opp instead of taking a parameter", () => {
    const defs = `\n  d: { params: [], returns: int, body: "count(pos, me, 'p')" }`;
    expect(errorOf(() => loadPack(pack("d()", defs)))?.message).toMatch(/def d:/);
  });

  it("rejects a def named after a primitive", () => {
    const defs = `\n  king: { params: [], returns: int, body: "1" }`;
    expect(errorOf(() => loadPack(pack("1", defs)))?.message).toMatch(/shadows/);
  });

  it("rejects a parameter named after a CEL built-in or a primitive", () => {
    for (const name of ["type", "size", "king"]) {
      const defs = `\n  d: { params: [{ name: ${name}, type: int }], returns: int, body: "1" }`;
      expect(errorOf(() => loadPack(pack("d(1)", defs)))?.message).toMatch(/def d: parameters/);
    }
  });

  it("publishes its schema as docs/spec/pack.schema.json", () => {
    const file = join(import.meta.dirname, "..", "..", "..", "docs", "spec", "pack.schema.json");
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(packJsonSchema());
  });
});

describe("measuring", () => {
  it("rejects a def argument outside its declared type", () => {
    const defs = `\n  pawns: { params: [{ name: side, type: side }], returns: int, body: "count(pos, side, 'p')" }`;
    expect(errorOf(() => measure(pack("pawns('white')", defs)))).toEqual({
      code: "eval_error",
      message: 'not a side: "white"',
    });
  });

  it("reports reading a field of an empty square as an evaluation error", () => {
    expect(errorOf(() => measure(pack("piece_at(pos, 'e4').side == 'w' ? 1 : 0")))?.code).toBe("eval_error");
  });

  it("refuses to pick a king when a side has two", () => {
    const fen = "4k3/8/8/8/8/8/8/K3K3 w - - 0 1";
    expect(errorOf(() => measure(pack("king(pos, me) == 'a1' ? 1 : 0"), fen))?.code).toBe("eval_error");
  });
});
