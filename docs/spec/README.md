# Principle packs and the board spec

What this folder is for, why, where it is meant to end up and how far it has got. The detail
is in the other pages:

| Page                                                 | What it holds                                                             |
| :--------------------------------------------------- | :------------------------------------------------------------------------ |
| [`primitives.md`](primitives.md)                     | The board primitives a pack may use, and exactly what each returns.       |
| [`primitives.vectors.yaml`](primitives.vectors.yaml) | Conformance vectors for the primitives, for any evaluator to run.         |
| [`packs.md`](packs.md)                               | The pack format, its expressions (CEL), defs and errors.                  |
| [`pack.schema.json`](pack.schema.json)               | The format as JSON Schema, for editors and tools that don't run our code. |
| [`findings.md`](findings.md)                         | What writing the spec found in the core, and the decisions it forced.     |
| [`benchmark.md`](benchmark.md)                       | How fast packs evaluate against the core's features.                      |

## What we are doing

A lesson's principle ("you created pawn weaknesses", "your rooks have no open files") rests
on a strategic feature: a number measured on a position, compared before and after a move.
Today each feature is TypeScript in `packages/core/src/features.ts`.

We are moving principles into **packs**: YAML files that define features as short
expressions over a small, written set of **board primitives** (`pieces`, `attackers`, `king`,
`file`...), each feature with hand-worked examples that pin down what it means. A pack
depends on no code in this repo; anything that implements `primitives.md` and CEL can
evaluate it. `packages/board` is our implementation of the primitives, `packages/pack`
loads and evaluates packs, and `packs/` holds ours. The board is a package of its own, used
by both the core and the pack evaluator, so that the core doesn't depend on the evaluator
(whose tests depend on the core) or carry CEL, YAML and Zod just to read a board.

## Why

- **Other authors.** A coach, a club or a fork should be able to write a principle without
  changing the core, and so should an LLM. Data in a documented, schema-checked format can
  be reviewed, validated and rejected safely; arbitrary code can't.
- **Rigour.** Writing down exactly what each primitive returns turned up behaviour nobody had
  chosen: the core read an invalid FEN as some other position (F1), picked one of two kings
  without saying so (F2), and counts "open files" that are really half-open (S1). Each was
  then fixed or decided on purpose.
- **One source of truth.** The core and the pack evaluator run on the same board
  (`packages/board`), so a pack sees exactly what the core's own features see.
- **Examples are tests.** Every example in a pack is a conformance vector: each evaluator must
  reproduce it, and where the core measures the same feature it must agree. The vectors
  double as regression tests for the core.

## The end state

- Coaches, clubs and LLMs write packs in the documented format; the schema and the type
  checker reject a bad one before it sees a position.
- The built-in principles are packs too, in the same format, and a pack can override one by
  its id.
- The core has no per-principle code. Principles come in three tiers:
  1. **Composable** from the existing primitives: only a pack is needed.
  2. **Needs a new primitive**: the primitive is added to `primitives.md` (a new spec
     version), implemented in `packages/board`, then used by packs.
  3. **Needs the environment** (an engine evaluation): the pack declares it with a
     `requires` field and runs only where the host provides it. A search every evaluator can
     carry is tier 2 instead: `settled_balance` (C1).
- The lesson machinery (detection, triggers, explanations) is driven by the loaded packs
  rather than by lists in the core.

## Where it stands

Done:

- `primitives.md` (version 3) specifies the primitives, FEN parsing and the attack model, with
  conformance vectors for every function added since version 1.
- `packages/board` implements them, and is the board the core measures with. FENs are
  parsed strictly and two kings are an error (F1 and F2 resolved).
- `packages/pack` loads and type-checks packs and evaluates them.
- **All eleven of the core's features are packs**, written from the primitives and defs
  only: `own_pawns` (isolated, doubled and backward), `their_pawns`, `passed_pawns`,
  `outposts`, `open_files`, `mobility`, `centre`, `king_safety`, `king_activity`,
  `development` and `material`; plus `bishop_pair` (new) and `isolated_pawns`. Pack and core
  agree on 100 of the 101 hand-worked examples they share (the other is two kings, F4) and on
  4,678 positions, both sides (`findings.md`).
- `material` is one line, `settled_balance(pos, me)`: the capture search is a spec function
  (version 3), implemented once in `packages/board` and called by the core and the evaluator
  alike (C1, resolved). Packs still can't search: no pack can write a search of its own.
- Packs evaluate the eleven features at 2.4× the cost of the core's TypeScript (`material`
  at 1.0×, being the same code). Per move that is 7.4 to 8.5 ms of feature work instead of 3.5 ms.
  Fast enough on a desktop; on a slow phone it would need memoising or a worker first
  (`benchmark.md`).
