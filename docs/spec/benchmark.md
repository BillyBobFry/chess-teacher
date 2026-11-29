# Benchmark: packs against the core's features

Is evaluating a feature from a pack fast enough to replace the core's TypeScript? Measured by
`packages/pack/bench/features.ts` (`pnpm --filter @chess-teacher/pack bench`).

**What is timed.** The 4,678 positions of the conformance sweep (`findings.md`, Coverage),
both sides of each, the ten features that exist both as a pack and in the core (all but
`material`). Each figure is the fastest of five runs after a warm-up, in milliseconds per
position (both sides). The core parses each FEN once per side; a pack feature parses it once
per feature, because `Feature.measure(fen, side)` takes a FEN. A parse costs 0.002 ms, so the
packs' twenty parses are 0.04 ms of their 0.73.

**Where.** Node 22.20, one core of an AMD EPYC-Rome server, 29 November 2026. Two runs
agreed within 5%.

| Per position, both sides        | ms    |
| :------------------------------ | :---- |
| Parsing the FEN                 | 0.004 |
| Core, the ten features          | 0.25  |
| Packs, the same ten features    | 0.73  |
| Core, all eleven (`measureAll`) | 0.41  |

Packs are **2.9× slower** than the core on the same features. By feature (each figure, pack
or core, includes parsing the FEN for both sides, 0.004 ms; that is nearly all of the core's
`development`):

| Feature         | Pack ms | Core ms | Ratio |
| :-------------- | ------: | ------: | ----: |
| `centre`        |   0.150 |   0.131 |   1.1 |
| `king_safety`   |   0.074 |   0.059 |   1.3 |
| `outposts`      |   0.016 |   0.011 |   1.5 |
| `development`   |   0.010 |   0.004 |   2.4 |
| `passed_pawns`  |   0.063 |   0.025 |   2.5 |
| `open_files`    |   0.020 |   0.007 |   2.7 |
| `king_activity` |   0.017 |   0.006 |   2.8 |
| `mobility`      |   0.097 |   0.019 |   5.0 |
| `own_pawns`     |   0.117 |   0.015 |   7.8 |
| `their_pawns`   |   0.132 |   0.015 |   9.0 |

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

| Per user move, 17 positions, one side             |  ms |
| :------------------------------------------------ | --: |
| Core, all eleven features                         | 3.5 |
| Packs for ten, the core's `material` for the last | 7.6 |

## Verdict

**Fast enough on a desktop; not yet on a slow phone.** All 17 measurements run in one
synchronous task. On this CPU that task is 3.5 ms with the core's features and 7.6 ms with
packs. A slow phone is perhaps 5 to 10 times slower (an estimate, not measured): 18 to 35 ms
for the core, 38 to 76 ms for packs. The core's task stays under the 50 ms that makes a long
task; the packs' reaches or passes it on the slowest devices. So before packs replace the
core's features:

- measure in the engine's worker, not on the main thread, or
- remove the repeated work first. Memoising primitive calls within one measure (`pieces`
  and `attackers` on the same arguments) and sharing a def's result across features
  (`own_pawns` and `their_pawns` compute the same pawn structure) would cut the slow features
  most. Neither is built; neither changes what a pack means.

Nothing here argues against packs on cost. Not measured: the browser, a phone, and the cost
of loading and type-checking the packs (once per session).
