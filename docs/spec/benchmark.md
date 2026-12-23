# Benchmark: packs against the core's features, and rules per move

Is evaluating a feature from a pack fast enough to replace the core's TypeScript? Measured by
`packages/pack/bench/features.ts` (`pnpm --filter @chess-teacher/pack bench`). What judging a
move with rules costs is the last section, Rules.

**What is timed.** The 4,678 positions of the conformance sweep (`findings.md`, Coverage),
both sides of each, all eleven of the core's features, each as a pack and in the core. Each
figure is the fastest of five runs after a warm-up, in milliseconds per position (both sides).
The core parses each FEN once per side; a pack feature parses it once per feature, because
`Feature.measure(fen, side)` takes a FEN, and `material` parses it once more on both sides
(`settledBalance` takes a FEN). A parse costs 0.002 ms, so the packs' 24 parses are 0.05 ms of
their 1.0.

**Where.** Node 22.20, one core of an AMD EPYC-Rome server, 29 November 2026, shared with
other work. Three runs gave a pack total of 0.96 to 1.10 ms and a core total of 0.40 to 0.42;
the figures below are the middle run, and the by-feature table one run.

| Per position, both sides  | ms    |
| :------------------------ | :---- |
| Parsing the FEN           | 0.004 |
| Core, the eleven features | 0.41  |
| Packs, the same eleven    | 1.00  |

Packs are **2.4× slower** than the core on the same features (2.3 to 2.7 over the three runs;
2.9 for the ten before `material` joined them). By feature (each figure, pack or core,
includes parsing the FEN for both sides, 0.004 ms; that is nearly all of the core's
`development`):

| Feature         | Pack ms | Core ms | Ratio |
| :-------------- | ------: | ------: | ----: |
| `centre`        |   0.148 |   0.127 |   1.2 |
| `material`      |   0.136 |   0.133 |   1.0 |
| `king_safety`   |   0.075 |   0.057 |   1.3 |
| `outposts`      |   0.016 |   0.011 |   1.5 |
| `open_files`    |   0.018 |   0.008 |   2.3 |
| `passed_pawns`  |   0.057 |   0.024 |   2.4 |
| `development`   |   0.010 |   0.004 |   2.5 |
| `king_activity` |   0.017 |   0.006 |   2.7 |
| `mobility`      |   0.100 |   0.019 |   5.3 |
| `own_pawns`     |   0.122 |   0.015 |   8.0 |
| `their_pawns`   |   0.124 |   0.014 |   9.0 |

`material` costs the same either way, as it should: both call the board's `settledBalance`,
and the pack adds a parse, a check of both kings (F4) and one CEL call. It is the dearest
feature in the core, so it pulls the overall ratio down without making packs any cheaper.
Features dominated by `attackers` (`centre`, `king_safety`) cost about the same either way:
the board does the work. The slow ones repeat work the packs don't share (CEL's `cel.bind`
could share some within one expression; `packs.md` says why the packs don't use it). `own_pawns` asks for the
side's pawns inside a filter over those pawns, and asks whether each pawn is isolated twice
(for the isolated count, and again inside `is_backward`), where the core walks the pawns
once and keeps a file count. `mobility` calls `piece_at` twice per attacked square.

## The cost per move

`lineValues` (`packages/core/src/lessons.ts`) is the heaviest use of features: for each move
the player makes that might be a lesson, it measures every feature for the player on the
position before the move and on each ply of two lines of up to 8 plies, so 17 positions. It
runs in the core on the page's main thread, after the engine (in a Web Worker) has answered.

| Per user move, 17 positions, one side |  ms |
| :------------------------------------ | --: |
| Core, all eleven features             | 3.5 |
| Packs, all eleven features            | 8.5 |

The packs' figure was 7.6 ms with the core's `material` standing in for the eleventh. The last
measurement's ten-feature loop (0.73 ms per position) plus the pack `material` (0.136) gives
about 7.4 ms: the pack `material` costs what the core's does, and the other ten features' own
figures are within 0.01 ms of the last measurement. But
the packs' combined loop (0.96 to 1.10 ms per position) costs more than the sum of its
features (0.82 ms) in every run, by more than it did with ten (0.73 against 0.70), for a
reason not yet known. So per move, packs cost **7.4 to 8.5 ms**; the table gives the
measured upper figure.

