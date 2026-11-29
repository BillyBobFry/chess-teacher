# Findings: packs against the core

What writing `primitives.md` and three packs turned up. A **finding** (F) is a case where
the pack evaluator and the core give different answers; while open, each is pinned in
`packages/pack/test/packs.ts` (`KNOWN_FINDINGS`) so the suite stays green and a change on
either side shows up. A **decision** (S) is a case where both agree, but writing the exact
semantics exposed a choice the core makes without saying so.

F1 and F2 are resolved: the core now runs on `packages/board`, the one implementation of
`primitives.md`, and no finding is open.

## Coverage

- 41 hand-worked examples in `packs/*.yaml`; 30 of them (`open_files`, `isolated_pawns`) are
  also checked against the core. `bishop_pair` has no core equivalent.
- `open_files` and `isolated_pawns`, both sides, on the 268 positions recorded from the Python
  prototype and on 4,410 positions from 40 seeded random games that prefer captures and
  always promote (to a random piece) when they can.
- Every primitive (`piece_at` and `attacks` on all 64 squares, `attackers` for both sides,
  `pieces` for all 12 piece kinds, `king`, `fullmove`) on the same 4,678 positions.

**On valid FENs the pack and the core agreed everywhere.** Every disagreement was on input
the core never produces itself. Since the core and the pack share one board, the primitive
sweep is a regression test instead: `packages/pack/test/regression.test.ts` checks every
primitive and every feature output on the same positions against digests recorded from the
core before the switch (`golden.json`).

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
