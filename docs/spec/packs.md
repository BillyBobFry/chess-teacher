# Principle packs

A principle pack is a YAML file that defines strategic features as expressions over the
board primitives (`primitives.md`), with examples that pin down what each feature means. A
pack may also hold **rules**, which judge a move as it is played; they have a page of their
own, `rules.md`. A pack
depends on no code in this repo: anything that implements `primitives.md` and CEL can
evaluate its features, and with `rules.md` and a chess library that knows legal moves, its
rules. Packs live in `packs/`; the evaluator is `packages/pack`.

Status: a spike. Every feature of the core is written as a pack, plus
`bishop_pair` (new) and `isolated_pawns` (a part of `own_pawns`), and seven rules; the core
still measures everything itself and doesn't load packs. [`README.md`](README.md) says why packs exist, where they are meant to go and
what is left to do.

## Format

The schema is `pack.schema.json` (JSON Schema, generated from the Zod schema in
`packages/pack/src/schema.ts`; a test keeps them equal). Unknown keys are errors.

```yaml
pack: chess-teacher/pawns # id: lower-case words separated by "/"
version: 1 # the pack's own version
primitives: chess-teacher/primitives@8 # the primitives.md version it is written against
defs: # optional, in order (see Defs)
  isolated_pawns:
    doc: … # optional
    params: [{ name: side, type: side }]
    returns: int
    body: <CEL expression>
features: # optional, but a pack needs a feature or a rule
  - id: isolated_pawns
    principle: pawn_weaknesses # the lesson it is filed under
    unit: 1 # how big a change counts as one significant step
    measure: -isolated_pawns(me) # CEL; a number, HIGHER IS BETTER for `me`
    examples: # at least one
      - fen: "4k3/8/8/8/8/8/P2P4/4K3 w - - 0 1"
        side: w # the side `me` is
        expect: -2 # or { error: invalid_fen } / { error: eval_error }
        note: … # optional
rules: [] # optional: rules.md
```

`expect` values are worked out by hand from the definition, never recorded from an
implementation: an example is a claim about what the feature means, and every evaluator must
reproduce it (`packages/pack/test/conformance.test.ts`).

### Types

A def's parameters and result have one of: `int`, `double`, `bool`, `string`, `list<string>`,
`list<int>`, or the three domain types `side`, `square` and `piece_type`. A parameter may
also be a `position` (version 4; Defs, below); a result can't. The domain types are
strings in CEL; the evaluator checks the value whenever a def is called or returns, so
`pawns("white")` is an evaluation error rather than an empty list.

A `measure` must type-check as `int` or `double`. The evaluator returns it as a number.

## Expressions: CEL