## Verdict

**Fast enough on a desktop; not yet on a slow phone.** All 17 measurements run in one
synchronous task. On this CPU that task is 3.5 ms with the core's features and 7.4 to 8.5 ms
with packs. A slow phone is perhaps 5 to 10 times slower (an estimate, not measured): 18 to
35 ms for the core, 37 to 85 ms for packs. The core's task stays under the 50 ms that makes a long
task; the packs' reaches or passes it on the slowest devices. So before packs replace the
core's features:

- measure in the engine's worker, not on the main thread, or
- remove the repeated work first. Memoising primitive calls within one measure (`pieces`
  and `attackers` on the same arguments) and sharing a def's result across features
  (`own_pawns` and `their_pawns` compute the same pawn structure) would cut the slow features
  most. Neither is built; neither changes what a pack means.

Nothing here argues against packs on cost. Not measured: the browser, a phone, and the cost
of loading and type-checking the packs (once per session).

## Rules

What judging one move with the packs' rules (`rules.md`) costs. Measured by
`packages/pack/bench/rules.ts` (`pnpm --filter @chess-teacher/pack bench:rules`) on every
move of the 40 seeded random games of the sweep (4,410 moves), with a made-up engine verdict
so that no rule is skipped. Same machine as above, three runs; the figures are the middle
run, ranges over the three.

A move's cost has two parts: building its **facts** (replaying the game with chess.js to get
`before`, `after`, `move` and `history`, and checking the moves are legal), then each
**rule**, which reads two positions rather than the feature path's 17.

| Per move                                                  |           ms |
| :-------------------------------------------------------- | -----------: |
| All six rules*                                            | 0.31 to 0.34 |
| Facts, the game replayed once for all its moves           | 0.29 to 0.33 |
| Facts for ply 20 (move 10) alone, the game replayed to it |   2.9 to 3.1 |
| Facts for ply 40 (move 20) alone                          |   5.5 to 6.2 |
| Facts for ply 80 (move 40) alone                          |  9.8 to 11.2 |
| The feature path today, for comparison (lineValues, core) |          3.5 |

\* The six before `lost_in_exchanges`, with `hanging_piece` as version 1 of its pack had it. The
whole table is from then.

By rule (ms per move; how often it fired on the random games, which blunder constantly, so
the counts say nothing about real play):

| Rule                   |     ms | Fires on       |
| :--------------------- | -----: | :------------- |
| `early_queen`          | 0.0004 | 13 of 4,410    |
| `castling_delayed`     | 0.0004 | 331 of 4,410   |
| `same_piece_twice`     | 0.0011 | 45 of 4,410    |
| `bishop_pair_given_up` | 0.0050 | 0 of 4,410     |
| `hanging_piece` (v1)   |   0.14 | 1,049 of 4,410 |
| `missed_free_piece`    |   0.16 | 78 of 4,410    |

**Version 2 of the material pack** (2026-12-23, on a busy machine; three passes over the
same moves, versions 1 and 2 in turn, so compare them only with each other): `hanging_piece` costs
0.17 to 0.20 ms, against 0.16 to 0.25 ms for version 1 there, and `lost_in_exchanges` 0.10 to 0.13
ms. They fire on 1,030 and 19 of the 4,410 moves, version 1's 1,049 between them.

The counts were taken again for R20 (2026-12-01), the timings not. The forced-move test
(R20) takes 1 of `same_piece_twice`'s and 4 of `castling_delayed`'s; the made-up verdict's
200 cp drop passes every engine gate. The rest of the difference is older: `castling_delayed`
holds from move 10 on (R6), not on move 10 alone, and `bishop_pair_given_up` reads the
expected reply (version 5), which the made-up verdict doesn't give.

**Counting the legal moves** (`legal_move_count`, version 6) adds about 0.15 ms a move to the
facts: one chess.js move generation, in `before`. Measured on another machine than the table
above, three runs each: the facts for a whole game cost 0.50 to 0.59 ms a move without it and
0.64 to 0.71 ms with it; the facts for move 10 alone, 2.9 to 3.0 ms and 3.2 ms.

