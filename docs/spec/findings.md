# Findings: packs against the core

What writing `primitives.md` and the packs turned up. A **finding** (F) is a case where
the pack evaluator and the core give different answers; while open, each is pinned in
`packages/pack/test/packs.ts` (`KNOWN_FINDINGS`) so the suite stays green and a change on
either side shows up. A **decision** (S) is a case where both agree, but writing the exact
semantics exposed a choice the core makes without saying so. An **R** is what writing the
rule format (`rules.md`) found about the contract between a move and a rule: an ambiguity in
what a rule is given, and how the spec settled it, or a limit of what rules can say.

F1 and F2 were resolved by moving the core onto `packages/board`, the one implementation of
`primitives.md`, and F3 by fixing the pack. F4 (two kings in the settled balance) is open, on
illegal input only.

Writing the core's harder features as packs (`own_pawns` with its backward pawns,
`their_pawns`, `passed_pawns`, `outposts`, `mobility`, `centre`, `king_safety`,
`king_activity`, `development`) found one disagreement, a bug in a pack (F3, fixed). Each pack
now gives the core's value on every hand-worked example and on every swept position. The rest
is below: choices the exact definitions exposed (S6 to S9), and the one feature packs couldn't
express (C1), which is now a pack over a search the spec defines (`settled_balance`), with
what defining it found (F4, S10, S11).

## Coverage

- 114 hand-worked examples in `packs/*.yaml`; 103 of them are also checked against the core.
  `bishop_pair` has no core equivalent.
- All eleven of the core's features and `isolated_pawns`, both sides,
  on the 268 positions recorded from the Python prototype and on 4,410 positions from 40
  seeded random games that prefer captures and always promote (to a random piece) when they
  can. Of those 9,356 position-sides, 318 have a backward pawn, 1,213 doubled pawns, 86 a
  knight on an outpost, 1,351 an attack on the king's zone and 3,128 a non-zero
  `king_activity`, and 2,544 a settled balance different from the material on the board, so
  the hard branches are exercised, not just the zeros.
- Every primitive (`piece_at` and `attacks` on all 64 squares, `attackers` for both sides,
  `pieces` for all 12 piece kinds, `king`, `fullmove`) on the same 4,678 positions.
- The version 2 functions (`square`, `rel_rank`, `opponent`, `turn`, `value`, `sum`,
  `distinct`, `range`, `max`, `min`): 30 vectors in `primitives.vectors.yaml`, edge cases
  included (off the board, empty lists, a range too long).
- `settled_balance` (version 3): 16 vectors, 13 worked by hand (an equal trade, a hanging piece
  with either side to move, a defended pawn, a capture-promotion, en passant with and without
  the square, a pin, no king, a king in check, two kings) and 3 recorded from the core.

**On valid FENs the pack and the core agreed everywhere.** Every disagreement was on input
the core never produces itself. Since the core and the pack share one board, the primitive
sweep is a regression test instead: `packages/pack/test/regression.test.ts` checks every
primitive and every feature output on the same positions against digests recorded from the
core before the switch (`golden.json`). Those digests include `settledBalance`, both sides,
so they already pinned it when the search moved from the core into the board;
`settled.test.ts` checks it again on purpose, against the values themselves
(`settled.json`, recorded before the move), so that a change names the balance that moved
rather than a digest of every feature. `material` is the same code on both sides, so its sweep tests
the evaluator's wiring (the side, the sign, the int), not a second implementation.

## F1. The core measured invalid FENs instead of rejecting them (resolved)

| Feature          | Side | FEN                                                         | Pack          | Core |
| :--------------- | :--- | :---------------------------------------------------------- | :------------ | :--- |
| `open_files`     | w    | `4k3/8/8/8/8/8/8/R3K2RR w - - 0 1` (nine squares on rank 1) | `invalid_fen` | 3    |
| `open_files`     | w    | `4k3/8/8/8/8/8/8/R3K3 w` (two fields)                       | `invalid_fen` | 1    |
| `isolated_pawns` | w    | `rnbqkbnr/pppppppp/9/8/…` (a `9`)                           | `invalid_fen` | 0    |
| `isolated_pawns` | w    | `rnbqkbnr/…/RNBQKBNR x KQkq - 0 1` (side to move `x`)       | `invalid_fen` | 0    |

