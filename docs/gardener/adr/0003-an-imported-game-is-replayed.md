# ADR 0003: An imported game is replayed, its real moves standing in for the bot

- **Date:** 2026-12-04
- **Decided by:** proposed in the PR that adds `analyseGame`, for William to confirm
- **Builds on:** D10 (`docs/architecture.md` §2)

## Context

Players will bring games played elsewhere (a pasted PGN, or their recent games fetched from
Lichess or Chess.com by their name there) to be taught from. Every imported source is replayed
alike: where a game came from never changes how it is analysed or reviewed. A live game's
lessons are made by `userMove` (diagnosis, then the packs' rules) and revealed when the teaching
opponent's reply lands their consequence (`checkConsequences` in
`packages/core/src/session.ts`); one never punished ends `expired`, which the review shows as
one the player got away with. An imported game has no bot: its opponent's moves are already
played, and they were never chosen to show anything. Its lessons needed a representation the
review (`reviewTree`) and practice (`isPractisable`, `practiceHistory`, the API's
`practisableOf`) already read.

## Decision

`analyseGame` (`packages/core/src/session.ts`) replays the game through the live path, with no
new lesson fields and no new statuses:

- Each of the player's moves goes through `startUserTurn` (unpaced, below) and `userMove`,
  with the engines passed in, so it runs on the device as a live game does.
- Each of the opponent's moves is the one really played, applied by the same code `opponentMove`
  uses after choosing its move (`replyPlayed`), so `checkConsequences` judges it as it judges
  the bot's, unpaced. `chooseOpponentMove` never runs, and `modes` holds null for every move.
- A lesson whose awaited event the real opponent played is `triggered`, with the trigger
  describing that move. One the opponent never punished ends `expired` (`finish`), the review's
  existing "you got away with it": that is the review-only lesson, and it needs no marker.
- The result is a finished `SessionState` of the current version: `levelUp` off (no bot
  levelled up), no branches, no rewinds, not resigned. `SESSION_STATE_VERSION` is unchanged,
  since no field was added.

## Consequences

- **A replay is not paced one lesson at a time.** In a live game, once a lesson is revealed the
  others still waiting expire (`sendWaitingToReview`), as the bot stops pursuing them. In an
  imported game the real opponent never stopped: it may punish one of them later. William
  decided (2026-12-05) that a replay leaves them waiting. `startUserTurn`, `replyPlayed` and
  `checkConsequences` take a `paced` flag: true in every live call (the default of the exported
  `startUserTurn`), false only from `analyseGame`. Unpaced, the waiting lessons stay pending
  when another is revealed, and end as the real game goes on: revealed by a later move of the
  opponent's, fixed, superseded, expired after `expiryMoves`, or expired at the end (`finish`).
  Only `sendWaitingToReview` is skipped: `deferred` is set as in a live game, so lessons
  landing on the same move are revealed one at a time, and a lesson made `deferred` when it was
  created stays bound for the review when it lands ("Happened at the same time as another
  lesson"): a rule's lesson on a move diagnosis taught, so a move is never taught twice, and a
  rule's lesson made while a bigger lesson was waiting. Unpaced, more lessons wait, so the second
  case happens more often in a replay than live; whether it should apply to a replay at all is
  left for William. The live path is unchanged: the recorded games and the tests that pin live
  pacing pass as before.
- A lesson revealed in a replay was never shown in play: `foundCause` stays null, and the
  review says so ("Not shown during the game"). That copy, and "you got away with it" for a
  lesson the real opponent never punished, read oddly for a game played elsewhere, so an
  imported game's review words them for a real opponent: "Your opponent punished it in this
  game", and "This didn't lead to a quick punishment in this game": the real opponent didn't
  punish it before it expired, or before the game ended.
- `analysisDepth` stays the live game's (`DEFAULT_CONFIG`) unless the caller passes `config`,
  which goes over it (`levelUp` stays off). The diagnosis keeps its own depths
  (`DIAGNOSE_CONFIG`) either way.
- Who won is not in the moves: `resigned` stays false, and `analyseGame` gives no result, so a
  game that stops before mate reads as `ended`. The import adds how it ended for the player from
  the PGN's `Result` (`SessionState.result`, `docs/architecture.md` §7), which `gameOutcome`
  reads when the board didn't decide.
- The thresholds are the live game's (`DEFAULT_CONFIG`, `DIAGNOSE_CONFIG`), in centipawns and
  winning chances, with no assumption about the players' rating.
