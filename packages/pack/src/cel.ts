/** What pack.ts and rule.ts share: checking values a pack hands back, and compiling CEL. */

import type { Environment, ParseResult } from "@marcbachmann/cel-js";
import {
  BoardError,
  Position,
  isColour,
  isPieceType,
  isSquareName,
  parseSquare,
  squareName,
  type Colour,
  type PieceType,
} from "@chess-teacher/board";
import { callsIn } from "./cost.ts";
import { PackError } from "./errors.ts";
import type { DefType } from "./schema.ts";

export const CEL_TYPE: Record<DefType, string> = {
  position: "Position",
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

export const evalError = (message: string) => new PackError("eval_error", message);

export function asPosition(x: unknown): Position {
  if (x instanceof Position) return x;
  throw evalError("expected a position");
}
export function asSide(x: unknown): Colour {
  if (isColour(x)) return x;
  throw evalError(`not a side: ${JSON.stringify(x)}`);
}
/** A square name from a pack, as the board's index. */
export function asSquare(x: unknown): number {
  if (isSquareName(x)) return parseSquare(x);
  throw evalError(`not a square: ${JSON.stringify(x)}`);
}
/** Square lists go to a pack in board order, a1 … h8 (primitives.md). */
export const names = (squares: number[]): string[] => [...squares].sort((a, b) => a - b).map(squareName);
export function asPieceType(x: unknown): PieceType {
  if (isPieceType(x)) return x;
  throw evalError(`not a piece type: ${JSON.stringify(x)}`);
}
/** A file or rank from a pack (a CEL int), checked to be on the board. */
export function asCoordinate(x: unknown): number {
  if (typeof x === "bigint" && x >= 0n && x <= 7n) return Number(x);
  throw evalError(`not a file or rank (0 to 7): ${String(x)}`);
}

/** Checks a def's argument against the value set its declared type promises. */
export function checkArgument(type: DefType, value: unknown): unknown {
  if (type === "position") return asPosition(value);
  if (type === "side") return asSide(value);
  if (type === "square") return squareName(asSquare(value));
  if (type === "piece_type") return asPieceType(value);
  return value;
}

/**
 * A PackError or BoardError thrown inside a CEL function reaches us wrapped; find it again.
 * The board refuses a FEN that isn't one (invalid_fen) or a question an illegal position
 * can't answer, such as which of two kings is the king (an evaluation error).
 */
export function unwrap(err: unknown): PackError {
  for (let e: unknown = err; e instanceof Error; e = e.cause) {
    if (e instanceof PackError) return e;
    if (e instanceof BoardError)
      return new PackError(e.code === "invalid_fen" ? "invalid_fen" : "eval_error", e.message);
  }
  return evalError(err instanceof Error ? err.message : String(err));
}

export function compile(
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
  const parsed = env.parse(expression);
  // A regular expression can take exponential time on a short string, which no estimate of a
  // rule's cost could bound (rules.md, Limits); no pack needs one.
  if (callsIn(parsed.ast).includes("matches"))
    throw new PackError(
      "invalid_pack",
      `${where}: matches isn't allowed: a regular expression can take any time`,
    );
  return parsed;
}
