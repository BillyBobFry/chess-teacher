# Drift checks for a survey

Each check is something the code can be tested for, with commands that find candidates on the
current `origin/main`. Run them fresh every survey, from the survey's worktree (`SKILL.md`);
confirm each hit by reading the code before it becomes an item, and check the items you were
given before filing it. "Not drift" notes are standing decisions: don't file those again.

## 1. Platform code leaking into `packages/core` by indirect routes

The ESLint rule in `eslint.config.js` bans Node built-in imports and the globals `window`,
`document`, `process`, `require`, `Buffer`, `fetch` and `localStorage` in
`packages/core/src`. It does not catch other globals, new dependencies or workspace imports.

```sh
git grep -nwE 'globalThis|self|navigator|Worker|performance|setTimeout|setInterval|crypto|console|structuredClone|TextEncoder|Intl' -- packages/core/src
git grep -nE 'import\.meta|from "@chess-teacher/' -- packages/core/src
node -e 'console.log(require("./packages/core/package.json").dependencies)'
```

Not drift: `packages/core` depending on `chess.js` and `@chess-teacher/board` (the shared board,
documented in `docs/architecture.md`).

## 2. The server doing engine or teaching work (D4)

`apps/api` may use the core to read saved state (legality, facts for the coach, outcomes), not
to analyse or create lessons, and never runs an engine.

```sh
git grep -n '@chess-teacher/engine' -- apps/api/src          # devDependency for tests only
git grep -nwE 'diagnose|detectMistake|userMove|opponentMove|startUserTurn|verifyLesson|UciEngine|MaiaEngine|analyseGame' -- apps/api/src
git grep -nE 'from "@chess-teacher/core"' -- apps/api/src   # read each import: saved state and coach facts only
```

## 3. The web app re-deriving teaching facts or formatting chess itself

Lesson facts come from the core (`facts`, `diagnosisFacts`, `lessonMove`, `playedLine`), words
from `@chess-teacher/lesson-text` and `apps/web/src/lib/moves.ts`, FEN fields from the core's
`plyOf`, `fullmoveOf`, `turnOf` (`packages/core/src/game.ts`).

```sh
git grep -nE 'split\(" "\)\[' -- apps packages tools
git grep -nE 'new Chess\(|from "chess.js"' -- apps/web/src
git grep -nE '\.(source|mistake|feature|kind|awaits) ===' -- apps/web/src
```

Not drift: the board and move list using chess.js `Move` directly (`Board.tsx`,
`lib/moves.ts`), the UI's own representation; FEN parsed by hand in `apps/web/scripts/smoke.ts`,
a test script.

## 4. Controls that bypass `apps/web/src/ui/`

`eslint/ui-components.js` catches raw `<button>`, `<input>`, `<select>`, `<textarea>`,
`<dialog>` and `react-aria-components` imports in `.tsx` outside `ui/`, and arbitrary colour
utilities. It does not catch click handlers on other elements or hand-made roles.

```sh
git grep -nE 'role="(button|checkbox|dialog|menu|tab|radio)"|tabIndex=|onKeyDown=' -- 'apps/web/src/**/*.tsx' ':!apps/web/src/ui/**'
git grep -nE '<(div|span|li|td)[^>]*onClick=' -- 'apps/web/src/**/*.tsx' ':!apps/web/src/ui/**'
```

Not drift: the board's keyboard grid (`apps/web/src/components/Board.tsx`), which
`docs/design/components.md` names as the exception, and `tabIndex={-1}` on headings that are
focus targets, not controls. Read `components.md` before filing anything here.

## 5. User-visible strings outside the catalogue

`eslint/ui-text.js` sees JSX text and a few attributes only. Strings built in hooks, helpers
and `.ts` files, toasts, `document.title`, thrown errors shown to the player and `Intl`
formatters without `getLocale()` are left to review (`docs/design/README.md`).

```sh
git grep -nE '"[A-Z][a-z]+ [a-z][^"]*"' -- 'apps/web/src/**/*.ts' 'apps/web/src/**/*.tsx' ':!apps/web/src/paraglide/**'
git grep -nE 'Intl\.[A-Za-z]+\(' -- apps/web/src packages/lesson-text/src
git grep -nE 'c\.json\(\{ *error: *"[A-Z]' -- apps/api/src       # errors must be codes
```

Not drift: comments, `console.error` text, and worker errors that reach the player only as a
catalogue error message (`apps/web/src/api/errors.ts`). The landing page (`apps/web/landing/`)
is a known gap listed in `docs/design/ux-principles.md`; don't file it again.

## 6. One concept, two names across layers

Pin the vocabulary in `GLOSSARY.md`. Trace each term through core, lesson-text, contract, API,
web and `tools/sim`:

```sh
git grep -nwiE 'principle|concept|idea|factor|feature' -- apps/api/src packages/contract/src apps/web/src/components | grep -v paraglide
git grep -nwE 'weak|weakened' -- packages/core/src apps/web/src/engine
```

Compare what you find with the glossary's Notes column, which records the known double names.
The recordings key the opponent's calls `weak` (`tools/sim/test/games.ts`): recorded data, never
edit it. The word "idea" in the coach's prompt (`apps/api/src/explain.ts`) is content. A rename
that would change a key saved in stored JSON (a saved game) is T1; a catalogue key rename is T0
(`tiers.md`).

## 7. Teaching logic in the engine adapters or the contract

`packages/engine` translates UCI and Maia; `packages/contract` declares shapes and depends on
`zod` only.

