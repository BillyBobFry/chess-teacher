# Drift checks for a survey

Each check is something the code can be tested for, with a command to start from and what it
found on `origin/main`: the "Found" of checks 1, 3, 7, 8 and 13 on `21e447d` (ARCH-048,
2026-12-06), the others on `270abc3` (ARCH-068, 2026-12-07). The commands find
candidates; confirm each one by reading the code before it becomes a backlog item. Known instances are starting points, not items:
check they are still true, and check the backlog before adding them.

## 1. Platform code leaking into `packages/core` by indirect routes

The ESLint rule in `eslint.config.js` bans Node built-in imports and the globals `window`,
`document`, `process`, `require`, `Buffer`, `fetch` and `localStorage` in
`packages/core/src`. It does not catch other globals, new dependencies or workspace imports.

```sh
git grep -nwE 'globalThis|self|navigator|Worker|performance|setTimeout|setInterval|crypto|console|structuredClone|TextEncoder|Intl' -- packages/core/src
git grep -nE 'import\.meta|from "@chess-teacher/' -- packages/core/src
node -e 'console.log(require("./packages/core/package.json").dependencies)'   # chess.js and @chess-teacher/board
```

Found: nothing. `packages/core/package.json` depends on `chess.js` and `@chess-teacher/board`
(the shared board, documented in `docs/architecture.md:74`).

## 2. The server doing engine or teaching work (D4)

`apps/api` may use the core to read saved state (legality, facts for the coach, outcomes), not
to analyse or create lessons, and never runs an engine.

```sh
git grep -n '@chess-teacher/engine' -- apps/api/src          # devDependency for tests only
git grep -nwE 'diagnose|detectMistake|userMove|opponentMove|startUserTurn|verifyLesson|UciEngine|MaiaEngine' -- apps/api/src
```

Found on `270abc3` (2026-12-07): nothing; neither command matches, and `analyseGame` is not in
`apps/api/src`. The API's core imports read saved state or give the coach facts: in
`apps/api/src/app.ts`, `Game`, `isGameFen` and `variationSan` (`checkGame` :182), `facts`,
`diagnosisFacts`, `playedLine`, `upgradeSession`, `PLAYED_AHEAD_MS`, `practiceBatch` and
`schedulePractice`; `gameOutcome`, `reviewLessons`, `reviewTree` and `rewindsOf` in
`progress.ts`; `isPractisable` and `practiceHistory` in `practice.ts`; `Position` and
`squareName` in `explain.ts`.

## 3. The web app re-deriving teaching facts or formatting chess itself

Lesson facts come from the core (`facts`, `diagnosisFacts`, `lessonMove`, `playedLine`), words
from `@chess-teacher/lesson-text` and `apps/web/src/lib/moves.ts`, FEN fields from the core's
`plyOf`, `fullmoveOf`, `turnOf` (`packages/core/src/game.ts`).

```sh
git grep -nE 'split\(" "\)\[' -- apps packages tools
git grep -nE 'new Chess\(|from "chess.js"' -- apps/web/src
git grep -nE '\.(source|mistake|feature|kind|awaits) ===' -- apps/web/src
```

Found: FEN fields parsed by hand in `packages/engine/src/maia.ts:41` (`turnOf` exists) and in
`tools/sim/src/bench/build-items.ts:93` (`fen.split(" ")`); the web uses `turnOf` (`MoveList.tsx`).
The reveal's "missed material" (ARCH-021) and the web's FEN parsing (ARCH-007) are gone. The
board and move list use chess.js `Move` directly (`Board.tsx`, `lib/moves.ts`); that is the UI's
own representation, not drift by itself. `apps/web/scripts/smoke.ts:189` parses by hand: a test
script.

## 4. Controls that bypass `apps/web/src/ui/`

`eslint/ui-components.js` catches raw `<button>`, `<input>`, `<select>`, `<textarea>`,
`<dialog>` and `react-aria-components` imports in `.tsx` outside `ui/`, and arbitrary colour
utilities. It does not catch click handlers on other elements or hand-made roles.

```sh
git grep -nE 'role="(button|checkbox|dialog|menu|tab|radio)"|tabIndex=|onKeyDown=' -- 'apps/web/src/**/*.tsx' ':!apps/web/src/ui/**'
git grep -nE '<(div|span|li|td)[^>]*onClick=' -- 'apps/web/src/**/*.tsx' ':!apps/web/src/ui/**'
```

