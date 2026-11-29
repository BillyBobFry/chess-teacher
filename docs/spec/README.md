# Principle packs and the board spec

What this folder is for, why, where it is meant to end up and how far it has got. The detail
is in the other pages:

| Page                                                 | What it holds                                                             |
| :--------------------------------------------------- | :------------------------------------------------------------------------ |
| [`primitives.md`](primitives.md)                     | The board primitives a pack may use, and exactly what each returns.       |
| [`primitives.vectors.yaml`](primitives.vectors.yaml) | Conformance vectors for the primitives, for any evaluator to run.         |
| [`packs.md`](packs.md)                               | The pack format, its expressions (CEL), defs and errors.                  |
| [`rules.md`](rules.md)                               | Rules: how a pack judges a move as it is played. The runtime hook.        |
| [`rules.vectors.yaml`](rules.vectors.yaml)           | Conformance vectors for what a rule is given about a move.                |
| [`pack.schema.json`](pack.schema.json)               | The format as JSON Schema, for editors and tools that don't run our code. |
| [`findings.md`](findings.md)                         | What writing the spec found in the core, and the decisions it forced.     |
| [`benchmark.md`](benchmark.md)                       | How fast packs evaluate against the core's features, and rules per move.  |

## What we are doing

A lesson's principle ("you created pawn weaknesses", "don't bring your queen out early")
should be data, not code: a **pack**, a YAML file written against a small, documented set of
**board primitives** (`pieces`, `attackers`, `king`, `file`...), with hand-worked examples
that pin down what it means. A pack depends on no code in this repo; anything that implements
`primitives.md`, `rules.md` and CEL can evaluate it. `packages/board` is our implementation of
the primitives, `packages/pack` loads and evaluates packs, and `packs/` holds ours. The board
is a package of its own, used by both the core and the pack evaluator, so that the core
doesn't depend on the evaluator (whose tests depend on the core) or carry CEL, YAML and Zod
just to read a board.

**The corrected picture.** The first eleven packs rewrote the core's **features** (numbers
measured on a position: isolated pawns, open files, material). It turned out those features
drive the **old** lesson path: `detectMistake` in `packages/core/src/lessons.ts`, which
compares features along the engine's two lines. Nothing in the live app calls it any more;
only tests, the API's tests and research scripts in `tools/sim` do. Live sessions find
lessons with `diagnose` (`diagnose.ts`, called from `userMove` in `session.ts`). The old
feature lessons survive only in games saved before diagnosis, which the session still knows
how to reveal.

So William decided that packs plug in at run time through **rules** (`rules.md`): for each
move, each active rule looks at the position before and after the move, the move itself and
the moves before it, and says whether the move broke the principle; if it did, a lesson is
created and goes through the normal reveal flow. The built-in principles would become rules
too. A rule may ask the engine to agree (`engine: required`) or not (`engine: ignored`).

**Features are ingredients, not triggers.** What the feature packs proved still holds: the
primitives are enough to say what the core's features say, exactly. Their defs are now what
rules are made from (`has_bishop_pair(before, me)`, `undeveloped(before, me)`), and their
examples remain the spec's proof. A feature on its own triggers nothing.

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
  3. **Needs the environment** (an engine evaluation): the rule declares it with
     `requires: [engine_eval]` and runs only where the host provides it. A search every
     evaluator can carry is tier 2 instead: `settled_balance` (C1).
- The lesson machinery is driven by the loaded packs' rules rather than by lists in the
  core: a fired rule is a lesson, with the rule's own text, revealed like any other.

## Where it stands

Done:

- **Rules** (`rules.md`, version 4 of the contract): the format, the evaluator and six rules,
  each with hand-worked examples that fire and that don't, which run when the pack loads, so
  a rule that gets its own examples wrong is refused. 44 rule examples; every top-level
  clause of every rule is pinned by one (R12). The rules: `early_queen`, `same_piece_twice`,
  `castling_delayed` (opening), `bishop_pair_given_up` (pieces), `hanging_piece` and
  `missed_free_piece` (material). **Not wired into the app**: `rules.md` says where they would
  plug in.
