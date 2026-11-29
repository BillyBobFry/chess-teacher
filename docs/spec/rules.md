# Rules: packs that judge a move

A **rule** is the part of a principle pack that runs while a game is played. For each move,
it looks at the position before the move, the position after it, the move itself and the
moves before it (and the engine's verdict, if it asks for one), and says whether the move
broke the principle. If it did, a lesson is created and goes through the normal reveal flow.

A pack's **features** (`packs.md`) are what rules are made from: a def a feature uses, such
as `has_bishop_pair` or `undeveloped`, can be called by a rule on `before` and on `after`.
A feature on its own triggers nothing.

Status: a spike. The format, the evaluator (`packages/pack`) and six rules (`packs/`) exist
and are tested. **Nothing in the app runs rules yet**: the live session still finds lessons
with `diagnose` alone. The last section says where rules would plug in.

## The runtime flow (proposed)

On every move the player makes (`userMove` in `packages/core/src/session.ts`):

1. The host builds the move's **facts** once: `before`, `after`, `move`, `history`, `me`,
   `opp`, and `eval` if it has an engine (Inputs, below).
2. It evaluates every **active rule** on those facts. A rule needing an engine is skipped
   where there is none.
3. A rule that **fires** gives the squares to point at and its named facts. The host turns it
   into a lesson, which waits for the opponent's reply and is then revealed with the rule's
   text, as a diagnosed lesson is.

Which rule wins when several fire, or when `diagnose` also finds a lesson on the same move,
is not decided (Open questions).

## Format

A pack may have `features`, `rules` or both (at least one). The schema is
`pack.schema.json`, generated from `packages/pack/src/schema.ts`.

```yaml
pack: chess-teacher/opening
version: 1
primitives: chess-teacher/primitives@4 # version 4 is the first with rules

defs:
  undeveloped: # a def taking a position can be called by a rule
    params: [{ name: pos, type: position }, { name: side, type: side }]
    returns: int
    body: …

rules:
  - id: early_queen
    doc: … # optional
    severity: lesson # required; the only value so far
    engine: ignored # required, no default: ignored | required
    # min_drop: 100           # required with engine: required, forbidden otherwise
    # requires: [engine_eval] # optional; needed to read `eval`
    when: >- # CEL, bool: true when the move breaks the rule
      move.piece == 'q' && move.captured == null && fullmove(before) <= 6 &&
      undeveloped(before, me) >= 3
    squares: "[move.to]" # optional; CEL, list<string>: what to point at when it fires
    facts: # optional: named values for the text
      # piece: { type: piece_type, value: eval.best.captured }
    text: # by locale; en-GB is required
      en-GB:
        title: Develop before you bring the queen out
        text: "{move} brings your queen out while …"
    examples: # at least two; the rule's tests (Examples, below)
      - moves: [e2e4, e7e5, d1h5]
        expect: fires
        squares: [h5]
      - moves: [e2e4, d7d5, e4d5, d8d5]
        expect: quiet
```

Unknown keys are errors. A rule's `id` is unique in its pack among features and rules; across
packs a rule is named `pack/id` (`chess-teacher/opening/early_queen`).

## Inputs

A rule is given **a game**, not a position: its start position (FEN) and its moves in UCI,
the last of which is the move judged. Everything a rule reads is derived from that, so the
facts can't disagree with each other (finding R2):

| Variable  | Type         | What it is                                                                                                 |
| :-------- | :----------- | :--------------------------------------------------------------------------------------------------------- |
| `before`  | `Position`   | The position the move was played in.                                                                       |
| `after`   | `Position`   | The position after it.                                                                                     |
| `move`    | `Move`       | The move (fields below).                                                                                   |
| `history` | `list<Move>` | The game's moves before it, oldest first, both sides. Empty for the game's first move.                     |
| `me`      | `side`       | The side that moved: the side to move in `before`.                                                         |
| `opp`     | `side`       | The other side.                                                                                            |
| `eval`    | `Eval`       | The engine's verdict. Bound only in a rule with `requires: [engine_eval]`; such a rule runs only with one. |

`before` and `after` are read with the primitives (`primitives.md`), exactly as `pos` is in a
measure: `count(before, me, 'b')`, `settled_balance(after, me)`.

**`Move`** fields:

| Field       | Type                 | Meaning                                                                                 |
| :---------- | :------------------- | :-------------------------------------------------------------------------------------- |
| `uci`       | `string`             | `e2e4`, `e7e8q`. Castling is the king's move: `e1g1`.                                   |
| `san`       | `string`             | `Nf3`, `exd5`, `O-O`, `e8=Q+`. For text; rules should test the other fields.            |
| `side`      | `side`               | Who played it.                                                                          |
| `from`      | `square`             |                                                                                         |
| `to`        | `square`             | Where the piece went. En passant: the empty square the pawn moved to.                   |
| `piece`     | `piece_type`         | The piece that moved, as it was: a promoting pawn is `p`; castling is `k`.              |
| `captured`  | `piece_type \| null` | What it took. En passant gives `p`, though `piece_at(before, move.to)` is `null` (R13). |
| `promotion` | `piece_type \| null` | What a pawn became.                                                                     |
| `castle`    | `bool`               |                                                                                         |

**`history`** is the game's, not the position's (R3). A game that starts from a set-up
position has an empty history on its first move, however far into a game the position looks.
After a take-back or a rewind, the history is the line being played. A rook moved by
castling has no move of its own in the history.

**`Eval`** fields, all from `me`'s side, in centipawns (R5):

| Field    | Type   | Meaning                                                                                  |
| :------- | :----- | :--------------------------------------------------------------------------------------- |
| `before` | `int`  | The score of the engine's best move in `before`.                                         |
| `after`  | `int`  | The score after the move played.                                                         |
| `drop`   | `int`  | `before - after`: what the move cost against the best one. Negative if it scored better. |
| `best`   | `Move` | The engine's best move in `before`.                                                      |

A forced mate is ±(10000 − plies to mate), as the session records scores, so a drop
involving a mate is large. The search depth is the host's; the spec doesn't fix it.

`docs/spec/rules.vectors.yaml` pins every row above with a conformance vector.

**A refused game.** A start that isn't a valid FEN is `invalid_fen`. No moves, a move that
isn't legal, an engine best move that isn't legal in `before`, or a score that isn't whole
centipawns is `invalid_input`, raised before any rule runs.

The evaluator must apply moves by the rules of chess to build these, and know legal moves
to refuse an illegal one: a step past the primitives, whose one search needs captures only
(`primitives.md`). Ours uses chess.js, which the core already uses (R14).

## Output

Evaluating a rule on a move gives one of:

| Outcome   | When                                                                                    |
| :-------- | :-------------------------------------------------------------------------------------- |
| `fires`   | `when` is true and, for `engine: required`, the engine agrees. Gives squares and facts. |
| `quiet`   | `when` is false.                                                                        |
| `vetoed`  | `when` is true, but the engine's `drop` is below `min_drop`.                            |
| `skipped` | The rule needs an engine verdict and the host gave none. Nothing else is evaluated.     |

Only `fires` creates a lesson. `vetoed` and `skipped` exist so a host can count how often the
engine overrules a rule, and tell "didn't apply" from "couldn't be asked".

- **`squares`**, if the rule has it, must give a `list<string>` of squares; the host gets
  them in the expression's order, without repeats. They are what the board highlights. It
  may give none (`hanging(after, me)` can be empty). A rule that never points at anything
  leaves `squares` out; a literal `[]` doesn't type-check (CEL types it `list<T>`; R9).
- **`facts`** are named values the text can use. Each declares its type (`int`, `double`,
  `bool`, `string`, `side`, `square` or `piece_type`), checked again when the rule fires
  (an expression typed `dyn`, such as a field of `piece_at`, is only checked then), so the
  host knows a `piece_type` should be shown as a localised piece name.

An evaluation error in an expression is `eval_error`, as for features.

## `engine`: does the engine have to agree?

Every rule says one of:

- **`engine: required`**, with **`min_drop`** (centipawns, > 0): the rule fires only if the
  engine's `drop` for the move is at least `min_drop` (a drop equal to it fires; an example
  of `bishop_pair_given_up` pins that). Without an engine verdict it is
  skipped.