Found on `270abc3` (2026-12-07): the board's keyboard grid
(`apps/web/src/components/Board.tsx:269`, `:283`), which `docs/design/components.md` names as
the exception, and `tabIndex={-1}` on the import's headings (`ImportGames.tsx:339`, `:532`,
`ImportResults.tsx:78`): focus targets, not controls. No click handler on a `div`, `span`, `li`
or `td`. Read `components.md` before filing anything here.

## 5. User-visible strings outside the catalogue

`eslint/ui-text.js` sees JSX text and a few attributes only. Strings built in hooks, helpers
and `.ts` files, toasts, `document.title`, thrown errors shown to the player and `Intl`
formatters without `getLocale()` are left to review (`docs/design/README.md`).

```sh
git grep -nE '"[A-Z][a-z]+ [a-z][^"]*"' -- 'apps/web/src/**/*.ts' 'apps/web/src/**/*.tsx' ':!apps/web/src/paraglide/**'
git grep -nE 'Intl\.[A-Za-z]+\(' -- apps/web/src packages/lesson-text/src
git grep -nE 'c\.json\(\{ *error: *"[A-Z]' -- apps/api/src       # errors must be codes
```

Found on `270abc3` (2026-12-07): comments, `console.error` text (`Practice.tsx:57`, `:234`,
`engines.ts:57`) and one worker error (`maia.worker.ts:45`), which reaches the player only as
the catalogue's `error_opponent_load` or `error_generic` (`apps/web/src/api/errors.ts`). Every
`Intl` formatter takes `getLocale()` or a locale passed in; no API error is English text. The
landing page (`apps/web/landing/`) is a known gap listed in `docs/design/ux-principles.md`;
don't file it again.

## 6. One concept, two names across layers

Pin the vocabulary in `GLOSSARY.md` (seed in `backlog-formats.md`). Trace each term through
core, lesson-text, contract, API, web and `tools/sim`:

```sh
git grep -nwiE 'principle|concept|idea|factor|feature' -- apps/api/src packages/contract/src apps/web/src/components | grep -v paraglide
git grep -nwE 'weak|weakened' -- packages/core/src apps/web/src/engine
```