The first row is the telling one: the ninth square of rank 1 is written to `square(8, 0)`,
which is a2, so the core sees a phantom rook on a2 and counts three rooks on open files
where the FEN has two. The rest are milder: the `9` makes an empty rank, the two-field FEN is
read with defaults, the `x` is read as white. Other cases in `primitives.md` (§ Where the
core's board was accidental or questionable): an unknown piece letter became a piece worth
`undefined`, a non-numeric fullmove number made `development` measure the "opening" forever,
and the empty string was an empty board, which `claims.ts:303` relied on (`fens[i] ?? ""`).

**Right: the pack.** A FEN that isn't one should be an error, not a different position.

**Resolved.** The core's `Position` is `packages/board`'s, which refuses an invalid FEN with
a `BoardError` (`invalid_fen`); the four vectors above are now ordinary examples on which
the core agrees. `claims.ts` no longer passes `""`: it reads the FENs `walk` gives, which
are always there. In play nothing changes, since the core only sees FENs from chess.js.

Not done: `turnOf`, `fullmoveOf` and `plyOf` (`game.ts`) still read those FEN fields by
splitting the string, with the old leniency (a side to move other than `b` is white). They
are the light readers ARCH-007 gathered the app's hand-parsing into, used on every move and
in the web app; building them on the strict board would make them throw on paths that read
stored FENs, so it is a change of its own. Today every FEN they see comes from chess.js or
passed the server's check.

Saved games are where an invalid FEN could come from, so:

- **On save**, the server refuses a game whose lessons' `fenBefore` or whose `analysis.fen`
  isn't a position a game can be in (`isGameFen`: the board reads it and chess.js accepts
  it, so one king a side), with `invalid_request`. The start position and every move were
  already checked by replaying them with chess.js.
- **On read**, a game stored before that check is read softly. Bringing a version 1 lesson
  up to date gives a lesson whose position can't be read no details (`{ kind: "none" }`)
  instead of failing the game, so the game, its review, the progress pages and the
  explanation's status still load. Asking for a new explanation of that lesson is refused
  with `malformed_lesson` (400), as for any lesson whose facts can't be rebuilt.
- Such a game can be looked at but not played on: every save is checked whole, so the next
  save of it is refused with `invalid_request` too.
- The browser does nothing extra: its games come from the server, which now checks them. A
  game stored with a bad lesson position before the check could still fail where the app
  draws that lesson. None is known to exist: our client only ever saved FENs from chess.js.

## F2. Two kings (resolved)

`king(pos, side)` is an evaluation error in the spec when a side has two kings; the core's
`Position.king` returned the one nearest a1. Only illegal positions have two kings; **right:
the pack**.

**Resolved.** `Position.king` throws a `BoardError` (`several_kings`), which a pack sees as
`eval_error` (`load.test.ts`, `packages/board/test/board.test.ts`). No real path reaches it:
in play every position comes from chess.js, which refuses a FEN with two kings of a side,
and the server refuses a saved lesson position with two.

## F3. Two kings in `king_activity` (resolved: the pack was wrong)

Found in review. The pack first wrote its measure as
`is_endgame() && king(pos, me) != null && king(pos, opp) != null ? … : 0` (the def is now
`king_can_activate`, R19). In an endgame where one side has two kings and the other none,
`king` raises an error for the first, but CEL's `&&` is false as soon as any operand is
false, so the error was absorbed and the pack gave 0:

| Feature         | Side | FEN                           | Pack (first) | Core            |
| :-------------- | :--- | :---------------------------- | :----------- | :-------------- |
| `king_activity` | w    | `8/8/8/8/8/8/8/K6K w - - 0 1` | 0            | `several_kings` |
| `king_activity` | w    | `8/8/8/8/8/8/8/k6k w - - 0 1` | 0            | `several_kings` |

**Right: the core.** `primitives.md` makes `king` an evaluation error for two kings (F2). The
pack now reads both kings in a list literal, which keeps the error, and both rows are examples
(`eval_error`, which is the board's `several_kings` as a pack sees it). The sweep couldn't have
caught it: it only holds legal positions. The lesson is about CEL, not chess: `&&` and `||` can
hide an error a pack author meant to surface (`packs.md`, Where CEL is awkward).

## F4. Two kings in the settled balance (open)

| Feature    | Side | FEN                              | Pack         | Core |
| :--------- | :--- | :------------------------------- | :----------- | :--- |
| `material` | w    | `8/8/4k3/8/8/8/8/K3K3 w - - 0 1` | `eval_error` | 0    |

`settled_balance` makes two kings an error, like `king` (F2). The core's `settledBalance`
never asks for a king through `Position.king`: its legality test takes the first king of the
side to move in board order and ignores the other. The pack evaluator reads both kings first
and raises the error; the core gives a number. **Right: the pack**, on the same reasoning as
F2. Not fixed here, because this change was to move the search without changing the core's
output; making `settledBalance` read the kings first is a one-line follow-up. No real path
reaches it (F2 says why). Pinned in `KNOWN_FINDINGS`.

## S1. `open_files` counts files without your own pawns, not open files

Both agree a rook counts when no pawn **of its own side** is on its file: an enemy pawn on the
file doesn't matter, and an own pawn anywhere on it does, even behind the rook (a rook on a7
with a pawn on a2 is not "on an open file"). Doubled rooks count twice; promoted rooks count.