- **`engine: ignored`**: the rule fires on `when` alone, engine or not.

**There is no default, on purpose.** Which one most rules want isn't known yet, and the field
is what a rule's false-positive behaviour hangs on. Making every pack, an LLM's included,
state it means a default can be chosen later without changing what any existing rule means.
Had it defaulted, every pack written in the meantime would silently change meaning with it.

`engine: required` does not bind `eval`: the gate is the host's, outside the expression. A
rule that reads `eval` (its best move, its scores) declares `requires: [engine_eval]`, and the
loader refuses one that reads `eval` without it. `missed_free_piece` does both.

## `severity`

Required, and `lesson` is its only value: the rule's firing creates a lesson that goes
through the reveal flow. Left out on purpose, until something needs them:

- **`note`**: shown in the review only, never interrupting play.
- **Priority**: which rule wins when several fire on one move.
- **When to reveal**: every rule's lesson waits for the opponent's reply. A rule can't say
  "wait until the material falls" or "until the king is checked", as diagnosis can
  (`Awaited` in `lessons.ts`).
- **Consequence or missed chance**: the session treats a mistake and a missed chance
  differently (`kind` in `lessons.ts`); a rule doesn't say which it is.

The field is required with one value so that adding a second is cheap: every existing pack
already says `lesson`, and none has to be read again to know what it meant.

