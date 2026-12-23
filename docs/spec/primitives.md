# Board primitives

Version `chess-teacher/primitives@8`. A principle pack (`packs.md`) sees a position only
through these functions, so this page is the whole contract between a pack and whatever
evaluates it. It was written from what the core's board did; where that behaviour looked
accidental, the last section says so and says what this spec chose instead.

Version 2 adds `square`, `rel_rank`, `opponent`, `turn`, `value` and the list functions
(`sum`, `distinct`, `range`, `max`, `min`), which writing the core's harder features as packs
needed. Version 3 adds `settled_balance`, a capture search, so that `material` can be a pack
(finding C1). Version 4 adds `castling`, and rules (`rules.md`): the inputs a rule sees about
a move, which are part of this contract too. Version 5 adds `phase`, and the engine's expected
reply to a rule's inputs. Version 6 adds no function: it gives a rule the number of legal
moves the mover had (`legal_move_count`, `rules.md`). Version 7 adds no function either: it
lets a rule advise a move (`advice`, `rules.md`). Version 8 adds `settled_losses`, the pieces a
single capture wins, so that a rule can name the piece at stake, and `capturable`, the pieces a
legal capture can take. Each version only adds: a pack written against an earlier version means the
same under a later one. `primitives.vectors.yaml` holds conformance vectors for the functions
added since version 1, one CEL assertion each, for any evaluator to run
(`packages/pack/test/vectors.test.ts` runs ours).

`packages/board` implements this page, and both the core and the pack evaluator use it
(`Position` there names the primitives in TypeScript, on square indices a1 = 0 … h8 = 63).
`packages/board/test/board.test.ts` checks the FEN rules and the attack model;
`packages/pack/test/regression.test.ts` checks every primitive, exactly as the core gets it,
against values recorded from the core's own board before it was replaced, on 4,678 recorded and random positions.

## Values

| Type         | In CEL            | Values                                                                   |
| :----------- | :---------------- | :----------------------------------------------------------------------- |
| `Position`   | opaque `Position` | A parsed FEN. It has no fields: a pack reads it only through primitives. |
| `side`       | `string`          | `"w"` or `"b"`.                                                          |
| `piece_type` | `string`          | One of `"p" "n" "b" "r" "q" "k"`, lower case for both sides.             |
| `square`     | `string`          | `"a1"` … `"h8"`: a file letter and a rank digit, lower case.             |
| `Piece`      | `map` (`dyn`)     | `{"side": side, "type": piece_type}`.                                    |
| square lists | `list<string>`    | Without repeats, in **board order**: a1, b1 … h1, a2 … h8.               |

`file` and `rank` count **from 0**: `file("a1") == 0`, `rank("a1") == 0`, `rank("e4") == 3`.
This matches the core's `fileOf`/`rankOf`, and makes square colour and centre distance
arithmetic simple, but `rank("e4") == 3` will surprise a chess player writing a pack.

A primitive given a value outside its type (`pieces(pos, "white", "p")`, `file("z9")`) is an
evaluation error, never a silent `false` or `0`.

## Parsing a FEN

The evaluator parses the FEN once per measure. A FEN is valid when, exactly:

1. It is 6 fields separated by single spaces, or 4 (the clocks left out, as in EPD).
2. The placement has 8 ranks separated by `/`, eighth rank first. Each rank is made of piece
   letters `pnbrqkPNBRQK` (upper case is white) and digits `1`–`8`, never two digits in a
   row, and covers exactly 8 squares.
3. The side to move is `w` or `b`.
4. Castling is `-` or a non-empty subsequence of `KQkq`, in that order.
5. En passant is `-` or a square on rank 3 or 6.
6. The halfmove clock is a non-negative integer; the fullmove number a positive integer.
   Left out, they are 0 and 1.

Anything else is an `invalid_fen` error. **Chess legality is not checked**: a position with
no king, two kings, pawns on the first or eighth rank, or the side not to move in check is
accepted and measured as written. Features measure positions the core reaches by playing
legal moves, so legality checks would cost time and catch nothing; the syntax checks catch
corrupted or hand-typed input, which the core used to read as a different position
(finding F1). When the server stores a game, it also checks each lesson's position and the
analysed one with chess.js (one king a side, no pawns on the first or eighth rank), and
replays every move from the start position.

The halfmove clock is parsed and validated but no primitive reads it. Castling rights are
read only by `castling` (version 4), the en passant square only by `settled_balance`,
`settled_losses` and `capturable`.