Expressions are [CEL](https://github.com/google/cel-spec). In a `measure`, the variables are
`pos` (the position), `me` (the side the feature is measured for) and `opp` (the other side).
In a def body they are `pos` and the def's parameters only: a def that means "for a side"
must take the side as a parameter, so `weak(me)` and `weak(opp)` are the same def.

The evaluator uses [`@marcbachmann/cel-js`](https://github.com/marcbachmann/cel-js) 8.0.0.

**Why CEL.** It was the first choice to evaluate, and it held up for every feature. The one
that needed a search, `material`, calls a spec function for it (`settled_balance`), since no
expression language without recursion could carry it (`findings.md`, C1):

- It is a published spec with independent implementations (Go, Java, C++, Python, Rust, JS),
  which is the point of a portable pack. Custom functions are CEL's standard extension
  mechanism, so each primitive is one registered function with a declared signature.
- It is not Turing complete and has no side effects: a pack can't loop forever, read the
  network or change the board.
- It type-checks without evaluating. The evaluator checks every expression against the
  primitives' signatures when the pack loads, so a misspelt primitive, a `bool` measure or a
  def returning the wrong type fails before any position is seen.
- The comprehension macros `filter`, `exists`, `all` and `map`, with `size`, express "count
  the pieces such that…", which is what most features are. With `sum` (`primitives.md`, List
  functions) they also express "add up over the pieces", which is the rest.

`@marcbachmann/cel-js` was chosen over `cel-js` 0.8 (which depends on chevrotain and ramda)
because it has no dependencies, runs in the browser and exposes type-checking with custom
types and functions. The older package was not probed beyond that.

**Where CEL is awkward.** Found writing the features:

- `int` and `double` don't mix (`1 - 1.0` is a type error) and `int / int` truncates. The
  core's `mobility` is `(mine - theirs) / 5`; in CEL that silently becomes integer division
  unless written `double(mine - theirs) / 5.0`, which is how the pack writes it. A ternary's
  two branches must agree too: `king_safety` returns `3.0`, not `3`.
- No fold, `sum`, `distinct`, ranges, `max` or `min` in the standard library, and no way to
  turn a file and rank back into a square. Version 2 of the primitives adds them
  (`primitives.md`); before that, `centre` had to be unrolled by hand and the doubled-pawn
  count needed a filter over the literal files `[0, 1, 2, 3, 4, 5, 6, 7]`.
- `||` and `&&` absorb errors (`false && error` is `false`). That is what lets
  `rel_rank(s, side) < 7 && … square(file(s), rank(s) + 1) …` guard a step off the board, but
  it also hides errors that should surface: `king_activity` first read both kings with `&&`,
  and gave 0 where a side has two kings instead of the error the spec requires (`findings.md`,
  F3). Reading values in a list literal (`null in [king(pos, me), king(pos, opp)]`) or in a
  ternary's condition keeps the error.
- Repeated work is invisible. `own_pawns` asks for the same side's pawns inside a filter over
  those pawns, and `their_pawns` recomputes what `own_pawns` measured for the other side. Defs
  are not memoised. CEL's bindings extension (`cel.bind(ps, pieces(pos, me, 'p'), …)`) would
  share a value within one expression, and our evaluator accepts it, but the spec doesn't yet
  say whether packs may use CEL's extensions, so these packs don't. That is most of why those
  two are the slowest features (`benchmark.md`).
- No user-defined functions, hence Defs below.

An upside: CEL integers have no `-0`, so the core's `neg` helper (which exists to keep `-0`
out of deep-equality comparisons) has no counterpart.

## Defs

A def is a named, typed, parameterised expression: `weak(side)`. CEL has no way to define
functions, so the choice was between expanding calls as macros (substituting the argument
expressions into the body) or registering each def as a CEL function. **Defs are functions.**

- Each def is registered as a CEL function with the signature its `params` and `returns`
  declare. Its body is type-checked against that signature when the pack loads.
- A def may call only primitives and the defs written **above** it. The body is checked in
  an environment that holds only those, so a def can't call itself or a later def, and
  evaluation always terminates.
- **Call by value.** Arguments are evaluated before the body runs, and an error in an
  argument is an error of the call. This is the one place functions and macro expansion
  differ: CEL's `||` and `&&` absorb errors (`true || error` is `true`), so with expansion an
  argument that is never needed could fail without failing the call.
- `pos` is implicit: a def sees the position its caller is measuring, unless it takes a
  `position` parameter (version 4). Then it reads only the positions it is given, and that
  parameter may itself be named `pos`, so the body reads the same: `has_bishop_pair(pos,
side)` is called as `has_bishop_pair(pos, me)` in a measure and `has_bishop_pair(before, me)`
  in a rule. A def that reads the implicit `pos` can't be called from a rule (a rule has no
  `pos`); one that reads no position at all (`dark_square(sq)`) can be called anywhere.
- A def can't be named after a primitive or a CEL built-in, and nor can a parameter, which
  also can't be `pos` unless it is a `position`. (A parameter called `type` used to crash the evaluator with CEL's own
  error rather than `invalid_pack`; found writing `development`.)

Functions were chosen over expansion because the type-checker sees each def once with its
declared types (so errors point at the def, not at every call site), and because every CEL
runtime can register a function; an AST-rewriting expander would have to be rebuilt per
runtime.

## Errors

| Code            | When                                                                                               |
| :-------------- | :------------------------------------------------------------------------------------------------- |
| `invalid_pack`  | The YAML, the schema, a type check or a def's name or order is wrong.                              |
| `invalid_fen`   | An example or a measured position is not a valid FEN (`primitives.md`).                            |
| `invalid_input` | The game a rule judges isn't one: no move, an illegal move, a bad engine verdict (`rules.md`).     |
| `eval_error`    | A primitive or def got a value outside its type, a field of `null` was read, a side has two kings. |