## Text

A rule carries its own title and teaching text, by locale, in the pack. `en-GB`, the app's
source locale, is required; others are optional, and a host falls back to `en-GB` where a
locale is missing. In the text, `{move}` is the move in SAN and `{name}` is the fact `name`;
the loader refuses a placeholder that is neither, and a fact named `move`. The loader also refuses an em dash or an
emoji, which the app's copy rules forbid (`docs/design/ux-principles.md`, Copy).

**Not in the Paraglide catalogue.** The catalogue (`apps/web/messages/`) is compiled into the
app: each message is a function generated at build time, so a pack loaded at run time, or
written by a coach or an LLM, can't add to it. Pack text is data, rendered by the host with
plain placeholder substitution. The app's own built-in principles keep their text in the
catalogue for as long as they are code; when a built-in principle becomes a pack, its text
can either move into the pack or stay in the catalogue with the pack naming the message key.
That choice, how a fact like a `piece_type` is localised (`{piece}` → "knight",
"Springer"), and plurals (a number in plain substitution gives "1 points": `hanging_piece`
keeps its `lost` fact out of its text for that reason) are open.

## Examples

Every rule has **at least two examples, one that fires and one that is quiet**, and a rule
with `engine: required` also one that the engine **vetoes**. An example is a game:

```yaml
- start: "<FEN>" # optional; the standard start position if left out
  moves: [e2e4, e7e5, d1h5] # the last is judged; the others are its history
  eval: { before: 30, after: -20, best: g1f3 } # optional: the engine's verdict
  expect: fires # fires | quiet | vetoed | skipped
  squares: [h5] # optional, only with fires: checked in order
  facts: { lost: 3 } # optional, only with fires: all of them
  note: … # optional
```

An example for a rule that needs the engine and gives no `eval` must expect `skipped`.

**Examples run when the pack loads.** A pack whose rule gets one of its own examples wrong,
or whose example plays an illegal move, is refused with `invalid_pack`, naming the example.
That is what lets a rule from an author we don't trust be checked before it sees a game:
the schema and the type-checker say it is well formed, and the examples say it means what
its author claims. (Feature examples are still only run by the test suite.)

Examples were worked out by hand, never recorded from the evaluator. While writing them, a
mutation check (remove one `&&` clause of `when`, reload) found six clauses no example
pinned; one was redundant and was removed, the other five got examples. Every clause of
every rule here is now pinned (R12).

## Defs that take a position

A def may take parameters of type **`position`**. Such a def reads only the positions it is
given, not the measure's implicit `pos`, and its position parameter may itself be named `pos`,
so its body reads as before: `pieces(pos, side, 'b')`. A def that takes no position and
doesn't read `pos` (`dark_square(sq)`) is usable anywhere. A def that reads the implicit `pos`
can be called from measures only: a rule has no `pos`, and calling one from a rule is a type
error at load ("unknown function"). For the same reason a def that takes a position can't
call one that reads `pos`, even if only measures call it. A def can't return a position.

So a feature and a rule share a def by giving it a position: `has_bishop_pair(pos, side)` is
`has_bishop_pair(pos, me)` in the `bishop_pair` measure and `has_bishop_pair(before, me)` in
`bishop_pair_given_up`.

## Type checking

Everything is checked when the pack loads, before any game: `when` must be `bool`, `squares`
a list of strings, each fact its declared type (or `dyn`, checked when it fires); every name
must exist (a misspelt variable, a def that reads `pos`, `eval` without `requires`). Then the
examples run.

## Versioning and reversibility

The `primitives` field names the version of the whole contract a pack is evaluated against.
Version 4 adds the `castling` primitive and the rule format: its inputs, outputs, the
`position` def type and the fields above. A pack written for version 3 still loads and means
the same: the loader accepts both versions, and gives a version 3 pack only what version 3
had (no `castling`, so a def may still be named that; no rules; no position parameters).
Each new version keeps loading the ones before it the same way.

The format is built to grow by **adding**:

- **Adding is cheap**: a new `severity`, a new capability in `requires`, a new field of
  `Move` or `Eval`, a new input variable. Existing packs don't use it and mean what they did.
  That is why `severity` and `engine` are required now, with no default: an option added
  later can't change what an existing rule meant.
