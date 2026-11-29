# Benchmark: packs against the core's features

Is evaluating a feature from a pack fast enough to replace the core's TypeScript? Measured by
`packages/pack/bench/features.ts` (`pnpm --filter @chess-teacher/pack bench`).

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