## Primitives

### `piece_at(pos: Position, sq: square) -> Piece | null`

The piece on `sq`, or `null` if it is empty. Reading a field of `null`
(`piece_at(pos, "e4").side` on an empty e4) is an evaluation error, so guard with
`piece_at(pos, s) != null && …`. Board: `Position.pieceAt`.

### `pieces(pos: Position, side: side, type: piece_type) -> list<square>`

The squares holding `side`'s pieces of `type`, in board order. Promoted pieces are ordinary
pieces: a third bishop is just a bishop. Board: `Position.pieces(type, color)` (note the
argument order is reversed there).

### `count(pos: Position, side: side, type: piece_type) -> int`

`size(pieces(pos, side, type))`. Provided because it is the commonest question.

### `king(pos: Position, side: side) -> square | null`

The square of `side`'s king; `null` if it has none. If it has more than one, evaluation
error. Board: `Position.king`, which throws a `BoardError` (`several_kings`) for two
(finding F2).

### `attacks(pos: Position, sq: square) -> list<square>`

The squares the piece on `sq` attacks, in board order; empty if `sq` is empty. "Attacks"
follows the **attack model** below. Board: `Position.attacks`, which gives the same set by
ray; the evaluator sorts it (decision S5 in `findings.md`).

### `attackers(pos: Position, sq: square, side: side) -> list<square>`

The squares of `side`'s pieces whose `attacks` include `sq`, in board order. `sq` may be
empty or hold a piece of either side: asking for the attackers of a square held by `side`
gives its **defenders**. Board: `Position.attackers(color, target)` (argument order reversed).

### `file(sq: square) -> int`, `rank(sq: square) -> int`

0–7, counted from the a-file and the first rank. Board: `fileOf`, `rankOf` (on square indices).

### `fullmove(pos: Position) -> int`

The FEN's fullmove number (1 if left out). Board: `Position.fullmoveNumber`.

### `turn(pos: Position) -> side`

The side to move. Board: `Position.turn`.

### `square(file: int, rank: int) -> square`

The square on `file` and `rank`, both counted from 0 like `file` and `rank`:
`square(4, 3) == "e4"`, and `square(file(s), rank(s)) == s` for every square. A file or rank
outside 0–7 is an evaluation error, never a wrap onto the next rank (which is how the core's
old board misread a long rank, finding F1). Guard a step off the edge with a range check
first: `rank(s) < 7 && … square(file(s), rank(s) + 1) …` (CEL's `&&` is false if either
side is false, even if the other is an error). Board: `square`, then `squareName`.

Iterating squares: there is no "all squares" primitive.
`range(0, 64).map(i, square(i % 8, i / 8))` is every square in board order.

### `rel_rank(sq: square, side: side) -> int`

The rank of `sq` counted from `side`'s own first rank, 0–7: `rank(sq)` for white,
`7 - rank(sq)` for black. A pawn on its starting square is on 1, about to promote on 6.
"`a` is ahead of `b` for `side`" is `rel_rank(a, side) > rel_rank(b, side)`, and that is how
the packs say it. Board: `relRank`.

### `opponent(side: side) -> side`

The other side. A measure has `opp`; a def taking a side uses this. Board: `opposite`.

### `value(type: piece_type) -> int`

