# Principle packs and the board spec

What this folder is for, why, where it is meant to end up and how far it has got. The detail
is in the other pages:

| Page                                   | What it holds                                                             |
| :------------------------------------- | :------------------------------------------------------------------------ |
| [`primitives.md`](primitives.md)       | The board primitives a pack may use, and exactly what each returns.       |
| [`packs.md`](packs.md)                 | The pack format, its expressions (CEL), defs and errors.                  |
| [`pack.schema.json`](pack.schema.json) | The format as JSON Schema, for editors and tools that don't run our code. |
| [`findings.md`](findings.md)           | What writing the spec found in the core, and the decisions it forced.     |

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
  3. **Needs an engine capability** (a search, an evaluation): the pack declares it with a
     `requires` field and runs only where the host provides it.
- The lesson machinery (detection, triggers, explanations) is driven by the loaded packs
  rather than by lists in the core.

## Where it stands

Done:

- `primitives.md` specifies the primitives, FEN parsing and the attack model.
- `packages/board` implements them, and is the board the core measures with. FENs are
  parsed strictly and two kings are an error (F1 and F2 resolved).
- `packages/pack` loads and type-checks packs and evaluates them.
- Three features are packs: `bishop_pair` (new), `open_files`, and the isolated-pawn part of
  `own_pawns`. Where the core measures the same feature (`open_files`, isolated pawns), the
  pack and the core agree on every example and on 4,678 positions.
- A golden test proves that moving the core onto the shared board changed nothing on those
  4,678 positions: every primitive, exactly as the core gets it, and every feature output.
  The rest of the core reads positions only through those primitives.

Not done, or not known:

- **Only three features are expressed.** The hard ones are untested: backward pawns,
  outposts, mobility (int/double arithmetic) and the settled material balance (a capture
  search, so tier 3). Until they are written, we don't know how much of the core the
  primitives can carry.
- **The hook is an open question.** Features feed `FeatureLesson`, which the code describes
  as the path for games saved before diagnosis; new lessons come from diagnosis (claims and
  concepts). Packs may need to plug into the diagnosis path instead, or as well.
- **Closed unions.** `PrincipleId`, `FeatureName`, the saved-game JSON and the message
  catalogue (each principle's copy) are closed sets in code. A pack-defined principle needs
  them opened, with a story for its copy and its translations.
- **Nothing loads packs in the app.** The core still measures every feature itself.
- **Performance is unmeasured.** CEL evaluation per position, against the TypeScript features
  it would replace, has not been benchmarked.

## Next steps

1. Fill the primitive gaps the spike hit (`packs.md`, "Where CEL is awkward"): a way to turn
   a file and rank into a square, summing, distinct values, and `pos` as an explicit
   parameter for features that compare two positions.
2. Write the hard features as packs (backward pawns, outposts, mobility), and decide what
   tier the settled balance belongs to.
3. Settle the hook: features, diagnosis, or both.
4. Benchmark pack evaluation against the core's features on the 4,678 positions.