**Per rule per move: 0.05 ms on average, from 0.0004 ms to 0.16 ms.** A rule that tests the
move and a few squares costs a microsecond or less. The two material rules cost a hundred
times more. `missed_free_piece` calls the `hanging` def on every move, which visits all 64
squares and asks `attackers` up to three times for each piece, unmemoised (as in the features
above). `hanging_piece` (version 1) ran the capture search (`settled_balance`) on every move, and
`hanging` only for its squares when it fired. Ten rules like those would be 1.5 ms a
move; a hundred like the opening rules, 0.1 ms.

**The facts cost more than the rules, and grow with the game.** `moveFacts`, which takes a
game and judges its last move, replays the whole game every time, so its cost grows with the
move number: 3 ms at move 10, 10 ms at move 40, nearly all chess.js (about 0.15 ms a move:
it checks each move is legal and works out its SAN, with check and mate). Replayed once per game (`gameFacts`, which judges every move) it
is 0.3 ms a move. The session already replays the game with chess.js on every move
(`gameOf`), so the integration should hand the evaluator that replay rather than make a
second: then a move costs about 0.3 ms of rules plus the facts' last step, against the
feature path's 3.5 ms (7.4 to 8.5 with packs). The app does the next best thing: its
`RuleBook` keeps its own replay of the game and plays only the moves it hasn't seen, so a
move costs one move's replay (about 0.15 ms) however long the game, and the core stays free of
the evaluator.

**How often they would fire in real play.** `tools/sim/src/rule-rates.ts` replays the eight
recorded games (320 player moves with the engine's verdict and its expected reply; `diagnose`
taught 32 of them). These are firings: the session's one lesson a move and two lessons a rule
(`rules.md`) aren't applied.

| Rule                   | Fires | Vetoed by the engine | Fires where diagnose taught |
| :--------------------- | ----: | -------------------: | --------------------------: |
| `hanging_piece`        |    14 |                   24 |                           4 |
| `lost_in_exchanges`    |     3 |                    7 |                           1 |
| `missed_free_piece`    |     8 |                   20 |                           4 |
| `early_queen`          |     0 |                    2 |                           0 |
| `same_piece_twice`     |     3 |                    1 |                           0 |
| `castling_delayed`     |    35 |                   26 |                           7 |
| `bishop_pair_given_up` |     0 |                    1 |                           0 |

`hanging_piece` and `lost_in_exchanges` are version 2 of the material pack, run on 2026-12-23. In
version 1 `hanging_piece` had both: 17 fires, 31 vetoed, 5 where diagnose taught, the sums of the
two rows.

`castling_delayed` now holds from move 10 on, on every move the king stays home, and says so
once a game (`max_per_game: 1`): at most 8 lessons in these 8 games, where on move 10 alone it
fired 5 times. It fired 71 times before `phase` took Lichess's endgame; the 7 it no longer
fires are one game's queen ending (findings, R19).

The 12 version 1 `hanging_piece` fires diagnose didn't teach are all in positions already decided
(findings, R7). The opening rules fire on moves diagnose never taught, which is the point of
them and was their risk: since R20 the engine must agree the move cost at least 30 cp, and a
forced move isn't judged. Before, they fired 2, 5 and 64 times with nothing vetoed; 3 of
`castling_delayed`'s were forced moves.

**Loading costs more than it did.** A pack's rules run their examples when it loads (52
games across the six rules there were before `lost_in_exchanges`; the timings below were measured at 44). Loading all five
packs takes about 120 ms once warm and 220 to 700 ms on the first loads of a process, almost
all of it chess.js playing the examples' moves: `opening.yaml` loads in 84 ms with its three rules and in 2 ms without them. Once per
session, but on a phone it would be noticeable at start-up. **Decided:** the app loads its
built-in packs without their examples (`loadPack(yaml, { examples: false })`), since the
pack tests run every one in CI; packs from elsewhere would be loaded with them. Measured in
Node, first loads of a process: the three packs with rules take 390 ms with their examples and
about 110 ms without, most of it compiling CEL. The app loads them in a chunk of its own while
the engines start.

Not measured: the browser, a phone.
