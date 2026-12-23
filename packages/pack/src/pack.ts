/**
 * Loads a principle pack and evaluates its features (docs/spec/packs.md) and its rules
 * (docs/spec/rules.md).
 *
 * Expressions are CEL. Defs become CEL functions, registered in the order they are written:
 * a def's body is type-checked in an environment holding only the defs above it, so defs
 * cannot recurse and every expression is checked before any position is seen.
 */

import { Environment } from "@marcbachmann/cel-js";
import { parse as parseYaml } from "yaml";
import { z } from "zod";
import {
  Position,
  VALUES,
  capturable,
  fileOf,
  opposite,
  phaseOf,
  rankOf,
  relRank,
  settledBalance,
  settledLosses,
  square,
  squareName,
  type Colour,
} from "@chess-teacher/board";
import {
  CEL_TYPE,
  asCoordinate,
  asPieceType,
  asPosition,
  asSide,
  asSquare,
  checkArgument,
  compile,
  evalError,
  names,
  unwrap,
} from "./cel.ts";
import { PackError } from "./errors.ts";
import { EvalFact, MoveFact } from "./move.ts";
import { Defs } from "./cost.ts";
import { CEL_LIMITS, PACK_LIMITS, RULE_COST_LIMIT } from "./limits.ts";
import { checkExamples, compileRule, type Rule } from "./rule.ts";
import {
  PRIMITIVES_VERSIONS,
  PackSchema,
  hasVersion,
  type Example,
  type PackSource,
  type PrimitivesVersion,
} from "./schema.ts";

export interface Feature {
  id: string;
  principle: string;
  unit: number;
  examples: Example[];
  /** The feature's value for `side` in the position: higher is better for `side`. */
  measure(fen: string, side: Colour): number;
}

export interface Pack {
  source: PackSource;
  features: Feature[];
  /** Its rules, in the pack's order, less those skipped. */
  rules: Rule[];
  /**
   * Rules left out because they could cost more than `RULE_COST_LIMIT` on a move. The rest of
   * the pack loads: the limit is the host's, not part of what makes a pack valid.
   */
  skipped: { id: string; reason: string }[];
}

export interface LoadOptions {
  /**
   * Run each rule's examples, refusing the pack if one is wrong (rules.md, Examples). Only a
   * host loading packs whose examples its own tests already ran may leave them out.
   */
  examples: boolean;
}

/** Names the primitives take; a def may not reuse one. */
export const PRIMITIVES = [
  "piece_at",
  "pieces",
  "count",
  "attackers",
  "attacks",
  "king",
  "file",
  "rank",
  "fullmove",
  "square",
  "rel_rank",
  "opponent",
  "turn",
  "value",
  "sum",
  "distinct",
  "range",
  "max",
  "min",
  "settled_balance",
  "castling",
  "phase",
  "settled_losses",
  "capturable",
] as const;

/** CEL's own functions and macros, which a def would shadow. */
const CEL_BUILTINS = [
  "size",
  "int",
  "uint",
  "double",
  "string",
  "bool",
  "bytes",
  "dyn",
  "type",
  "has",
  "all",
  "exists",
  "exists_one",
  "map",
  "filter",
  "matches",
  "contains",
  "startsWith",
  "endsWith",
  "duration",
  "timestamp",
  "cel",
];

const V4 = "chess-teacher/primitives@4";
const V5 = "chess-teacher/primitives@5";
const V6 = "chess-teacher/primitives@6";
const V7 = "chess-teacher/primitives@7";
const V8 = "chess-teacher/primitives@8";

/** What each version added to the primitives: a pack written against an earlier one sees none of it. */
const ADDED_IN: Partial<Record<PrimitivesVersion, readonly string[]>> = {
  [V4]: ["castling"],
  [V5]: ["phase"],
  [V8]: ["settled_losses", "capturable"],
};

/** The primitives a pack written against `version` sees, and so may not name a def after. */
function primitivesOf(version: PrimitivesVersion): readonly string[] {
  const later = PRIMITIVES_VERSIONS.filter((v) => !hasVersion(version, v)).flatMap((v) => ADDED_IN[v] ?? []);
  return PRIMITIVES.filter((p) => !later.includes(p));
}