The material value: `p` 1, `n` 3, `b` 3, `r` 5, `q` 9, `k` 0 (a king can't be traded). The
core's values, from the prototype. Board: `VALUES`.

### `settled_balance(pos: Position, side: side) -> int`

`side`'s material minus the other side's, in pawns (`value`), once the captures pending in
`pos` are resolved: a position in the middle of an exchange is not read as a piece up. It is
the one function here that searches, so it is specified as a definition rather than as a
lookup. Board: `settledBalance` (with its default depth, 6), which the core's own `material`
feature calls too.

**Definition.** For a position `P` with side to move `s`, let `M(P)` be `s`'s material minus
the other side's, and let `V(P, d)` be:

- `M(P)` if `d == 0`;
- otherwise the largest of `M(P)` ("standing pat") and, for every capture `c` that `s` may
  play in `P` (below), `-V(P after c, d - 1)`.

`settled_balance(pos, side)` is `V(pos, 6)` if `side` is to move in `pos`, and `-V(pos, 6)`
if not. So:

- **The side to move may always stand pat**, at every ply, even in check: no side is ever
  forced to capture, and the value never falls below the material on the board for the side
  to move. Only the side to move captures first: a piece hanging to the side not to move
  counts as still on the board (finding S10).
- **Six plies** (three captures a side) at most. The seventh capture of a sequence is not
  seen; the position after the sixth is counted as it stands. Searching to ten plies instead
  changes the value on 16 of the 4,678 swept positions (one is a recorded vector).
- **Captures only.** No quiet moves, no castling, no pawn pushes (so a push to promote is not
  seen), and no checkmate or stalemate: a mated side's material counts like anyone's. A
  position with no captures is its material on the board.
- **The order captures are tried in doesn't matter.** `V` is a maximum over a set; an
  implementation may prune (ours is alpha-beta, trying the most valuable victim first) but
  must return exactly `V`.
- It is an `int` (the material values are), and 0 is 0: no negative zero.

**Which captures `s` may play in `P`.** Every capture a chess player would call legal, with
the pseudo-attacks of the attack model below doing the work:

1. A piece of `s` on square `a` may capture an enemy piece on `t` when `t` is in
   `attacks(a)`. **The enemy king is never captured** (only an illegal position has the side
   not to move in check; such a position is searched as if the king weren't attacked).
2. **Promotion.** A pawn capturing onto the last rank (rank 7 for white, 0 for black)
   promotes, and each of queen, rook, bishop and knight is a separate capture. The promoted
   piece's value replaces the pawn's (a capture-promotion to a queen gains the victim plus 8).
3. **En passant**, in `pos` only (the first ply): when the FEN names an en passant square
   `t`, `t` is empty and a pawn of `s` attacks it, the pawn may move to `t` and take the pawn
   on the square behind `t` (one rank down for white, up for black). After any capture there
   is no en passant square: a capture is never a double pawn push. Our implementation takes
   the pawn behind `t` whatever its colour and counts it as the opponent's; only a FEN whose
   en passant square doesn't fit the position can have an own pawn there (finding S11).
4. **Legality.** A capture is played only if, after it, `s`'s king is not attacked by any of
   the other side's pieces (`attackers`). So a pinned piece can't capture off the pin, the
   king can't take a defended piece, a side in check can only capture to get out of it, and
   an en passant capture that opens a rank onto the king is refused. A side **without a
   king** may play every capture.

**Errors.** A side other than `"w"` or `"b"`, or a position where either side has two kings
(as for `king`): evaluation error. Our core's `settledBalance` doesn't check the kings, and
takes the first one in board order (finding F4).

**Why a function and not a pack.** A pack can't express this: it needs the position after a
move, which no primitive returns, and recursion, which defs forbid on purpose (C1). The
search is the host's; a pack only names it. An evaluator implementing version 3 needs capture
generation and an "is the king attacked" test, not full legal move generation.

### `settled_losses(pos: Position, side: side, below: int) -> list<square>`

The squares, in board order, of `side`'s pieces that the other side, to move, can win with **one
capture** and so bring `side`'s settled balance under `below`. Empty when `side` is to move, since
only the side to move captures first. A square is in the list when some capture `c` that the side
to move may play in `pos` (which ones, above: legal, en passant and promotions included) takes the
piece on it, and both hold:

1. **`c` alone wins the piece**: after `c`, `side` has no capture landing on `c`'s square (again
   by those rules, so a pinned defender doesn't count, nor a king that would step into check), or
   the piece that took is worth less (`value`) than the one it took. A pawn that promotes with
   `c` counts as a pawn, and a king, worth 0, as less than anything; when a king may capture,
   nothing can take back anyway.
2. **It costs `side`**: the balance for `side` once the captures after `c` are settled,
   `V(pos after c, 5)`, is less than `below`.

For en passant the square is the pawn's, not the one the capture lands on. A rule passes the
balance on the board before the move as `below`, so that a piece whose capture only evens a trade
isn't in the list. If the list isn't empty, `settled_balance(pos, side) < below`. The converse
doesn't hold: a loss through an exchange (more attackers than defenders, or one defender guarding
two pieces) starts with a capture that can be taken back, and leaves the list empty. That is how
`hanging_piece` and `lost_in_exchanges` divide the losses between them (`rules.md`).

It uses legal captures where `attackers` uses pseudo-attacks: `attackers` says a pinned pawn
attacks a queen, and `settled_losses` that it can't take it. Errors as `settled_balance`. Version
8, for `hanging_piece`. Board: `settledLosses`.

### `capturable(pos: Position, side: side) -> list<square>`

The squares, in board order and without repeats, of `side`'s pieces that the other side, to move,
has a capture of: every capture it may play in `pos` by the rules of `settled_balance` (legal, en
passant and promotions included), whether or not it wins anything. Empty when `side` is to move.
A king is never in it, and for en passant the square is the pawn's, as in `settled_losses`, which
is always part of this list.

Where `attackers` says a pinned pawn attacks a queen, `capturable` leaves the queen out. Errors
as `settled_balance`. Version 8, for the squares `lost_in_exchanges` points at. Board:
`capturable`.

### `castling(pos: Position, side: side) -> list<string>`

`side`'s castling rights as the FEN states them: a sublist of `["k", "q"]` (king side, queen
side), in that order. **Rights, not legality**: a piece in the way, a king in check or an
attacked square doesn't remove a right; only the FEN does (a king or rook having moved, in a
real game). In a legal position a right means the king and that rook are on their home
squares. Version 4, for `castling_delayed` (`rules.md`). Board: `Position.castling`.

