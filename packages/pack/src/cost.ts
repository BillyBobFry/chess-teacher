/**
 * The most an expression can cost to evaluate, worked out from its syntax tree before it ever
 * runs (docs/spec/rules.md, Limits). CEL has no loops, so the only way an expression's work
 * grows is a comprehension (`map`, `filter`, `all`, `exists`, `exists_one`) over a long list,
 * nested in another. Each list has a bound: a literal's length, 64 for a list the board gives
 * (`pieces`, `attacks`, a `range`), `MAX_LIST` for `history`. So a comprehension costs at most
 * its list's bound times its body. The estimate is an upper bound on the steps taken, but not on
 * the time inside a primitive: `PRIMITIVE_COST` gives each a fixed, typical cost.
 *
 * Our CEL library has no cost tracking of its own, and its loops are internal, so work can't
 * be metered as it happens: hence an estimate, as CEL's own implementations offer for the
 * same purpose.
 */

import type { ASTNode } from "@marcbachmann/cel-js";

/**
 * What an expression may cost, and if it is a list, a map or a string, how long it and its
 * elements can be.
 */
export interface Estimate {
  cost: number;
  /** The most elements (a map's keys, a string's characters) it can have; 0 for anything else. */
  size: number;
  /** The most elements each of its elements can have, if they are lists; 0 otherwise. */
  elem: number;
}

/** The longest a list from the board can be: one entry a square. */
const BOARD = 64;
/** The longest string a field of the inputs holds (a move's SAN, `e8=Q+`, is the longest). */
const FIELD = 16;
/**
 * The longest list a rule is handed: `history` in the longest game the server stores (1,200
 * moves). Also the bound on a def's list parameter, which may be given one.
 */
export const MAX_LIST = 1200;

const scalar = (cost: number): Estimate => ({ cost, size: 0, elem: 0 });

/** What the estimate can't see into is taken to be as long as any list can be, all the way down. */
const unknown = (cost: number): Estimate => ({ cost, size: MAX_LIST, elem: MAX_LIST });

/** An element of a list or map whose elements are `elem` long: deeper than that, unknown. */
const element = (elem: number): Estimate => ({ cost: 1, size: elem, elem: elem > 0 ? MAX_LIST : 0 });

/** Functions that give back no list, map or long string: the primitives', and CEL's own. */
const SCALAR_CALLS = new Set([
  "size",
  "int",
  "uint",
  "double",
  "bool",
  "type",
  "has",
  "value",
  "file",
  "rank",
  "fullmove",
  "king",
  "opponent",
  "turn",
  "square",
  "rel_rank",
  "phase",
]);

/** Methods that give back no list, map or long string. */
const SCALAR_METHODS = new Set(["size", "contains", "startsWith", "endsWith"]);

/** What a call to a primitive costs beyond its arguments, and how long a list it returns. */
const PRIMITIVE_COST: Record<string, { cost: number; size: number }> = {
  pieces: { cost: BOARD, size: BOARD },
  // A map of a piece's side and type.
  piece_at: { cost: 1, size: 2 },
  count: { cost: BOARD, size: 0 },
  attackers: { cost: BOARD, size: BOARD },
  attacks: { cost: BOARD / 2, size: BOARD },
  // A capture search, six plies deep: by far the dearest primitive.
  settled_balance: { cost: 2000, size: 0 },
  // An estimate, not a bound: a search after each capture that wins its piece, taken as 16 of
  // them. A position can have more captures, but few win a piece and each search is a ply shorter.
  settled_losses: { cost: 32_000, size: 16 },
  // The legal captures of one position, without a search: it plays each to see if it is legal.
  capturable: { cost: 1000, size: 16 },
  castling: { cost: 1, size: 2 },
  sum: { cost: 1, size: 0 },
};

const COMPREHENSIONS = new Set(["map", "filter", "all", "exists", "exists_one"]);

/** Variables in scope, and how long they can be if they are lists. */
export type Scope = ReadonlyMap<string, Estimate>;

/**
 * The defs an expression may call. A call is estimated from the def's body with the
 * arguments it is given, not once for all calls: a def that doubles its argument costs more
 * at each level it is nested. `memo` keeps each def's estimate for arguments of the same sizes.
 */
export class Defs {
  private readonly defs = new Map<string, { params: readonly string[]; body: ASTNode }>();
  private readonly memo = new Map<string, Estimate>();

  add(name: string, params: readonly string[], body: ASTNode): void {
    this.defs.set(name, { params, body });
  }

  /** What a call to `name` with arguments `args` costs, or null if `name` isn't a def. */
  call(name: string, args: readonly Estimate[]): Estimate | null {
    const def = this.defs.get(name);
    if (!def) return null;
    const key = `${name}(${args.map((a) => `${a.size}/${a.elem}`).join(",")})`;
    let body = this.memo.get(key);
    if (!body) {
      const scope = new Map(def.params.map((p, i) => [p, { ...(args[i] ?? scalar(0)), cost: 1 }]));
      body = estimateCost(def.body, scope, this);
      this.memo.set(key, body);
    }
    return body;
  }
}

/**
 * What `ast` can cost at most, given the variables in scope and the defs it may call, with each
 * primitive at its `PRIMITIVE_COST`.
 */