/** No list one `range` call builds is longer than the board (primitives.md). */
const MAX_RANGE = 64n;
const INT64_MIN = -(2n ** 63n);
const INT64_MAX = 2n ** 63n - 1n;

/** CEL ints are 64-bit and overflow is an error (primitives.md, List functions). */
function int64(x: bigint): bigint {
  if (x < INT64_MIN || x > INT64_MAX) throw evalError("integer overflow");
  return x;
}

function extreme(list: bigint[], larger: boolean, name: string): bigint {
  const [first, ...rest] = list;
  if (first === undefined) throw evalError(`${name} of an empty list`);
  return rest.reduce((a, b) => ((larger ? b > a : b < a) ? b : a), first);
}

/** The facts about a move that a rule reads (move.ts), as CEL types. */
const MOVE_FIELDS = {
  uci: "string",
  san: "string",
  side: "string",
  from: "string",
  to: "string",
  piece: "string",
  captured: "dyn",
  promotion: "dyn",
  castle: "bool",
};

/** A position the capture search can read: it takes the first king it finds, and the spec makes two an error (F4). */
function searchable(pos: unknown): Position {
  const p = asPosition(pos);
  p.king("w");
  p.king("b");
  return p;
}

/** The primitives of `version`, with no variables: defs and rules add the ones they see. */
function primitivesEnvironment(version: PrimitivesVersion): Environment {
  const env = new Environment({ limits: CEL_LIMITS })
    // No fields: a pack sees a position only through the primitives.
    .registerType("Position", { ctor: Position, fields: {} })
    .registerType("Move", { ctor: MoveFact, fields: MOVE_FIELDS })
    .registerType("Eval", {
      ctor: EvalFact,
      fields: {
        before: "int",
        after: "int",
        drop: "int",
        best: "Move",
        // Version 5: the engine's expected reply, and the position after it (null with no reply).
        ...(hasVersion(version, V5) ? { reply: "dyn", after_reply: "dyn" } : {}),
      },
    })
    .registerFunction("piece_at(Position, string): dyn", (pos: unknown, sq: unknown) => {
      const p = asPosition(pos).pieceAt(asSquare(sq));
      return p
        ? new Map([
            ["side", p.color],
            ["type", p.type],
          ])
        : null;
    })
    .registerFunction(
      "pieces(Position, string, string): list<string>",
      (pos: unknown, side: unknown, t: unknown) =>
        names(asPosition(pos).pieces(asPieceType(t), asSide(side))),
    )
    .registerFunction("count(Position, string, string): int", (pos: unknown, side: unknown, t: unknown) =>
      BigInt(asPosition(pos).pieces(asPieceType(t), asSide(side)).length),
    )
    .registerFunction(
      "attackers(Position, string, string): list<string>",
      (pos: unknown, sq: unknown, side: unknown) =>
        names(asPosition(pos).attackers(asSide(side), asSquare(sq))),
    )
    .registerFunction("attacks(Position, string): list<string>", (pos: unknown, sq: unknown) =>
      names(asPosition(pos).attacks(asSquare(sq))),
    )
    .registerFunction("king(Position, string): dyn", (pos: unknown, side: unknown) => {
      const k = asPosition(pos).king(asSide(side));
      return k === null ? null : squareName(k);
    })
    .registerFunction("file(string): int", (sq: unknown) => BigInt(fileOf(asSquare(sq))))
    .registerFunction("rank(string): int", (sq: unknown) => BigInt(rankOf(asSquare(sq))))
    .registerFunction("fullmove(Position): int", (pos: unknown) => BigInt(asPosition(pos).fullmoveNumber))
    // primitives@2
    .registerFunction("square(int, int): string", (f: unknown, r: unknown) =>
      squareName(square(asCoordinate(f), asCoordinate(r))),
    )
    .registerFunction("rel_rank(string, string): int", (sq: unknown, side: unknown) =>
      BigInt(relRank(asSquare(sq), asSide(side))),
    )
    .registerFunction("opponent(string): string", (side: unknown) => opposite(asSide(side)))
    .registerFunction("turn(Position): string", (pos: unknown) => asPosition(pos).turn)
    .registerFunction("value(string): int", (t: unknown) => BigInt(VALUES[asPieceType(t)]))
    .registerFunction("sum(list<int>): int", (l: bigint[]) => int64(l.reduce((a, b) => a + b, 0n)))
    .registerFunction("sum(list<double>): double", (l: number[]) => l.reduce((a, b) => a + b, 0))
    .registerFunction("distinct(list<int>): list<int>", (l: bigint[]) => [...new Set(l)])
    .registerFunction("distinct(list<string>): list<string>", (l: string[]) => [...new Set(l)])
    .registerFunction("range(int, int): list<int>", (from: bigint, to: bigint) => {
      if (to - from > MAX_RANGE) throw evalError(`range of more than ${MAX_RANGE} numbers`);
      const out: bigint[] = [];
      for (let i = from; i < to; i++) out.push(i);
      return out;
    })
    .registerFunction("max(list<int>): int", (l: bigint[]) => extreme(l, true, "max"))
    .registerFunction("min(list<int>): int", (l: bigint[]) => extreme(l, false, "min"))
    // primitives@3
    .registerFunction("settled_balance(Position, string): int", (pos: unknown, side: unknown) => {
      return BigInt(settledBalance(searchable(pos).fen, asSide(side)));
    });
  if (!hasVersion(version, V4)) return env;
  env.registerFunction("castling(Position, string): list<string>", (pos: unknown, side: unknown) =>
    asPosition(pos).castling(asSide(side)),
  );
  if (!hasVersion(version, V5)) return env;
  env.registerFunction("phase(Position): string", (pos: unknown) => phaseOf(asPosition(pos)));
  if (!hasVersion(version, V8)) return env;
  return env
    .registerFunction(
      "settled_losses(Position, string, int): list<string>",
      (pos: unknown, side: unknown, below: bigint) =>
        names(settledLosses(searchable(pos).fen, asSide(side), Number(below))),
    )
    .registerFunction("capturable(Position, string): list<string>", (pos: unknown, side: unknown) =>
      names(capturable(searchable(pos).fen, asSide(side))),
    );
}