### `phase(pos: Position) -> string`

The game's phase in `pos`, from the pieces alone, whatever the move number. "Pieces" here
are the knights, bishops, rooks and queens of both sides together; kings and pawns don't
count, and promoted pieces count like any other. The tests are taken in this order, and the
first that holds decides:

1. `'endgame'` when at most 6 pieces are left. Queens count like the rest: a queen-and-rook
   ending is an endgame.
2. `'middlegame'` when either holds:
   - **Few pieces:** at most 10 pieces are left.
   - **A sparse back rank:** White has fewer than 4 of its own pieces on the first rank, or
     Black fewer than 4 of its own on the eighth, kings and pawns included.
3. `'opening'` otherwise.

So the endgame wins over both other tests: 6 pieces with full back ranks is the endgame. (The
opening could never hold there anyway, since 6 pieces is also at most 10.)

This is Lichess's division (`Divider` in scalachess), less the opening's third test,
"mixedness", which scores how far the two sides' pieces have run into each other region by
region. That test isn't about material and needs a lookup table over 49 regions of the board,
so it was left out; it could be added later as a new version. Lichess divides a game once: the
middlegame starts at the first position that meets a test and never ends. `phase` reads one
position, so a position whose pieces have gone back home reads `'opening'` again; that
happened once in the eight recorded games (`findings.md`, R18). Version 5, for rules that
apply in one phase (`rules.md`). Board: `phaseOf`.

The `king_activity` feature has a test of its own for when the kings may come out (no queens,
at most 26 points of pieces), which is not this endgame: a queen ending is an endgame, but no
place for a king to walk to the centre (`findings.md`, R19).

## List functions

CEL counts (`size`, `filter`) but has no fold, so it can't add up a list whose length depends
on the position; deduplicating or iterating a range takes a literal list written out by hand.
These are spec functions, not board primitives: they don't read the position.

| Function                                                    | Returns                                                                                          |
| :---------------------------------------------------------- | :----------------------------------------------------------------------------------------------- |
| `sum(list<int>) -> int`, `sum(list<double>) -> double`      | The total; 0 for an empty list. An int total outside 64 bits is an error, as CEL's `+` is.       |
| `distinct(list<int>) -> list<int>`, also for `list<string>` | The list without repeats, each value where it **first** occurs: `distinct([3, 1, 3]) == [3, 1]`. |
| `range(from: int, to: int) -> list<int>`                    | `from`, `from + 1` … `to - 1`; empty when `to <= from`. More than 64 numbers is an error.        |
| `max(list<int>) -> int`, `min(list<int>) -> int`            | The largest, the smallest. An empty list is an evaluation error: there is no right default.      |

`range` is capped so that one call can't build a list larger than the board
(`range(0, 1000000000)` is an error, not a stall). That bounds a call, not an expression:
comprehensions nest, so `range(0, 64).map(a, range(0, 64).map(b, range(0, 64)))` builds
262,144 numbers. Evaluation still always ends, since CEL has no unbounded loop, but there is
no cost limit yet; CEL's runtimes offer one (cel-go's cost estimate), and an evaluator that
runs packs from strangers should set it. There is no `abs`: the packs write
`file(a) - file(b) in [-1, 0, 1]` for "on the same or an adjacent file", which says more.

