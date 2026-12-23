# Rules: packs that judge a move

A **rule** is the part of a principle pack that runs while a game is played. For each move,
it looks at the position before the move, the position after it, the move itself and the
moves before it (and the engine's verdict, if it asks for one), and says whether the move
broke the principle. If it did, a lesson is created and goes through the normal reveal flow.

A pack's **features** (`packs.md`) are what rules are made from: a def a feature uses, such
as `has_bishop_pair` or `undeveloped`, can be called by a rule on `before` and on `after`.
A feature on its own triggers nothing.

Status: the format, the evaluator (`packages/pack`) and seven rules (`packs/`) exist and are
tested, and the app judges every move the player makes with the built-in packs' rules
(How the app runs rules, below).

## The runtime flow

On every move the player makes (`userMove` in `packages/core/src/session.ts`):

1. The host builds the move's **facts** once: `before`, `after`, `move`, `history`, `me`,
   `opp`, `legal_move_count`, and `eval` if it has an engine (Inputs, below).
2. It evaluates every **active rule** on those facts. A rule needing an engine is skipped
   where there is none.
3. A rule that **fires** gives the squares to point at and its named facts. The host turns it
   into a lesson, which waits for the opponent's reply and is then revealed with the rule's
   text, as a diagnosed lesson is.

**One lesson a move.** A move that ends the game isn't judged: there is no reply to wait
for. Otherwise, when `diagnose` finds a lesson on the same move, diagnosis's is taught.
Among several rules, the first in the order of the packs, and of the rules in each, is
taught. That order is deliberate, for now (R17): every rule on one move sees the same engine
drop, so the drop can't choose between them, and no rule carries a priority yet. The others
are lessons too, but go to the end-of-game review, as lessons revealed at the same moment do
(`deferred`). So do they all when the teaching opponent is still pursuing a lesson from an
earlier move at least as big (concept §4): a rule's lesson is shown on the very next reply,
and would cut that one short.

**No host cutoff for decided positions.** Diagnosis doesn't teach in positions already won or
lost; the host applies no such rule to rules, which may fire in a won position. A rule scopes
itself by the game's phase (`phase`, below) or, with `requires: [engine_eval]`, by `eval`.

## Format

A pack may have `features`, `rules` or both (at least one). The schema is
`pack.schema.json`, generated from `packages/pack/src/schema.ts`.

```yaml
pack: chess-teacher/opening
version: 1
primitives: chess-teacher/primitives@8 # version 4 is the first with rules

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
    # advice: castle          # optional, only with engine: required (Advice, below)
    # requires: [engine_eval] # optional; needed to read `eval`
    # max_per_game: 1         # optional; lessons a game, if not the host's number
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

| Variable           | Type         | What it is                                                                                                 |
| :----------------- | :----------- | :--------------------------------------------------------------------------------------------------------- |
| `before`           | `Position`   | The position the move was played in.                                                                       |
| `after`            | `Position`   | The position after it.                                                                                     |
| `move`             | `Move`       | The move (fields below).                                                                                   |
| `history`          | `list<Move>` | The game's moves before it, oldest first, both sides. Empty for the game's first move.                     |
| `me`               | `side`       | The side that moved: the side to move in `before`.                                                         |
| `opp`              | `side`       | The other side.                                                                                            |
| `legal_move_count` | `int`        | Version 6. How many legal moves `me` had in `before`, the move played among them.                          |
| `eval`             | `Eval`       | The engine's verdict. Bound only in a rule with `requires: [engine_eval]`; such a rule runs only with one. |

`before` and `after` have a **phase** (`phase(pos)`, version 5 of the primitives), read from
the pieces alone, as Lichess divides a game: `'endgame'` once at most 6 knights, bishops,
rooks and queens are left, both sides together; otherwise `'middlegame'` once at most 10 are
left or either side has fewer than 4 pieces on its back rank, and `'opening'` before that. It is how
a rule says where it applies: `same_piece_twice` and `castling_delayed` say
`phase(before) != 'endgame'`.

`before` and `after` are read with the primitives (`primitives.md`), exactly as `pos` is in a
measure: `count(before, me, 'b')`, `settled_balance(after, me)`.

**`legal_move_count`** says whether the move was the player's choice. The primitives know no
legal moves (their one search needs captures only), but the evaluator does, to refuse an
illegal move, so it is an input rather than a primitive. With it and the attack model a rule
can tell a forced move: in check (`attackers` on `me`'s king) or with at most two moves. The
opening rules share that test as the `forced` def (R20), since a forced move spends no tempo
the player could have spent otherwise.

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

| Field         | Type               | Meaning                                                                                                                                     |
| :------------ | :----------------- | :------------------------------------------------------------------------------------------------------------------------------------------ |
| `before`      | `int`              | The score of the engine's best move in `before`.                                                                                            |
| `after`       | `int`              | The score after the move played.                                                                                                            |
| `drop`        | `int`              | `before - after`: what the move cost against the best one. Negative if it scored better.                                                    |
| `best`        | `Move`             | The engine's best move in `before`.                                                                                                         |
| `reply`       | `Move \| null`     | Version 5. The engine's expected reply to the move: the first move of its line in `after`. Null when it has none (the move ended the game). |
| `after_reply` | `Position \| null` | Version 5. The position after `reply`; null with no reply.                                                                                  |

A forced mate is ±(10000 − plies to mate), as the session records scores, so a drop
involving a mate is large. The search depth is the host's; the spec doesn't fix it.

**`reply` is a prediction.** It is one line of the host's search, at the host's depth, from
the same analysis that gives `after`: not what the opponent will play, and another search can
expect another reply. A rule that reads it says what the engine expects ("you give up the
bishop pair, which the engine expects to be taken back"), and should test what it relies on
(`eval.reply.to == move.to`). It costs the host nothing: the session already has that line.
An example gives it as `reply` in its `eval`; left out, it is null. The teaching opponent
plays it when it can (How the app runs rules).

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
| `quiet`   | `when` is false, or the rule advises a move (`advice`) and none is legal in `before`.   |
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

**A heuristic needs the engine.** A rule that stands in for something only the engine can
measure ("this wastes time", "the king is unsafe in the centre") is wrong whenever the move
was the best or near it, and must be `engine: required`. A rule that is true whatever the
score says may ignore the engine. All three opening rules are heuristics and need a 30 cp drop
(R20); a drop below 30 cp is the best move or near it. The threshold is each rule's
`min_drop`: raise it to teach less often, lower it to teach more, and pin the new boundary with
a `fires` and a `vetoed` example.

**Without an engine verdict, such a rule is never taught.** In the app that is a move whose
analysis gave no line before it (`userMove` passes `eval: null` when the analyst returned no
candidate move); the app has no setting that turns the engine off. Such a move then gets no
opening lesson at all. A host with no engine would teach only the rules that ignore it.

**There is no default, on purpose.** Which one most rules want isn't known yet, and the field
is what a rule's false-positive behaviour hangs on. Making every pack, an LLM's included,
state it means a default can be chosen later without changing what any existing rule means.
Had it defaulted, every pack written in the meantime would silently change meaning with it.

`engine: required` does not bind `eval`: the gate is the host's, outside the expression. A
rule that reads `eval` (its best move, its scores) declares `requires: [engine_eval]`, and the
loader refuses one that reads `eval` without it. `missed_free_piece` and `same_piece_twice` do both.

## `advice`: a rule that says what to play instead

A rule may advise a move of its own: `castle early` tells the player to castle, not just that
their move was wrong. It says so with **`advice`** (version 7), whose only value so far is
**`castle`**: any castling move legal for `me` in `before`. Only a rule with `engine: required`
may give it, because the advice is checked by the engine, within the rule's `min_drop`:

- **No legal advised move, no lesson.** With the king's way blocked or through check, the rule
  is `quiet` (an example of `castling_delayed` pins that): there is nothing to advise yet.
- **The engine must rate the advice.** When the rule fires, the host gives the advised moves
  and the margin (`min_drop`) beside it. The host teaches the rule only if the best of the
  advised moves is rated **at most `min_drop` below the engine's best move**, and the move played
  **at least `min_drop` below that advised move**. Otherwise it isn't taught, as if vetoed, and
  doesn't count towards the rule's lessons a game; diagnosis and the other rules go on as usual.
- **The better move is the advice.** A taught lesson's better move, line and score are the
  advised move's, so the reveal never sets another move beside advice to castle (R20).

Checking the advice is the host's, not the pack's: a pack's examples give the engine's verdict
on the move played, not on another, so the pack can only say which moves it advises. Our host
asks the engine once more, among the advised moves only (`searchmoves`), when the rule is about
to be taught and the move's analysis didn't already score one of them; never otherwise.

**Why the rule's `min_drop`.** By the rule's own measure, a move less than `min_drop` below the
best is the best move or near it (above): the same line that says the move played was a
mistake says whether the advice was a good move. The boundary goes to the advice (R20):
exactly `min_drop` below the best still stands. One number, tuned rule by rule.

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
the loader refuses a placeholder that is neither, a fact named `move`, and a placeholder
naming a `bool` fact ("true" is no word in any locale). The loader also refuses an em dash or an
emoji, which the app's copy rules forbid (`docs/design/ux-principles.md`, Copy).

**Not in the Paraglide catalogue.** The catalogue (`apps/web/messages/`) is compiled into the
app: each message is a function generated at build time, so a pack loaded at run time, or
written by a coach or an LLM, can't add to it. Pack text is data, rendered by the host with
plain placeholder substitution, and **only ever as plain text**: never as markup, and never
through a message of the catalogue's that could carry its own. The built-in rules' text is in
their packs too, not the catalogue (ADR 0002). A fact is worded by its type: a `piece_type` by
the piece's name in the player's locale ("knight"), a `side` by its colour, a number as the
locale writes it. Plurals are open: a number in plain substitution gives "1 points", so
`lost_in_exchanges` keeps its `lost` fact out of its text. `hanging_piece` names the piece at
stake instead, by its `piece` and `square` facts ("your pawn on b2").

**Limits.** A title has at most 80 characters and a text 600 (Limits, below). A title names
the principle on the progress pages, across lessons, so the loader refuses a placeholder in it.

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

An example for a rule that needs the engine and gives no `eval` must expect `skipped`. An
example's `eval` may give `reply`, the engine's expected reply (version 5), which must be
legal after the move.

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
Version 5 adds `phase`, the engine's expected reply (`eval.reply`, `eval.after_reply`) and a
rule's `max_per_game`; a version 4 pack sees none of the first two, and may name a def
`phase`. Version 6 adds the input `legal_move_count`, which a version 5 pack doesn't see.
Version 7 adds a rule's `advice`, which a version 6 pack may not give. Version 8 adds
`settled_losses` and `capturable`, which a version 7 pack doesn't see, and may name its own defs
after. Each new version keeps loading the ones before it the same way.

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

- **See what the opponent plays.** A rule sees the move, the position it leaves, and with an
  engine the reply the engine expects (`eval.reply`, R1), not what the opponent does next.
- **Remember.** A rule keeps nothing between moves, so "still hasn't castled" is true on
  every move until castling. The host counts for it (How often a rule fires, below):
  `castling_delayed` fires from move 10 on, once a game (R6).
- **Search.** Like a feature, a rule can only use the spec's one search, in `settled_balance` and
  `settled_losses`.
  A threat search, a deeper capture search or "is this a fork" can't be written in a pack;
  each would be a spec function. An engine-backed host can stand in via `eval`.
- **Know when a game is decided.** Diagnosis doesn't teach in positions already won or lost;
  a rule fires there too, and the host doesn't stop it (R7). A rule scopes itself, by
  `phase` or by `eval.before`.

## The rules in our packs

| Rule                   | Pack          | Engine           | Tier                                                                  |
| :--------------------- | :------------ | :--------------- | :-------------------------------------------------------------------- |
| `early_queen`          | opening.yaml  | required, 30 cp  | Composable (`undeveloped`, `fullmove`); `forced` (version 6).         |
| `same_piece_twice`     | opening.yaml  | required, 30 cp  | `history` (an input), `forced` (6); reads `eval.best` (R21).          |
| `castling_delayed`     | opening.yaml  | required, 30 cp  | `castling` (4), `phase` (5), `forced` (6), `advice` (7). Once a game. |
| `bishop_pair_given_up` | pieces.yaml   | required, 30 cp  | Host capability: `eval.reply` and `eval.after_reply` (version 5).     |
| `hanging_piece`        | material.yaml | required, 100 cp | `settled_losses` (version 8), named and pointed at; engine gate.      |
| `lost_in_exchanges`    | material.yaml | required, 100 cp | `settled_balance`, no `settled_losses`; points at `capturable` (8).   |
| `missed_free_piece`    | material.yaml | required, 100 cp | Host capability: reads `eval.best` (`requires: [engine_eval]`).       |

**How the two loss rules divide.** Both ask whether the settled balance after the move is below the
balance on the board before it, and exactly one of them holds when it is. `hanging_piece` has the
losses a single capture brings (`settled_losses` isn't empty), so there is a piece to name and "can
be won" is true of it; `lost_in_exchanges` has the rest, where every first capture that loses
material can be taken back, and the count of attackers and defenders decides, or a defender that
guards two pieces. It points at what the opponent can legally capture (`capturable`).
A pinned defender is `hanging_piece`'s, though the count looks even. The `hanging` def isn't used for either: it reads pseudo-attacks, so
it called a queen attacked by a pinned pawn hanging. `missed_free_piece` still uses it.

Each `doc` says exactly what the rule means and what it leaves out. None of the opening rules
judges a forced move (`forced`: in check, or at most two legal moves), and each needs the
engine to agree (R20). `hanging` is the core's
`hanging` (`features.ts`) written from the primitives, and agrees with it on all 9,356
swept position-sides (`packages/pack/test/rules.test.ts`).

## How often a rule fires

A rule keeps nothing between moves, so the host counts: **each rule gives at most two lessons
a game** (the host's setting, `TeachingConfig.lessonsPerRule`), or the number the rule gives
itself in `max_per_game` (a whole number from 1). Every lesson a rule made counts, those sent
to the review included, but not one whose move was taken back or rewound before it counted.
The count is the game's, saved with it; a pack stays stateless.

```yaml
- id: castling_delayed
  max_per_game: 1 # "still hasn't castled", said once a game
```

## Limits

A pack can come from an author we don't trust, and its rules run on every move, so what a
pack may cost is bounded before any game sees it (`packages/pack/src/limits.ts`).

**Size: a pack over a limit is refused** (`invalid_pack`) when it loads: 64 KB of source;
120 characters a pack's id and 64 a def's, feature's or rule's; 64
defs, 32 features, 32 rules; 1,000 characters an expression; 8 facts and 16 locales a rule;
80 characters a title and 600 a text; 32 examples a feature or rule, 64 moves an example. CEL
itself refuses, when it parses, an expression of more than 400 nodes or 32 levels deep, or a
list literal of more than 64 elements.

**Cost: a rule that could cost too much is skipped.** When a pack loads, the evaluator works
out from each expression's syntax tree the most it can cost on one move: a comprehension
(`map`, `filter`, `all`, `exists`, `exists_one`) costs its list's longest possible length
times its body, a def call what the def's body can cost with the arguments it is given
(estimated again at each call, so a def that doubles its argument costs more at each level), `settled_balance` a fixed amount for
its search, `settled_losses` 16 times that. It searches after each capture that wins a piece, not
once a piece, so that is an estimate, not a bound. Lists are bounded: a literal by its length, a list from the board by 64, `history`
(and a def's list parameter) by 1,200, the longest game the server stores; a map by its
entries; a string by its length, and joining two costs both. `matches` is refused: a regular
expression can take exponential time on a short string, which no estimate bounds. A rule estimated
above 500,000 units (about one simple step each; 30 to 130 ns a unit on a desktop) is skipped:
the rest of its pack loads, and the loader names the rule and its estimate, which the app
logs. Our costliest rule, `hanging_piece`, is about 133,000: it calls `settled_losses`
in its `when`, its squares and both facts. The estimate is an upper bound on
everything but a primitive's own work, for which it takes a typical figure. It is
worked out before anything runs, as CEL's own implementations offer: our CEL library can't
meter work while it runs. Three comprehensions over 64 numbers nested in each other are
skipped; two are not.

The limits are the host's, not the format's: a pack within the spec can be over one host's
cost limit. That is why an expensive rule is skipped rather than its pack refused. An error
while a rule runs on a move (`eval_error`) leaves that rule out of that move, reported by the
host; it never stops the game. The server never runs rules (D4).

## How the app runs rules

- **The core asks; the app evaluates.** The core defines `RuleJudge` (`packages/core/src/
rules.ts`), passed with the engines (`Engines.rules`); the web app implements it with
  `packages/pack`'s `RuleBook`, so the core carries no CEL, YAML or Zod. `userMove` asks it
  beside `diagnose`, with the analysis the move has had already: the best move and its score
  before the move, the score after it and the engine's line after it, whose first move is
  `eval.reply`. No extra engine call, but for a rule with `advice` about to be taught: one
  search among its advised moves, unless that analysis scored one already (Advice, above).
  `RuleBook` replays the game as it goes, so judging a move
  late in a game costs one move's replay, not the game's. A move into the opening book is
  never judged, by rules or `diagnose` (architecture §5.1): a rule such as `early_queen` is
  only asked about the moves that leave the book, and those after them.
- **Built-in packs only.** The app loads `material`, `pieces` and `opening` when the engines
  start, in that order, which is the order their rules win in (material first, the most
  concrete lesson). Their examples are not run in the app: the pack tests run every one in CI,
  and they are most of what loading costs. A pack from anywhere else would be loaded with them.
- **A player can turn a lesson off.** The Lessons settings (`/settings/lessons`) list every
  lesson the app teaches (`LESSON_IDS` in `packages/contract`): each rule of the built-in packs
  (`LESSON_RULES`) and each concept diagnosis names (`LESSON_CONCEPTS`, core's `CONCEPT_IDS`), by
  the title its lessons have, under a heading for its kind (`apps/web/src/lib/lesson-list.ts`;
  a concept and a rule of the same title share a switch). The ones a signed-in player turns off
  are kept on their account (`/me/settings`, a rule by its full id, a concept by its own) and
  copied into each game they start (`TeachingConfig.disabledLessons`, session state version 16),
  so changing them leaves a game in progress as it began; a save of the game keeps the lessons
  it began with, whatever it sends. Version 15 turned off rules alone (`disabledRules`, renamed;
  the account's column likewise, migration 0025); versions 13 and 14 turned off whole packs
  (`disabledPacks`): such a game, and a player's setting from then (migration 0024), has every
  rule those packs had turned off (`RULES_BY_PACK_V14`). An import is analysed with the lessons
  turned off when it runs, and keeps them. A lesson the app no longer has is left out. Every
  pack is still loaded and judged: `userMove` drops a rule the game has off before it becomes a
  lesson. A concept the game has off is dropped from those the claims support
  (`chooseConcepts`), so the next one teaches the move; when every one is off, diagnosis makes no
  lesson, and a rule's lesson on the move is shown on its own. Practice leaves out the lessons
  turned off now (a diagnosed lesson by its own concept), and grades a lesson it does show
  against its rule, whatever its game had off. Signed out, every lesson is on.
- **A rule's lesson** (`RuleLesson`, session state version 8) holds the rule's full id, its
  pack's version, its squares and facts, and the pack's text by locale, so it reads as it was
  taught whether or not the app still has the pack. It waits for the opponent's reply; the
  teaching opponent plays the reply the engine expected (the one `eval.reply` gave), with no
  new analysis, and doesn't warn that it has spotted something. It is revealed with that
  reply as what happened, and explained with the move (naming a better move only when the
  move cost at least the app's threshold for a mistake, 70 cp) and the rule's title and text,
  rendered as plain text with `{move}` and the facts filled in (a `piece_type` by its
  localised name). The reveal opens with the rule's title, not with the reply: for a habit
  like `castling_delayed` the reply shows nothing in particular. A better line is set beside
  what happened only for a rule with `engine: required`, and it is always one the rule stands
  behind (`showsBetterLine`): for a rule with `advice`, the advised move's line, so
  `castling_delayed` shows castling, never Nd5 beside advice to castle (R20); for a rule that
  advises no move, the engine's best, offered as a better move, not as the rule's advice. A
  rule that ignores the engine shows none: no line of the engine's stands behind its advice.
  The lead sentence still names the better move when the move cost at least 70 cp against it,
  as above. It has no coach's explanation.
- **A rule is its own principle** (ADR 0002): the progress pages count it under its full id,
  titled from its pack.

The squares a rule gives are kept but not marked on the board, by decision (ARCH-031). Not
done: nothing lets a player or a coach load a pack of their own.

## Errors

As for packs (`packs.md`), plus:

| Code            | When                                                                                 |
| :-------------- | :----------------------------------------------------------------------------------- |
| `invalid_input` | The game handed to a rule isn't one: no move, an illegal move, a bad engine verdict. |