- A golden test proves that moving the core onto the shared board changed nothing on those
  4,678 positions: every primitive, exactly as the core gets it, and every feature output.
  It covers the settled balance too, which moved into the board unchanged; a second test
  pins that balance's values, both sides, so a change to it says which value moved.

**Tier-2 evidence.** Expressing the hard features needed new primitives but no feature-specific
helper. Each addition is general chess or list vocabulary, not one feature's logic
(`settled_balance` is used by one feature, but "who is ahead once the captures are over" is
general chess too):

| Added since version 1  | Used by                                                                         |
| :--------------------- | :------------------------------------------------------------------------------ |
| `rel_rank`, `opponent` | Passed and backward pawns, outposts, king shield                                |
| `square`               | Backward pawns (the stop square), development (home squares)                    |
| `sum`                  | `mobility`, `centre`, king-zone attacks, endgame material                       |
| `distinct`             | Doubled pawns                                                                   |
| `max`                  | `king_activity` (distance from the centre)                                      |
| `value`                | Endgame material in `king_activity` (and C1's plain-material sketch)            |
| `settled_balance` (v3) | `material`                                                                      |
| `turn`, `range`, `min` | No pack yet. `turn` and `min` are what a capture count and `hanging` would need |

Of the core's eleven features:

- **Written with version 1 as it was:** `open_files`.
- **Possible in version 1, written plainly with version 2:** every other feature but
  `material`. Version 1 can say "ahead" with a ternary on the side, a square with literal
  square lists, doubled pawns with a filter over the literal files, and a backward pawn's
  attacked stop square by looking for an enemy pawn two ranks up on an adjacent file. Even
  `king_safety` and `mobility`, which add up over lists whose length depends on the position,
  could be unrolled (at most nine zone squares; 64 target squares), though no one would
  review such a pack.
- **Needed version 3:** `material`, which no version 2 pack could compute (C1).

So the honest tier-2 result is that version 2 added **vocabulary, not power**: no feature
needed something version 1 could not compute in principle, but four (`own_pawns`,
`their_pawns`, `mobility`, `king_safety`) were not readable without it, and readability is
what makes a pack reviewable. The stop condition ("needs lots of core helpers") was not hit:
ten general functions and no feature-specific one. The one wall was a search, and version 3
moved it into the spec as one function rather than giving packs the power to search (C1).

Not done, or not known:

- **A feature is a number; a lesson needs its facts.** The core's features return a `Detail`
  (which pawns are backward, which knight is on an outpost) that the lesson copy names. A
  pack measure returns only the number. Packs that drive lessons need a way to name the
  squares behind the number, for example a `detail` expression per feature returning
  `list<square>`.
- **The hook is an open question.** Features feed `FeatureLesson`, which the code describes
  as the path for games saved before diagnosis; new lessons come from diagnosis (claims and
  concepts). Packs may need to plug into the diagnosis path instead, or as well.
- **Closed unions.** `PrincipleId`, `FeatureName`, the saved-game JSON and the message
  catalogue (each principle's copy) are closed sets in code. A pack-defined principle needs
  them opened, with a story for its copy and its translations.
- **Material lessons are still filed in code.** `material` the measure is a pack, but which
  lesson a material change becomes (`free_material`, `forcing_moves`, `hanging` or `safety`)
  is an if/else in `detectMistake` (`lessons.ts`). It reads facts about the lesson and the
  engine's lines (did the user's line lose anything, was the capture on offer before the
  move, did the reply land on a hanging piece), not about one position, so a pack can't say
  it until packs have a hook into lessons (above).
- **Packs can't search.** `settled_balance` is the one search, written by the spec. A pack
  author with a search idea of their own (a different depth, checks as well as captures, a
  threat search) can't write it; it would be another spec function.
- **Nothing loads packs in the app.** The core still measures every feature itself.
- **`requires` doesn't exist.** C1 needed no capability after all; `requires` should come
  with the first pack that needs the environment, such as an engine evaluation.
- **Primitive gaps still open:** `pos` as an explicit parameter (for a feature that
  compares two positions; none of the core's does, since the lesson code compares), x-ray and
  legal attacks (S4; nothing needs them yet), castling rights (parsed, never read).
- **Open findings:** two kings in the settled balance (F4) and its en passant capture (S11),
  both on input no real game produces.

## Next steps

1. Settle the hook: features, diagnosis, or both. It decides what a pack must give besides a
   number (the `Detail` gap above) and whether lessons can be driven by packs at all.
2. If features stay a lesson source: add a per-feature `detail`, then load the built-in packs
   in the core behind a flag and run the recorded games (`tools/sim`) both ways.
3. Before packs replace the core's features: memoise primitive calls within a measure, or
   measure in a worker (`benchmark.md`).
4. Fix F4 and S11 in the board, as one small change to the core's output on illegal FENs.