```sh
git grep -nE 'from "@chess-teacher/core"' -- packages/engine/src
git grep -nE '^export (async )?function|=> *\{' -- packages/contract/src
git grep -nE '^export const [A-Za-z]+ = (<[^>]*>)?\(' -- packages/contract/src   # arrow functions, which the first grep misses
node -e 'console.log(require("./packages/contract/package.json").dependencies)'
```

Not drift: the engine importing core types, `MATE_SCORE` and `Game` (for Maia's move
legality). Small predicates over the contract's own types and strings, which William allows
(2026-12-06): `isRuleId`, `isImportedSource`, `isImportedGame` and `isUsername`. Also the OpenAPI
generator in `packages/contract/src/openapi.ts` (`buildOpenApi` and its table of routes, D9,
ARCH-067), which turns the contract's own schemas into `docs/spec/openapi.json`. Any other
function that decides what a lesson teaches, or that is not a predicate over the contract's
own types, is drift.

## 8. Duplicated helpers and types across packages and `tools/sim`

Search `packages/core/src` and `apps/web/src/lib` before adding a helper (`AGENTS.md`).

```sh
git grep -nE '^(export )?(async )?function [a-zA-Z]+' -- packages apps tools | awk -F'function ' '{print $2}' | cut -d'(' -f1 | cut -d'<' -f1 | sort | uniq -d
git grep -nE '^export (interface|type) [A-Za-z]+' -- packages apps | awk '{print $3}' | sort | uniq -d
```

Not drift, or not without asking: a type declared in both the core and the contract
(`GameOutcome`, `RevealState`): the contract depends on `zod` only, so both copies are
deliberate; ask before merging them. `detailText` and `triggerText` in both
`packages/lesson-text` and `tools/sim/src/prototype-text.ts` are on purpose (check 9). The claim
lookup `find` duplicated inside frozen files may only be lifted verbatim (`frozen-code.md`). The
material balance written out inline in `claims.ts`, `lessons.ts` and `session.ts` is inside
frozen bodies: leave it.

## 9. Leftovers of the removed Python prototype

The prototype was removed in "Remove the Python prototype (#17)". Not leftovers, and must stay:
`pyRound` (`packages/core/src/explain.ts`), python-chess's game-over and ply rules
(`packages/core/src/game.ts`), the tie-break in `lessons.ts`, `scoreValue`'s mate convention
(`packages/engine/src/uci.ts`) and `tools/sim/src/prototype-text.ts`: they keep the frozen
fixtures exact. Python under `tools/maia/` and `tools/sim/bench/` is current tooling.

```sh
git grep -nE 'prototype/|\.py\b|python' -- ':!tools/maia' ':!tools/sim/bench' ':!reports' ':!*.json'
```

Look for paths, commands or docs that assume `prototype/` still exists, and for code whose only
reason was parity with tests that no longer exist. Not drift: the parity notes above, Maia's
and the bench's Python tooling, and history in `docs/architecture.md`.

## 10. Dead exports

```sh
for f in packages/*/src/*.ts apps/api/src/*.ts apps/web/src/lib/*.ts; do
  for name in $(grep -oE '^export (async )?(function|const|class|interface|type) [A-Za-z_][A-Za-z0-9_]*' "$f" | awk '{print $NF}'); do
    n=$(git grep -lw "$name" -- packages apps tools ":!$f" | grep -v '/index.ts$' | wc -l)
    [ "$n" -eq 0 ] && echo "$f $name"
  done
done
```

This lists exports no other file uses. Most only need `export` dropped; types in exported
signatures and a package's public names may stay. Used only by tests is not dead. Dropping
`export` from a frozen declaration is allowed. `saved.ts` names fields that are gone from
`SessionState` and `TeachingConfig` on purpose, to drop them from old saves. The classical
check stays frozen even though live play does not call it (see `frozen-code.md`).

## 11. Test and fixture duplication

```sh
git grep -nE 'detectMistake\(' -- '*.test.ts'
git grep -nE 'new RecordedEngine\(' -- packages apps tools
```

Hand-built feature lessons through `detectMistake` repeated across test files are candidates
for a shared helper. `RecordedEngine` should be built in one place (`tools/sim/test/games.ts`,
whose `enginesFor` other tests import). Never move or rewrite the recorded data itself.

## 12. Large files with several responsibilities

```sh
git ls-files '*.ts' '*.tsx' ':!**/paraglide/**' | xargs wc -l | sort -n | tail -15
```

Tests and scripts aside, read the largest for more than one responsibility. A split of a frozen
file is a move (prove it); `session.ts` mixes frozen trigger flow with T0 rewind, take-back and
save upgrades.

## 13. Untrusted boundaries without Zod, and Zod over our own data

`AGENTS.md`: Zod at API requests and responses, env vars and LLM output; not over our own
database or between our own functions.

```sh
git grep -nE 'from "zod"' -- apps packages
git grep -nE 'JSON\.parse\(' -- apps/api/src apps/web/src
```

## 14. Docs that no longer match the code

Docs are William's: file a `guidance` item, never edit them. Compare `docs/architecture.md`
(§5's event kinds, §7's data model, §11's tests), `docs/concept.md`, `docs/lesson-core-design.md`
and `README.md` with the code they describe:

```sh
git log --oneline -20 -- docs README.md                      # when each doc last changed
git log --oneline --since="$(git log -1 --format=%cI -- docs/architecture.md)" -- packages apps | head -30
```

## Content: never reworded

The LLM prompts (`SYSTEM_PROMPT`, `DIAGNOSIS_PROMPT`, `MISTAKE_DESCRIPTION` in
`apps/api/src/explain.ts`), the lesson-text renderer and the catalogue decide what players are
taught. Code may move around them; a wording problem is a `finding`.
