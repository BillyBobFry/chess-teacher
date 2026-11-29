# Principle packs

A principle pack is a YAML file that defines strategic features as expressions over the
board primitives (`primitives.md`), with examples that pin down what each feature means. It
depends on no code in this repo: anything that implements `primitives.md` and CEL can
evaluate it. Packs live in `packs/`; the evaluator is `packages/pack`.

Status: a spike. Three features are written as packs (`bishop_pair`, `open_files` and the
isolated-pawn part of `own_pawns`); the core still measures everything itself and doesn't
load packs. [`README.md`](README.md) says why packs exist, where they are meant to go and
what is left to do.

## Format

The schema is `pack.schema.json` (JSON Schema, generated from the Zod schema in
`packages/pack/src/schema.ts`; a test keeps them equal). Unknown keys are errors.

```yaml
pack: chess-teacher/pawns # id: lower-case words separated by "/"
version: 1 # the pack's own version
primitives: chess-teacher/primitives@1 # the primitives.md version it is written against
defs: # optional, in order (see Defs)
  isolated_pawns:
    doc: … # optional
    params: [{ name: side, type: side }]
    returns: int
    body: <CEL expression>
features:
  - id: isolated_pawns
    principle: pawn_weaknesses # the lesson it is filed under
    unit: 1 # how big a change counts as one significant step
    measure: -isolated_pawns(me) # CEL; a number, HIGHER IS BETTER for `me`
    examples: # at least one
      - fen: "4k3/8/8/8/8/8/P2P4/4K3 w - - 0 1"
        side: w # the side `me` is
        expect: -2 # or { error: invalid_fen } / { error: eval_error }
        note: … # optional
```

`expect` values are worked out by hand from the definition, never recorded from an
implementation: an example is a claim about what the feature means, and every evaluator must
reproduce it (`packages/pack/test/conformance.test.ts`).

### Types

A def's parameters and result have one of: `int`, `double`, `bool`, `string`, `list<string>`,
`list<int>`, or the three domain types `side`, `square` and `piece_type`. The domain types are
strings in CEL; the evaluator checks the value whenever a def is called or returns, so
`pawns("white")` is an evaluation error rather than an empty list.

A `measure` must type-check as `int` or `double`. The evaluator returns it as a number.

## Expressions: CEL

Expressions are [CEL](https://github.com/google/cel-spec). In a `measure`, the variables are
`pos` (the position), `me` (the side the feature is measured for) and `opp` (the other side).
In a def body they are `pos` and the def's parameters only: a def that means "for a side"
must take the side as a parameter, so `weak(me)` and `weak(opp)` are the same def.

The evaluator uses [`@marcbachmann/cel-js`](https://github.com/marcbachmann/cel-js) 8.0.0.

**Why CEL.** It was the first choice to evaluate, and it held up for the three features:

- It is a published spec with independent implementations (Go, Java, C++, Python, Rust, JS),
  which is the point of a portable pack. Custom functions are CEL's standard extension
  mechanism, so each primitive is one registered function with a declared signature.
- It is not Turing complete and has no side effects: a pack can't loop forever, read the
  network or change the board.
- It type-checks without evaluating. The evaluator checks every expression against the
  primitives' signatures when the pack loads, so a misspelt primitive, a `bool` measure or a
  def returning the wrong type fails before any position is seen.
- The comprehension macros `filter`, `exists`, `all` and `map`, with `size`, express "count
  the pieces such that…", which is what all three features are.

`@marcbachmann/cel-js` was chosen over `cel-js` 0.8 (which depends on chevrotain and ramda)
because it has no dependencies, runs in the browser and exposes type-checking with custom
types and functions. The older package was not probed beyond that.

**Where CEL is awkward.** Found writing these three features or the draft's others:

- `int` and `double` don't mix (`1 - 1.0` is a type error) and `int / int` truncates. The
  core's `mobility` is `(mine - theirs) / 5`; in CEL that silently becomes integer division
  unless written `double(mine - theirs) / 5.0`.
- No `sum`, fold or `distinct` in the standard library. Counting works (`size(filter)`);
  summing does not, so `centre` (attackers summed over four squares) has to be unrolled by
  hand, and `own_pawns`' doubled-pawn part (pawns minus distinct files) has no direct form.
- No ranges: iterating files needs the literal `[0, 1, 2, 3, 4, 5, 6, 7]`, and there is no
  primitive yet to turn a file and rank back into a square.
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
- `pos` is implicit: a def sees the position its caller is measuring. Packs that compare two
  positions (before and after a move) will need it as an explicit parameter.
- A def can't be named after a primitive or a CEL built-in, and a parameter can't be `pos`.

Functions were chosen over expansion because the type-checker sees each def once with its
declared types (so errors point at the def, not at every call site), and because every CEL
runtime can register a function; an AST-rewriting expander would have to be rebuilt per
runtime.

## Errors

| Code           | When                                                                                               |
| :------------- | :------------------------------------------------------------------------------------------------- |
| `invalid_pack` | The YAML, the schema, a type check or a def's name or order is wrong.                              |
| `invalid_fen`  | An example or a measured position is not a valid FEN (`primitives.md`).                            |
| `eval_error`   | A primitive or def got a value outside its type, a field of `null` was read, a side has two kings. |
