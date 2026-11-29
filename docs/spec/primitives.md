# Board primitives

Version `chess-teacher/primitives@1`. A principle pack (`packs.md`) sees a position only
through these functions, so this page is the whole contract between a pack and whatever
evaluates it. It was written from what the core's board did; where that behaviour looked
accidental, the last section says so and says what this spec chose instead.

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

Castling rights, the en passant square and the halfmove clock are parsed and validated but no
primitive reads them in this version.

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
   on positions the core reached by legal moves.)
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