This is what `docs/concept.md` ("open / half-open files") and the principle text ("files
without your own pawns") say, but the detail and trigger copy say "rooks on open files",
which a player will read as "no pawns at all". The pack names the def
`rooks_on_open_files` with a doc comment saying what it means; the open question is whether
the copy should say "open or half-open".

## S2. Isolated pawns are counted per pawn, and can also be passed

Both agree on the rule: a pawn is isolated when no pawn of its own side stands on an adjacent
file, at any rank. Enemy pawns on the adjacent file don't connect it, and a neighbour five
ranks away does. Two consequences the code doesn't state:

- A doubled isolated pawn counts twice as isolated and once more as doubled: white pawns on
  a2 and a3 alone give `own_pawns` = −3 for two pawns.
- The same pawns are passed if nothing stops them: that position also gives `passed_pawns` =
  +2. A lesson can be filed both as "you created pawn weaknesses" and "you have passed pawns"
  for the same two pawns.

Neither is wrong; both are teaching choices worth making on purpose.

## S3. The bishop pair means one bishop on each colour

The draft defined it as `count(pos, me, 'b') >= 2`. Writing examples forced the question of
two same-coloured bishops after an underpromotion (`4k3/8/8/8/8/4B3/8/2B1K3 w - - 0 1`): the
draft counts a pair, the pack does not, because the bishop pair's strength is covering both
colours. Three bishops covering both colours are a pair. There is no core implementation to
disagree with; the example pins the choice.

## S4. The attack model is pinned, not chosen

`attacks`/`attackers` follow the prototype: pinned pieces and the king attack, x-rays and
batteries are invisible, en passant isn't an attack, defended squares count as attacked by
their defenders. The board follows the spec on every row (`packages/board/test/board.test.ts`). These
choices shape `centre`, `hanging`, `king_safety` and `outposts`, so any change belongs in a
new primitive (for example `attackers_xray`), not in these.

## S5. The claims name the first target in ray order

Found while sharing the board. The spec lists `attacks` in board order, and the core's old
board listed them by ray (rook directions, then bishop directions). Nothing in the features
depends on the order, but the diagnosis claims do: `targetsFrom` in `claims.ts` keeps the
order `attacks` gives, the `tempo` claim names the first target, and fork, double-attack and
discovered-attack squares are listed in that order. With a knight on d4 attacking a queen on
e6 and a rook on c6, the claim names the queen by ray and the rook by board order.

So `Position.attacks` keeps ray order and the pack evaluator sorts what it hands a pack.
Which target a claim should name (the most valuable, say) is a teaching choice to make on
purpose, not as a side effect of a list's order.

## S6. Backward pawns: what "could be defended" and "isolated" mean

The pack had to say exactly what the core's `pawnStructure` does. A pawn is backward when all
of these hold:

- it is **not passed** and **not isolated**. An isolated pawn whose stop square is attacked
  counts once, as isolated (`4k3/8/8/4p3/8/3P4/8/4K3 w - - 0 1`: `own_pawns` −1, not −2).
  "Not passed" changes nothing: a passed pawn's stop square can't be attacked by a pawn,
  since that pawn would be ahead of it on an adjacent file;
- **no pawn of its own on an adjacent file is level with it or behind it**, whether or not
  that pawn could ever advance (it may be blocked, or pinned);
- an **enemy pawn attacks its stop square**. A pawn on its last rank has none.

So "backward" is about pawn geometry only: a stop square covered by enemy pieces doesn't
count, and a pawn whose would-be defender is blocked is still not backward. Both are the
prototype's choices; the pack's `is_backward` doc says them.

## S7. Outposts ignore enemy pawns on the knight's own file, and only knights count

A knight is on an outpost on `side`'s fourth to sixth rank, defended by a pawn, with no enemy
pawn on an **adjacent** file further up the board. An enemy pawn on the knight's own file
can never attack it, so it is ignored (`4k3/3p4/8/3N4/4P3/8/8/4K3 w - - 0 1` is an outpost).
An enemy pawn that could attack it, but is blocked and never will, still spoils the outpost.
A bishop on the same square is not counted. Each is a reasonable choice; none was written
down before.

## S8. Without the enemy queen, king safety is 3, which is not the most it can be

`king_safety` is the pawn shield minus half the attacks on the king's zone, or 3 when the
enemy has no queen, "otherwise trading queens would look like a king-safety loss". The
shield counts up to six pawns (three files, two ranks), so a king with four shield pawns and
no attacks scores 4, and trading queens then **lowers** it to 3: the case the rule exists to
prevent. It happens on 6 of the 3,003 swept position-sides where the enemy has a queen, for
example white in `6k1/B5p1/p3p2p/3n4/1q6/1P3PP1/P4P1P/RQ4K1 b - - 0 25` (4). Pack and core
agree; whether "queen gone" should be the maximum (say `max(3, shield)`) is a teaching choice.

## S9. Mobility and centre inherit the attack model

Both count `attacks`/`attackers` (S4): a pinned piece's moves count, the king counts as a
centre attacker, a queen behind a rook adds nothing to the centre, and a square two pieces
reach counts twice in `mobility`. `mobility` excludes squares held by its own side but
counts squares the enemy's pawns cover. Writing them as packs only made this visible; any
change is a new primitive, not a reinterpretation.

## S10. What the settled balance leaves out

Writing `settled_balance` down (`primitives.md`) made these choices of the core's search
explicit. None is a bug for what `material` is used for, which is "who is ahead once the
exchange on the board is over"; each would matter to a pack that read it as more than that.

- **Standing pat in check.** The side to move may always stop capturing, even in check, and
  checkmate and stalemate don't exist: a mated side's material counts. In
  `4k3/8/8/8/8/4p3/3p4/4K3 w` white is in check, its only capture (Kxd2) is illegal, and the
  value is the -2 on the board.
- **Only the side to move captures first.** A piece hanging to the side not to move counts as
  safe: `4k3/8/8/3n4/8/8/8/3RK3` is +5 for white with white to move and +2 with black to move.
  Read on the position after a move, that is what "pending" should mean; read on any position,
  it hides a threat. The core's `hanging` covers threats separately.
- **Captures only.** A pawn about to promote by a push, a fork, a mate threat: none is seen.
- **Six plies.** On 16 of the 4,678 swept positions a ten-ply search gives another value.
- **The king is never captured.** Only a position with the side not to move in check offers
  it, and the king is worth 0, so it could only change the value through the captures after.
- **Every promotion is tried**, rook, bishop and knight as well as queen. It can't lower the
  value (the maximum includes the queen), and it costs search time on the rare positions with
  a capture-promotion.

## S11. En passant takes whichever pawn is behind the square

The core takes the pawn on the square behind the en passant square without checking its
colour, and counts it as the opponent's. Only a FEN whose en passant square doesn't fit the
position reaches this: in `4k3/8/8/3PP3/8/8/8/4K3 w - e6 0 1` white "captures" its own e5 pawn
and is +3 instead of +2. The spec says what the code does, flagged, rather than calling it
right. Two fixes are possible, both changing the core only on such FENs: check the pawn's
colour in `legalCaptures`, or have the FEN parser refuse an en passant square with no enemy
pawn in front of it (the spec's FEN rules check syntax, not chess, today). Not done here.

## C1. The settled material balance couldn't be a pack (resolved: a spec function)

**Resolved** in version 3 of the primitives. The search became a built-in spec function,
`settled_balance(pos, side)`, defined exactly in `primitives.md` with conformance vectors, and
implemented once in `packages/board` (`settledBalance`, moved there from the core with its
capture generator, unchanged). `material` is now a one-line pack:
`measure: settled_balance(pos, me)` (`packs/material.yaml`). Packs still can't search: the
function is the host's, like the board. `requires` was not needed, since the function needs
no engine and every evaluator can carry it: what it takes is capture generation, a "king
attacked" test (`attackers`) and a short recursion, about 120 lines in TypeScript, not legal
move generation. `requires` stays the way to declare what depends on the environment, such as
an engine evaluation.

What was written when this was open, and what changed: a pack couldn't express the search
(no primitive returns the position after a move, defs can't recurse, and the attack model has
no legality), so the plan was a host capability declared with `requires: [settled_material]`.
The objection to a plain function was that every evaluator, a coach's editor included, would
have to carry legal move generation. Reading the code showed it doesn't: the search needs only
captures, which come straight from the attack model, and the legality of a capture is one
`attackers` test on the king afterwards. The plain material count, with no search, is still a
one-line pack over `value` and `count` if a pack wants it; it differs from `material` exactly
when an exchange is pending.

## Rules: the move contract

Found writing `rules.md`, its input vectors (`rules.vectors.yaml`) and six rules from hand-worked
examples.

### R1. A rule sees the move, not the reply: "had it before, not after" is vacuous

The rule the plan named first was "gives up the bishop pair: `bishop_pair(before) -
bishop_pair(after)`". It can never fire: the mover's own move doesn't take the mover's bishop
off the board. Bxc6 leaves white's bishop on c6; the pair is gone only after ...dxc6, which is
the opponent's move. The same holds for every feature of the mover's that only the opponent
can take away (material, the pawn shield, the bishop pair). **Settled:** a rule about a
consequence predicts it from `after`: the bishop stands where it can be taken back, the
settled balance (the opponent to move) is lower. So feature differences are ingredients that
need care, not triggers: a feature that the move itself changes (development, the queen's
square, castling rights) can be compared before and after; one the reply changes can't.

**Resolved** (William, 2026-11-30): with an engine, a rule sees the reply the engine expects
(`eval.reply`) and the position after it (`eval.after_reply`), version 5. It costs the host
nothing: it is the first move of the line the session already has after the move.
`bishop_pair_given_up` now says it directly: had the pair before the move, and not after the
expected reply, which takes back on the bishop's square. Rewriting it found one clause
redundant (the moving piece is a bishop: losing the pair to a reply on the moved piece's
square means it was one), removed as R12 removed one. The reply is a prediction (R15).

### R2. Before, after, the move and the mover can't disagree

The plan listed the inputs separately: the positions before and after, the move, the mover.
Handed in separately they can contradict each other (an `after` that isn't `before` plus the
move, a mover who isn't the side to move). **Settled:** a rule is given the game (its start
and its moves) and everything is derived from it, so they can't. `me` is the side to move in
`before`; any side's move can be judged, and the session would judge only the player's.

### R3. History is the game's, from its start position

What "the moves before this one" means for a game set up from a position, and after a
take-back or a rewind, wasn't defined. **Settled:** the game's moves from its start, on the
line being played (`SessionState.moves`, which is what a take-back and a rewind leave). A
game set up from a position has no history on its first move; `same_piece_twice` has an
example pinning that. Castling is one move, the king's, so a rook that castled has no move
of its own and counts as not having moved. History was made an input rather than a
capability: every host judging a player's move has the game (it is the session's state,
D10), and a host that only has a position can pass it as the start.

### R4. Move numbers come from the FEN

`early_queen` and `castling_delayed` count moves with `fullmove(before)`, which is the FEN's
move number. A position set up with "1" in that field is in the opening, wherever its pieces
stand. The core makes the same choice (`development` is 0 after move 20, by `fullmove`).
**Settled:** the spec says so; a host setting up positions should give their real move number.

### R5. What the engine's numbers mean

The session has two scores per move: the best move's score in the position before (a search
of that position, depth 12) and the score after the move played (a separate search of the
position after, negated). They come from different searches, so their difference is noisy
and can be negative: the move may score better than the engine's own first choice.
**Settled:** `eval.before` and `eval.after` are those two scores, from the mover's side, in
centipawns; `eval.drop` is plain subtraction and may be negative; a mate is ±(10000 − plies),
as the session records it, so a drop involving a mate is in the thousands. The search depth
is the host's, so the same rule can be vetoed by one host's engine and not another's. An
example states its own `eval`, so what a rule means doesn't depend on any engine.

### R6. Rules keep no state, so a standing condition fires on every move

"You still haven't castled" is true on every move from move 10 until the king castles; as a
rule it would fire on every one. It was first written as a transition, true on one move
(`castling_delayed`: move 10 exactly), which missed a game that starts after move 10.

**Resolved** (William, 2026-11-30): the host counts. Each rule gives at most two lessons a
game (`TeachingConfig.lessonsPerRule`), or the number its own `max_per_game` says; the count
is the game's (session state version 8), and packs stay stateless. `castling_delayed` now
says what it means, from move 10 on, outside the endgame, once a game. The count is worked
out from the game's lessons, not kept beside them, so a take-back or a rewind can't leave it
wrong: a lesson whose move was taken back doesn't count.

### R7. Rules fire in positions already decided

On the eight recorded games (`tools/sim/src/rule-rates.ts`), `hanging_piece` (version 1 of
its pack) fired on 17 of 320 player moves; 12 of those were not taught by
`diagnose`, and all 12 were in positions already decided (the player 3 to 12 pawns up or down),
which `diagnose` skips on purpose
(`decidedBelow`, `decidedAbove`). They are real losses of material, not false alarms about the
board, but not lessons the app would give.

**Settled** (William, 2026-11-30): no host cutoff. Players sit above 90% winning chances after
trading two pieces, so a won/lost cutoff would silence nearly every rule. A rule scopes itself:
by the game's phase (`phase`, version 5; the opening rules say "not in the endgame") or by
`eval.before`. Rules may fire in won positions, and `hanging_piece` still does.

### R8. `engine` has no default, on purpose

Decided with William: every rule says `engine: required` (with `min_drop`) or `engine:
ignored`, and the schema has no default. How many rules want the engine's agreement isn't
known, and it decides a rule's false positives. On the recorded games the engine vetoed
`hanging_piece` (version 1 of its pack) 31 times out of the 48 its `when` held, and
`missed_free_piece` 20 out of 28: the gate does real work there, while the opening rules fired on book moves without it
(`early_queen` fired on the Scandinavian's 3...Qa5). R20 put them behind the gate. With the field
required, a default can be chosen later without changing what any pack means.

### R9. `[]` isn't a list of squares

CEL types the empty literal `list<T>`, so `squares: "[]"` fails the type check for
`list<string>`. **Settled:** `squares` is optional, and a rule that points at nothing leaves
it out. A conditional list types fine (`cond ? [move.to] : []`). Minor; written down because
an LLM author will try `[]`.

### R10. `engine: required` doesn't bind `eval`

Two different needs: the gate (`engine: required`) is applied by the host after `when`;
reading the verdict in an expression needs `requires: [engine_eval]`, which binds `eval`.
**Settled:** a rule reading `eval` without declaring it is refused at load ("Unknown
variable: eval"), so a host without an engine never runs an expression that needs one.

### R11. Packs can't share defs

`on_board` (material as it stands) is in both `material.yaml` and `pieces.yaml`, word for word,
because `bishop_pair_given_up` needs it and lives with `has_bishop_pair`. Rules make this
commoner: a rule wants defs from more than one pack. Imports between packs, or a shared
library pack, aren't specified.

### R12. Examples didn't pin every clause

A mutation check (drop one top-level `&&` clause of `when`, reload the pack, and see whether
an example fails) found six clauses across five rules that no example pinned. One was
redundant and was removed (a hanging square always holds a piece, so a best move landing
there is a capture); five got an example. One of those looked redundant too (a right to
castle means the king is home) until review found that chess.js keeps a right a set-up FEN
gives with the king elsewhere; an example now pins it. Every clause is pinned. Examples that pass don't prove a rule means what its `doc` says; a
loader for LLM-written rules could run this check and refuse a rule with an unpinned clause.
Not built: splitting CEL on `&&` needs its syntax tree to be exact.

### R13. En passant and promotion

En passant captures a pawn that isn't on `move.to`, so `piece_at(before, move.to)` is `null`
there; promotion changes the piece on `to`. **Settled:** `move.captured` says what was taken
(`p` for en passant), `move.piece` is the piece as it was before the move (`p` for a
promotion) and `move.promotion` what it became. Vectors pin both.

### R14. Rules need a move generator

The primitives need capture generation at most (C1). Rules need more: applying a move
(castling's rook, en passant, promotion, the new castling rights), refusing an illegal one
(an example from an LLM can be wrong), and SAN for the text. **Settled:** an evaluator of
version 4 needs a chess library that knows legal moves; ours uses chess.js, which the core
already uses. It is also most of a rule's cost (`benchmark.md`, Rules).

### R15. The expected reply is one line of one search

`eval.reply` is the first move of the engine's line after the move: the search that scored
the move, at the host's depth (12 in the app). Another search, or the same one deeper, can
expect another reply, and the opponent may play anything. **Settled:** the spec calls it a
prediction, a rule reading it tests what it relies on (`eval.reply.to == move.to`), and the
teaching opponent plays it after a rule's lesson, so the reveal shows the reply the rule
read. An example states its own `reply`, so what a rule means doesn't
depend on any engine.

### R16. CEL can't be metered while it runs

The plan was a per-rule cost limit checked as a rule runs. Our CEL library (`cel-js` 8) has
no cost tracking, and its comprehensions loop internally, so a rule can do any amount of work
without calling anything of ours that could count it: three `range(0, 64)` comprehensions
nested in each other are 262,144 steps with no primitive call. **Settled:** the cost is
estimated from the syntax tree when the pack loads, an upper bound as CEL's own implementations
offer, and a rule over the limit is skipped, not run (`rules.md`, Limits). The bound is loose
where lists are short in practice (`history` counts as 1,200 moves), so a rule iterating
`history` inside `history` is skipped even in a short game.

### R17. Rules on one move can't be ordered by the engine's drop

The plan was that among several rules firing on one move, the one with the largest engine drop
wins. Every rule on a move is judged against the same verdict, so they all see the same drop.
**Settled for now** (William, 2026-11-30, confirmed): the first in the order of the packs, and
of the rules in each, wins; the app orders its packs material, pieces, opening. The order is
deliberate, not an accident of loading. A rule-level priority (rules.md, `severity`) would be
the way to say more.

### R18. The opening ended at move 20

`phase` first took its opening from the `development` feature: the opening up to move 20, by
the FEN's move number, and the middlegame after. Move 20 is late (on the recorded games the
definition below ends the opening between moves 10 and 17), and a set-up position at move 1
read as the opening however bare the board.

**Resolved** (William, 2026-11-30): the opening is decided by material, as Lichess's
`Divider` (scalachess) does. It ends once at most 10 knights, bishops, rooks and queens are
left, both sides together, or either side has fewer than 4 of its own pieces on its back rank
(`primitives.md`, `phase`). No move numbers and no castling rights. The endgame then kept the
`king_activity` definition, which R19 undid. Two known differences from Lichess:

- **No "mixedness".** Lichess also ends the opening when the two sides' pieces have run into
  each other, scored region by region over 49 regions of the board with a lookup table. It
  isn't about material and would take a lot of spec for little gain, so it was left out. It
  can be added later, as a new version.
- **A position, not a game.** Lichess divides a game once; `phase` reads one position, so it
  can read `'opening'` again after `'middlegame'`.

On the eight recorded games the opening now ends between moves 10 and 17, not at 20: 99 of
the 320 positions the old definition called the opening are now the middlegame, and one game
goes back from the middlegame to the opening once. No rule's firing changes, as no rule tests
for `'opening'`: `same_piece_twice` and `castling_delayed` say `phase(before) != 'endgame'`,
and the endgame is unchanged. Of `castling_delayed`'s 71 firings there, 21 are now in the
opening and 50 in the middlegame (all 71 were in the opening or middlegame before too). The
`development` feature keeps its own move-20 limit, and its golden digests are unchanged.
`phase` is still version 5: the version was new in this change and unreleased, so its
meaning was changed rather than a version 6 added.

### R19. The endgame was `king_activity`'s, which asks another question

`phase` first took its endgame from the `king_activity` feature: no queens, and at most 26
points of pieces. That test was written for one question, "is it safe for the king to walk to
the centre?", to which a queen on the board says no. Reused as the game's endgame it called a
queen ending, or a queen-and-rook ending, a middlegame, and `castling_delayed` went on telling
a player in a queen ending to castle. Reusing it was a mistake: a test's name ("is the
endgame") was taken for its meaning.

**Resolved** (William, 2026-11-30): `phase`'s endgame is Lichess's, by material: at most 6
knights, bishops, rooks and queens, both sides together, queens included. It is tested before
the opening's and the middlegame's tests, so it wins over both (`primitives.md`, `phase`).
`king_activity` keeps its own test, unchanged and renamed for what it means:
`king_can_activate` in `packs/king.yaml`, `kingCanActivate` in `packages/board`. Its values,
and the golden digests, are unchanged; two examples pin where it and `phase` now differ (a
queen ending; 7 minor pieces). The core's detail for a zero `king_activity` keeps its stored
name, `not_endgame`, which is in saved lessons.

On the eight recorded games (320 positions before a player's move), 20 positions move from
the middlegame to the endgame, in three games, every one with a queen on the board and at
most 6 pieces; no position leaves the endgame, and the opening is unchanged:

| Phase      | Before | After |
| :--------- | -----: | ----: |
| Opening    |    109 |   109 |
| Middlegame |    175 |   155 |
| Endgame    |     36 |    56 |

`castling_delayed` fires 64 times instead of 71 (21 in the opening, 43 in the middlegame): the
7 it no longer fires are one game's moves 34 to 40, where White has a queen, two rooks and a
bishop against a knight, and its king is still on e1 with a right to castle. In that game the
rule first fires at move 10, and it teaches once a game, so its lesson comes long before.
`same_piece_twice` (5, all in the opening) and `early_queen` (2, which doesn't read `phase`)
are unchanged, as are the other rules. `phase` is still version 5, unreleased, so its meaning
was changed rather than a version 6 added.

### R20. The opening rules taught a forced move, and the best one

A player was told "Move each piece once in the opening" (`same_piece_twice`) for a knight that
went back to block a check: the move was forced, and the engine's best. The opening rules are
heuristics, proxies for "you are losing time" or "your king is unsafe", and with `engine:
ignored` nothing checked either.

**Resolved** (William, 2026-12-01), in two parts:

- **The engine must agree.** `early_queen`, `same_piece_twice` and `castling_delayed` are
  `engine: required` with `min_drop: 30`: a move within 30 cp of the best is near enough the
  best move, and is `vetoed`. 30 is strict on purpose, to start; it is each rule's own
  `min_drop`, so it can be tuned rule by rule. `hanging_piece`, `missed_free_piece` and
  `bishop_pair_given_up` already needed the engine and are unchanged.
- **A forced move isn't judged.** A move made in check, or with at most two legal moves, is
  `quiet` for all three, engine or not: `!forced(before, me, legal_move_count)`, a def in
  `opening.yaml`. Check was already expressible (`attackers` on the king); the number of legal
  moves wasn't, so version 6 adds the input `legal_move_count` (rules.md, Inputs). It is an
  input, not a primitive: the primitives know no legal moves, and the evaluator already does.

Which rules are heuristics, by whether they are true whatever the engine says:

| Rule                   | Heuristic? | Why                                                                                          |
| :--------------------- | :--------- | :------------------------------------------------------------------------------------------- |
| `early_queen`          | Yes        | A queen out early is a tempo risk, not a loss: book lines (3...Qa5) do it at no cost.        |
| `same_piece_twice`     | Yes        | A second move of a piece is lost time only when another move was better: the player's case.  |
| `castling_delayed`     | Yes        | A king in the centre is unsafe only when the centre can open; a closed centre keeps it safe. |
| `hanging_piece`        | No         | Already engine-gated (100 cp).                                                               |
| `missed_free_piece`    | No         | Already engine-gated (100 cp), and reads `eval.best`.                                        |
| `bishop_pair_given_up` | No         | Already engine-gated (30 cp).                                                                |

On the eight recorded games (`tools/sim/src/rule-rates.ts`, 320 player moves):

| Rule               | Fired before | Fires now | Vetoed | Quiet (forced) |
| :----------------- | -----------: | --------: | -----: | -------------: |
| `early_queen`      |            2 |         0 |      2 |              0 |
| `same_piece_twice` |            5 |         3 |      2 |              0 |
| `castling_delayed` |           64 |        35 |     26 |              3 |

These count the pack's firings, before the host's advice check: `rule-rates.ts` counts what
the rules say, not lessons. Since `advice: castle` (below), a firing of `castling_delayed` is
taught only if the engine rates castling near its best move, so its count overstates how
often it is taught.

What it costs:

- **Without an engine verdict the opening rules are skipped.** In the app that is a move whose
  analysis gave no line (`eval: null`); there is no engine-off setting. A host with no engine
  would teach no opening rule.
- **Every built-in rule now shows the engine's better line** in its reveal (rules.md, How the
  app runs rules), since that is shown for `engine: required`. For `same_piece_twice` and
  `early_queen` the better move is the point. For `castling_delayed` it could be a move that
  isn't castling, beside advice to castle, the case that rule was written to avoid: a player
  told to castle after 11...f5 was shown the engine's top move, not castling, which the
  engine hadn't rated better at all. **Resolved** (William, 2026-12-03): a rule that advises
  a move says so (`advice: castle`, version 7; rules.md, Advice). `castling_delayed` is then
  taught only when castling is legal, the engine rates it within the rule's `min_drop` (30
  cp) of its best move, and the move played cost at least `min_drop` against castling; its
  better line is the castle. That costs one more search, among the castling moves only, and
  only when the rule is about to be taught and the analysis the move had didn't already
  score a castle. `opening.yaml` is version 3 of its pack.
- Counting the legal moves costs the facts about 0.15 ms a move (benchmark.md, Rules).
- `opening.yaml` is version 2 of its pack: its rules mean something else. Lessons already
  saved keep version 1, as a `RuleLesson` records it.

### R21. `same_piece_twice` taught a move the engine's best move also made

A player was told "Move each piece once in the opening" (`same_piece_twice`) for Nd4 at ply
15, a knight's second move that cost more than 30 cp, and the reveal's better move moved a
piece for the second time too. The rule asked only what the move cost (R20), not what the
engine would have played, so the lesson contradicted the move set beside it.

**Resolved** (2026-12-20): the rule reads the engine's best move (`eval.best`, `requires:
[engine_eval]`, as `missed_free_piece` does) and is `quiet` when that move is itself a second
move: a knight, bishop, rook or queen, taking nothing, leaving a
square one of the mover's earlier moves ended on. A best move that captures with such a piece
doesn't stop it, as a capture isn't a second move for the rule either. No new primitive or
input: `eval.best` is a `Move` and `history` already says which pieces have moved. The
clause leaves out the rule's "attacked" and `forced` excuses, so a best move that retreats an
attacked piece also makes the rule quiet, and a rook that castled still counts as unmoved.
`opening.yaml` is version 4 of its pack.

On the eight recorded games (`rule-rates.ts`) it fires 3 times, as before; of the 2 moves the
engine vetoed, one is now `quiet`, since its best move moved a piece again too.