- **Removing or changing a meaning needs a new spec version and a migration** of every pack
  that used it: packs are data written by people we don't control, and a pack that loads
  under the new version must mean what its author meant. That is the cost of every option
  added now, and why this version has few.

## What a rule can't do

- **See the reply.** A rule sees the move and the position it leaves, not what the opponent
  does next. "You gave up the bishop pair" can't be "you had it before and not after": the
  mover's own move never removes the mover's bishop (R1). Rules about consequences predict
  them from `after` (the piece is attacked, the settled balance is lower).
- **Remember.** A rule keeps nothing between moves, so "still hasn't castled" is true on
  every move until castling. Written that way it would fire on every move; `castling_delayed`
  says it once, on move 10 (R6).
- **Search.** Like a feature, a rule can only use the spec's one search, `settled_balance`.
  A threat search, a deeper capture search or "is this a fork" can't be written in a pack;
  each would be a spec function. An engine-backed host can stand in via `eval`.
- **Know when a game is decided.** Diagnosis doesn't teach in positions already won or lost;
  a rule fires there too (R7). Whether that guard belongs in each rule (`eval.before`) or is
  the host's policy for all rules is open.

## The rules in our packs

| Rule                   | Pack          | Engine           | Tier                                                                       |
| :--------------------- | :------------ | :--------------- | :------------------------------------------------------------------------- |
| `early_queen`          | opening.yaml  | ignored          | Composable (`undeveloped`, `fullmove`).                                    |
| `same_piece_twice`     | opening.yaml  | ignored          | Composable, with `history` (an input, not a primitive).                    |
| `castling_delayed`     | opening.yaml  | ignored          | New primitive: `castling` (version 4).                                     |
| `bishop_pair_given_up` | pieces.yaml   | required, 30 cp  | Composable (`has_bishop_pair`, `settled_balance`, `history`); engine gate. |
| `hanging_piece`        | material.yaml | required, 100 cp | Composable (a `hanging` def from version 2 functions); engine gate.        |
| `missed_free_piece`    | material.yaml | required, 100 cp | Host capability: reads `eval.best` (`requires: [engine_eval]`).            |

Each `doc` says exactly what the rule means and what it leaves out. `hanging` is the core's
`hanging` (`features.ts`) written from the primitives, and agrees with it on all 9,356
swept position-sides (`packages/pack/test/rules.test.ts`).

## Where rules would plug in

Not built here. The seam is `userMove` in `packages/core/src/session.ts`. By line 304 it has
everything a rule needs, at no extra engine cost: the game (`s.startFen`, `s.moves` with the
move just pushed), the best move and its score before the move (`cands[0]`) and the score
after it (`userScore`), all from the user's side. Rules would be judged there, beside the
`diagnose` call (line 341), and a fired rule turned into a lesson pushed onto `s.lessons`.

- **The core can't import the evaluator.** `packages/pack` brings CEL, YAML and Zod, and its
  tests depend on the core. The core would define an interface, like `Engines`, that the host
  passes to `userMove`: given the game and the verdict, return the rules that fired (id,
  squares, facts). The web app loads the packs and implements it with `packages/pack`.
- **A third lesson source.** `Lesson` is `FeatureLesson | DiagnosedLesson` (`lessons.ts`). A
  `RuleLesson` would hold the rule's full id and the pack's version, its squares and facts,
  and await the reply (`{ kind: "reply" }`), which `checkConsequences` already reveals.
- **Everything that switches on `lesson.source`** needs the new case: `session.ts`
  (`hasLanded`, `chanceStillOpen`), `opponent.ts` (what the teaching opponent steers to),
  `lesson-text` (rendering the pack's text), `apps/web` (`Reveal.tsx`, `Explanation.tsx`,
  `lib/principles.ts`, `lib/router.ts`) and `apps/api` (`progress.ts`, `app.ts`). The coach's
  explanation (`explain.ts`, `diagnosisFacts`) is built from diagnosis's claims, which a rule
  lesson doesn't have: it needs its own facts, or no coach explanation.
- **Saved games.** The session state's version goes to 8 with an upgrade in `saved.ts`; the
  contract's `PrincipleSource` gains `rule`, with a rule's full id as the principle id. A
  saved game names a rule the server may not have loaded, so the server stores and shows it
  without re-evaluating, and the progress pages show it by id with the pack's text.
- **One lesson per move.** `userMove` makes at most one lesson per move today, with credit
  assignment between lessons waiting for the same event. A rule and a diagnosis firing on the
  same move need a policy.

## Errors

As for packs (`packs.md`), plus:

| Code            | When                                                                                 |
| :-------------- | :----------------------------------------------------------------------------------- |
| `invalid_input` | The game handed to a rule isn't one: no move, an illegal move, a bad engine verdict. |
