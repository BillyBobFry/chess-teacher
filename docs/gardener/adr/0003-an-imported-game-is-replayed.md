# ADR 0003: An imported game is replayed, its real moves standing in for the bot

- **Date:** 2026-12-04
- **Decided by:** proposed in the PR that adds `analyseGame`, for William to confirm
- **Builds on:** D10 (`docs/architecture.md` §2)

## Context

Players will bring games played elsewhere (a pasted PGN first, then Lichess and others) to be
taught from. A live game's lessons are made by `userMove` (diagnosis, then the packs' rules)
and revealed when the teaching opponent's reply lands their consequence (`checkConsequences`
in `packages/core/src/session.ts`); one never punished ends `expired`, which the review shows as
one the player got away with. An imported game has no bot: its opponent's moves are already
played, and they were never chosen to show anything. Its lessons needed a representation the
review (`reviewTree`) and practice (`isPractisable`, `practiceHistory`, the API's
`practisableOf`) already read.

## Decision

`analyseGame` (`packages/core/src/session.ts`) replays the game through the live path, with no
new lesson fields and no new statuses:

- Each of the player's moves goes through `startUserTurn` and `userMove` unchanged, with the
  engines passed in, so it runs on the device as a live game does.
- Each of the opponent's moves is the one really played, applied by the same code `opponentMove`
  uses after choosing its move (`replyPlayed`), so `checkConsequences` judges it as it judges
  the bot's. `chooseOpponentMove` never runs, and `modes` holds null for every move.
- A lesson whose awaited event the real opponent played is `triggered`, with the trigger
  describing that move. One the opponent never punished ends `expired` (`finish`), the review's
  existing "you got away with it": that is the review-only lesson, and it needs no marker.
- The result is a finished `SessionState` of the current version: `levelUp` off (no bot
  levelled up), no branches, no rewinds, not resigned. `SESSION_STATE_VERSION` is unchanged,
  since no field was added.

## Consequences

- **Pacing is the live game's.** The trigger logic is frozen (the gardener's frozen list), so a
  replay keeps its "one lesson at a time" rule: once a lesson is revealed, the others still
  waiting expire (`sendWaitingToReview`), and lessons landing together are `deferred`. In a live
  game that is right, as the bot stops pursuing them; in an imported game the real opponent may
  punish one of them later, and the review will still say the player got away with it. Not
  pacing a replay would change trigger code, so it is left for William to decide.
- A lesson revealed in a replay was never shown in play: `foundCause` stays null, and the
  review says so ("Not shown during the game"). That copy, and "you got away with it" for a
  lesson the real opponent never punished, read oddly for a game played elsewhere, so an
  imported game's review words them for a real opponent: "Your opponent punished it in this
  game", and "This didn't lead to a quick punishment in this game", which stays true when the
  pacing above expired a lesson the opponent punished later.
- `analysisDepth` stays the live game's (`DEFAULT_CONFIG`) unless the caller passes `config`,
  which goes over it (`levelUp` stays off). The diagnosis keeps its own depths
  (`DIAGNOSE_CONFIG`) either way.
- Who won is not in the moves: `resigned` stays false, so a game that stops before mate reads
  as `ended`. The import sets it from the PGN when it says the player resigned
  (`docs/architecture.md` §7).
- The thresholds are the live game's (`DEFAULT_CONFIG`, `DIAGNOSE_CONFIG`), in centipawns and
  winning chances, with no assumption about the players' rating.
