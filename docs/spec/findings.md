# Findings: packs against the core

What writing `primitives.md` and three packs turned up. A **finding** (F) is a case where
the pack evaluator and the core give different answers; each is pinned in
`packages/pack/test/packs.ts` (`KNOWN_FINDINGS`) so the suite stays green and a change on
either side shows up. A **decision** (S) is a case where both agree, but writing the exact
semantics exposed a choice the core makes without saying so.

## Coverage

- 41 hand-worked examples in `packs/*.yaml`; 30 of them (`open_files`, `isolated_pawns`) are
  also checked against the core. `bishop_pair` has no core equivalent.
- `open_files` and `isolated_pawns`, both sides, on the 268 positions recorded from the Python
  prototype and on 4,410 positions from 40 seeded random games that prefer captures and
  always promote (to a random piece) when they can.
- Every primitive (`piece_at` and `attacks` on all 64 squares, `attackers` for both sides,
  `pieces` for all 12 piece kinds, `king`, `fullmove`) on the same 4,678 positions.

**On valid FENs the pack and the core agree everywhere.** Every disagreement is on input
the core never produces itself.

## F1. The core measures invalid FENs instead of rejecting them

| Feature          | Side | FEN                                                         | Pack          | Core |
| :--------------- | :--- | :---------------------------------------------------------- | :------------ | :--- |
| `open_files`     | w    | `4k3/8/8/8/8/8/8/R3K2RR w - - 0 1` (nine squares on rank 1) | `invalid_fen` | 3    |
| `open_files`     | w    | `4k3/8/8/8/8/8/8/R3K3 w` (two fields)                       | `invalid_fen` | 1    |
| `isolated_pawns` | w    | `rnbqkbnr/pppppppp/9/8/…` (a `9`)                           | `invalid_fen` | 0    |
| `isolated_pawns` | w    | `rnbqkbnr/…/RNBQKBNR x KQkq - 0 1` (side to move `x`)       | `invalid_fen` | 0    |

The first row is the telling one: the ninth square of rank 1 is written to `square(8, 0)`,
which is a2, so the core sees a phantom rook on a2 and counts three rooks on open files
where the FEN has two. The rest are milder: the `9` makes an empty rank, the two-field FEN is
read with defaults, the `x` is read as white. Other cases in `primitives.md` (§ Where
`board.ts` is accidental): an unknown piece letter becomes a piece worth `undefined`, a
non-numeric fullmove number makes `development` measure the "opening" forever, and the empty
string is an empty board, which `claims.ts:303` relies on (`fens[i] ?? ""`).

**Arguably right: the pack.** A FEN that isn't one should be an error, not a different
position. Severity is low: in play the core only sees FENs from chess.js. It matters for
saved games read back from storage and for any future import. Fixing it in the core means
validating in `Position`'s constructor and deciding what `claims.ts:303` should do instead
of passing `""`.

## F2. Two kings

`king(pos, side)` is an evaluation error in the spec when a side has two kings; the core's
`Position.king` returns the one nearest a1. Covered by `load.test.ts`, not by a feature
vector, because none of the three features uses `king`. Only illegal positions have two
kings; **arguably right: the pack**, but it costs nothing either way today.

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
their defenders. The core agrees with the spec on every row (`primitives.test.ts`). These
choices shape `centre`, `hanging`, `king_safety` and `outposts`, so any change belongs in a
new primitive (for example `attackers_xray`), not in these.
