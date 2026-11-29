/**
 * Loads a principle pack and evaluates its features (docs/spec/packs.md).
 *
 * Expressions are CEL. Defs become CEL functions, registered in the order they are written:
 * a def's body is type-checked in an environment holding only the defs above it, so defs
 * cannot recurse and every expression is checked before any position is seen.
 */

import { Environment, type ParseResult } from "@marcbachmann/cel-js";
import { parse as parseYaml } from "yaml";
import { z } from "zod";
import {
  BoardError,
  Position,
  VALUES,
  fileOf,
  isColour,
  isPieceType,
  isSquareName,
  parseSquare,
  opposite,
  rankOf,
  relRank,
  settledBalance,
  square,
  squareName,
  type Colour,
  type PieceType,
} from "@chess-teacher/board";
import { PackError } from "./errors.ts";
import { PackSchema, type DefType, type Example, type PackSource } from "./schema.ts";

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

const reserved = (name: string): boolean =>
  (PRIMITIVES as readonly string[]).includes(name) || CEL_BUILTINS.includes(name);

const CEL_TYPE: Record<DefType, string> = {
  int: "int",
  double: "double",
  bool: "bool",
  string: "string",
  side: "string",
  square: "string",
  piece_type: "string",
  "list<string>": "list<string>",
  "list<int>": "list<int>",
};

const evalError = (message: string) => new PackError("eval_error", message);

function asPosition(x: unknown): Position {
  if (x instanceof Position) return x;
  throw evalError("expected a position");
}
function asSide(x: unknown): Colour {
  if (isColour(x)) return x;
  throw evalError(`not a side: ${JSON.stringify(x)}`);
}
/** A square name from a pack, as the board's index. */
function asSquare(x: unknown): number {
  if (isSquareName(x)) return parseSquare(x);
  throw evalError(`not a square: ${JSON.stringify(x)}`);
}
/** Square lists go to a pack in board order, a1 … h8 (primitives.md). */
const names = (squares: number[]): string[] => [...squares].sort((a, b) => a - b).map(squareName);
function asPieceType(x: unknown): PieceType {
  if (isPieceType(x)) return x;
  throw evalError(`not a piece type: ${JSON.stringify(x)}`);
}
/** A file or rank from a pack (a CEL int), checked to be on the board. */
function asCoordinate(x: unknown): number {
  if (typeof x === "bigint" && x >= 0n && x <= 7n) return Number(x);
  throw evalError(`not a file or rank (0 to 7): ${String(x)}`);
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

/** Checks a def's argument against the value set its declared type promises. */
function checkArgument(type: DefType, value: unknown): unknown {
  if (type === "side") return asSide(value);
  if (type === "square") return squareName(asSquare(value));
  if (type === "piece_type") return asPieceType(value);
  return value;
}

function primitivesEnvironment(): Environment {
  return (
    new Environment()
      // No fields: a pack sees a position only through the primitives.
      .registerType("Position", { ctor: Position, fields: {} })
      .registerVariable("pos", "Position")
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
        const p = asPosition(pos);
        // The search takes the first king it finds; the spec makes two kings an error (F4).
        p.king("w");
        p.king("b");
        return BigInt(settledBalance(p.fen, asSide(side)));
      })
  );
}

/**
 * A PackError or BoardError thrown inside a CEL function reaches us wrapped; find it again.
 * The board refuses a FEN that isn't one (invalid_fen) or a question an illegal position
 * can't answer, such as which of two kings is the king (an evaluation error).
 */
function unwrap(err: unknown): PackError {
  for (let e: unknown = err; e instanceof Error; e = e.cause) {
    if (e instanceof PackError) return e;
    if (e instanceof BoardError)
      return new PackError(e.code === "invalid_fen" ? "invalid_fen" : "eval_error", e.message);
  }
  return evalError(err instanceof Error ? err.message : String(err));
}

function compile(
  env: Environment,
  where: string,
  expression: string,
  expected: readonly string[],
): ParseResult {
  const checked = env.check(expression);
  if (!checked.valid) throw new PackError("invalid_pack", `${where}: ${checked.error?.message ?? "invalid"}`);
  if (!checked.type || !expected.includes(checked.type)) {
    throw new PackError(
      "invalid_pack",
      `${where}: has type ${checked.type}, expected ${expected.join(" or ")}`,
    );
  }
  return env.parse(expression);
}

/** Parses, validates and type-checks a pack written in YAML. */
export function loadPack(yaml: string): Pack {
  let raw: unknown;
  try {
    raw = parseYaml(yaml);
  } catch (err) {
    throw new PackError("invalid_pack", `not YAML: ${err instanceof Error ? err.message : String(err)}`);
  }
  const parsed = PackSchema.safeParse(raw);
  if (!parsed.success) throw new PackError("invalid_pack", z.prettifyError(parsed.error));
  const source = parsed.data;

  // Set only while a measure runs: defs read the position they were called in from here.
  let current: Position | null = null;

  let env = primitivesEnvironment();
  for (const [name, def] of Object.entries(source.defs)) {
    if (reserved(name)) {
      throw new PackError("invalid_pack", `def ${name}: shadows a primitive or a CEL built-in`);
    }
    const names = def.params.map((p) => p.name);
    if (names.some((n) => n === "pos" || reserved(n)) || new Set(names).size !== names.length) {
      throw new PackError(
        "invalid_pack",
        `def ${name}: parameters must be distinct, and not "pos", a primitive or a CEL built-in`,
      );
    }
    const bodyEnv = env.clone();
    for (const p of def.params) bodyEnv.registerVariable(p.name, CEL_TYPE[p.type]);
    const body = compile(bodyEnv, `def ${name}`, def.body, [CEL_TYPE[def.returns]]);
    env = env.clone();
    const signature = `${name}(${def.params.map((p) => CEL_TYPE[p.type]).join(", ")}): ${CEL_TYPE[def.returns]}`;
    env.registerFunction(signature, (...args: unknown[]) => {
      if (!current) throw evalError(`def ${name} called outside a measure`);
      const context: Record<string, unknown> = { pos: current };
      def.params.forEach((p, i) => (context[p.name] = checkArgument(p.type, args[i])));
      return checkArgument(def.returns, body(context));
    });
  }

  const measureEnv = env.clone().registerVariable("me", "string").registerVariable("opp", "string");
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
  return { source, features };
}

/** The pack format as JSON Schema, for tools that don't run this package. */
export const packJsonSchema = (): unknown => z.toJSONSchema(PackSchema, { io: "input" });
