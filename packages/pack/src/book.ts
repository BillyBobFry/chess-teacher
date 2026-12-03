/**
 * The rules of several packs, judged together on each move of a game: what a host hands its
 * session (the core's `RuleJudge`, which this matches without depending on the core).
 */

import { PackError } from "./errors.ts";
import { Replay, type MoveInput } from "./move.ts";
import type { Pack } from "./pack.ts";
import type { FactValue } from "./rule.ts";
import type { FactType } from "./schema.ts";

/** A rule the move broke, with everything a lesson needs to teach it. */
export interface FiredRule {
  /** `pack/id`. */
  rule: string;
  packVersion: number;
  squares: string[];
  facts: Record<string, { type: FactType; value: FactValue }>;
  text: Record<string, { title: string; text: string }>;
  engine: "required" | "ignored";
  maxPerGame: number | null;
  /** The moves the rule advises and how near the engine's best they must be (`min_drop`). */
  advice: { moves: string[]; margin: number } | null;
}

/** What went wrong: a rule that couldn't be evaluated on a move, or a move that couldn't be judged. */
export type JudgeError = { rule: string | null; error: PackError };

export class RuleBook {
  /** The game being judged, replayed as it goes (one session, one game at a time). */
  private replay: Replay | null = null;

  constructor(
    private readonly packs: readonly Pack[],
    /** Told of each rule left out because it failed: a pack never stops a game. */
    private readonly onError: (e: JudgeError) => void,
  ) {}

  /** The rules `input`'s last move breaks, in the packs' order and each pack's. */
  judge(input: MoveInput): FiredRule[] {
    if (this.replay?.start !== input.start) this.replay = null;
    let facts;
    try {
      this.replay ??= new Replay(input.start);
      facts = this.replay.judge(input.moves, input.eval);
    } catch (err) {
      this.onError({ rule: null, error: asPackError(err) });
      return [];
    }
    const fired: FiredRule[] = [];
    for (const pack of this.packs) {
      for (const rule of pack.rules) {
        const id = `${pack.source.pack}/${rule.id}`;
        let result;
        try {
          result = rule.evaluate(facts);
        } catch (err) {
          this.onError({ rule: id, error: asPackError(err) });
          continue;
        }
        if (result.outcome !== "fires") continue;
        fired.push({
          rule: id,
          packVersion: pack.source.version,
          squares: result.squares,
          facts: Object.fromEntries(
            Object.entries(result.facts).map(([name, value]) => [
              name,
              { type: rule.source.facts[name]?.type ?? "string", value },
            ]),
          ),
          text: rule.source.text,
          engine: rule.source.engine,
          maxPerGame: rule.source.max_per_game ?? null,
          advice:
            result.advised && rule.source.engine === "required"
              ? { moves: result.advised, margin: rule.source.min_drop }
              : null,
        });
      }
    }
    return fired;
  }
}

const asPackError = (err: unknown): PackError =>
  err instanceof PackError
    ? err
    : new PackError("eval_error", err instanceof Error ? err.message : String(err));