The names are plain global functions. CEL's optional extensions name similar functions
differently (`lists.range(n)`, `list.distinct()`, `math.greatest`, `math.least`; no `sum`), and
are not in every runtime, so this spec defines its own, and an evaluator registers them as
custom functions like the primitives. Whether a pack may also use CEL's extensions (such as
`cel.bind`, which our evaluator accepts) is not yet specified; the packs here don't.

## The attack model

`attacks` and `attackers` describe **pseudo-attacks**: what each piece would hit if nothing
else about the position mattered. Each row is a decision; the core makes the same one
unless a finding says otherwise.

| Question                                     | Answer                                                                          |
| :------------------------------------------- | :------------------------------------------------------------------------------ |
| Does a pinned piece attack?                  | Yes, along all its lines, even off the pin line.                                |
| Does the king attack?                        | Yes, all adjacent squares, including defended ones it could never move to.      |
| Do sliders see through pieces (x-rays)?      | No. A ray stops at the first piece of either colour, and includes that square.  |
| Batteries (queen behind own rook on a file)? | The rear piece stops at the front one: it does not attack beyond it.            |
| Squares holding the attacker's own pieces?   | Included: attacking your own piece means defending it.                          |
| Pawns?                                       | The two diagonal squares forward (white up, black down). Never the push square. |
| A pawn on its own first rank, or its last?   | Attacks as usual; on the last rank its targets are off the board, so none.      |
| En passant?                                  | Ignored. A pawn that could be taken en passant is not attacked by the taker.    |
| Side to move, check, legality?               | Ignored. Both sides' attacks exist whoever is to move, in check or not.         |
| Can a square be attacked twice by one piece? | No. Each piece is at most once in `attackers`; `attacks` has no repeats.        |

Every one of these is what the strategic features have always seen (they inherit it from
the Python prototype), not necessarily what a chess player means by "attacked". A feature
that needs a different answer (legal captures, x-rays through a battery) needs a new
primitive, not a reinterpretation of these.

## Where the core's board was accidental or questionable

What writing this page found in the board the core had before `packages/board`. None of it
changed a feature value on a legal position. Items 1 and 2 are fixed: the core now runs on
`packages/board`, which follows this page.

1. **No FEN validation** (finding F1, resolved). The constructor never rejected a FEN:
   - A rank with more than 8 squares spills into the next rank up: `square(8, r)` is
     `square(0, r + 1)`. `R3K2RR` on the first rank puts a phantom rook on a2.
   - A rank with fewer than 8 squares leaves the rest empty; fewer than 8 ranks leaves the
     low ranks empty. The empty string is an empty board (and `claims.ts:303` passes
     `fens[i] ?? ""`, relying on that).
   - An unknown letter becomes a piece of that "type" through the `as PieceType` cast: `x`
     is a black piece of type `"x"`, worth `undefined` in `VALUES`.
   - A side to move other than `b` is white. A missing or non-numeric fullmove number is
     1 or `NaN`; `NaN > 20` is false, so such a game is in the opening forever.
   - The en passant field is parsed with `parseSquare`, which doesn't check its input.
2. **Several kings** (finding F2, resolved): `king()` returned the one nearest a1 and
   ignored the rest. Only illegal positions have two kings, so the spec makes it an error
   instead of a choice. (`legalCaptures` still takes the first king it finds; it only runs
   on positions the core reached by legal moves. `settled_balance` makes two kings an
   error like `king`, and the core's `settledBalance` differs there: F4.)
3. **No king** is allowed and `king()` returns `null`; every feature that uses it checks for
   `null` and falls back (`kingShield` → 0, `king_activity` → 0, captures always "legal").
   The spec keeps `null`, since a pack may want to say what happens.
4. **`attacks` order** is ray order, not board order. The spec fixes board order for every
   list. The board keeps ray order for the core, whose claims depend on it (S5 in
   `findings.md`), and the pack evaluator sorts.
5. **Argument order** differs between `pieces(type, color)` and `attackers(color, target)`.
   The spec uses one order everywhere: position, square, side, piece type.
6. **The attack model is the prototype's, not chess's**: the king "attacks" defended squares
   and pinned pieces "attack" (so `hanging` and `kingZoneAttacks` count attacks that can't be
   carried out), and x-rays are invisible (a queen behind a rook adds nothing to
   `centreControl`). These are deliberate in the header comment of `board.ts` and pinned by
   the frozen fixtures, so the spec records them rather than changing them.
