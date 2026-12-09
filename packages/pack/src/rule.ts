/**
 * A pack's rules (docs/spec/rules.md): each is checked against a move as it is played, and
 * fires when the move breaks it. Its expressions see the positions before and after the
 * move, the move, the moves before it, the mover (`me`) and the other side (`opp`), and the
 * engine's verdict (`eval`) if the rule declares it needs one.
 *
 * A rule's examples run when the pack loads: a pack whose rule gets one of its own examples
 * wrong is refused, which is what lets a rule from an untrusted author be checked at all.
 */

import type { Environment } from "@marcbachmann/cel-js";
import { isSquareName } from "@chess-teacher/board";
import { CEL_TYPE, checkArgument, compile, evalError, unwrap } from "./cel.ts";
import { MAX_LIST, estimateCost, type Defs, type Scope } from "./cost.ts";
import { PackError } from "./errors.ts";
import { STANDARD_START, moveFacts, type MoveFacts } from "./move.ts";
import type { FactType, RuleExample, RuleOutcome, RuleSource } from "./schema.ts";

export type FactValue = string | number | boolean;

export type RuleResult =
  | {
      outcome: "fires";
      squares: string[];
      facts: Record<string, FactValue>;
      /**
       * The moves the rule advises, legal before the move (`advice`), and how near the engine's
       * best they must be (`min_drop`); null if it advises none.
       */
      advice: { moves: string[]; margin: number } | null;
    }
  /** `when` was false, or the rule advises a move and none is legal. */
  | { outcome: "quiet" }
  /** `when` was true, but the engine didn't think the move cost enough (`engine: required`). */
  | { outcome: "vetoed" }
  /** The rule needs an engine verdict and the host gave none. */
  | { outcome: "skipped" };

export interface Rule {
  id: string;
  source: RuleSource;
  /** Whether the rule needs the host's engine verdict, to gate on or to read. */
  needsEngine: boolean;
  /** The most its expressions can cost on one move (`estimateCost`). */
  cost: number;
  evaluate(facts: MoveFacts): RuleResult;
}

/** `{name}` in a rule's text: a fact, or `move` (the move in SAN). */
const PLACEHOLDER = /\{([^{}]*)\}/g;

/** No em dashes and no emoji in user-facing text (docs/design/ux-principles.md, Copy). */
export const FORBIDDEN_IN_TEXT = /—|\p{Extended_Pictographic}/u;

function checkText(rule: RuleSource): void {
  for (const [locale, { title, text }] of Object.entries(rule.text)) {
    // A title names the principle on the progress pages, across all its lessons.
    if (/\{[^{}]*\}/.test(title))
      throw new PackError("invalid_pack", `rule ${rule.id} title ${locale}: no placeholders in a title`);
    for (const s of [title, text]) {
      if (FORBIDDEN_IN_TEXT.test(s))
        throw new PackError("invalid_pack", `rule ${rule.id} text ${locale}: no em dashes or emoji`);
      for (const [, name = ""] of s.matchAll(PLACEHOLDER)) {
        if (name !== "move" && !Object.hasOwn(rule.facts, name))
          throw new PackError(
            "invalid_pack",
            `rule ${rule.id} text ${locale}: {${name}} is neither a fact nor {move}`,
          );
        // "true" and "false" are no words in any locale.
        if (rule.facts[name]?.type === "bool")
          throw new PackError("invalid_pack", `rule ${rule.id} text ${locale}: {${name}} is a bool`);
      }
    }
  }
}

/**
 * A fact's value, checked against its declared type (an expression typed `dyn` is only
 * checked here), as the host gets it: CEL ints are bigints.
 */
function factValue(type: FactType, v: unknown): FactValue {
  const fail = () => evalError(`a fact of type ${type} can't be ${JSON.stringify(String(v))}`);
  if (type === "int") {
    if (typeof v !== "bigint") throw fail();
    return Number(v);
  }
  if (type === "double") {
    if (typeof v !== "number") throw fail();
    return v;
  }
  if (type === "bool") {
    if (typeof v !== "boolean") throw fail();
    return v;
  }
  if (typeof v !== "string") throw fail();
  return type === "string" ? v : String(checkArgument(type, v));
}

function squareList(v: unknown): string[] {
  if (!Array.isArray(v)) throw evalError("squares must be a list");
  const out: string[] = [];
  for (const s of v) {
    if (!isSquareName(s)) throw evalError(`not a square: ${JSON.stringify(s)}`);
    if (!out.includes(s)) out.push(s);
  }
  return out;
}

/** What a rule's expressions see, and how long each can be if it is a list (`estimateCost`). */
const RULE_SCOPE: Scope = new Map([["history", { cost: 1, size: MAX_LIST, elem: 0 }]]);

/**
 * Compiles a rule against `env` (the primitives and the defs a rule may call, whose costs are
 * `defs`). Its examples are checked separately (`checkExamples`), once the loader knows the
 * rule is cheap enough to run.
 */