- A rule is given the game (start and moves), from which its `before`, `after`, `move`,
  `history`, `me` and `opp` are derived, so they can't disagree (R2); `eval` (the engine's
  scores and best move, from the mover's side) only if it declares `requires:
[engine_eval]`. 25 conformance vectors pin what each input means (`rules.vectors.yaml`).
- **`engine` has no default, on purpose.** Every rule says `required` (with `min_drop`) or
  `ignored`, so a default can be chosen later without changing what any pack means (R8).
  `severity` is required for the same reason, with one value, `lesson`.
- Judging a move costs **0.31 ms for all six rules** (0.0004 to 0.16 ms a rule), against
  3.5 ms for the feature path. Rebuilding the facts by replaying the game costs more (3 ms
  at move 10, 10 ms at move 40), and should reuse the session's own replay (`benchmark.md`, Rules).
- `primitives.md` (version 4) specifies the primitives, FEN parsing and the attack model, with
  conformance vectors for every function added since version 1. Version 4 adds `castling`.
- `packages/board` implements them, and is the board the core measures with. FENs are
  parsed strictly and two kings are an error (F1 and F2 resolved).
- `packages/pack` loads and type-checks packs and evaluates their features and rules.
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
  (`benchmark.md`). Rules make this matter less: they read two positions, not 17.
- A golden test proves that moving the core onto the shared board changed nothing on those
  4,678 positions: every primitive, exactly as the core gets it, and every feature output.
  It covers the settled balance too, which moved into the board unchanged; a second test
  pins that balance's values, both sides, so a change to it says which value moved.

**Tier evidence for rules.** Each rule was written examples first; where it landed:

| Rule                   | Tier                       | What it needed                                                                            |
| :--------------------- | :------------------------- | :---------------------------------------------------------------------------------------- |
| `early_queen`          | 1, composable              | `undeveloped` (the `development` feature's def, given a position), `fullmove`.            |
| `same_piece_twice`     | 1, composable              | `history`, a rule input rather than a primitive (R3).                                     |
| `bishop_pair_given_up` | 1, composable; engine gate | `has_bishop_pair`, `settled_balance`, `history`; "gives up" had to be predicted (R1).     |
| `hanging_piece`        | 1, composable; engine gate | A `hanging` def from version 2 functions (`range`, `square`, `min`), equal to the core's. |
| `castling_delayed`     | 2, new primitive           | `castling` (version 4): castling rights were parsed but never readable.                   |
| `missed_free_piece`    | 3, host capability         | The engine's best move (`eval.best`, `requires: [engine_eval]`).                          |

So the primitives that rewrote the features were nearly enough for rules too: one new
primitive, and what rules really added was **inputs** (`move`, `history`, `eval`) and defs
that take a position. The rule that wasn't expressible as first stated, "had the bishop pair
before and not after", failed for a reason no primitive fixes: a rule sees the move, not the
reply (R1).

**Tier-2 evidence.** Expressing the hard features needed new primitives but no feature-specific
helper. Each addition is general chess or list vocabulary, not one feature's logic
(`settled_balance` is used by one feature, but "who is ahead once the captures are over" is
general chess too):

| Added since version 1  | Used by                                                                            |
| :--------------------- | :--------------------------------------------------------------------------------- |
| `rel_rank`, `opponent` | Passed and backward pawns, outposts, king shield                                   |
| `square`               | Backward pawns (the stop square), development (home squares)                       |
| `sum`                  | `mobility`, `centre`, king-zone attacks, endgame material                          |
| `distinct`             | Doubled pawns                                                                      |
| `max`                  | `king_activity` (distance from the centre)                                         |
| `value`                | Endgame material in `king_activity` (and C1's plain-material sketch)               |
| `settled_balance` (v3) | `material`                                                                         |
| `range`, `min`         | The `hanging` def in `material.yaml` (rules: `hanging_piece`, `missed_free_piece`) |
| `turn`                 | No pack yet                                                                        |
| `castling` (v4)        | The `castling_delayed` rule                                                        |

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

- **Rules aren't wired in.** The integration (`rules.md`, Where rules would plug in) is the
  next step: an interface the core defines and the web app implements with `packages/pack`,
  judged in `userMove` beside `diagnose`; a third lesson source (`RuleLesson`); session state
  version 8; the contract's `PrincipleSource` gaining `rule`; text rendering in
  `lesson-text`; and every place that switches on `lesson.source`.
- **Closed unions.** `PrincipleId`, `ConceptId`, `Lesson`, the saved-game JSON and the
  message catalogue are closed sets in code. A rule from a pack is named by its id
  (`chess-teacher/opening/early_queen`), which none of them can hold today; a saved game
  naming a rule the server hasn't loaded must still load and show.
- **The detail gap is half closed.** A rule gives the squares to point at and named facts,
  which is what a lesson's copy needs. A feature still gives only its number.
- **Old path.** `detectMistake` and the feature lessons it makes are kept for games saved
  before diagnosis and for research in `tools/sim`. Nothing live depends on the feature
  packs; once rules are wired in, `detectMistake` could go, separately.
- **Packs can't search.** `settled_balance` is the one search, written by the spec. A pack
  author with a search idea of their own (checks as well as captures, a threat search, "is
  this a fork") can't write it; it would be another spec function, or `eval` from the host.
- **Primitive gaps still open:** x-ray and legal attacks (S4), imports between packs (R11).
- **Open findings:** two kings in the settled balance (F4) and its en passant capture (S11),
  both on input no real game produces.

## Open questions for William

1. **A fired rule and a diagnosis on the same move.** `userMove` makes one lesson per move.
   Which wins, or are both kept (one deferred to the review)? And among several rules?
2. **Decided positions.** Diagnosis doesn't teach in positions already won or lost; rules do
   (R7: all 12 of `hanging_piece`'s extra fires on the recorded games). A host policy for all
   rules, or each rule's own `eval.before` condition?
3. **Rules that would fire every move** ("still hasn't castled"): a host policy such as
   "each rule at most once a game", or keep writing them as transitions (R6)?
4. **The default for `engine`**, when one is chosen. On the recorded games the engine vetoed
   two thirds of `hanging_piece`'s firings; the opening rules fire on book moves without it.
5. **What a rule lesson is in the curriculum.** Does a rule name a `ConceptId` (so progress
   pages group it with diagnosed lessons), or is the rule itself the principle?
6. **Text and locales.** Pack text lives in the pack, outside the Paraglide catalogue. For
   built-in rules: in the pack too, or a catalogue key? How are facts such as a piece type
   localised?
7. **Seeing the reply.** Should rules see the engine's expected reply (`eval.reply` and the
   position after it), so "you gave up the bishop pair" can be said directly (R1)?
8. **Untrusted packs.** Running examples at load checks a rule means what it says; a cost
   limit (CEL has none set) and the mutation check (R12) would be the next guards for packs
   from an LLM or a coach.

## Next steps

1. Get William's calls on the questions above, 1, 2 and 5 first: the integration depends on
   them.
2. Wire rules into the session behind a flag (the seam in `rules.md`), judging with the
   session's own replay of the game rather than a second one (`benchmark.md`, Rules), and
   replay the recorded games both ways.
3. Move one built-in principle (say `early_queen` against diagnosis's `development` concept)
   to a rule end to end, text included, before moving others.
4. Before packs from outside: a CEL cost limit, and decide on the mutation check.
5. Fix F4 and S11 in the board, as one small change to the core's output on illegal FENs.
