/** What the evaluator refuses, at load time and while measuring. */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PACK_LIMITS, PackError, loadPack, packJsonSchema } from "../src/index.ts";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

/** A pack with one feature; `defs` is YAML indented under `defs:`. */
const pack = (measure: string, defs = "{}") => `
pack: test/pack
version: 1
primitives: chess-teacher/primitives@4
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

/** A pack with one rule, as JSON (which is YAML); `rule` overrides the fields of a good one. */
const rulePack = (rule: Record<string, unknown> = {}) =>
  JSON.stringify({
    pack: "test/rules",
    version: 1,
    primitives: "chess-teacher/primitives@4",
    defs: {
      queen_moves: {
        params: [
          { name: "pos", type: "position" },
          { name: "side", type: "side" },
        ],
        returns: "int",
        body: "count(pos, side, 'q')",
      },
      queens: { params: [{ name: "side", type: "side" }], returns: "int", body: "count(pos, side, 'q')" },
    },
    rules: [
      {
        id: "queen_out",
        severity: "lesson",
        engine: "ignored",
        when: "move.piece == 'q' && queen_moves(before, me) == 1",
        squares: "[move.to]",
        text: { "en-GB": { title: "Queen out", text: "{move} moves the queen." } },
        examples: [
          { moves: ["e2e4", "e7e5", "d1h5"], expect: "fires", squares: ["h5"] },
          { moves: ["e2e4"], expect: "quiet" },
        ],
        ...rule,
      },
    ],
  });

describe("loading a rule", () => {
  it("accepts a rule that calls a def taking a position", () => {
    expect(loadPack(rulePack()).rules.map((r) => r.id)).toEqual(["queen_out"]);
  });

  it("rejects a rule that doesn't say whether the engine must agree: there is no default", () => {
    const source = JSON.parse(rulePack());
    delete source.rules[0].engine;
    const yaml = JSON.stringify(source);
    expect(errorOf(() => loadPack(yaml))?.code).toBe("invalid_pack");
  });

  it("rejects engine: required without the drop it needs, or without an example the engine vetoes", () => {
    expect(errorOf(() => loadPack(rulePack({ engine: "required" })))?.code).toBe("invalid_pack");
    const required = rulePack({
      engine: "required",
      min_drop: 50,
      examples: [
        { moves: ["e2e4", "e7e5", "d1h5"], eval: { before: 0, after: -60, best: "g1f3" }, expect: "fires" },
        { moves: ["e2e4"], eval: { before: 0, after: 0, best: "e2e4" }, expect: "quiet" },
      ],
    });
    expect(errorOf(() => loadPack(required))?.message).toMatch(/needs an example the engine vetoes/);
  });

  it("rejects a rule that reads eval without requiring engine_eval", () => {
    expect(errorOf(() => loadPack(rulePack({ when: "eval.drop > 100" })))?.message).toMatch(
      /rule queen_out when: Unknown variable: eval/,
    );
  });

  it("rejects a rule that calls a def reading the measure's pos, which a rule doesn't have", () => {
    expect(errorOf(() => loadPack(rulePack({ when: "queens(me) == 1" })))?.message).toMatch(
      /rule queen_out when/,
    );
  });

  it("rejects a rule without an example that fires and one that is quiet", () => {
    const onlyFires = rulePack({ examples: [{ moves: ["e2e4", "e7e5", "d1h5"], expect: "fires" }] });
    expect(errorOf(() => loadPack(onlyFires))?.code).toBe("invalid_pack");
  });

  it("rejects a rule one of whose examples is wrong, naming it", () => {
    const wrong = rulePack({
      examples: [
        { moves: ["e2e4", "e7e5", "d1h5"], expect: "fires", squares: ["h4"] },
        { moves: ["e2e4"], expect: "quiet" },
      ],
    });
    expect(errorOf(() => loadPack(wrong))?.message).toMatch(
      /rule queen_out example 1 \(e2e4 e7e5 d1h5\): squares h5, not h4/,
    );
  });

  it("rejects an example whose move isn't legal", () => {
    const illegal = rulePack({
      examples: [
        { moves: ["e2e4", "e7e5", "d1h4"], expect: "fires" },
        { moves: ["e2e4"], expect: "quiet" },
      ],
    });
    expect(errorOf(() => loadPack(illegal))?.message).toMatch(/invalid_input: d1h4 is not legal/);
  });

  it("rejects text that names a fact the rule doesn't give, or uses an em dash", () => {
    const unknown = rulePack({ text: { "en-GB": { title: "Queen", text: "Your {piece} moved." } } });
    expect(errorOf(() => loadPack(unknown))?.message).toMatch(/\{piece\} is neither a fact nor \{move\}/);
    const dash = rulePack({ text: { "en-GB": { title: "Queen", text: "Not yet — develop first." } } });
    expect(errorOf(() => loadPack(dash))?.message).toMatch(/no em dashes/);
  });

  it("rejects text without the source locale", () => {
    const usOnly = rulePack({ text: { "en-US": { title: "Queen", text: "Queen." } } });
    expect(errorOf(() => loadPack(usOnly))?.code).toBe("invalid_pack");
  });

  it("skips a rule that reads eval when the host has no engine, even with engine: ignored", () => {
    const reads = rulePack({
      requires: ["engine_eval"],
      when: "move.piece == 'q' && eval.drop > 0",
      examples: [
        { moves: ["e2e4", "e7e5", "d1h5"], eval: { before: 0, after: -10, best: "g1f3" }, expect: "fires" },
        { moves: ["e2e4"], eval: { before: 0, after: -10, best: "g1f3" }, expect: "quiet" },
        { moves: ["e2e4", "e7e5", "d1h5"], expect: "skipped" },
      ],
    });
    expect(loadPack(reads).rules[0]?.needsEngine).toBe(true);
  });

  it("refuses a fact whose value isn't its declared type when the rule fires", () => {
    const facts = { piece: { type: "int", value: "piece_at(after, move.to).type" } };
    expect(errorOf(() => loadPack(rulePack({ facts })))?.message).toMatch(
      /example 1 .*eval_error: a fact of type int can't be "q"/,
    );
  });

  it("rejects a fact called move, which the text already uses for the move", () => {
    const facts = { move: { type: "square", value: "move.to" } };
    expect(errorOf(() => loadPack(rulePack({ facts })))?.message).toMatch(/a fact can't be called move/);
  });

  it("points at nothing when a rule gives no squares", () => {
    const source = JSON.parse(
      rulePack({
        examples: [
          { moves: ["e2e4", "e7e5", "d1h5"], expect: "fires", squares: [] },
          { moves: ["e2e4"], expect: "quiet" },
        ],
      }),
    );
    delete source.rules[0].squares;
    expect(loadPack(JSON.stringify(source)).rules).toHaveLength(1);
  });

  it("gives the squares in order without repeats, and refuses one that isn't a square", () => {
    const examples = [
      { moves: ["e2e4", "e7e5", "d1h5"], expect: "fires", squares: ["h5", "d1"] },
      { moves: ["e2e4"], expect: "quiet" },
    ];
    expect(loadPack(rulePack({ squares: "[move.to, move.from, move.to]", examples })).rules).toHaveLength(1);
    expect(errorOf(() => loadPack(rulePack({ squares: "[move.san]" })))?.message).toMatch(
      /eval_error: not a square: "Qh5"/,
    );
  });

  it("rejects a parameter called pos unless it is a position", () => {
    const defs = `\n  d: { params: [{ name: pos, type: int }], returns: int, body: "pos" }`;
    expect(errorOf(() => loadPack(pack("d(1)", defs)))?.message).toMatch(/def d: parameters/);
  });
});

describe("a pack written against version 3", () => {
  const v3 = (measure: string, defs = "{}") => pack(measure, defs).replace("primitives@4", "primitives@3");

  it("still loads and measures what it did", () => {
    expect(measure(v3("count(pos, me, 'p')"))).toBe(8);
  });

  it("doesn't see castling, so it may name a def after it", () => {
    expect(errorOf(() => loadPack(v3("size(castling(pos, me))")))?.code).toBe("invalid_pack");
    const defs = `\n  castling: { params: [], returns: int, body: "1" }`;
    expect(measure(v3("castling()", defs))).toBe(1);
  });

  it("can't have rules", () => {
    const yaml = rulePack().replace("primitives@4", "primitives@3");
    expect(errorOf(() => loadPack(yaml))?.message).toMatch(/rules and position parameters need/);
  });
});

describe("a pack written against version 4", () => {
  const v4 = (rule: Record<string, unknown> = {}) => rulePack(rule);

  it("doesn't see phase or the engine's reply, which version 5 added", () => {
    expect(errorOf(() => loadPack(v4({ when: "phase(before) == 'opening'" })))?.code).toBe("invalid_pack");
    const reads = { requires: ["engine_eval"], when: "eval.reply != null" };
    expect(errorOf(() => loadPack(v4(reads)))?.code).toBe("invalid_pack");
  });

  it("may name a def after phase", () => {
    const source = JSON.parse(rulePack());
    source.defs.phase = { params: [], returns: "int", body: "1" };
    expect(loadPack(JSON.stringify(source)).rules).toHaveLength(1);
  });
});

/** `rulePack` against the current version, which every new pack is written for. */
const v6 = (rule: Record<string, unknown> = {}) => rulePack(rule).replace("primitives@4", "primitives@6");

describe("the legal moves the mover had", () => {
  it("are counted for a pack written against version 6", () => {
    const rule = {
      when: "move.piece == 'q' && legal_move_count == 29",
      examples: [
        { moves: ["e2e4", "e7e5", "d1h5"], expect: "fires" },
        { moves: ["e2e4", "e7e5", "d1g4"], expect: "fires" },
        { moves: ["e2e4"], expect: "quiet" },
      ],
    };
    expect(loadPack(v6(rule)).rules).toHaveLength(1);
  });

  it("aren't seen by a pack written against version 5", () => {
    const v5 = rulePack({ when: "legal_move_count > 2" }).replace("primitives@4", "primitives@5");
    expect(errorOf(() => loadPack(v5))?.code).toBe("invalid_pack");
  });
});

describe("a pack written against version 7", () => {
  const v7 = (measure: string, defs = "{}") => pack(measure, defs).replace("primitives@4", "primitives@7");
  const calls = {
    settled_losses: "size(settled_losses(pos, me, 0))",
    capturable: "size(capturable(pos, me))",
  };

  it.each(Object.entries(calls))("doesn't see %s, which version 8 added", (_, call) => {
    expect(errorOf(() => loadPack(v7(call)))?.code).toBe("invalid_pack");
    expect(measure(v7(call).replace("primitives@7", "primitives@8"))).toBe(0);
  });

  it.each(Object.keys(calls))("may name a def after %s", (name) => {
    const own = v7(`${name}()`, `\n  ${name}: { params: [], returns: int, body: "1" }`);
    expect(measure(own)).toBe(1);
    expect(errorOf(() => loadPack(own.replace("primitives@7", "primitives@8")))?.message).toMatch(
      /shadows a primitive/,
    );
  });
});

describe("limits on what a pack may cost", () => {
  it("skips a rule that could cost too much on a move, and loads the rest of the pack", () => {
    // Three nested comprehensions over 64 numbers: about a quarter of a million steps a move.
    const nested = "range(0, 64).all(a, range(0, 64).all(b, range(0, 64).all(c, a + b + c >= 0)))";
    const source = JSON.parse(v6());
    source.rules.push({ ...source.rules[0], id: "costly", when: `move.piece == 'q' && ${nested}` });
    const loaded = loadPack(JSON.stringify(source));
    expect(loaded.rules.map((r) => r.id)).toEqual(["queen_out"]);
    expect(loaded.skipped).toEqual([
      { id: "costly", reason: expect.stringMatching(/could cost \d+ on a move/) },
    ]);
  });

  it("bounds a comprehension over a map, and a string doubled again and again", () => {
    const map = `{${Array.from({ length: 16 }, (_, i) => `${i}: ${i}`).join(", ")}}`;
    const nested = [0, 1, 2, 3, 4].reduceRight((body, i) => `${map}.all(k${i}, ${body})`, "true");
    // Twelve doublings of 80 characters: a 320,000-character string.
    const doubled = [...Array(12).keys()].reduceRight(
      (body, i) => `cel.bind(s${i + 1}, s${i} + s${i}, ${body})`,
      "size(s12) > 0",
    );
    for (const costly of [nested, `cel.bind(s0, '${"ab".repeat(40)}', ${doubled})`]) {
      const loaded = loadPack(v6({ when: `move.piece == 'q' && ${costly}` }));
      expect(loaded.skipped.map((r) => r.id)).toEqual(["queen_out"]);
    }
  });

  it("bounds a list it can't see the length of: in a map, or from a method", () => {
    const inMap = (body: string, v: string) => `{'a': range(0, 64)}['a'].exists(${v}, ${body})`;
    const split = (body: string, v: string) => `move.san.split('').exists(${v}, ${body})`;
    for (const shape of [inMap, split]) {
      const when = `move.piece == 'q' && ${shape(shape(shape("true", "a"), "b"), "c")}`;
      expect(loadPack(v6({ when })).skipped.map((r) => r.id)).toEqual(["queen_out"]);
    }
  });

  it("counts a def that grows what it is given at every level it is nested", () => {
    const source = JSON.parse(v6());
    source.defs.twice = { params: [{ name: "x", type: "list<int>" }], returns: "list<int>", body: "x + x" };
    const nested = Array.from({ length: 20 }).reduce<string>((e) => `twice(${e})`, "range(0, 64)");
    source.rules[0].when = `move.piece == 'q' && size(${nested}) > 0`;
    expect(loadPack(JSON.stringify(source)).skipped.map((r) => r.id)).toEqual(["queen_out"]);
  });

  it("refuses a regular expression, which no estimate could bound", () => {
    const when = "move.piece == 'q' && move.san.matches('^(Q+Q+)+h$')";
    expect(errorOf(() => loadPack(v6({ when })))?.message).toMatch(/matches isn't allowed/);
  });

  it("counts what a def costs where a rule calls it", () => {
    const source = JSON.parse(v6({ when: "move.piece == 'q' && grid(before) > 0" }));
    source.defs.grid = {
      params: [{ name: "pos", type: "position" }],
      returns: "int",
      body: "size(range(0, 64).filter(a, range(0, 64).all(b, range(0, 64).all(c, a + b + c >= 0))))",
    };
    expect(loadPack(JSON.stringify(source)).skipped.map((s) => s.id)).toEqual(["queen_out"]);
  });

  it("refuses a pack larger than the limits allow", () => {
    const tooBig = v6({ doc: "x".repeat(PACK_LIMITS.bytes) });
    expect(errorOf(() => loadPack(tooBig))?.message).toMatch(/bytes; a pack may have/);
    const source = JSON.parse(v6());
    source.rules = Array.from({ length: PACK_LIMITS.rules + 1 }, (_, i) => ({
      ...source.rules[0],
      id: `r${i}`,
    }));
    expect(errorOf(() => loadPack(JSON.stringify(source)))?.code).toBe("invalid_pack");
  });

  it("refuses an expression, a text or a list of examples longer than the limits allow", () => {
    const long = `move.piece == 'q' && ${Array(200).fill("true").join(" && ")}`;
    expect(long.length).toBeGreaterThan(PACK_LIMITS.expression);
    expect(errorOf(() => loadPack(v6({ when: long })))?.code).toBe("invalid_pack");
    const text = { "en-GB": { title: "Queen out", text: "{move} moves the queen. ".repeat(40) } };
    expect(errorOf(() => loadPack(v6({ text })))?.code).toBe("invalid_pack");
    const quiet = { moves: ["e2e4"], expect: "quiet" };
    const examples = [
      { moves: ["e2e4", "e7e5", "d1h5"], expect: "fires" },
      ...Array<typeof quiet>(PACK_LIMITS.examples).fill(quiet),
    ];
    expect(errorOf(() => loadPack(v6({ examples })))?.code).toBe("invalid_pack");
  });
});

describe("a rule's advice", () => {
  const v7 = (rule: Record<string, unknown>) => rulePack(rule).replace("primitives@4", "primitives@7");
  const castles = {
    engine: "required",
    min_drop: 30,
    advice: "castle",
    when: "move.piece == 'p' && fullmove(before) >= 2",
    examples: [
      {
        moves: ["g1f3", "g8f6", "e2e3", "e7e6", "f1e2", "f8e7", "a2a3"],
        eval: { before: 40, after: 0, best: "e1g1" },
        expect: "fires",
      },
      {
        moves: ["g1f3", "g8f6", "e2e3", "e7e6", "f1e2", "f8e7", "a2a3"],
        eval: { before: 40, after: 20, best: "e1g1" },
        expect: "vetoed",
      },
      {
        moves: ["e2e4", "e7e5", "d2d4"],
        eval: { before: 40, after: 0, best: "g1f3" },
        expect: "quiet",
        note: "no castling move is legal: nothing to advise",
      },
    ],
  };

  it("may advise castling, with the engine's agreement, from version 7", () => {
    expect(loadPack(v7(castles)).rules[0]?.source).toMatchObject({ advice: "castle" });
    expect(
      errorOf(() => loadPack(rulePack(castles).replace("primitives@4", "primitives@6")))?.message,
    ).toMatch(/advice needs .*@7/);
  });

  it("needs the engine: its margin is the rule's min_drop", () => {
    const ignored: Record<string, unknown> = { ...castles, engine: "ignored" };
    delete ignored.min_drop;
    expect(errorOf(() => loadPack(v7(ignored)))?.code).toBe("invalid_pack");
  });
});

describe("a rule's own count", () => {
  it("may say how many lessons it gives a game, a whole number from 1, from version 5", () => {
    expect(loadPack(v6({ max_per_game: 1 })).rules[0]?.source.max_per_game).toBe(1);
    expect(errorOf(() => loadPack(v6({ max_per_game: 0 })))?.code).toBe("invalid_pack");
    expect(errorOf(() => loadPack(rulePack({ max_per_game: 1 })))?.message).toMatch(/needs .*@5/);
  });
});

it("refuses a placeholder in a title, which names the principle across all its lessons", () => {
  const text = { "en-GB": { title: "Not {move}", text: "{move} moves the queen." } };
  expect(errorOf(() => loadPack(v6({ text })))?.message).toMatch(/no placeholders in a title/);
});

it("refuses text that names a bool fact, which no locale has words for", () => {
  const rule = {
    facts: { took: { type: "bool", value: "move.captured != null" } },
    text: { "en-GB": { title: "Queen out", text: "{move}: {took}." } },
  };
  expect(errorOf(() => loadPack(v6(rule)))?.message).toMatch(/\{took\} is a bool/);
});

describe("loading without the examples", () => {
  it("leaves a rule's examples unrun only when asked", () => {
    const wrong = v6({
      examples: [
        { moves: ["e2e4"], expect: "fires" },
        { moves: ["e2e4"], expect: "quiet" },
      ],
    });
    expect(errorOf(() => loadPack(wrong))?.code).toBe("invalid_pack");
    expect(loadPack(wrong, { examples: false }).rules).toHaveLength(1);
  });
});