export function compileRule(
  env: Environment,
  source: RuleSource,
  defs: Defs,
  /** Whether the pack's version has `legal_move_count` (version 6). */
  countsLegalMoves: boolean,
): Rule {
  const where = `rule ${source.id}`;
  const needsEngine = source.engine === "required" || source.requires.includes("engine_eval");
  const ruleEnv = env
    .clone()
    .registerVariable("before", "Position")
    .registerVariable("after", "Position")
    .registerVariable("move", "Move")
    .registerVariable("history", "list<Move>")
    .registerVariable("me", "string")
    .registerVariable("opp", "string");
  if (countsLegalMoves) ruleEnv.registerVariable("legal_move_count", "int");
  // `eval` exists only for a rule that says it reads it, so one that forgets is refused here.
  if (source.requires.includes("engine_eval")) ruleEnv.registerVariable("eval", "Eval");

  const when = compile(ruleEnv, `${where} when`, source.when, ["bool"]);
  const squares =
    source.squares === undefined
      ? null
      : compile(ruleEnv, `${where} squares`, source.squares, ["list<string>", "list<dyn>"]);
  // `{move}` in the text is the move; a fact of that name would make it mean two things.
  if (Object.hasOwn(source.facts, "move"))
    throw new PackError(
      "invalid_pack",
      `${where}: a fact can't be called move, which the text uses for the move`,
    );
  const facts = Object.entries(source.facts).map(([name, f]) => ({
    name,
    type: f.type,
    value: compile(ruleEnv, `${where} fact ${name}`, f.value, [CEL_TYPE[f.type], "dyn"]),
  }));
  checkText(source);
  const cost = [when, ...(squares ? [squares] : []), ...facts.map((f) => f.value)].reduce(
    (total, e) => total + estimateCost(e.ast, RULE_SCOPE, defs).cost,
    0,
  );

  return {
    id: source.id,
    source,
    needsEngine,
    cost,
    evaluate(m) {
      if (needsEngine && !m.eval) return { outcome: "skipped" };
      const context = {
        before: m.before,
        after: m.after,
        move: m.move,
        history: m.history,
        me: m.me,
        opp: m.opp,
        legal_move_count: BigInt(m.legalMoveCount),
        eval: m.eval,
      };
      try {
        if (when(context) !== true) return { outcome: "quiet" };
        const advice =
          source.engine === "required" && source.advice === "castle"
            ? { moves: m.castles, margin: source.min_drop }
            : null;
        // Advice the player can't follow isn't advice: castle when castling is legal.
        if (advice?.moves.length === 0) return { outcome: "quiet" };
        if (source.engine === "required" && m.eval && m.eval.drop < BigInt(source.min_drop))
          return { outcome: "vetoed" };
        const named: Record<string, FactValue> = {};
        for (const f of facts) named[f.name] = factValue(f.type, f.value(context));
        return {
          outcome: "fires",
          squares: squares ? squareList(squares(context)) : [],
          facts: named,
          advice,
        };
      } catch (err) {
        throw unwrap(err);
      }
    },
  };
}

/** What an example says the rule gives, and what it gave instead, or null when they agree. */
export function exampleMismatch(rule: Rule, ex: RuleExample): string | null {
  let result: RuleResult;
  try {
    result = rule.evaluate(
      moveFacts({ start: ex.start ?? STANDARD_START, moves: ex.moves, eval: ex.eval ?? null }),
    );
  } catch (err) {
    return err instanceof PackError ? `${err.code}: ${err.message}` : String(err);
  }
  if (result.outcome !== ex.expect) return `${result.outcome}, not ${ex.expect}`;
  if (result.outcome !== "fires") return null;
  if (ex.squares && JSON.stringify(ex.squares) !== JSON.stringify(result.squares))
    return `squares ${result.squares.join(" ")}, not ${ex.squares.join(" ")}`;
  if (ex.facts) {
    const sorted = (o: Record<string, FactValue>) => JSON.stringify(Object.entries(o).sort());
    if (sorted(ex.facts) !== sorted(result.facts))
      return `facts ${JSON.stringify(result.facts)}, not ${JSON.stringify(ex.facts)}`;
  }
  return null;
}

/**
 * Every rule shows both sides of its line: a move it fires on and one it doesn't, and, when
 * the engine must agree, a move the engine let off. Then every example must hold.
 */
export function checkExamples(rule: Rule): void {
  const where = `rule ${rule.id}`;
  const has = (outcome: RuleOutcome) => rule.source.examples.some((ex) => ex.expect === outcome);
  if (!has("fires") || !has("quiet"))
    throw new PackError("invalid_pack", `${where}: needs an example that fires and one that is quiet`);
  if (rule.source.engine === "required" && !has("vetoed"))
    throw new PackError("invalid_pack", `${where}: engine: required needs an example the engine vetoes`);
  rule.source.examples.forEach((ex, i) => {
    const wrong = exampleMismatch(rule, ex);
    if (wrong)
      throw new PackError("invalid_pack", `${where} example ${i + 1} (${ex.moves.join(" ")}): ${wrong}`);
  });
}