/** Parses, validates and type-checks a pack written in YAML, and runs its rules' examples. */
export function loadPack(yaml: string, options: LoadOptions = { examples: true }): Pack {
  const bytes = new TextEncoder().encode(yaml).length;
  if (bytes > PACK_LIMITS.bytes)
    throw new PackError("invalid_pack", `${bytes} bytes; a pack may have ${PACK_LIMITS.bytes}`);
  let raw: unknown;
  try {
    raw = parseYaml(yaml);
  } catch (err) {
    throw new PackError("invalid_pack", `not YAML: ${err instanceof Error ? err.message : String(err)}`);
  }
  const parsed = PackSchema.safeParse(raw);
  if (!parsed.success) throw new PackError("invalid_pack", z.prettifyError(parsed.error));
  const source = parsed.data;
  const version = source.primitives;
  const reserved = (name: string): boolean =>
    primitivesOf(version).includes(name) || CEL_BUILTINS.includes(name);
  const positionParams = Object.values(source.defs).some((d) => d.params.some((p) => p.type === "position"));
  if (!hasVersion(version, V4) && (source.rules.length > 0 || positionParams))
    throw new PackError("invalid_pack", `rules and position parameters need ${V4} or later`);
  if (!hasVersion(version, V5) && source.rules.some((r) => r.max_per_game !== undefined))
    throw new PackError("invalid_pack", `max_per_game needs ${V5} or later`);
  if (!hasVersion(version, V7) && source.rules.some((r) => r.engine === "required" && r.advice !== undefined))
    throw new PackError("invalid_pack", `advice needs ${V7} or later`);

  // Set only while a measure runs: defs read the position they were called in from here.
  let current: Position | null = null;

  // Two environments, each with the defs above the one being read. `implicit` has the
  // measure's `pos` and every def; `explicit` has no `pos`, and only the defs that don't read
  // it (those taking a position, and those that need none), so rules can call them.
  let implicit = primitivesEnvironment(version).registerVariable("pos", "Position");
  let explicit = primitivesEnvironment(version);
  // Each def's body, so a call to it costs what its body can with what it is given (cost.ts).
  const defCosts = new Defs();
  for (const [name, def] of Object.entries(source.defs)) {
    if (reserved(name)) {
      throw new PackError("invalid_pack", `def ${name}: shadows a primitive or a CEL built-in`);
    }
    const names = def.params.map((p) => p.name);
    const badName = def.params.some((p) => (p.name === "pos" && p.type !== "position") || reserved(p.name));
    if (badName || new Set(names).size !== names.length) {
      throw new PackError(
        "invalid_pack",
        `def ${name}: parameters must be distinct, not a primitive or a CEL built-in, and only a position may be "pos"`,
      );
    }
    const withParams = (env: Environment) => {
      const e = env.clone();
      for (const p of def.params) e.registerVariable(p.name, CEL_TYPE[p.type]);
      return e;
    };
    const where = `def ${name}`;
    const returns = [CEL_TYPE[def.returns]];
    // A def that takes a position reads only that. One that doesn't reads the measure's
    // `pos` if its body needs it, and then a rule can't call it: there is no `pos` there.
    const takesPosition = def.params.some((p) => p.type === "position");
    const free = !takesPosition && withParams(explicit).check(def.body).valid;
    const readsPos = !takesPosition && !free;
    const body = compile(withParams(readsPos ? implicit : explicit), where, def.body, returns);
    defCosts.add(
      name,
      def.params.map((p) => p.name),
      body.ast,
    );
    const signature = `${name}(${def.params.map((p) => CEL_TYPE[p.type]).join(", ")}): ${CEL_TYPE[def.returns]}`;
    const run = (...args: unknown[]) => {
      const context: Record<string, unknown> = {};
      if (readsPos) {
        if (!current) throw evalError(`def ${name} called outside a measure`);
        context.pos = current;
      }
      def.params.forEach((p, i) => (context[p.name] = checkArgument(p.type, args[i])));
      return checkArgument(def.returns, body(context));
    };
    implicit = implicit.clone().registerFunction(signature, run);
    if (!readsPos) explicit = explicit.clone().registerFunction(signature, run);
  }

  const measureEnv = implicit.clone().registerVariable("me", "string").registerVariable("opp", "string");
  const ids = new Set<string>();
  const features = source.features.map((f): Feature => {
    if (ids.has(f.id)) throw new PackError("invalid_pack", `feature ${f.id} is defined twice`);
    ids.add(f.id);
    const measure = compile(measureEnv, `feature ${f.id}`, f.measure, ["int", "double"]);
    return {
      id: f.id,
      principle: f.principle,
      unit: f.unit,
      examples: f.examples,
      measure(fen, side) {
        try {
          const pos = new Position(fen);
          current = pos;
          const value: unknown = measure({ pos, me: side, opp: side === "w" ? "b" : "w" });
          if (typeof value !== "bigint" && typeof value !== "number")
            throw evalError(`${f.id} gave ${String(value)}`);
          return Number(value);
        } catch (err) {
          throw unwrap(err);
        } finally {
          current = null;
        }
      },
    };
  });
  const rules: Rule[] = [];
  const skipped: Pack["skipped"] = [];
  for (const r of source.rules) {
    if (ids.has(r.id)) throw new PackError("invalid_pack", `${r.id} is defined twice`);
    ids.add(r.id);
    const rule = compileRule(explicit, r, defCosts, hasVersion(version, V6));
    if (rule.cost > RULE_COST_LIMIT) {
      skipped.push({
        id: r.id,
        reason: `could cost ${rule.cost} on a move; the limit is ${RULE_COST_LIMIT}`,
      });
      continue;
    }
    if (options.examples) checkExamples(rule);
    rules.push(rule);
  }
  return { source, features, rules, skipped };
}

/** The pack format as JSON Schema, for tools that don't run this package. */
export const packJsonSchema = (): unknown => z.toJSONSchema(PackSchema, { io: "input" });