Found on `270abc3` (2026-12-07): progress counts principles, concepts and pack rules in one
list called `principles` (`ProgressResponse`, `PrincipleProgress` and `PrincipleSource` in
`packages/contract/src/index.ts:485` to `:518`); the API no longer calls it an `idea` (that word
is left only in the coach's prompt, `apps/api/src/explain.ts:215`, content). A measured feature
(`FeatureName`, `packages/core/src/features.ts:207`) is a "factor" in lesson text (`factorText`,
`packages/lesson-text/src/index.ts:152`) and the LLM facts. `Engines.weak` is gone: `Engines` is
`analyst`, `opponent` and `rules` (`packages/core/src/engine.ts:55`), but the recordings still
key the opponent's calls `weak` (`tools/sim/test/games.ts:36`, recorded data: never edit it).
"Trigger" means both the `triggered` status (revealed) and
the `Trigger` record of what happened (`packages/core/src/text.ts:51`); diagnosed lessons call
the condition `awaits`. "Line" means both a line of play (`SessionState.line`, `Branch`) and an
engine line (`userLine`, `bestLine`, `LineOutcome`). "Kind" is both `LessonKind` and
`MistakeKind`. A rename that would change saved JSON or a catalogue key is T1 (`tiers.md`).

## 7. Teaching logic in the engine adapters or the contract

`packages/engine` translates UCI and Maia; `packages/contract` declares shapes and depends on
`zod` only.

```sh
git grep -nE 'from "@chess-teacher/core"' -- packages/engine/src
git grep -nE '^export (async )?function|=> *\{' -- packages/contract/src
git grep -nE '^export const [A-Za-z]+ = (<[^>]*>)?\(' -- packages/contract/src   # arrow functions, which the first grep misses
node -e 'console.log(require("./packages/contract/package.json").dependencies)'
```

Found: the engine imports core types, `MATE_SCORE` and `Game` (for Maia's move legality,
`packages/engine/src/maia.ts:12`); no teaching logic. The contract holds four small predicates over its own types and strings,
which William allows (2026-12-06): `isRuleId`, `isImportedSource`, `isImportedGame` and `isUsername`
(`packages/contract/src/index.ts`), the first three used by both the server and the web, `isUsername` by the web only. Nothing else: a
function that decides what a lesson teaches, or that is not a predicate over the contract's own
types, is drift.

## 8. Duplicated helpers and types across packages and `tools/sim`

Search `packages/core/src` and `apps/web/src/lib` before adding a helper (`AGENTS.md`).

```sh
git grep -nE '^(export )?(async )?function [a-zA-Z]+' -- packages apps tools | awk -F'function ' '{print $2}' | cut -d'(' -f1 | cut -d'<' -f1 | sort | uniq -d
git grep -nE '^export (interface|type) [A-Za-z]+' -- packages apps | awk '{print $3}' | sort | uniq -d
```

Found: the claim lookup `find` in `packages/core/src/reveals.ts:25`, `concepts.ts:91` (frozen
files: lift verbatim only) and a variant in `tools/sim/src/bench/teacher-next.ts:32`;
`GameOutcome` in `packages/core/src/session.ts` and `packages/contract/src/index.ts` and
`RevealState` in `packages/core/src/find-cause.ts` and the contract (the contract depends on `zod`
only, so both are deliberate: ask before merging them); the recorded-game replay loop in both
`tools/sim/test/games.ts` and `apps/api/test/api.test.ts`. `detailText` and `triggerText` exist in
both `packages/lesson-text` and `tools/sim/src/prototype-text.ts` on purpose (check 9). The
material balance written out inline in `claims.ts`, `lessons.ts` and `session.ts` is inside
frozen bodies: leave it. Gone since `0c2a6da`: `ExplanationParts` in two files (ARCH-003), the
second `sanToUci` (ARCH-008) and the web's re-export of `RevealState`.

## 9. Leftovers of the removed Python prototype

The prototype was removed in "Remove the Python prototype (#17)". Not leftovers, and must stay:
`pyRound` (`packages/core/src/explain.ts:29`), python-chess's game-over and ply rules
(`packages/core/src/game.ts`), the tie-break at `lessons.ts:325`, `scoreValue`'s mate convention
(`packages/engine/src/uci.ts:43`) and `tools/sim/src/prototype-text.ts`: they keep the frozen
fixtures exact. Python under `tools/maia/` and `tools/sim/bench/` is current tooling.

```sh
git grep -nE 'prototype/|\.py\b|python' -- ':!tools/maia' ':!tools/sim/bench' ':!reports' ':!*.json'
```

Look for paths, commands or docs that assume `prototype/` still exists, and for code whose only
reason was parity with tests that no longer exist.

Found on `270abc3` (2026-12-07): nothing. 18 lines outside `docs/gardener`: the parity notes
that must stay (python-chess in `packages/core/src/board.ts:34`, `game.ts:4`, `:28`, `:118`,
`packages/engine/src/uci.ts:40`, `:57` and two tests; the tie-break is now at `lessons.ts:369`),
Maia's and the bench's Python tooling (`apps/web/scripts/fetch-maia.mjs:3`,
`packages/engine/src/maia.ts:8`, its test, `tools/sim/src/bench/select-items.ts:104`), history
in `docs/architecture.md:182` and `:458`, and this file and `frozen-code.md`. Nothing assumes
`prototype/` exists.

## 10. Dead exports

```sh
for f in packages/*/src/*.ts apps/api/src/*.ts apps/web/src/lib/*.ts; do
  for name in $(grep -oE '^export (async )?(function|const|class|interface|type) [A-Za-z_][A-Za-z0-9_]*' "$f" | awk '{print $NF}'); do
    n=$(git grep -lw "$name" -- packages apps tools ":!$f" | grep -v '/index.ts$' | wc -l)
    [ "$n" -eq 0 ] && echo "$f $name"
  done
done
```

This lists exports no other file uses: 43 on `270abc3` (2026-12-07), all types in exported
signatures or a package's public names (the contract's `GAME_SOURCES`, `FETCH_SERVICES`,
`API_ERROR_CODES` and, new with ARCH-067, `openapi.ts`'s `BodyName`, `ResponseName`, `ApiRoute`
and `OpenApiDocument`; the pack's `PRIMITIVES`, `DEF_TYPES`, `RULE_OUTCOMES`, `CAPABILITIES`).
No dead function. Most only need `export` dropped; a package's public types may stay. Used only by tests is not dead. Dropping `export` from a
frozen declaration is allowed. `Engines.classical`, `TeachingConfig.verifyStrategic` and
`SessionState.unverified` went with ARCH-014 (D14); only `saved.ts` still names the last two, to
drop them from old saves. The classical check itself stays frozen (see `frozen-code.md`).

## 11. Test and fixture duplication

```sh
git grep -nE 'detectMistake\(' -- '*.test.ts'
git grep -nE 'new RecordedEngine\(' -- packages apps tools
```

Found on `270abc3` (2026-12-07): hand-built feature lessons through `detectMistake` in 11
places: `packages/core/test/core.test.ts:58`, `:396`, `:771`, `packages/core/test/practice.test.ts:34`,
`tools/sim/test/resume.test.ts:46`, `tools/sim/test/takeback.test.ts:94`,
`apps/api/test/api.test.ts:123`, and the web tests `explanation-lead.test.ts:10`,
`full-strength.test.ts:11`, `redo-stack.test.ts:116`, `replay-lessons.test.ts:24`. The replay
set-up is in one place now: `RecordedEngine` is built only in `tools/sim/test/games.ts:35`, `:36`,
whose `enginesFor` the API tests import. Never move or rewrite the recorded data itself.

## 12. Large files with several responsibilities

```sh
git ls-files '*.ts' '*.tsx' ':!**/paraglide/**' | xargs wc -l | sort -n | tail -15
```

On `270abc3` (2026-12-07) the largest source files (tests and scripts aside) are
`packages/core/src/session.ts` (894, ARCH-064), `claims.ts` (766), `apps/api/src/app.ts` (739),
the lesson-text renderer (684), `packages/contract/src/openapi.ts` (661),
`apps/web/src/components/ImportGames.tsx` (639, down from 761 with ARCH-063),
`packages/contract/src/index.ts` (597), `Practice.tsx` (558), `apps/web/src/lib/import.ts` (542)
and `lessons.ts` (492). The largest of all are tests and the smoke: `apps/api/test/api.test.ts`
(2168), `apps/web/scripts/smoke.ts` (1531), `packages/core/test/core.test.ts` (1105). A split of
a frozen file is a move (prove it); `session.ts` mixes frozen trigger flow with T0 rewind,
take-back and save upgrades.

## 13. Untrusted boundaries without Zod, and Zod over our own data

`AGENTS.md`: Zod at API requests and responses, env vars and LLM output; not over our own
database or between our own functions.

```sh
git grep -nE 'from "zod"' -- apps packages
git grep -nE 'JSON\.parse\(' -- apps/api/src apps/web/src
```

Found: nothing. Env vars (`readEnv`, `apps/api/src/env.ts:101`), the LLM's output (`parseParts`,
`apps/api/src/explain.ts:133`, through `ExplanationPartsSchema`) and requests are Zod now
(ARCH-005, ARCH-003); the contract's responses are Zod schemas.

## 14. Docs that no longer match the code

Docs are William's: file a `guidance` item, never edit them.

Found on `270abc3` (2026-12-07): the four drifts listed on `0c2a6da` are gone. D14 and §14 say
the classical check is superseded by diagnosis, and `docs/concept.md` says so too;
`docs/lesson-core-design.md` no longer says "Not yet built"; §11 and `README.md` (Tests) say the
recordings hold engine calls and state, not lessons; §7 says the server does not check a
lesson's facts, and its data model has Better Auth's `user` and lessons inside `games.state`;
§5's `GameEvent` kinds match `GameEventKind` (`packages/core/src/session.ts:129`). Still open:
ARCH-046 (`README.md`'s status says nothing of game import or practice).

## Content: never reworded

The LLM prompts (`SYSTEM_PROMPT`, `DIAGNOSIS_PROMPT`, `MISTAKE_DESCRIPTION` in
`apps/api/src/explain.ts`), the lesson-text renderer and the catalogue decide what players are
taught. Code may move around them; a wording problem is a `finding`.
