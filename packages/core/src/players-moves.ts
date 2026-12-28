/**
 * Which moves were the player's own: shared by `going-back.ts` and `verdicts.ts`, and not part of
 * the core's public API (`index.ts` does not re-export this file).
 */

import { turnOf } from "./game.ts";
import type { SessionState } from "./session.ts";

/**
 * The indices of the player's moves in `moves`, in order, but for those of an opening the
 * player chose to start from, which weren't their choices.
 */
export function playersMoves(
  s: Pick<SessionState, "startFen" | "userColour" | "openingChoice">,
  moves: string[],
): number[] {
  const first = turnOf(s.startFen) === s.userColour ? 0 : 1;
  const indices: number[] = [];
  for (let index = first; index < moves.length; index += 2)
    if (index >= (s.openingChoice?.plies ?? 0)) indices.push(index);
  return indices;
}