export function estimateCost(ast: ASTNode, scope: Scope, defs: Defs): Estimate {
  const at = (node: ASTNode, inner: Scope = scope) => estimateCost(node, inner, defs);
  const sum = (nodes: readonly ASTNode[], inner: Scope = scope) =>
    nodes.reduce((total, n) => total + at(n, inner).cost, 0);
  switch (ast.op) {
    case "value":
      return { cost: 1, size: typeof ast.args === "string" ? ast.args.length : 0, elem: 0 };
    case "id":
      return { ...(scope.get(ast.args) ?? scalar(0)), cost: 1 };
    case "list": {
      const items = ast.args.map((n) => at(n));
      return {
        cost: 1 + items.reduce((t, i) => t + i.cost, 0),
        size: items.length,
        elem: Math.max(0, ...items.map((i) => i.size)),
      };
    }
    case "map": {
      // A comprehension over a map goes through its keys; indexing it gives a value.
      const entries = ast.args.flatMap(([k, v]) => [at(k), at(v)]);
      return {
        cost: 1 + entries.reduce((t, e) => t + e.cost, 0),
        size: ast.args.length,
        elem: Math.max(0, ...entries.map((e) => e.size)),
      };
    }
    case ".":
    case ".?":
      return { cost: 1 + at(ast.args[0]).cost, size: FIELD, elem: 0 };
    case "[]":
    case "[?]": {
      const [list, index] = ast.args.map((n) => at(n));
      return { ...element(list?.elem ?? 0), cost: 1 + (list?.cost ?? 0) + (index?.cost ?? 0) };
    }
    case "?:": {
      const [cond, yes, no] = ast.args.map((n) => at(n));
      const branches = [yes ?? scalar(0), no ?? scalar(0)];
      return {
        cost: 1 + (cond?.cost ?? 0) + Math.max(...branches.map((b) => b.cost)),
        size: Math.max(...branches.map((b) => b.size)),
        elem: Math.max(...branches.map((b) => b.elem)),
      };
    }
    case "+": {
      // Joining two lists or strings copies both: doubling one again and again is costly.
      const [a, b] = ast.args.map((n) => at(n));
      const size = (a?.size ?? 0) + (b?.size ?? 0);
      return {
        cost: 1 + (a?.cost ?? 0) + (b?.cost ?? 0) + size,
        size,
        elem: Math.max(a?.elem ?? 0, b?.elem ?? 0),
      };
    }
    case "in":
      // A search of the list on the right.
      return scalar(1 + sum(ast.args) + at(ast.args[1]).size);
    case "!_":
    case "-_":
      return scalar(1 + at(ast.args).cost);
    case "call": {
      const [name, args] = ast.args;
      const given = args.map((n) => at(n));
      const cost = 1 + given.reduce((t, g) => t + g.cost, 0);
      const def = defs.call(name, given);
      if (def) return { ...def, cost: cost + def.cost };
      if (name === "range") return { cost: cost + BOARD, size: BOARD, elem: 0 };
      // These give back a list no longer than the one they are given.
      if (name === "distinct" || name === "dyn") {
        const [list] = given;
        return { cost: cost + (list?.size ?? 0), size: list?.size ?? 0, elem: list?.elem ?? 0 };
      }
      if (name === "max" || name === "min" || name === "sum") return scalar(cost + (given[0]?.size ?? 0));
      const primitive = PRIMITIVE_COST[name];
      if (primitive) return { cost: cost + primitive.cost, size: primitive.size, elem: 0 };
      return SCALAR_CALLS.has(name) ? scalar(cost) : unknown(cost + MAX_LIST);
    }
    case "rcall": {
      const [name, receiver, args] = ast.args;
      const list = at(receiver);
      // cel.bind(name, value, body): the body sees `name` as `value`.
      if (name === "bind" && args[0]?.op === "id" && args[1] && args[2]) {
        const value = at(args[1]);
        const body = at(args[2], new Map([...scope, [args[0].args, value]]));
        return { ...body, cost: 1 + value.cost + body.cost };
      }
      if (COMPREHENSIONS.has(name) && args[0]?.op === "id") {
        const inner = new Map([...scope, [args[0].args, element(list.elem)]]);
        const body = args.slice(1).map((n) => at(n, inner));
        const step = 1 + body.reduce((t, b) => t + b.cost, 0);
        const cost = 1 + list.cost + list.size * step;
        if (name === "filter") return { cost, size: list.size, elem: list.elem };
        if (name === "map") return { cost, size: list.size, elem: Math.max(0, ...body.map((b) => b.size)) };
        return scalar(cost);
      }
      const cost = 1 + list.cost + sum(args) + list.size;
      return SCALAR_METHODS.has(name) ? scalar(cost) : unknown(cost + MAX_LIST);
    }
    default:
      // The comparisons and the other arithmetic: both sides, then one step.
      return scalar(1 + sum(ast.args));
  }
}

/** Every function and method an expression calls, by name. */
export function callsIn(ast: ASTNode): string[] {
  const out: string[] = [];
  const visit = (x: unknown): void => {
    if (Array.isArray(x)) {
      x.forEach(visit);
      return;
    }
    if (typeof x !== "object" || x === null || !("op" in x) || !("args" in x)) return;
    if ((x.op === "call" || x.op === "rcall") && Array.isArray(x.args) && typeof x.args[0] === "string")
      out.push(x.args[0]);
    visit(x.args);
  };
  visit(ast);
  return out;
}
