# Architecture ledger

One entry per gardener run, newest last. Never rewrite an old entry.

## 2026-11-27: survey

- **Base:** origin/main 7f729e3; branch `claude/gardener-survey-2026-11-27`; PR #24

- **Frozen list:** changed since the skill's reference (`0c2a6da`):
  - `packages/core/src/diagnose.ts:58`: `isMate` now calls `balanceOf` in
    `packages/core/src/engine.ts:15` (7b12c99), which uses `MATE_BAND` (`engine.ts:6`). Same
    result for every score, but `balanceOf` and `MATE_BAND` are now inside frozen detection and
    also drive the balance-of-power display. Filed as ARCH-013.
  - `packages/core/src/session.ts` moved down 3 lines (version 6, `Branch.scores`):
    `activeLesson` :170, `chanceStillOpen` :195, `startUserTurn` :212, `userMove` :244 (the
    "fixed" check :261 to :270, superseding :272 to :287, `diagnose` and credit assignment
    :289 to :316), `opponentMove` :321, `hasLanded` :340, `checkConsequences` :344,
    `sendWaitingToReview` :378.
  - Every other frozen symbol is where the reference puts it. No new path creates or reveals
    lessons; `userMove`, `opponentMove` and `startUserTurn` call what they did.
- **Skipped (open PRs):** none: `gh pr list --state open` returned no PRs.
- **Did:** first survey; created `docs/gardener/` (`BACKLOG.md`, `GLOSSARY.md`, this ledger; no
  ADRs yet, as William has decided nothing in a session). Started at
  `packages/core/src/session.ts` (read in full, with the frozen entry points it calls), then traced each glossary
  term through core, lesson-text, contract, API, web and `tools/sim`, and ran drift checks 1 to 14. `apps/web/src` and the docs were also read in full by two read-only passes; their findings
  were checked against the code before filing. Added ARCH-001 to ARCH-026:
  - refactor: 001, 003, 005 to 011, 017 to 019, 021 to 024, 026
  - tests-first: 004, 020
  - bug: 002, 025
  - guidance: 012, 013, 015, 016
  - decision: 014
- **Proven:** no source changes; `pnpm exec prettier --check .` passes; `git status` shows changes
  under `docs/gardener/` only.
- **Left deliberately:**
  - Known items the skill already lists: the emoji icons (UX-31 known gap), the landing page, the
    board's keyboard grid, `pyRound` and the other prototype-parity rules (check 9), the material
    balance written inline in frozen bodies, chess.js `Move` as the UI's move type.
  - `GameOutcome` declared in both the core and the contract (`packages/core/src/session.ts:404`,
    `packages/contract/src/index.ts:84`): the contract depends on `zod` only, so it may be
    deliberate; not filed until William says.
  - Hand-built feature lessons through `detectMistake` in four test files (check 11): they test
    the older lesson path, which saved games still hold.
  - `apps/api/src/vercel.ts` has a default export, which Vercel's function entry needs.
  - Smaller web notes from the read-only pass, not filed: `ARROW` (`Board.tsx:14`) and
    `MOVE_ARROW` (`MoveButton.tsx:13`) colour the player's move differently on two boards
    (possibly deliberate: ask before filing); `AiExplanation.tsx` exports `LessonExplanation`;
    `Review.tsx:62` names a local `lineMoves` like the `lib/moves.ts` function; `playedLine`
    computed twice at `Reveal.tsx:111`, `:112`; casts in `game/storage.ts:38`, `:56`, `:97` and
    `Principle.tsx:113`; `!` on `lessons.find` at `App.tsx:408`, `useGame.ts:300`, `:383`.
  - `apps/api/src/explain.ts:136` casts the Anthropic client with `as unknown as LlmClient`; left
    with ARCH-003's area, not filed.
- **Bugs seen:** ARCH-002 (feedback stores "null" for a lesson with no concept), ARCH-025 (the
  progress page has no retry). ARCH-014 also notes that `near-miss.ts` and `audit-real-games.ts`
  always report 0 unverified lessons and `validate-lessons.ts` reports nothing for current games.

## 2026-11-27: decision ARCH-001

- **Base:** origin/main 7f729e3; branch `claude/gardener-survey-2026-11-27`; PR #24
- **Frozen list:** unchanged from the survey entry above
- **Skipped (open PRs):** none
- **Did:** William decided the word for ARCH-001 in session: "principle" is the umbrella, and the
  two kinds of id are told apart by source (`"features"`, `"diagnosis"`). Recorded as ADR 0001;
  ARCH-001's proposed move and the glossary's principle rows updated. ARCH-001 stays `proposed`:
  the word is decided, shipping it is not yet approved.
- **Proven:** docs only; `pnpm exec prettier --check .` passes.
- **Left deliberately:** the `free_material` id shared by a principle and a concept (noted in
  the ADR as open).
- **Bugs seen:** none

## 2026-11-27: tend ARCH-001

- **Base:** origin/main 6e1427c; branch `claude/gardener-arch-001-principle`; PR #25
- **Frozen list:** unchanged from the survey entry: no commits to `packages`, `apps` or `tools`
  since 7f729e3. This item touches no frozen file.
- **Skipped (open PRs):** none
- **Did:** "principle" is the umbrella for what progress counts (ADR 0001). The contract's
  `PrincipleKind = "principle" | "concept"` became `PrincipleSource = "features" | "diagnosis"`, and
  `PrincipleProgress.kind` became `source`. The API's `ideaOf`, `isIdea` and `byIdea` became
  `principleOf`, `isPrinciple` and `byPrinciple`, and its route became
  `/api/me/progress/:source/:id`. The web router's principle route carries `source`, and maps it to
  the unchanged page URLs (`/app/progress/principle/:id`, `/app/progress/concept/:id`). 74 non-test
  lines added and 58 removed, across 11 files; no moves. `App.tsx` and `PastGame.tsx` were call
  sites the survey hadn't listed.
- **Proven:** `pnpm check` passes, before (on 6e1427c) and after: 15 test files, 150 tests, none
  skipped. `pnpm exec prettier --check .` passes. `pnpm smoke` passes, including the progress page
  and a principle's lessons, whose URL it checks. In the browser pane against the production
  build, with a test account and a replayed recorded game: the progress page and a principle page
  in light and dark, the principle page's URL unchanged and reloadable, no console errors; the API
  returns `source` and 404s the old `concept` segment. Recordings untouched (`git diff --name-only`
  over `tools/sim/fixtures`, `tools/sim/games` and `packages/engine/test/fixtures` prints nothing).
  No frozen file touched, so no declaration proof was needed. The test changes are the renamed
  field and the API's new path segments (`features`, `diagnosis`), with the same assertions.
- **Left deliberately:** the coach prompt's use of "idea" (`apps/api/src/explain.ts:224`), which is
  content; the `free_material` id shared by a principle and a concept (open in ADR 0001).
- **Bugs seen:** none new.

## 2026-11-28: survey

- **Base:** origin/main ea03d9c; branch `claude/gardener-survey-2026-11-28`; PR #27
- **Frozen list:** unchanged from the 2026-11-27 survey entry: `git log 7f729e3..origin/main`
  touches nothing in `packages/core/src`, `packages/engine/src`, `packages/lesson-text` or `tools`,
  and every frozen symbol re-derives to the line that entry gives. No new path creates or reveals
  lessons. ARCH-013 (`balanceOf` in `isMate`) still stands.
- **Skipped (open PRs):** none: the GitHub API lists no open PRs.
- **Did:** started at `packages/core/src/session.ts` (unchanged since the last survey, so read for
  the frozen entry points only), then followed the five commits since 7f729e3 (ARCH-001, the line
  popover in e617b12, the Lucide icon buttons in 5d6b186 and their guidance in ea03d9c) and traced
  the glossary terms they touch. Reran drift checks 3, 4, 5, 8 and 10 on `apps/web` and the API.
  - Added ARCH-027 (refactor, T1), ARCH-028 (refactor, T0), ARCH-029 (refactor, T1).
  - Updated the evidence of ARCH-002 (still true), ARCH-023 (line numbers moved) and ARCH-024 (a
    third copy of the spoken move label).
  - Glossary: the principle rows now say what ARCH-001 shipped (`PrincipleSource`, `principleOf`);
    the move and engine line rows name `placeMoves`, `MovePart` and `LineButton`.
- **Proven:** no source changes. The checkout had no `node_modules` and pnpm's corepack shim
  failed to start, so prettier ran as `npx prettier@3.10.1` (the lockfile's version, with the
  repo's `.prettierrc.json`): `--check .` passes. `git status` shows changes under
  `docs/gardener/` only.
- **Left deliberately:**
  - The ⚠ ⏳ ✓ glyphs in the reveal and lesson rows: `docs/design/ux-principles.md` now lists them
    as a known UX-31 gap.
  - The fake LLM's English sample now quoting the engine's line (`apps/api/src/explain.ts:390`):
    a known UX-32 gap, and development only.
  - `MovePart` and `KnownMoves` show as exports no other file names (drift check 10), but they are
    the return types of exported functions, so they stay exported.
  - `Popover`'s new optional `size` defaults to `small`, which every caller but `LineButton`
    wants: fine under UX-37.
- **Bugs seen:** none new.
- **Rebased:** onto origin/main c0a6cb6 on 2026-11-29, after the 2026-11-29 survey and the tends
  it lists had merged; main's text wins wherever both runs wrote. ARCH-027 to ARCH-029 are added
  with their evidence re-checked on c0a6cb6 (all three still hold; line numbers refreshed).
  ARCH-002's and ARCH-023's evidence notes are kept, with current anchors. The ARCH-024 note is
  dropped: ARCH-024 shipped on 78c4793 and its entry already records the third spoken-label
  copy. The `## ARCH-025` heading this branch had lost is back (main's text). Glossary: only the
  principle, concept and principle-id rows' ARCH-001 wording, the engine line row's line popover
  (ARCH-028) and the move row's `MovePart` and `LineButton` are taken from this run, with anchors
  rechecked on c0a6cb6; everything else in those rows, and every other row, is main's.

## 2026-11-28: tend ARCH-011

- **Base:** origin/main ea03d9c; branch `claude/gardener-arch-11-lesson-kinds`; PR #28
- **Frozen list:** unchanged from the 2026-11-27 survey entry: no commits to
  `packages/core/src` or `packages/engine/src/eval-trace.ts` since 7f729e3, and every frozen
  symbol is where that entry puts it. This item touches no frozen file; it imports the core's
  `CONSEQUENCE`, `MISSED_CHANCE` and `MATE_FEATURE` (`packages/core/src/lessons.ts:21` to `:24`)
  without changing them.
- **Skipped (open PRs):** none: the only open PR, #27 (survey 2026-11-28), touches
  `docs/gardener/` only and leaves ARCH-011's entry as it is. Both append to this ledger, so
  whichever merges second needs a rebase.
- **Did:** William approved ARCH-011 in session and chose no alternative, so it took the proposed
  move: the web app names a lesson kind with the core's constants. `"consequence"` became
  `CONSEQUENCE` in `Reveal.tsx` (three sites), `Explanation.tsx`, `LessonRow.tsx` and
  `useGame.ts`; `"missed_chance"` became `MISSED_CHANCE` in `LessonRow.tsx` and
  `AiExplanation.tsx`; `"mate"` became `MATE_FEATURE` in `Explanation.tsx`. 15 non-test lines
  added and 11 removed, across 5 files; no moves; no test changes.
- **Proven:** `pnpm check` passes, before (on ea03d9c) and after: 14 test files passed and 1
  skipped, 153 tests passed and 1 skipped, both times (the skip is
  `packages/engine/test/node.test.ts`, which needs a native Stockfish). Prettier's check passes.
  `pnpm smoke` passes, all 25 steps, including the consequence reveal, its explanation, and the
  review's lesson rows. The same smoke run with the browser in dark mode (a temporary copy of the
  script, deleted after) also passes all 25; the reveal and the review look the same in light and
  dark. No `"consequence"`, `"missed_chance"` or `feature === "mate"` literal is left in
  `apps/web/src`. Recordings untouched (`git diff --name-only` over `tools/sim/fixtures`,
  `tools/sim/games` and `packages/engine/test/fixtures` prints nothing). No frozen file touched,
  so no declaration proof was needed.
- **Left deliberately:** the kind used as a CSS class on the reveal's headline (`Reveal.tsx:86`),
  matched in `styles.css`, as the item says. `balance.kind === "mate"` in
  `apps/web/src/lib/balance.ts` is the balance-of-power kind, a different concept. Feature names
  compared as literals (`"material"` at `Reveal.tsx:59`) are not lesson kinds.
- **Bugs seen:** none.

## 2026-11-28: tend ARCH-010

- **Base:** origin/main 4c373f8; branch `claude/gardener-arch-10-reveal-state`; PR #29
- **Frozen list:** unchanged from the 2026-11-27 survey entry: no commits to
  `packages/core/src` or `packages/engine/src` since 7f729e3. This item touches no frozen file.
- **Skipped (open PRs):** none: the only open PR, #27 (survey 2026-11-28), touches
  `docs/gardener/` only and leaves ARCH-010's entry as it is. Both append to this ledger, so
  whichever merges second needs a rebase.
- **Did:** William approved ARCH-010 in session. `Reveal.tsx` imports `RevealState` from
  `@chess-teacher/contract`, and `apps/web/src/game/storage.ts` no longer re-exports it (it still
  imports it for `SavedGame.reveal`). Nothing else imported it through storage. 1 non-test line
  added and 3 removed, across 2 files; no moves; no test changes.
- **Proven:** `pnpm check` passes, before (on 4c373f8) and after: 14 test files passed and 1
  skipped, 153 tests passed and 1 skipped, both times (the skip is
  `packages/engine/test/node.test.ts`, which needs a native Stockfish). Prettier's check passes.
  The change is type-only (`import type`, `export type`), erased at build, so the bundle and what
  the player sees are unchanged. `pnpm smoke` passes, all 25 steps; the same run with the browser
  in dark mode (a temporary copy of the script, deleted after) also passes all 25, and the reveal
  looks the same in light and dark. Recordings untouched
  (`git diff --name-only` over `tools/sim/fixtures`, `tools/sim/games` and
  `packages/engine/test/fixtures` prints nothing). No frozen file touched, so no declaration
  proof was needed.
- **Left deliberately:** two more re-exports of an imported name, not in the backlog, for the
  next survey to judge: `export type { Key }` from React Aria in `apps/web/src/ui/Disclosure.tsx:11`
  (imported through it by five components; the `ui/` wrapper may be meant to own it) and
  `export { schema }` in `apps/api/src/db/client.ts:57`.
- **Bugs seen:** ARCH-030: in the reveal's smoke screenshot, light and dark, the full stop after
  a wrapped line of moves sits on a line of its own. Already on main; not fixed here.

## 2026-11-28: tend ARCH-007

- **Base:** origin/main 8c8e3bc; branch `claude/gardener-arch-7-fen-fields`; PR #30
- **Frozen list:** unchanged from the 2026-11-27 survey entry: no commits to
  `packages/core/src` or `packages/engine/src` since 7f729e3. This item touches no frozen file.
- **Skipped (open PRs):** none: the only open PR, #27 (survey 2026-11-28), touches
  `docs/gardener/` only and leaves ARCH-007's entry as it is. Both append to this ledger, so
  whichever merges second needs a rebase.
- **Did:** William approved ARCH-007 in session. Seven sites that split a FEN by hand now call the
  core's `turnOf` or `fullmoveOf`: `MoveList.tsx:37`, `maia.ts:100`, the max-moves stop in
  `record-games.ts`, `simulate.ts` and `validate-lessons.ts` (as `near-miss.ts` already did),
  `audit-real-games.ts:213` and `bench/build-items.ts:181`. Same result for every valid FEN; they
  differ only on a FEN missing its move number or with a side to move other than `w` or `b`,
  which chess.js and the recorded positions never produce. 14 non-test lines added and 10
  removed, across 7 files; no moves; no test changes.
- **Proven:** `pnpm check` passes, before (on 8c8e3bc) and after: 14 test files passed and 1
  skipped, 153 tests passed and 1 skipped, both times (the skip is
  `packages/engine/test/node.test.ts`, which needs a native Stockfish). Prettier's check passes.
  `pnpm smoke` passes all 25 steps; the same run in dark mode (a temporary copy of the script,
  deleted after) also passes all 25, and the move list looks the same in light and dark. The
  smoke game starts from the initial position, so it covers only `MoveList`'s white-to-move
  branch. Recordings untouched (`git diff --name-only` over `tools/sim/fixtures`,
  `tools/sim/games` and `packages/engine/test/fixtures` prints nothing); `record-games.ts`
  changed only in its stopping test, which stops at the same move, and nothing was re-recorded.
  No frozen file touched, so no declaration proof was needed.
- **Left deliberately:** `maia.ts:41` also reads the side to move by hand, but it takes the
  placement from the same split and is not in the item. `bench/build-items.ts:97` builds a
  null-move FEN by editing fields, a twin of the core's frozen `nullMoveFen` (`claims.ts:517`),
  for the next survey to judge. The core's own parsers (`board.ts:72`, `claims.ts:520`) are frozen.
- **Bugs seen:** none.

## 2026-11-28: tend ARCH-008

- **Base:** origin/main fd8ec57; branch `claude/gardener-arch-8-sim-win-pct`; PR #31
- **Frozen list:** unchanged from the skill's reference apart from line numbers in `session.ts`
  (each three lines later, from ARCH-007's import). This item touches no frozen file:
  `audit-real-games.ts` calls `detectMistake`, `verifyLesson`, `consequenceLanded` and
  `awaitedHappened`, and those calls are untouched.
- **Skipped (open PRs):** none: the only open PR, #27 (survey 2026-11-28), touches
  `docs/gardener/` only and leaves ARCH-008's entry as it is. Both append to this ledger, so
  whichever merges second needs a rebase.
- **Did:** William approved ARCH-008 in session. `winPct` and `sanToUci` now live once, in the
  new `tools/sim/src/lichess.ts`, lifted unchanged from `bench/build-items.ts`, and both
  `audit-real-games.ts` and `bench/build-items.ts` import them. `build-items.ts` exported its
  `winPct`, but nothing imported it. 23 non-test lines added and 32 removed, across 3 files; of
  the 21 lines in `lichess.ts`, 13 are the two bodies moved verbatim; no test changes.
- **Proven:** `pnpm check` passes, before (on fd8ec57) and after: 14 test files passed and 1
  skipped, 153 tests passed and 1 skipped, both times (the skip is
  `packages/engine/test/node.test.ts`, which needs a native Stockfish). Prettier's check passes.
  The removed `audit-real-games.ts` copies are written differently (it clamps after the mate
  test, and names the move before pushing it), so a throwaway script outside the repo compared
  them with the shared copies: `winPct` gives the same result for every integer score from
  -10000 to 10000, and `sanToUci` the same moves for a sample game. Recordings untouched
  (`git diff --name-only` over `tools/sim/fixtures`, `tools/sim/games` and
  `packages/engine/test/fixtures` prints nothing). No frozen file touched, so no declaration
  proof was needed. No `apps/web` change, so no smoke run.
- **Left deliberately:** the mate band. The shared `winPct` and `build-items.ts`'s `mateIn` still
  treat a score within 500 of `MATE_SCORE` as mate, where the core's `balanceOf` uses
  `MATE_BAND` (300); whether the tools should call the core's `winChance` and `balanceOf`
  instead changes benchmark numbers and is William's question, as the item says.
- **Bugs seen:** none.

## 2026-11-28: tend ARCH-009

- **Base:** origin/main 5ccf1f7; branch `claude/gardener-arch-9-engines-weak`; PR #32
- **Frozen list:** unchanged from the skill's reference apart from line numbers in `session.ts`
  (each three lines later, from ARCH-007's import); no commits to `packages/core/src` or
  `packages/engine/src/eval-trace.ts` since 0c2a6da beyond the review replay (7b12c99, 67b5f67),
  which added no lesson path. This item touches one frozen symbol: `chooseOpponentMove`
  (`packages/core/src/opponent.ts:12`, treated as frozen), where `engines.weak` becomes
  `engines.opponent`. `towardsEvent` in the same file is untouched.
- **Skipped (open PRs):** none: the only open PR, #27 (survey 2026-11-28), touches
  `docs/gardener/` only and leaves ARCH-009's entry as it is. Both append to this ledger, so
  whichever merges second needs a rebase.
- **Did:** William approved ARCH-009 in session, with the item's suggested name. `Engines.weak` is
  now `Engines.opponent`, and its comment says what it is ("the opponent's normal moves") rather
  than "a weakened opponent". Every layer follows: the core type and `chooseOpponentMove`, the
  web app's Maia engine (`engines.ts`, whose local is now `opponent` too), the five
  `tools/sim/src` scripts that build `Engines`, and the replay set-ups in
  `tools/sim/test/games.ts`, `apps/api/test/api.test.ts`, `apps/web/scripts/smoke.ts` and
  `packages/core/test/core.test.ts`. The recordings keep their `engineCalls.weak` key (and
  `RecordedGame`'s type and `record-games.ts`'s writer with it), so the replay set-ups map that
  key to the new field. `GLOSSARY.md`'s opponent-mode row now names `Engines.opponent`. 14 non-test lines added and 11 removed, across 9 files (Prettier
  re-wrapped the one changed line in `chooseOpponentMove` over four); no moves; tests changed
  only in the field name and the replay engine's label in error messages.
- **Proven:** `pnpm check` passes, before (on 5ccf1f7) and after: 14 test files passed and 1
  skipped, 153 tests passed and 1 skipped, both times (the skip is
  `packages/engine/test/node.test.ts`, which needs a native Stockfish). Prettier's check passes.
  The declaration proof over `packages/core/src` and `packages/engine/src`, with
  `--rename engines.weak=engines.opponent` on the `origin/main` side, differs only in the
  `Engines` interface (the renamed field, not frozen); `chooseOpponentMove` is identical. Every
  recorded-game replay passes, so the core asks the engines nothing new. Recordings untouched
  (`git diff --name-only` over `tools/sim/fixtures`, `tools/sim/games` and
  `packages/engine/test/fixtures` prints nothing). `pnpm smoke` passes all 25 steps, and its
  game's opponent replies (1. e4 e5) through the browser's Maia engine; a throwaway script
  outside the repo, against the same build in dark mode, played 1. d4 and got 1... d5 with no
  page errors, and the game screen looks the same in light and dark.
- **Left deliberately:** the recordings' `engineCalls.weak` key, `RecordedGame`'s matching type
  and the writer in `record-games.ts`: renaming them means editing or re-recording the games,
  which `AGENTS.md` forbids for this. The `weak` locals in `near-miss.ts`, `record-games.ts`,
  `simulate.ts` and `validate-lessons.ts` stay: there the opponent really is a skill-limited
  Stockfish. `docs/architecture.md` §6 and §12 still say a weakened Stockfish plays the opponent;
  that is ARCH-015's (guidance) to fix, not a tend run's.
- **Bugs seen:** none.

## 2026-11-28: tend ARCH-017

- **Base:** origin/main 3297113; branch `claude/gardener-arch-17-replay-loop`; PR #33
- **Frozen list:** unchanged from ARCH-009's entry; no commits to `packages/core/src` or
  `packages/engine/src/eval-trace.ts` since it. This item touches no frozen file: only a
  `tools/sim` test helper, the API test and the web smoke script.
- **Skipped (open PRs):** none. PRs #28 to #32 are on origin/main; #27 (survey 2026-11-28)
  touches `docs/gardener/` only. Both append to this ledger, so whichever merges second needs a
  rebase.
- **Did:** William approved ARCH-017 in session and left the item's open question to the tend
  run. The API test's `stateWithLessons` and the smoke test's `recordedStates` now replay a
  recorded game with `loadGame`, `enginesFor`, `startOf` and `step` from
  `tools/sim/test/games.ts`, imported by relative path, and drop their own fixture types and
  step loops. `games.ts` gains `loadGame(name)`, which `loadGames` now uses. The smoke test
  keeps its one difference (it notes the first trigger after an opponent move) on top of the
  shared `step`, imported as `replayStep` because the script already has a `step` of its own.
  The relative import was chosen over a package export from `tools/sim` because it needs no new
  workspace dependency or lockfile change; the API test and the smoke test already read the
  recordings by path. Non-test lines: 14 added and 38 removed, all in `smoke.ts`; test code:
  `games.ts` +9 -2, `api.test.ts` +5 -26. No moves.
- **Proven:** `pnpm check` passes, before (on 3297113) and after: 14 test files passed and 1
  skipped, 153 tests passed and 1 skipped, both times (the skip is
  `packages/engine/test/node.test.ts`, which needs a native Stockfish). Prettier's check passes.
  `smoke.ts` is outside every `tsconfig`, so it was typechecked on its own with `tsc` (strict):
  clean, as it is on origin/main. `pnpm smoke` against a fresh production build passes all 25
  steps, including the reveal, rewind and review steps that start from recorded game 7, with no
  console errors. Recordings untouched (`git diff --name-only` over `tools/sim/fixtures`,
  `tools/sim/games` and `packages/engine/test/fixtures` prints nothing). No frozen file touched,
  so no declaration proof was needed. No app source changed, so there is nothing new to see in
  light or dark beyond the smoke run's screenshots.
- **Left deliberately:** making the replay helpers a module that `tools/sim` exports by name
  (an `exports` entry and a `@chess-teacher/sim` dev dependency in the API and the web app)
  instead of a relative import across workspaces; William may prefer it. `apps/api`'s dev
  dependency on `@chess-teacher/engine` is now unused by its own code, but removing it touches
  `package.json` and the lockfile, outside this item. The recordings' `engineCalls.weak` key
  stays, as ARCH-009 left it.
- **Bugs seen:** none.

## 2026-11-28: tend ARCH-024

- **Base:** origin/main 78c4793; branch `claude/gardener-arch-24-web-helpers`
- **Frozen list:** unchanged from ARCH-009's entry; no commits to `packages/core/src` or
  `packages/engine/src/eval-trace.ts` since it. This item touches only `apps/web`, no frozen
  file.
- **Skipped (open PRs):** the guidance PR "Gardener skill: a T1 refactor may ship tests-first as
  its first commit" touches `.claude/skills/` only. William authorised following its rule here
  before it merges.
- **Did:** William approved ARCH-024 in session. A T1 item with no tests-first item, so it ships
  as one PR of two commits. Commit 1 adds tests only, against the code as it was:
  `apps/web/test/move-list.test.ts` renders `MoveList` (in play and in the review),
  `MoveButton` and `LineButton` and pins what a screen reader hears for each move and how the
  list pairs moves by number; `apps/web/test/game-line.test.ts` renders `Games` and `Principle`
  with their data loaded and pins the date, colour, result and lesson count line. Commit 2 is
  the refactor: `spokenNumberedMove` in `lib/moves.ts` replaces the spoken label written out in
  `MoveList`, `MoveButton` and `LineButton` (a third copy the survey missed); `MoveList` builds
  its moves with `lineMoves`; `gameDate` and `gameFacts` in `lib/result.ts` replace the date
  formatter and the colour and result facts in `Games` and `Principle`, and `outcomeText`, used
  only there, goes. Non-test lines: 32 added and 42 removed, no moves; test code: 154 added.
- **Corrected:** the survey's "is focus in a text field" pair (`App.tsx:50` to `:53`,
  `ReplayBoard.tsx:65`) is not a duplicate: undo and redo stay out of text fields and dialogs,
  while the replay's arrow keys also stay out of every widget that uses them (`KEEPS_KEYS`).
  Different selectors for different keys; left as they are. The item's evidence says so.
- **Proven:** `pnpm check` passes on origin/main (153 passed, 1 skipped), on commit 1 (159
  passed, 1 skipped: the 6 new tests pass against the unrefactored code) and on commit 2 (159
  passed, 1 skipped, the first commit's tests unchanged). The skip is
  `packages/engine/test/node.test.ts`, which needs a native Stockfish. Prettier's check passes
  on both commits. `pnpm smoke` against a fresh production build passes all 25 steps with no
  console errors; the same run with the browser in dark mode passes too, and the games list,
  a principle's page and the review's move list look as before in light and dark. Recordings
  untouched (`git diff --name-only` over `tools/sim/fixtures`, `tools/sim/games` and
  `packages/engine/test/fixtures` prints nothing).
- **Left deliberately:** the focus pair above. The `" · "` that joins a game's facts stays in
  each component, as `Games` also needs the facts as a list for its `textValue`.
- **Bugs seen:** none.

## 2026-11-29: tend ARCH-003

- **Base:** origin/main c8ca4c1; branch `claude/gardener-arch-3-explanation-parts`; PR #36
- **Frozen list:** unchanged from ARCH-024's entry, apart from `activeLesson`
  (`packages/core/src/session.ts:170`), which is now a function, so the reference's
  `const activeLesson` grep misses it; same place, same body. This item touches no frozen file.
- **Skipped (open PRs):** PR #27 (survey 2026-11-28) touches `docs/gardener/` only; it adds
  nothing to ARCH-003, so this item does not need it. Its other edits to `BACKLOG.md` and
  `LEDGER.md` may need a rebase, whichever merges second.
- **Did:** William approved ARCH-003 in session. `ExplanationPartsSchema` (Zod) in
  `packages/contract` replaces the two `ExplanationParts` interfaces; the type is inferred from
  it. `parseParts` in `apps/api/src/explain.ts` parses with `safeParse` instead of checking the
  JSON by hand behind an `as` cast, with the same rules: three strings that aren't blank once
  trimmed (kept as written, not trimmed), and `concept` absent or a string. Non-test lines: 18
  added and 20 removed, no moves. No prompt text or JSON Schema sent to the model changed.
- **Proven:** `pnpm check` passes on origin/main and on the branch (159 passed, 1 skipped both
  times: `packages/engine/test/node.test.ts`, which needs a native Stockfish).
  `pnpm exec prettier --check .` passes. A throwaway script ran the old and the new
  `parseParts` on 21 inputs (empty, not JSON, `null`, arrays, a bare string, blank and
  whitespace-only parts, a missing part, a non-string part, `concept` null, a number, before
  or after the parts, an extra key): both accept and reject the same inputs and return the same
  values. Two differences, neither visible to a player: unknown keys are now dropped (both
  structured-output schemas set `additionalProperties: false`, so the model can't send any),
  and the stored JSON lists `concept` after the three parts. Recordings untouched
  (`git diff --name-only` over `tools/sim/fixtures`, `tools/sim/games` and
  `packages/engine/test/fixtures` prints nothing).
- **Left deliberately:** `PARTS_SCHEMA` and `DIAGNOSIS_SCHEMA`, the JSON Schemas sent to the
  model, are still written by hand beside the Zod schema; generating them with
  `z.toJSONSchema` would change the request, which the "asks the API for the three-part
  structure" test only partly pins. The `as unknown as LlmClient` cast in `createLlmClient`,
  as the survey left it. Parsing rules (blank parts, a non-string `concept`) have no test of
  their own in `api.test.ts`.
- **Bugs seen:** none. The local corepack cache held an empty pnpm 10.28.0 install, so `pnpm`
  failed to start; it was moved aside to `/tmp` and corepack fetched it again. Not a repo
  issue.

## 2026-11-29: tend ARCH-006

- **Base:** origin/main 899b47d; branch `claude/gardener-arch-6-unused-exports`; PR #37
- **Frozen list:** unchanged from ARCH-003's entry. The only commit to `packages/core/src` since
  it is ARCH-003's, which touched none. This item drops `export` from frozen declarations in
  `board.ts` (`attacksFrom`, `attackersOf`), `claims.ts` (`netKey`, `positionBefore`),
  `concepts.ts` (`rankConcepts`), `diagnose.ts` (`winChance`), `features.ts` (whole file),
  `session.ts` (`activeLesson`) and `validate.ts` (`FEATURE_TERMS`, `gamePhase`,
  `DEFAULT_VERDICT_OPTIONS`, `lineEndFen`): an allowed move.
- **Skipped (open PRs):** PR #27 (survey 2026-11-28) touches `docs/gardener/` only and leaves
  ARCH-006 as it was, so this item does not need it. Its edits to `BACKLOG.md` and `LEDGER.md`
  may need a rebase, whichever merges second.
- **Did:** William approved ARCH-006 in session. Dropped `export` from 32 names no other file
  uses: core `attacksFrom`, `attackersOf`, `netKey`, `positionBefore`, `rankConcepts`,
  `winChance`, `kingShield`, `kingZoneAttacks`, `centreControl`, `PawnStructure`,
  `pawnStructure`, `pawnWeaknessCount`, `describePawns`, `rooksOnOpenFiles`, `isEndgame`,
  `centreDistance`, `PRINCIPLE_IDS`, `activeLesson`, `FEATURE_TERMS`, `gamePhase`,
  `DEFAULT_VERDICT_OPTIONS`, `lineEndFen`; engine `MAIA_HISTORY`, `MAIA_FEATURES`; lesson-text
  `pieceOnText`, `mistakeTitle`; API `SYSTEM_PROMPT`, `languageName`, `systemPrompt`,
  `restorePath`; web `MAX_RETRIES`, `shouldRetry`. Deleted `GameApi` (`useGame.ts`), a type
  nothing used, which lint would flag once private. Non-test lines: 32 added and 34 removed,
  each an `export` keyword, plus the deleted type; no moves.
- **Corrected:** `ClaimFact` is not unused: `packages/lesson-text/src/index.ts` imports it, as
  it already did on 7f729e3. It stays exported.
- **Proven:** `pnpm check` passes on origin/main and on the branch (159 passed, 1 skipped both
  times: `packages/engine/test/node.test.ts`, which needs a native Stockfish).
  `pnpm exec prettier --check .` passes. The declaration script from `frozen-code.md` over
  `packages/core/src` and `packages/engine/src` prints the same 562 lines before and after
  (`diff` is empty). No test file changed. `pnpm smoke` passes every step with no console
  errors, and a throwaway copy with the browser in dark mode passes too; the reveal and the
  review look as before in light and dark. Recordings untouched (`git diff --name-only` over
  `tools/sim/fixtures`, `tools/sim/games` and `packages/engine/test/fixtures` prints nothing).
- **Left deliberately:** 18 names the item listed stay exported because another export's
  signature uses them (the item's own rule): `Capture`, `MotifFound`, `ConceptFamily`,
  `DiagnoseConfig`, `ScanResult`, `PreviousMove`, `ClaimFact`, `UciParts`, `ReviewItem`,
  `GameEventKind`, `StepResult`, `VerdictOptions`, `UciScore`, `InfoLine`, `AppDeps`,
  `ExplanationResult`, `GameSoFar`, `Segment`. The core's `index.ts` still re-exports every
  module with `export *`; whether it should list its public API is William's question, as the
  item says.
- **Bugs seen:** none.

## 2026-11-29: tend ARCH-026

- **Base:** origin/main b853252; branch `claude/gardener-arch-26-board-marked`; PR #38
- **Frozen list:** unchanged from ARCH-006's entry. Since it, `packages/core/src` changed only by
  ARCH-006 itself (8865a67, `export` keywords). This item touches no frozen file: `Board.tsx` and
  the two catalogues hold no frozen symbol.
- **Skipped (open PRs):** PR #27 (survey 2026-11-28) touches `docs/gardener/` only and leaves
  ARCH-026 as it was, so this item does not need it. Its edits to `BACKLOG.md` and `LEDGER.md`
  may need a rebase, whichever merges second; it files ARCH-027 to ARCH-029, so the new items
  here start at ARCH-031.
- **Did:** William approved ARCH-026 in session. Removed the board's `marked` prop, which no
  caller passed, its `lesson` mark kind and mark text, and the `board_mark_lesson` message from
  `en-GB.json` and `en-US.json`. Non-test lines: 1 added and 8 removed; no moves or renames.
- **Proven:** `pnpm check` passes on origin/main and on the branch (159 passed, 1 skipped both
  times: `packages/engine/test/node.test.ts`, which needs a native Stockfish).
  `pnpm exec prettier --check .` passes. `pnpm smoke` passes every step with no console errors,
  and a throwaway copy with the browser in dark mode passes too; the board's last-move,
  selection, target and arrow marks look as before in light and dark. No test file changed.
  Recordings untouched (`git diff --name-only` over `tools/sim/fixtures`, `tools/sim/games` and
  `packages/engine/test/fixtures` prints nothing). No frozen file touched, so no declaration
  diff was needed.
- **Left deliberately:** the `.sq-lesson` rule and `--sq-marked` colour in
  `apps/web/src/styles.css`, now dead: the item names `Board.tsx` and the catalogues only. Filed
  as ARCH-032. UX-101 still lists lesson squares among the board's marks: guidance, filed as
  ARCH-031.
- **Bugs seen:** none.

## 2026-11-29: survey

- **Base:** origin/main 4419a85; branch `claude/gardener-survey-2026-11-29`; PR not opened
  (committed locally only, as William asked: no push, no `gh`)
- **Frozen list:** changed since ARCH-026's entry, by d519d76 and 4419a85 (the review's mating
  line, and a missed forced mate taught as it happens):
  - New frozen logic, not yet in `references/frozen-code.md` (filed as ARCH-037): `keepsMate`
    (`packages/core/src/session.ts:265`), a second way the "fixed" check (`:293` to `:304`) ends
    a missed chance; the `missedMate` exception to diagnosis's cutoffs and the kind it forces
    (`packages/core/src/diagnose.ts:123` to `:129`, `:147` to `:158`); the `missed_mate` concept
    in `CONCEPT_FAMILIES` (`concepts.ts:40`) and `rankConcepts` (`:174`). William made these
    changes; the survey only records that the list doesn't name them.
  - `balanceOf` now also decides `keepsMate` and which mating lines `recordScore` keeps
    (`session.ts:155`); ARCH-013's evidence updated.
  - `session.ts` anchors: `activeLesson` :190 (a function: the reference's `const` grep misses
    it), `chanceStillOpen` :215, `startUserTurn` :232, `userMove` :275 (the "fixed" check :293 to
    :304, superseding :306 to :321, `diagnose` and credit assignment :323 to :350),
    `opponentMove` :355, `hasLanded` :374, `checkConsequences` :378, `sendWaitingToReview` :412.
    `concepts.ts`: `MOTIF_CONCEPT` :65, `MOTIF_ORDER` :75, `rankConcepts` :140,
    `chooseConcepts` :191. Every other frozen symbol is where the reference puts it.
  - Not frozen, though new beside it: `recordScore`'s mating lines, `backTo`, `mateLinesOfLine`
    and the version 7 upgrade. They decide what the review shows, not when a lesson fires.
- **Skipped (open PRs):** no `gh` in this run, so open PRs were judged from branches.
  `git branch -r --no-merged origin/main` lists 34 branches because `main` squash-merges; 19
  have their tip's subject on `main` (PR #27's only because its last commit shares a subject
  with the 2026-11-27 survey's; it is not merged). Those 15 date from 2026-11-23 to 2026-11-26, before
  the 2026-11-27 survey, whose `gh pr list` found no open PRs, and `main` has since changed every
  file they touch except `apps/web/src/components/Spotted.tsx`, which isn't on `main` (the old
  "easy mode" branch). Treated as stale: no files skipped for them. The one open PR is #27
  (`claude/gardener-survey-2026-11-28`, unmerged), which touches `docs/gardener/` only: no new
  items repeat its ARCH-027 to ARCH-029, new ids start at ARCH-033, and both runs edit
  `BACKLOG.md`, `GLOSSARY.md` and this ledger, so whichever merges second needs a rebase. On
  its tip, PR #27's `BACKLOG.md` has lost the `## ARCH-025` heading (line 492 reads "three.: The
  progress page offers no retry..."); the rebase should restore it.
- **Did:** started at `packages/core/src/session.ts`, read in full with the diff since the last
  gardener commit (424a5af..4419a85: d519d76, 4419a85 and their tests), and followed its imports
  into `engine.ts`, `diagnose.ts`, `concepts.ts`, `game.ts`, the contract and lesson-text. Then
  the concept pass: traced the missed mate (mistake kind, concept, lesson kind), the mating line
  and the balance of power through core, lesson-text, contract, API, web and `tools/sim`, and
  ran drift checks 1 to 14.
  - Added ARCH-033 (bug, T1: the benchmark drops `missed_mate`), ARCH-034 (refactor, T0:
    `playableMoves` rewrites `cleanLine`), ARCH-035 (refactor, T0: one lookup for a line's
    per-move records), ARCH-036 (finding, FROZEN: a missed mate's line is written by the web,
    other claims' by the core), ARCH-037 (guidance, FROZEN: the frozen list misses the
    missed-mate rules), ARCH-038 (refactor, T1: move-text helpers in a component file).
  - Updated the evidence of ARCH-002 (still true), ARCH-005 (line moved), ARCH-012 (the
    missed-mate exception to document), ARCH-013 (`balanceOf` in `keepsMate`), ARCH-018 (lines
    moved, version 7), ARCH-020 (the smoke test now checks the missed-mate headline), ARCH-021
    (`missedMate` in `Reveal.tsx`, the raw claim read in `Explanation.tsx`) and ARCH-030 (the
    new line buttons don't show it).
  - Glossary: rows for mistake kind, concept, line of play, engine line, balance and score
    updated; a new row for the mating line. The principle rows are left for PR #27, which
    already rewrites them.
- **Proven:** no source changes; `pnpm exec prettier --check .` passes; `git status` shows
  changes under `docs/gardener/` only.
- **Left deliberately:**
  - "A winning forced mate" is tested three ways: `isMate(s) && s > 0` (`diagnose.ts:125`),
    `balance.kind === "mate" && balance.winning` (`keepsMate`), and `balance.moves > 0` for
    either side's mate (`recordScore`). The first two are inside frozen bodies, so a shared helper
    would replace them with a "same" one written differently: not a refactor.
  - The contract caps a mating line at 64 moves (`packages/contract/src/index.ts:12`) and the
    core stores the engine's line uncut. At the depths the web app uses (10 or 12,
    `apps/web/src/engine/engines.ts:44`) a principal variation stays far shorter, so not filed;
    a deeper analysis setting would make a long line reject the whole save.
  - The web's `SHOWN_PLIES` (6, `MoveButton.tsx:21`) matches the frozen `CLAIM_PLIES`
    (`packages/core/src/explain.ts:175`) by value only; it goes with ARCH-036.
  - `keepsMate` checks `lesson.source === "diagnosis"` even though only diagnosed lessons have a
    `mistake`; it's how TypeScript narrows, and frozen anyway.
  - Drift check 10's list is the one ARCH-006 left (types other exports' signatures use), plus
    the contract's own schemas, which are its public API.
- **Bugs seen:** ARCH-033; PR #27's lost heading, above (not a code bug, so not filed).

## 2026-11-29: tend ARCH-033, ARCH-034, ARCH-035

- **Base:** origin/main 4419a85, stacked on the survey commit 353b4eb (the items are not on
  main yet); branch `claude/gardener-arch-33-35-missed-mate`; PR not opened. William approved
  all three in session on 2026-11-29 and waived one item per PR for them.
- **Frozen list:** as the 2026-11-29 survey entry re-derived it (ARCH-037): `keepsMate` and the
  `missedMate` rule are frozen but not yet listed, and the `session.ts` anchors are about 30
  lines out. No commits to `packages/core/src` since 4419a85. Only ARCH-035 touches a file with
  frozen symbols (`session.ts`), and none of them.
- **Skipped (open PRs):** none: without `gh`, `git branch -r --no-merged origin/main` lists
  branches touching these files, but the recent ones (`gardener-arch-6-unused-exports`,
  `feat/mate-line-popover`, `feat/missed-mate-lesson`) are already on main as squash merges.
- **Did:** five commits.
  1. ARCH-033 test, red on purpose: `tools/sim/test/bench.test.ts` fails because
     `missed_mate` is in neither `vocabulary.json` nor `concept-map.json`.
  2. ARCH-033 fix: `concept-map.json` maps `missed_mate` to `mate_threat` (the vocabulary's
     "missed or allowed a mating attack"), what misses_mate items were scored as before
     4419a85; `score.ts` warns about a teacher concept it can't place. 9 lines.
  3. ARCH-034: `playableMoves` is `lineMoves(fen, cleanLine(fen, line, line.length))`. 10
     lines; `cleanLine` untouched.
  4. ARCH-035: `lineOf(s, line): Branch` replaces `movesOfLine`, `scoresOfLine` and
     `mateLinesOfLine`; `playedLine`, `useReplay` and `Review` read the record. `backTo`
     keeps the current line with `currentLine` and cuts every record with `firstMoves`.
     `upgradeSession` and the saved shape are unchanged. 72 lines (`session.ts` 49,
     `useReplay.ts` 19, `Review.tsx` 4); the core test changes only the renamed lookup.
  5. These records.
- **Proven:** baseline `pnpm check` passed (173 passed, 1 skipped). Commit 1: `pnpm check`
  fails on the new test only (173 passed, 1 failed, 1 skipped), as intended; prettier passes.
  Commits 2 to 4: `pnpm check` passes (174 passed, 1 skipped) and `prettier --check .` passes.
  `pnpm smoke` passed after commits 3 and 4 (headless Chromium, 29 checks); screenshots of the
  missed-mate lesson, the forced-mate line (light and dark) and a review with a branch looked
  right. Declaration diff for ARCH-035 (`references/frozen-code.md`, step 1) against commit 3:
  only `backTo` and `playedLine` differ (not frozen), plus `lineOf`, `currentLine`,
  `firstMoves` and `LineRecords` added and the three lookups removed. No recorded data changed:
  `git diff --name-only origin/main -- tools/sim/fixtures tools/sim/games packages/engine/test/fixtures`
  prints nothing. `db:check` not needed: no schema change.
- **Left deliberately:** the benchmark was not re-run, so the new concept numbers for
  misses_mate items are not measured; mapping to `family:king` instead, or adding
  `missed_mate` to the vocabulary, is William's to choose if `mate_threat` is wrong. Holding
  the current line as a `Branch` in `SessionState` (a saved-shape change, T1) is not done.
  The frozen `chanceStillOpen` keeps its own legal-prefix loop (ARCH-034's evidence).
- **Bugs seen:** none.

## 2026-11-29: decision ARCH-036

- **Base:** origin/main 03a2d00; branch `claude/gardener-close-arch-36`; PR not opened
- **Frozen list:** unchanged
- **Skipped (open PRs):** none
- **Did:** ARCH-036 rejected as by design, William's decision in session: the web's
  `shortLineText` follows UX-106 and the core's `variationSan` stays plain for the coach; the
  two writers side by side are accepted. ARCH-038 no longer needs ARCH-036 and keeps
  `shortLineText` in its move; still proposed. Docs only.
- **Proven:** `pnpm exec prettier --check .` passes.
- **Left deliberately:** no ADR: the decision keeps the code as it is and the backlog records it.
- **Bugs seen:** none.

## 2026-11-29: tend ARCH-038

- **Base:** origin/main 03a2d00; branch `claude/gardener-arch-38-move-text-helpers` (after the
  ARCH-036 decision commit); PR not opened
- **Frozen list:** unchanged; this item touches `apps/web` only, none of it frozen
- **Skipped (open PRs):** none
- **Did:** ARCH-038, T1, approved by William in session 2026-11-29. Two commits:
  1. Tests only: `moveTitle` and `shortLineText` in `apps/web/test/moves.test.ts`, imported
     from `MoveButton.tsx` (a move's number and colour style; numbering the first move and
     White's; six plies in full, the cut after them; no break inside a move).
  2. The move: `moveTitle`, `SHOWN_PLIES` and `shortLineText` move unchanged from
     `components/MoveButton.tsx` to `lib/moves.ts`; `BalanceGraph`, `Explanation`, `Reveal`,
     `ReplayBoard` and `MoveButton` import them from there. The tests change only their import.
     21 non-test lines changed (imports), plus 20 moved unchanged between the two files.
  3. These records.
- **Proven:** baseline `pnpm check` passed (177 passed, 1 skipped; it picked up the new test
  file, written while it ran). Commit 1: `pnpm check` passes (177 passed, 1 skipped) and
  `prettier --check .` passes, the new tests passing against the unmoved code. Commit 2: the
  same. `pnpm smoke` passed after commit 2 (headless Chromium, 27 checks); the forced-mate
  line and missed-mate screenshots (light and dark) and the replay write moves as before
  ("4. Qxf7#", "1. Ra8+ Rd8 2. Rxd8#", "21… Rxh4"). No recorded data or core file changed:
  `git diff --name-only origin/main -- tools/sim/fixtures tools/sim/games packages/engine/test/fixtures packages/core`
  prints nothing. `db:check` not needed: no schema change.
- **Left deliberately:** `MOVE_ARROW` stays in `MoveButton.tsx` (a colour for its boards, not
  move text). `shortLineText` and the core's `variationSan` stay side by side (ARCH-036).
- **Bugs seen:** none.

## 2026-11-29: tend ARCH-004

- **Base:** origin/main 54281c0; branch `claude/gardener-arch-4-env-tests`; PR not opened
- **Frozen list:** unchanged; this item adds an API test only, nothing frozen
- **Skipped (open PRs):** none
- **Did:** ARCH-004, T1 tests-first, approved by William in session 2026-11-29. Two commits:
  1. Tests only: `apps/api/test/env.test.ts`, eight tests of `readEnv` with fake environments:
     defaults with nothing set (local, embedded Postgres, model `claude-opus-5-5`, allowance
     30, no Google, no key, no origins); empty `DATABASE_URL` and `LLM_MODEL` read as unset;
     database, model and allowance taken when set; production (`NODE_ENV` or `VERCEL_ENV`)
     throwing without `BETTER_AUTH_SECRET`, and using it when set; a Vercel preview starting
     on the dev secret, not local; trusted origins and `authUrl` from the Vercel URLs and
     `BETTER_AUTH_URL`; Google only with both id and secret. No source change.
  2. These records.
- **Proven:** baseline `pnpm check` passed (177 passed, 1 skipped). Commit 1: `pnpm check`
  passes (185 passed, 1 skipped) and `prettier --check .` passes. No recorded data changed.
  `db:check` and smoke not needed: no schema or web change.
- **Left deliberately:** a non-numeric `FREE_COACHED_GAMES_PER_MONTH` (today `NaN`) is not
  pinned: whether it should fail at start-up is William's call in ARCH-005. Trusted origins
  are compared as a set, so the duplicate `VERCEL_URL` entry today's list holds is not pinned.
  ARCH-005 is now unblocked (its `Needs` is met) but still `proposed`.
- **Bugs seen:** none.

## 2026-11-29: tend ARCH-018

- **Base:** origin/main a1d8f35; branch `claude/gardener-arch-18-upgrades`; PR not opened
- **Frozen list:** re-derived; the same symbols as `references/frozen-code.md`, at new line
  numbers, plus `keepsMate` (`session.ts:280`, already filed as ARCH-037). In `session.ts`:
  `activeLesson` :205, `chanceStillOpen` :230, `startUserTurn` :247, `keepsMate` :280,
  `userMove` :290, `opponentMove` :370, `hasLanded` :389, `checkConsequences` :393,
  `sendWaitingToReview` :427. None is in the section moved.
- **Skipped (open PRs):** none
- **Did:** ARCH-018, T0, approved by William in session 2026-11-29. Two commits:
  1. The move: `LessonV4`, `LessonV1`, `SavedSessionState`, `upgradeSession`,
     `upgradedLesson` and `upgradedDetails` move unchanged from `packages/core/src/session.ts`
     to the new `packages/core/src/saved.ts`, exported through `index.ts` as before.
     `session.ts` drops the imports only they used (`Measurement`, `FeatureLesson`, `Detail`)
     and its "saved games" divider. 18 non-test lines changed (12 added, 6 removed: imports,
     the new file's header comment, the `index.ts` line, the divider and blank lines), plus 98
     moved unchanged. Callers
     (`apps/api`, `apps/web`, tests) import from `@chess-teacher/core` and did not change.
  2. These records.
- **Proven:** baseline `pnpm check` passed (185 passed, 1 skipped). After commit 1:
  `pnpm check` passes (185 passed, 1 skipped, the same) and `prettier --check .` passes. The
  moved lines are byte-identical to origin/main `session.ts:587` to `:684`. The declaration
  script (`frozen-code.md`) over `packages/core/src` and `packages/engine/src` prints no
  difference between origin/main and the branch. `git diff --color-moved` shows the 98 lines
  as moved. No recorded data changed:
  `git diff --name-only origin/main -- tools/sim/fixtures tools/sim/games packages/engine/test/fixtures`
  prints nothing. `db:check` and smoke not needed: no schema or web change.
- **Left deliberately:** `SESSION_STATE_VERSION` and its version history stay in `session.ts`
  beside `SessionState`, which they describe; `saved.ts` imports them. The frozen-list
  refresh (`keepsMate`, stale anchors) stays with ARCH-037, a guidance item.
- **Bugs seen:** none.

## 2026-11-29: tend ARCH-020

- **Base:** origin/main fdae9e8; branch `claude/gardener-arch-20-smoke-reveal`; PR not opened
- **Frozen list:** re-derived; unchanged from the ARCH-018 entry, each `session.ts` symbol one
  line earlier (`activeLesson` :204 to `sendWaitingToReview` :426). This item touches no frozen
  file.
- **Skipped (open PRs):** none
- **Did:** ARCH-020, T1 tests-first, approved by William in session 2026-11-29. Two commits:
  1. Tests only, in `apps/web/scripts/smoke.ts` (90 lines added, 8 removed; no source change):
     - New step: a chance to win a knight missed with the last move, built in Node with a fake
       engine as the missed-mate step is, posted before the player's turn with no reveal. The
       app runs `startUserTurn` itself, sees the chance has gone and opens the reveal on the
       explanation, not "find the cause", under "Your last move missed a chance to win
       material." Light and dark screenshots (`6h-missed-material`).
     - New step: game-07's reveal, three wrong guesses (18. Nxd7, 19. Kh1, 20. Nxg5). The
       first two are ruled out and the search goes on; the third ends it on the explanation
       (Rewind to before 22. Rh1) with no "Yes, that's the one." Light and dark screenshots
       (`4c-reveal-three-wrong`).
     - Extended step (resign after rewinding): the earlier try's note reads exactly "Your
       earlier try from 22. Rh1", where the lines part; from the end of the earlier try,
       "Back to the game" lands on 21... (the move before the mistake).
     - A `lastMoveText` helper, also used by the replay step in place of its own copy.
  2. These records.
- **Proven:** baseline `pnpm check` passed on main (185 passed, 1 skipped). After commit 1:
  `pnpm check` passes (185 passed, 1 skipped), `prettier --check .` passes, and `pnpm smoke`
  passes all 29 steps (Playwright 1.65 with Chromium from `/opt/ms-playwright`). Screenshots
  looked at in light and dark. The new checks fail when the rules break: with the web source
  temporarily changed and then restored (`git checkout`), never skipping "find", a fourth
  guess, "Back to the game" going to the start, no missed-material headline, and the note
  naming the move after the parting each failed exactly the step that pins them; nothing else
  failed. `smoke.ts` is linted but not typechecked by `pnpm check` (not in the web tsconfig);
  typechecked by hand with Node types, it shows no errors. No recorded data changed.
- **Left deliberately:** game-07's rewound line ends where the lines part, so the "Back to
  the game" check cannot tell "where the lines part" from "the game's end"; ARCH-021's core
  helper for where two lines part gets unit tests of its own. Not pinned: the "chance has
  gone" headlines (a lesson from an earlier move), the feature-lesson branch of "missed
  material" (`lesson.feature === "material"`, saved games only), and "Show me the answer"
  beyond the existing reveal step. ARCH-019 and ARCH-021 are now unblocked (their `Needs` is
  met) but still `proposed`.
- **Bugs seen:** ARCH-030 again (text after a wrapped line of moves on its own line, in the
  three-wrong-guess screenshots); no new item.

## 2026-11-29: tend ARCH-019

- **Base:** origin/main 91c692c; branch `claude/gardener-arch-19-find-cause-rules`; PR not
  opened
- **Frozen list:** re-derived; the same symbols as the ARCH-020 entry, with `session.ts`
  moved on since (`chanceStillOpen` :229, `startUserTurn` :246, `userMove` :289,
  `opponentMove` :369, `hasLanded` :388, `checkConsequences` :392, `sendWaitingToReview`
  :426). This item touches no frozen file.
- **Skipped (open PRs):** none
- **Did:** ARCH-019, T1 refactor, approved by William in session 2026-11-29; its tests-first
  item ARCH-020 has shipped. Three commits:
  1. Tests only, in `packages/core/test/core.test.ts`: `userMovesAgo` (a lesson on the
     player's last move is one move ago) and `recordFoundCause` (records found or not, leaves
     the state it was given alone), the core functions the hook's rules use. They pass on the
     unchanged code. No source change.
  2. The refactor. New `packages/core/src/find-cause.ts`: `RevealState`, shaped like the
     contract's; `openReveal` (skip "find" when the mistake was the player's last move);
     `guessCause` (a right guess goes to the explanation, credited; a wrong one is ruled out;
     the third wrong one ends the search, not credited; null once the search is over); and
     `showCause` ("Show me the answer"). `useGame`'s `handle`, `guess` and `showAnswer` call
     them. Unit tests of each in `core.test.ts`. 96 non-test lines changed (65 added, 31
     removed: 56 in the new file, 1 in `index.ts`, 39 in `useGame.ts`); nothing moved
     verbatim, as the hook's code became functions.
  3. These records.
- **Proven:** baseline `pnpm check` passed (187 passed, 1 skipped: main's 185 and commit 1's
  2 tests, added before Vitest started); with commit 1, `prettier --check .` passes. On
  commit 2: `pnpm check` passes (192 passed, 1 skipped), `prettier --check .` passes, and
  `pnpm smoke` passes all 29 steps (Playwright with Chromium), including ARCH-020's "a chance
  missed with the last move opens on its explanation" and "three wrong guesses show the
  answer"; their screenshots looked at in light and dark. Commit 1's tests are unchanged. The
  declaration script over `packages/core/src` and `packages/engine/src` shows only the five
  new names (`RevealState`, `CAUSE_GUESSES`, `openReveal`, `guessCause`, `showCause`) and no
  other difference. No recorded data changed. `db:check` not needed: no schema change.
- **Left deliberately:** the contract keeps `RevealSchema` and `RevealState` (it doesn't
  depend on the core); the web still types the saved reveal with the contract's, and the two
  are kept in step by the typecheck where `useGame` saves the core's result. When a reveal
  opens (a `triggered` or `chanceGone` event, not deferred, none open) stays in the hook's
  event loop beside the toasts and explanations. The hint after each wrong guess
  (`currentHint`, `hints(lesson)[attempts - 1]`) and `recordFoundCause` in `session.ts` stay
  where they are.
- **Bugs seen:** none.

## 2026-12-03: tend ARCH-028

- **Base:** origin/main b952352; branch `claude/gardener-arch-028`; PR not opened
- **Frozen list:** re-derived; the 20 frozen entry points are all still exported from
  `packages`. `activeLesson` and `hasLanded` are now functions (`session.ts:229`, `:548`), no
  longer `const`s; with `session.ts` moved on (`chanceStillOpen` :258, `startUserTurn` :277,
  `userMove` :320, `opponentMove` :528, `checkConsequences` :572, `sendWaitingToReview` :606).
  The core has had many commits since the ARCH-019 entry (practice, rules, review); new lesson
  paths among them were not audited in this run, as this item touches no frozen file: only
  `apps/web` components and the message catalogues.
- **Skipped (open PRs):** not checked (no `gh`); this run touches four non-doc files.
- **Did:** ARCH-028, T0 refactor, approved by William in session 2026-12-03. The keys
  `futures_before` and `futures_step` became `stepper_before` and `stepper_step` in `en-GB.json`
  and `en-US.json` (same text, same place, right after `stepper_end`), and at both call sites,
  the futures' stepper (`Futures.tsx:99`) and the line popover's (`MoveButton.tsx:114`). 6 non-test
  lines changed (4 catalogue lines (2 keys in each of 2 catalogues) renamed, 2 call sites);
  nothing moved.
- **Proven:** `paraglide-js compile` for `apps/web` and `packages/lesson-text`; the generated
  messages hold `stepper_before` and no `futures_before`. `npx tsc --noEmit` passes in every app,
  package and tool; `npx eslint .` and `npx prettier --check .` pass (pnpm 10 is not available
  on this machine, so not `pnpm check`). The whole `npx vitest run` ran past its 580s limit under other
  jobs' load, so it ran in parts, covering all 35 test files: `apps/web` 112 passed; `apps/api` 61
  passed (`api.test.ts` in three `-t` groups by `describe`, 16, 15 and 22, plus `env.test.ts`'s
  8); `packages/board` 23, `packages/core` 121, `packages/lesson-text` 3; `packages/engine` with
  `tools/sim` 46 passed, 1 skipped; `packages/pack` 382 passed, then `rules.test.ts` 71 passed
  and its "with an engine" sweep over its 60s test timeout (62s and 77s, as on main under load),
  passing alone with `--testTimeout=400000` (103s run). 820 passed, 1 skipped in all. Main's
  baseline was not measured on this tree: the 822 passed, 1 skipped figure came from another
  job's run, so the 2-test gap is unexplained. This change adds and removes no tests. Smoke test
  left to William. No frozen file touched;
  `git diff --name-only origin/main -- tools/sim/fixtures tools/sim/games packages/engine/test/fixtures`
  prints nothing. `db:check` not needed: no schema change.
- **Left deliberately:** the other `futures_*` keys, which only the futures use. A new locale
  would need the two keys under their new names; there are only the two English ones today.

## 2026-12-03: decision ARCH-031

- **Base:** origin/main b952352; branch `claude/gardener-arch-031-032` (first commit); PR not
  opened
- **Frozen list:** unchanged; docs only
- **Skipped (open PRs):** none
- **Did:** ARCH-031, T0 guidance, William's decision in session 2026-12-03: lesson squares are
  dropped. UX-101 (`docs/design/ux-principles.md`) now lists last move, selection, legal
  targets and arrows. `docs/spec/README.md`'s next step 4 (mark a rule's squares on the board
  in its reveal, citing UX-101) is removed with it. Docs only.
- **Proven:** `npx prettier --check .` passes. `git grep -i 'lesson squares'` outside
  `docs/gardener/` finds only the comment on `.sq-lesson` in `apps/web/src/styles.css`.
  `git grep -i squares -- docs/`, every hit read: `docs/spec/README.md` (Not done, and the
  second round's answers) and `docs/spec/rules.md` (Not done) said marking a rule's squares
  was still to come; all three now say it is not done by decision (ARCH-031). The other hits
  are chess squares or `RuleLesson.squares` as data.
- **Left deliberately:** the `.sq-lesson` style and `--sq-marked` colour: ARCH-032, the next
  commit. `RuleLesson.squares` stays in the core: it is lesson data, not a board mark. No ADR:
  the backlog records the decision.
- **Bugs seen:** none.

## 2026-12-03: tend ARCH-029

- **Base:** origin/main b952352; branch `claude/gardener-arch-029` (the name William gave, not
  the skill's `-<n>-<slug>` form); PR not opened (William opens it after review)
- **Frozen list:** re-derived; every symbol in the reference is still there, at new lines
  (`judgeLine` claims.ts:146, `diagnose` diagnose.ts:90, `detectMistake` lessons.ts:261,
  `activeLesson` session.ts:229, `startUserTurn` :277, `userMove` :320, `opponentMove` :528,
  `hasLanded` :548, `checkConsequences` :572, `sendWaitingToReview` :606, and the rest).
  `activeLesson` and `hasLanded` are now functions, not consts, and `rankConcepts` is no longer
  exported. New since the reference: `packages/core/src/rules.ts`, `practice.ts`, `saved.ts` and
  `packages/pack` (its `moveFacts`, `packages/pack/src/move.ts:186`, shares a name with the
  frozen core one); whether the rules path is frozen is for William and the next survey. This item
  touches no file under `packages/`.
- **Skipped (open PRs):** none checked (no `gh`); a parallel tend job (ARCH-028) works in another
  worktree on other files.
- **Did:** ARCH-029, T1 refactor, approved by William in session 2026-12-03; his approval
  answers the item's question (a primitive's own mark counts as an icon). No tests-first item,
  so the tier's two commits, plus a third for these records:
  1. Tests only (no source change): `apps/web/test/checkbox.test.ts` (22 lines) renders
     `Checkbox` to markup: a native checkbox inside its label, named by the label's text and
     checked only when selected, the label carrying `data-selected` only when selected. No
     class or markup-slicing assertions (UX-38): appearance is left to the smoke test, whose
     new-game step now unticks and reticks the warning checkbox by its label and checks it
     each time by role and name, with a screenshot.
  2. The refactor: `ui/Checkbox.tsx` draws the tick with Lucide's `Check` in place of the
     hand-drawn `<svg>`, `aria-hidden`, same 14px (`size-3.5`), in `on-primary` through
     `currentColor` (`text-on-primary`), shown only when selected; `strokeWidth={3.75}` keeps
     the old 2.5-of-16 line weight on Lucide's 24-unit grid, with a comment saying so. Non-test
     lines: 7 added, 6 removed, nothing moved.
  3. These records, an extra commit beyond the tier's two.
- **Proven:** baseline on origin/main: i18n generated, `tsc --noEmit` passes in all nine
  packages, apps and tools; `eslint .` and `prettier --check .` pass; `vitest run` had 1
  failure, 819 passed, 1 skipped, in 1281s, with another tend job's Vitest on the same machine:
  the rule sweep in `packages/pack/test/rules.test.ts` timed out (69s against 60s). That file
  alone passes, 72 tests, the sweep in 23.5s, so main is green; filed as ARCH-039. On commit 1:
  the web tests pass (114, the 2 new ones against the unrefactored code), web `tsc`, `eslint .`
  and `prettier --check .` pass. On commit 2: the same two tests pass unchanged; i18n, `tsc` in
  all nine, `eslint .` and `prettier --check .` pass; `vitest run` passes, 822 passed, 1
  skipped (`packages/engine/test/node.test.ts`, no native Stockfish, as in the baseline), in
  278s. The rendered tick is Lucide's (`lucide-check`, `stroke="currentColor"`,
  `stroke-width="3.75"`). Headless Chromium screenshots of the old and new tick side by side on
  a stand-in page with the theme's primary and on-primary colours, light and dark: same shape,
  size and weight. `pnpm check` and `pnpm smoke` were not run (no pnpm 10 here): William runs
  the smoke test, which now ticks the checkbox, so the tick has not yet been seen in the built
  app. No frozen file touched, so no declaration proof; recordings untouched (`git diff --name-only`
  over `tools/sim/fixtures`, `tools/sim/games` and `packages/engine/test/fixtures`
  prints nothing). `db:check` not needed: no schema change.
- **Left deliberately:** `docs/design/components.md` (Icons) is guidance and unchanged: it
  already says no hand-drawn SVG. The balance graph's `<svg>` is a chart, not an icon. The
  unit tests pin behaviour, not classes or pixels.
- **Bugs seen:** ARCH-039 (the rule sweep times out under load).

## 2026-12-03: tend ARCH-014

- **Base:** origin/main b952352; branch `claude/gardener-arch-014`; PR not opened (no `gh`;
  William opens it)
- **Frozen list:** re-derived. The same symbols, at new lines (`session.ts`: `activeLesson`
  :229, `chanceStillOpen` :258, `startUserTurn` :277, `userMove` :320 with the `diagnose` call
  at :370, `opponentMove` :528, `hasLanded` :548, `checkConsequences` :572,
  `sendWaitingToReview` :606; `DEFAULT_CONFIG` `lessons.ts:84`). New since the reference: rule
  lessons (`ruleLesson` :486, `describeLanded` :560), a lesson path the list doesn't name; not
  touched here, noted on ARCH-037.
- **Skipped (open PRs):** not checked (no `gh`); other gardener jobs run in their own worktrees
- **Did:** ARCH-014, a `decision` item William settled in session on 2026-12-03 (D14: retire the
  classical check's wiring, keep the check itself for `tools/sim`). Four commits:
  1. Test only, red: `upgradeSession` forgets `config.verifyStrategic` and `unverified`
     (`packages/core/test/core.test.ts`). It failed on the unchanged code ("expected { version:
     10, … } to not have property "unverified"").
  2. The web app no longer ships Stockfish 11: the lazily started worker and `SCRIPT_11` in
     `apps/web/src/engine/engines.ts`, its copy in `scripts/copy-stockfish.mjs`, the
     `stockfish11` dependency (and its `pnpm-lock.yaml` importer entry, edited by hand: pnpm 10
     isn't installable here), the `/app/stockfish11/` cache route in `scripts/build-vercel.mjs`,
     the ignore entries, and the Licences link and sentence (en-GB and en-US). The sentence had
     to go with the files it linked to; the rest of the message is unchanged.
  3. The core and tools: `TeachingConfig.verifyStrategic` (and its line in `DEFAULT_CONFIG`),
     `SessionState.unverified` and `Engines.classical` go. Saved shape: no version bump.
     `SavedSessionState` still admits both old fields and `upgradeSession` drops them from a
     save of any version; nothing reads them, and an older tab reading a newer save never read
     them either, so there is nothing for a version to tell apart (as `opponentModes` is
     dropped). `tools/sim`: `simulate.ts --verify` goes (now "Unknown option"); `near-miss.ts`
     and `audit-real-games.ts` lose the always-0 "rejected by today's check" count, and
     `audit-real-games.ts` its rebuild of rejected lessons and its Stockfish 11 process;
     `bench/teacher-current.ts` runs the check unconditionally (it ran with
     `DEFAULT_CONFIG.verifyStrategic`, always true); `near-miss.ts` and `validate-lessons.ts`
     say their feature-lesson reports are empty on games played now.
  4. These records, and the README's commands: `--verify` goes, and `validate-lessons.ts` is
     marked as feature lessons only.

  165 non-test lines changed across commits 2 to 4 (50 added, 115 removed); nothing moved.

- **Proven:** with i18n generated, `tsc --noEmit` passes in every package, app and tool (board,
  contract, core, engine, lesson-text, pack, api, web, sim) before and after; `eslint .` and
  `prettier --check .` pass before and after. Vitest: baseline 820 passed, 1 skipped; final
  821 passed, 1 skipped (the new test the only addition), run per directory because the
  whole suite exceeds 580s on the shared cores; the `packages/pack/test/rules.test.ts` sweep
  timed out at 60s under load (the known flake) and passed alone. Commit 1's test is
  unchanged since. A production `vite build` of `apps/web` emits `stockfish/` only, and no
  `stockfish11` string; `UciEngine.evalTrace` is still bundled (a class method `tools/sim`
  uses). Frozen declaration diff (`packages/core/src`,
  `packages/engine/src`): `validate.ts` and `eval-trace.ts` are byte-identical; the one frozen
  declaration that differs is `DEFAULT_CONFIG`, which loses `verifyStrategic: true` and nothing
  else (every threshold unchanged; no core code read the field). The other differences are
  wiring and saved shapes, not frozen: `Engines`, `TeachingConfig`, `SessionState`,
  `SavedSessionState`, `upgradeSession`, `withoutOpponentModes` renamed `withoutRetired`, and
  the new `configOf`. Fixtures diff (`tools/sim/fixtures`, `tools/sim/games`,
  `packages/engine/test/fixtures`): empty. Not run: `pnpm check` and `pnpm smoke` (pnpm 10 not
  installable here); William runs the smoke test.
- **Left deliberately:** the check itself (`validate.ts`, `ClassicalEval`, `EvalTrace`,
  `parseEvalTrace`, `UciEngine.evalTrace`) and `tools/sim`'s own Stockfish 11 dependency;
  `FeatureLesson.verification`, which old saves hold; the recorded games, whose config still
  says `verifyStrategic: true` (harmless, never edited); the docs that still describe the check
  as gating lessons (`README.md` status and test list, `docs/architecture.md` D14 and §14,
  `docs/concept.md`): ARCH-012, whose Needs now records this ship; the frozen-list reference
  and drift checks: ARCH-037.
- **Bugs seen:** not in the code. In the dev setup: after a `vite build`, `pnpm i18n` in
  `apps/web` can leave `src/paraglide/messages.js` re-exporting `virtual:paraglide/…` modules
  (the Vite plugin's output), so plain Vitest fails six web test files with "Cannot find package
  'virtual:paraglide/…'"; deleting `src/paraglide` and compiling again fixes it.

## 2026-12-03: fix ARCH-002

- **Base:** origin/main b952352; branch `fix/feedback-null-concept`; PR not opened (no push)
- **Frozen list:** not re-derived: this item touches no core file, only the API's feedback
  route, its schema and a migration.
- **Skipped (open PRs):** not checked (no `gh` here)
- **Did:** ARCH-002, a `bug`, which tend leaves alone; William approved fixing it in session
  2026-12-03 and decided how: make `lesson_feedback.principle` nullable and store NULL. Still
  true on b952352: `feedbackLabels` wrote `String(lesson.concept)` (`apps/api/src/app.ts:558`).
  Three commits:
  1. Red test in `apps/api/test/api.test.ts` ("files a rating on a diagnosed lesson with no
     concept under no principle"): saves a recorded game whose first lesson has no concept,
     rates it through the API and reads the stored row. It failed on the unchanged code with
     `principle: "null"`.
  2. The fix. `schema.ts` drops `.notNull()` on `principle`; `feedbackLabels` returns
     `principle: string | null` and passes `lesson.concept` through. Migration
     `0007_lesson_feedback_principle_nullable` (made by `drizzle-kit generate`) drops NOT NULL,
     then sets `principle = NULL` where it was `'null'`. `docs/architecture.md` says so; the
     glossary's pointer moved to `app.ts:559`.
  3. These records.
- **Proven:** the red test failed before the fix and passes after it, with the other feedback
  tests and the rule-rating test. The migration on PGlite (a one-off script, not committed):
  migrated to 0006, inserted a `'null'` row and a `hanging_piece` row, applied the real folder:
  the first became NULL, the second was unchanged, and the column is nullable. The `db:check`
  equivalent: `drizzle-kit generate` says "No schema changes" with the migration in place, and
  `drizzle-kit check` says "Everything's fine". i18n generated (web and lesson-text);
  `tsc --noEmit` in `apps/api` (nothing depends on it), `eslint .` and `prettier --check .`
  pass. Vitest, every one of the 35 files: the whole run didn't fit in 580s beside other jobs,
  so it ran by package and `api.test.ts` by describe block: 821 passed, 1 skipped. Two
  60s timeouts under load, neither touched by this change: `tools/sim/test/takeback.test.ts`
  passed alone; `packages/pack/test/rules.test.ts` (the rule sweep) timed out alone too and
  passed with `--testTimeout=400000`. Smoke not run here (William runs it).
- **Left deliberately:** no contract change: the feedback route answers `{ ok: true }` and no
  contract type or code reads the column. ADR 0001 and 0002, which mention the column, are not
  rewritten; neither said a lesson with no concept had one.
- **Bugs seen:** none new.

## 2026-12-03: tend ARCH-032

- **Base:** origin/main b952352; branch `claude/gardener-arch-031-032` (second commit, after
  ARCH-031's); PR not opened
- **Frozen list:** unchanged; this item touches `apps/web/src/styles.css` only, none of it
  frozen
- **Skipped (open PRs):** none
- **Did:** ARCH-032, T0 refactor (deleting dead code, mechanical), approved by William in session 2026-12-03. Removed the
  `--sq-marked` colour and the `.sq-lesson` rule with its comment from
  `apps/web/src/styles.css`: 5 non-test lines removed, none moved. No tests-first commit:
  nothing drew the style, so there is no behaviour to pin.
- **Proven:** `git grep -i 'sq-lesson\|sq-marked\|lesson squares'` outside `docs/gardener/`
  finds nothing; `Board.tsx`'s `Mark` type cannot make `sq-lesson`; neither theme (the
  `prefers-color-scheme: dark` block, `theme.css`) sets `--sq-marked`. In `apps/web`:
  `paraglide-js compile` then `npx tsc --noEmit` pass. At the root: `npx eslint .`,
  `npx prettier --check .` pass. `npx vitest run` timed out whole under load, so it ran per
  package, covering all 35 test files: 820 passed, 1 skipped. Two 60s timeouts under load
  passed alone: `tools/sim/test/takeback.test.ts` (3 passed) and the rule sweep in
  `packages/pack/test/rules.test.ts` (64s alone, with `--testTimeout=300000`); `api.test.ts`
  ran in two halves by `describe`. pnpm 10 is not installable here, so `pnpm check` was run as
  its parts; `vite build` transformed the CSS
  but stopped on the missing Maia model (`fetch-maia` not run), unrelated. `pnpm smoke` and the
  light and dark look: not run here, left to William. No recorded data changed.
- **Left deliberately:** nothing of the item.
- **Bugs seen:** none.

## 2026-12-04: tend ARCH-012

- **Base:** origin/main 6d22bfa; branch `claude/gardener-arch-012`; PR not opened (no push)
- **Frozen list:** not re-derived: docs only, no code touched. The frozen constants the docs
  now quote (`DIAGNOSE_CONFIG`, `winChance`, the `missedMate` exception) were read on 6d22bfa
  and are quoted, not changed.
- **Skipped (open PRs):** not checked (no `gh` here)
- **Did:** ARCH-012, a `guidance` item, which tend leaves alone; William approved it in
  session 2026-12-03 and decided: mark D14 superseded by diagnosis, its check surviving only
  in `tools/sim` (after ARCH-014). Still true on 6d22bfa. Docs only:
  - `docs/architecture.md`: D14 marked superseded, with what replaced it and the old
    rationale kept as history; §6 drops Stockfish 11 from the engines and says diagnosis
    confirms at depth 16 on every device; §8 says what a diagnosed lesson sends and that a
    rule's lesson is never sent; §14's check and `--verify` marked as history.
  - `docs/concept.md`: §5.1 says how diagnosis decides (the scan reusing the game's
    analysis at depth 12, or 10 on a slow device, with `scanGap` 35 cp; the confirm at
    `confirmDepth` 16; winning chances by `winChance`, `decidedBelow` 8, `decidedAbove` 92,
    `minDrop` 8; the missed-mate exception), then the probes and the mistake kinds, and
    puts the feature path and its classical check in the past; §5.5 lists what
    `diagnosisPromptFacts` sends, that the recipes' concept isn't sent and the coach picks
    one, and the guardrail as the code has it (squares only, plus occupied squares for a
    diagnosed lesson); §6 says a diagnosed lesson names a concept; the status line.
  - `docs/lesson-core-design.md`: status line no longer "Not yet built"; §10 steps 2 and 3
    marked built, citing `diagnose`, `claims.ts`, `claimText` and `chooseConcepts`; §6 says
    D14's row has gone into the docs.
  - `README.md`: the status no longer says lessons are checked against Stockfish 11; the
    recorded games test the recorded scores, not the classical check.
  - Records: ARCH-012 shipped; the glossary's diagnosis drift note.
- **Proven:** every claim checked against the code on 6d22bfa: `diagnose` and
  `DIAGNOSE_CONFIG` (`packages/core/src/diagnose.ts`), `userMove` passing its own analysis
  as the scan (`session.ts`), `startAnalyst` choosing depth 12 or 10
  (`apps/web/src/engine/engines.ts`), `lessonFromDossier` (`reveals.ts`), `diagnosisFacts`
  (`packages/core/src/explain.ts`), `diagnosisPromptFacts`, `explainDiagnosis` and
  `callModel`'s guardrail (`apps/api/src/explain.ts`), the rule-lesson early return in the
  explanation route (`apps/api/src/app.ts`), `coachConcept` (`AiExplanation.tsx`,
  `Explanation.tsx`); `git grep` finds no caller of `verifyLesson` or `classicalVerdict`
  outside `tools/sim` and tests. `npx prettier --check` on the touched files passes. No
  code, so no typecheck, lint or Vitest run was needed; smoke left to William.
- **Left deliberately:** §5.2 to §5.4 of `docs/concept.md` (the feature design, now pointed
  at as such) and §7's progress wording; `docs/architecture.md` §5 and §8's "Triggered when a
  lesson is recorded" (ARCH-015); `docs/lesson-core-design.md` §10 step 4, whose LLM
  narration over the dossier exists (`explainDiagnosis`) but William didn't ask to mark;
  the historical Stockfish 11 notes in `docs/concept.md` §5.3 and §12;
  `docs/lesson-core-design.md` §5, which still shows the proposed `Lesson` and `Claim`
  shapes, not the built `DiagnosedLesson` (`lessons.ts`) and `Claim` (`claims.ts`).

## 2026-12-04: tend ARCH-013 and ARCH-037

- **Base:** origin/main 6d22bfa; branch `claude/gardener-arch-013-037`; PR not opened (no push,
  no `gh`; William opens it)
- **Frozen list:** re-derived on 6d22bfa; every symbol in the reference is still there. Changed
  since the reference was written: `isMate` and `keepsMate` decide by `balanceOf` (ARCH-013);
  `keepsMate`, the `missedMate` rule in `diagnose` and the `missed_mate` concept (ARCH-037);
  `activeLesson` and `hasLanded` are functions and `rankConcepts` is no longer exported; the
  superseding in `userMove` is now `awaitsMaterial`; `material`, `settledBalance`, `VALUES`,
  `legalCaptures` and the attack helpers moved to `packages/board/src` (88116ea), which the core
  re-exports and `packages/pack` shares; the D14 wiring went (ARCH-014). `balanceOf` also decides
  which mating lines `recordScore` saves for the review (not detection; left unlisted).
- **Skipped (open PRs):** not checked (no `gh`); other gardener jobs run in their own worktrees
- **Did:** ARCH-013 and ARCH-037, both `guidance`, in one docs-only PR. William approved both in
  session on 2026-12-03 and chose option (a); a tend run doesn't change guidance, and he
  approved this one explicitly. In `references/frozen-code.md`: `balanceOf`, `MATE_BAND` and
  `MATE_SCORE` (which `balanceOf` and the frozen `scoreAfter` read) get a row in section 1;
  `keepsMate` joins section 3; `diagnose`'s row names the `missedMate` rule and
  `CONCEPT_FAMILIES`' note names `missed_mate`;
  every line anchor is gone for symbol names; the re-derive commands grep the new names
  (`keepsMate`, `isMate`, `missedMate`, `balanceOf`, `MATE_BAND`, the functions `activeLesson`,
  `hasLanded` and `rankConcepts`) and `packages/board/src`, and log from 6d22bfa; section 2's
  note says the check's app wiring went with ARCH-014; section 4's board row points at
  `packages/board/src`; the declaration proof and move diff cover `packages/board/src`. A short
  "Not yet decided" note lists the paths below without deciding them. In
  `references/drift-checks.md`, check 10 now says `Engines.classical`,
  `TeachingConfig.verifyStrategic` and `SessionState.unverified` went with ARCH-014
  (re-derived on origin/main: only `saved.ts` names the last two, for old saves). Both
  files were written by a small Python script, because the edit tool refuses `.claude/`
  paths; William approved the edits to these two files. No code changed.
- **Question for William (not decided here):** are these frozen?
  1. The rule lessons: a second path `userMove` creates lessons by (`engines.rules`,
     `advisedMove` and its margin, `ruleLesson`, `ruleLessons` with `lessonsPerRule`, the
     `taught`/`deferred` choice between diagnosis and rules), revealed by `hasLanded`'s and
     `describeLanded`'s `rule` cases (`session.ts`) and `describeReply` (`reveals.ts`); with
     `packages/core/src/rules.ts` (the `RuleJudge` contract) and `packages/pack` (the rules and
     their evaluator, which fire on the shared board).
  2. `packages/core/src/practice.ts`: how an answer to a past mistake is judged
     (`gradePractice`, `evaluatePractice`, `PRACTICE_MARGIN` read from `DEFAULT_CONFIG`) and
     scheduled.
  3. `packages/core/src/saved.ts`: saved-game upgrades (moved there by ARCH-018); not lesson
     logic, but it decides what an old save's lessons become.
- **Proven:** the new re-derive commands, run on 6d22bfa, find every listed symbol
  (`balanceOf` engine.ts, `MATE_BAND` engine.ts, `keepsMate` and `missedMate`, `rankConcepts`,
  `activeLesson`, `hasLanded`, `VALUES` and `settledBalance` in `packages/board/src`).
  `npx prettier --check` on the touched files passes. No code, test or recorded data touched,
  so no typecheck, ESLint or Vitest run was needed beyond `npx eslint .` (passes);
  `git diff --name-only origin/main -- tools/sim/fixtures tools/sim/games packages/engine/test/fixtures`
  prints nothing.
- **Left deliberately:** the line anchors elsewhere in the skill (the glossary seed in
  `references/backlog-formats.md`, the drift-check examples) are outside the frozen list and
  outside this item.

## 2026-12-04: tend ARCH-005

- **Base:** origin/main 6d22bfa; branch `claude/gardener-arch-005`; PR not opened (no push)
- **Frozen list:** not re-derived in full: this item touches `apps/api/src/env.ts` only, which
  holds nothing frozen (auth and allowance extra guards apply).
- **Skipped (open PRs):** not checked (no `gh` here)
- **Did:** ARCH-005, T1 refactor, approved by William in session 2026-12-03, with his decision:
  keep today's results for every input. Its tests-first item, ARCH-004, shipped
  (`apps/api/test/env.test.ts`), so one commit. Still true on 6d22bfa (lines moved, see the
  item). `readEnv` now parses the variables with a Zod schema (`EnvSchema`, `env.ts:41`) and
  keeps every default, the production secret rule (still a plain `Error` naming
  `BETTER_AUTH_SECRET`) and the empty-string handling: `||` fields become `nonEmpty`,
  `BETTER_AUTH_URL` and `BETTER_AUTH_SECRET` keep `??` (an empty secret still refuses to start).
  The allowance keeps `Number(raw ?? 30)` inside the schema, so `"abc"` is still `NaN` and `""`
  still `0`: `z.coerce.number()` would have rejected those at start-up. 48 lines added, 15
  removed in `env.ts`, none moved; no dependency added (`zod` 4.6.7 was already in
  `apps/api/package.json`).
- **Proven:** `apps/api/test/env.test.ts` unchanged and passing. A one-off script (not
  committed) ran the old and the new `readEnv` on 200,054 environments (random combinations of
  unset, empty and set values for all 14 variables, the allowance also as `" "`, `" 7 "`,
  `"abc"`, `"1e2"`, `"0x10"`, `"-3"`, `"2.5"`, `"Infinity"`, `"12abc"`, plus each value alone
  and the real `process.env`): 0 differ, throws included. One difference outside that set: a
  non-string value would now throw a `ZodError` instead of being coerced (not reachable:
  `process.env` holds strings only). This PR is a stepping stone: the schema rejects nothing
  new until the deferred bad-number follow-up (below) lands. i18n generated (lesson-text);
  `npx tsc --noEmit` in `apps/api` (nothing depends on it), `npx eslint .`,
  `npx prettier --check` pass. `npx vitest run --maxWorkers=2` in `apps/api`: under load from
  other jobs, 9 `api.test.ts` tests hit the 5 s default timeout (5 to 7.6 s each); rerun with
  `--testTimeout=60000`, 62 of 62 passed. The `auth` block passes at 5 s on both main and this
  change; `readEnv` takes about 1.5 µs. Smoke and CI not run here (William runs them).
- **Left deliberately:** a bad `FREE_COACHED_GAMES_PER_MONTH` still becomes `NaN` (or `0` when
  empty) without failing at start-up. Possible follow-up for William: make it fail (e.g.
  `z.coerce.number().int().nonnegative()`), a behaviour change with its own test.
  `FAKE_LLM`, `API_PORT`, `PORT` and the migration CLI's variables are still read outside
  `readEnv` (`server.ts:21`, `dev.ts`, `db/migrate-cli.ts`): not in this item.
- **Bugs seen:** none.

## 2026-12-04: guidance ARCH-040

- **Base:** origin/main 90f4b87; branch `claude/gardener-freeze-rules`; PR not opened (no push,
  no `gh`; William opens it)
- **Frozen list:** re-derived on 90f4b87; every symbol in the reference is still there, and
  `git log 6d22bfa..origin/main` shows no commit to `packages/core/src`, `packages/board/src` or
  `eval-trace.ts`. Changed: section 4, the rule lessons, added by William's decision below.
- **Skipped (open PRs):** not checked (no `gh`); other gardener jobs run in their own worktrees
- **Did:** ARCH-040, `guidance`, docs only. William decided in session (2026-12-04): freeze the
  rule-lesson path only; `packages/core/src/practice.ts` and `packages/core/src/saved.ts` are not
  frozen. In `references/frozen-code.md`: the "Not yet decided" note is now the decision; a new
  section 4 freezes, inside `userMove`, the packs' block (the `engines.rules` judge call, the
  per-game limit, the advice, one lesson a move), and `ruleLessons`, `advisedMove`, `ruleLesson`,
  the `rule` cases of `hasLanded` and `describeLanded` (`session.ts`), `describeReply`
  (`reveals.ts`), the whole of `rules.ts` and `packages/pack/src`; the packs' YAML is noted as
  content. The packs' block names both reasons a rule's lesson is deferred: another lesson on the
  same move, or an earlier lesson the opponent still pursues (`activeLesson`) at least as big
  (`lessonGap`). "Treated as frozen" becomes section 5 and gains `BUILT_IN`'s packs and their order
  (`apps/web/src/engine/rules.ts`: which packs live play judges, not `king.yaml` or `pawns.yaml`,
  and which rule is taught when several fire), not named by William; only the re-derive `git log`
  watches that file, not the declaration proof. `RuleLesson` joins the saved shapes. The re-derive
  greps name the new symbols and log `packages/pack/src`, `rules.ts` and the web's `rules.ts` from
  90f4b87; the declaration proof and move diff cover `packages/pack/src`; the tests list
  `packages/core/test/rules.test.ts` and `packages/pack/test`; the recorded-data check adds
  `golden.json`, `settled.json`, the two `docs/spec/*.vectors.yaml` and `packs`.
  `references/tiers.md` pointed at "section 4 of `frozen-code.md`" for `board.ts` and `game.ts`: now
  section 5. A grep of `.claude/` and `docs/` finds no other reference to a renumbered section
  (BACKLOG and older LEDGER entries name sections 1 to 3, unchanged). `references/drift-checks.md`
  needed no change. The files were written by small Python scripts, because the edit tool refuses
  `.claude/` paths; William approved this edit. No code changed.
- **Proven:** `git grep` on origin/main finds every symbol and file the new text names (listed in
  ARCH-040's evidence), and the new re-derive commands print them (the second rule grep prints all
  eleven contract and evaluator names, exported or not); `npx prettier --check` on the four touched
  files passes; `npx eslint .` passes. No `tsc` or Vitest run: no code or test changed.
- **Left deliberately:** `SKILL.md`'s "Frozen code and content" summary still names only
  detection, the check and triggers; it points at the reference, which now says more (a
  follow-up guidance line if William wants it). **Open, for William:** `lessonGap`
  (`lessons.ts`) orders revealed lessons in the frozen `checkConsequences` and decides whether a
  rule's lesson is taught or deferred (section 4 names the condition, not `lessonGap` itself).
  He has not answered; the suggestion is to freeze it, since it picks what a player is taught.
- **Bugs seen:** none.

## 2026-12-04: fix ARCH-041

- **Base:** origin/main 90f4b87; branch `fix/env-allowance-validation`; PR not opened
- **Frozen list:** not re-derived: no frozen file touched (`apps/api/src/env.ts`,
  `apps/api/test/env.test.ts`, `scripts/`, `README.md` only)
- **Skipped (open PRs):** not checked (no `gh` here)
- **Did:** ARCH-041, a bug fix William approved in session 2026-12-04 (the ARCH-005 follow-up).
  Before: a bad `FREE_COACHED_GAMES_PER_MONTH` became `NaN`, so `remaining()` was `NaN`, the
  quota check (`app.ts:448`) never fired (unlimited coached games) and `/me` sent `limit` and
  `remaining` as `null`; an empty value meant 0. Commit 1 (red): four tests in
  `apps/api/test/env.test.ts` (`readEnv`: unset and `""` → 30, `"12"` → 12, `"0"` → 0, `"abc"`,
  `"-1"`, `"1.5"`, `"1e2"`, `" "` → 30; `validateEnv`: nothing for unset, `""`, `"0"`, `"12"`,
  one problem naming the variable for those bad values plus `" 7 "`, `"0x10"`, `"Infinity"`).
  Commit 2 (fix): `coachedGames` in `env.ts` (up to 9 digits, unset or empty → 30) in `EnvSchema`;
  `validateEnv` returns one `VARIABLE: message` line per problem; `readEnv` parses with
  `RuntimeEnvSchema` (the same field with `.catch(30)`), so it never throws on the allowance.
  New `scripts/check-env.mjs` loads `env.ts` through `tsx` (`tsImport`, the runner `db:migrate`
  uses; a root dev dependency), runs `validateEnv(process.env)` and exits 1 listing the
  problems; `build-vercel.mjs` runs it first, before migrations. Vercel's project variables are
  present at build time, so a bad value fails the deploy. README's variable table says so.
  `env.ts` +29 −8, `build-vercel.mjs` +4 −1, `check-env.mjs` +15, README one row (the table
  re-padded), no moves.
- **Proven:** commit 1 on unmodified `env.ts`: `npx vitest run test/env.test.ts`, 4 failed
  (`""` gave 0, `"abc"` gave `NaN`, `validateEnv is not a function`), 8 passed. Commit 2:
  `node scripts/check-env.mjs` exits 0 with the variable unset, `""` and `12`; exits 1 for
  `abc`, `-1`, `1.5`, `1e2` and `" "`, printing
  `FREE_COACHED_GAMES_PER_MONTH: must be a whole number of 0 or more, up to 9 digits`.
  `FREE_COACHED_GAMES_PER_MONTH=abc node scripts/build-vercel.mjs` exits 1 at that step, before
  any pnpm step and before `.vercel/` is written; unset, it passes the check and goes on to the
  `pnpm` i18n step (which then fails here: the corepack pnpm shim is broken in this
  environment). i18n generated (lesson-text); `npx tsc --noEmit` in `apps/api` (nothing depends
  on it), `npx eslint .`, `npx prettier --check` on the touched files pass.
  `npx vitest run --maxWorkers=2` in `apps/api`: 2 to 4 `api.test.ts` tests hit the 5 s
  timeout, a different set each run, and the same happens with main's `env.ts`; with
  `--testTimeout=60000`, 66 of 66 pass. Why 5 s: run from `apps/api`, Vitest does not find the
  root `vitest.config.ts` (`testTimeout: 60_000`); `pnpm test` from the root is unaffected.
  Smoke and CI not run here (William runs them).
- **Left deliberately:** only the allowance is checked at build time; the production
  `BETTER_AUTH_SECRET` rule still throws at start-up (previews build without it). `FAKE_LLM`,
  `API_PORT`, `PORT` and the migration CLI's variables are still read outside `readEnv`. The
  allowance is capped at 9 digits (review finding: a 309-digit string became `Infinity`, which
  re-broke the quota and `/me`; the test reports a 400-digit value, red first).
- **Bugs seen:** none new (ARCH-041 is this fix).

## 2026-12-04: tend ARCH-021

- **Base:** origin/main 09c5b54; branch `claude/gardener-arch-021`; PR not opened (no push)
- **Frozen list:** re-derived on 09c5b54 for the code this change touches; unchanged from
  `references/frozen-code.md` for it. Since `6d22bfa`, main added `analyseGame` (game import,
  `packages/core/src/session.ts:593` and `pgn.ts`), a new path that creates lessons; it is in
  neither the frozen list nor `frozen-code.md`, and this refactor does not touch it. Touched:
  `lessons.ts`, which holds `OPPORTUNITY_FEATURES`, `LOWER_BAR_FROM_MOVE`, `DEFAULT_CONFIG`,
  `scoreAfter`, `queensAfter`, `lineValues`, `detectMistake`, `consequenceLanded`,
  `lostMaterial` and `describeConsequence` (none changed: two declarations added beside
  `showsBetterLine`), and `review.ts` (nothing frozen). `session.ts`'s `awaitsMaterial`, the
  similar material test, left as it is.
- **Skipped (open PRs):** not checked (no `gh` here); other jobs run in parallel on nearby web
  files, none touched beyond the item's own.
- **Did:** ARCH-021, T1 refactor, approved by William in session 2026-12-04; its tests-first
  item ARCH-020 has shipped. Three commits:
  1. Tests only, in `packages/core/test/core.test.ts` (+21): a try that parts with the game's
     first move hangs off the start in the review (`reviewTree`, `from: 0`), and
     `lessonsOnLine` counts a lesson's place from the game's start position (a game set up
     after 1. e4). They pass on the unchanged code.
  2. The refactor. `packages/core/src/review.ts`: the private `commonPrefix` exported as
     `whereLinesPart` (renamed at its four call sites, parameters now `readonly`), and new
     `lessonIndex(state, lesson)`. `packages/core/src/lessons.ts`: new `missesMaterial` and
     `missesMate`. Called from `useReplay.ts` (`viewOf`, the lessons' `at`, "Back to the
     game"), `ReplayBoard.tsx` (the earlier try's fallback, over the moves' `lan` as before)
     and `Reveal.tsx` (the headline). Unit tests of each in `core.test.ts` (+53), including a
     feature lesson on material (counted, saved games only) and every diagnosed mistake kind.
     48 non-test lines added, 26 removed (`ReplayBoard.tsx` +14 −6, of which +7 −1 the import
     re-wrapped, plus one new name; `useReplay.ts` +9 −10; `Reveal.tsx` +4 −5; `lessons.ts`
     +11; `review.ts` +10 −5); nothing moved verbatim.
  3. These records.
- **Proven:** commit 1: core Vitest 124 of 124 pass on unchanged code; `npx tsc --noEmit` in
  `packages/core`, `npx eslint`, `npx prettier --check` pass. Commit 2: i18n generated (web and
  lesson-text); `npx tsc --noEmit` passes in `packages/core`, `apps/web`, `apps/api`,
  `packages/engine`, `packages/lesson-text`, `packages/pack` and `tools/sim`; `npx eslint .`
  and `npx prettier --check` on the touched files pass;
  `npx vitest run --maxWorkers=2 --testTimeout=60000`: `packages/core` 128 of 128 (commit 1's
  tests unchanged), `apps/web` 114 of 114. Declaration proof (`--rename
commonPrefix=whereLinesPart`): only `lessonIndex`, `missesMate` and `missesMaterial` are new,
  and `whereLinesPart`'s parameters gained `readonly`; no frozen declaration differs. No
  recorded data, golden file, vector or pack changed. Smoke, `pnpm check` and a look in a
  browser not run here (pnpm 10 not installable; William runs the smoke on the final tree).
  This worktree's copied `node_modules` lacked `packages/core`'s two workspace links
  (`@chess-teacher/board`, `chess.js`); they were copied from the main checkout before any
  test ran.
- **Left deliberately:** `BalanceGraph.tsx:56`, `:64` (`resolvedPly - start`, where a lesson
  ended) and `Reveal.tsx:156` (the player's recent moves) subtract the start ply from plies that
  are not a lesson's own: a general ply-to-index helper would be a further item. `review.ts` and
  `levelledMoves` still subtract `start` themselves inside their loops. `Explanation.tsx:119`
  reads the raw `missed_win` claim (the growth noted on the item): a different concept, not
  moved. `GLOSSARY.md`'s mistake-kind row still says `missedMate` and `missedMaterial` are
  worked out in `Reveal.tsx`: the next survey updates it. No test pins `ReplayBoard`'s
  fallback (it runs only when the review tree lacks the line shown, which `useReplay`'s
  `viewOf` prevents).
- **Open:** whether `analyseGame` (`session.ts:593`, `pgn.ts`), which creates lessons, should
  be frozen: a question for William, not decided here.

## 2026-12-04: tend ARCH-027

- **Base:** origin/main 09c5b54; branch `claude/gardener-arch-027`; PR not opened
- **Frozen list:** not re-derived: no frozen file touched (`apps/web/src/lib/moves.ts`,
  `components/Futures.tsx`, `components/MoveButton.tsx` and two web tests only; none of them
  names a frozen symbol)
- **Skipped (open PRs):** not checked (no `gh` here); other jobs' worktrees were left alone
- **Did:** ARCH-027, T1, approved by William in session 2026-12-04. Three commits:
  1. Tests only: `apps/web/test/line-steps.test.ts` renders `Futures` and `LineButton` against
     the code as it was and pins the board each shows at every step (position, move marked as
     last, arrows with their colour; the popover's label too): before the first move with it as
     an arrow, then after move n with no arrow; a shorter futures line stays on its last move;
     an empty line shows the position before. A static render can't press the stepper, so the
     test mocks `react`'s `useState(0)` to start the steppers at a given step, records `Board`'s
     props, and renders `Popover` open (the repo's first `vi.mock`).
  2. The move: `boardAtStep(fenBefore, line, step)` in `lib/moves.ts` returns `fen`, `lastMove`
     and `arrow` (the first move, at step 0 only); `Futures`' `view` and `LineSteps` call it and
     keep their own arrow colours (`ARROW.yours`, `ARROW.better`, `MOVE_ARROW`) and labels.
     Four `boardAtStep` tests in `apps/web/test/moves.test.ts`. 40 non-test lines changed (25
     added, 15 removed), no moves; test code: 152 lines (commit 1) and 34 (commit 2) added.
  3. These records.
- **Proven:** i18n generated (web and lesson-text). Commit 1, before touching the code:
  `npx tsc --noEmit` in `apps/web`, `npx eslint .`, `npx prettier --check` on the new file pass;
  `npx vitest run --maxWorkers=2 --testTimeout=60000` in `apps/web`: 120 passed. The new tests
  fail when either stepper is broken (an arrow at every futures step, the popover marking a
  last move at step 0: 3 of 6 fail), then pass again on the restored code. Commit 2: the same
  checks pass, 124 passed, commit 1's test file unchanged. `apps/web` has no dependents to
  typecheck. Recordings untouched (`git diff --name-only` over `tools/sim/fixtures`,
  `tools/sim/games` and `packages/engine/test/fixtures` prints nothing). No `pnpm check` (pnpm
  10 not installable here); smoke and the light and dark look not run here (William runs the
  smoke on the final tree: it steps both, `apps/web/scripts/smoke.ts:420`, `:422`).
- **Left deliberately:** the replay's stepping of the game board (`game/useReplay.ts`) is a
  different concept (a whole game, no arrow) and stays. `LineSteps` still says "before" or
  "after" by `step === 0` and its title falls back to the first move, as before.
- **Bugs seen:** none.

## 2026-12-04: tend ARCH-022

- **Base:** origin/main 09c5b54 (first built on ff8eb4e, then rebased past the game import work);
  branch `claude/gardener-arch-022`; PR not opened (no `gh` here)
- **Frozen list:** re-derived on this branch's tree (origin/main 09c5b54 plus this change) with
  the commands in the skill's `references/frozen-code.md` ("Re-derive at the start of every
  run"): every entry point, private helper, constant and rule-lesson symbol those `git grep`s
  look for is still declared where the list puts it, in `packages/core/src`, `packages/board/src`
  and `packages/pack/src`. Outside `packages` and `tools`, the frozen functions are called only
  by `apps/web/src/lib/balance.ts` and `lib/practice.ts` (`balanceOf`) and three tests
  (`apps/api/test/api.test.ts`, `apps/web/test/explanation-lead.test.ts`,
  `full-strength.test.ts`: `detectMistake`), as the list says.
  `git log --oneline 8a29877..origin/main -- packages/pack/src packages/core/src/rules.ts apps/web/src/engine/rules.ts`
  is empty; `git log --oneline 6d22bfa..origin/main -- packages/core/src packages/board/src packages/engine/src/eval-trace.ts`
  shows four commits since the list was written, all the game import work (`9715966`, `9744c3e`,
  `8e07db8`, `2e57611`), which added `analyseGame` to `packages/core/src/session.ts`. The files
  this change touches (`apps/web/src/api/queries.ts`, `game/storage.ts`,
  `components/LessonFeedback.tsx`, `components/PastGame.tsx`, `apps/web/test/storage.test.ts`)
  hold no frozen symbol: `git grep -nE 'detectMistake|diagnose|verifyLesson|classicalVerdict|consequenceLanded|awaitedHappened|balanceOf|DEFAULT_CONFIG|engines\.rules|analyseGame|@chess-teacher/core'`
  over them finds only imports of `upgradeSession`, `gameOf`, `newSession`,
  `SESSION_STATE_VERSION` and the `SessionState` types, none on the list.
  `git diff --stat origin/main...HEAD -- packages tools apps/web/src/engine` is empty. The import
  caller, `components/ImportGames.tsx` (it calls `analyseGame` and `storage.ts`'s `importGame`),
  is not touched: `importGame` keeps its name and body in `storage.ts`, and only the
  `importGameMutation` it runs moved. **Open question for William:** `analyseGame`
  (`packages/core/src/session.ts:593`) is not on the frozen list, though it is a new path that
  creates lessons (it replays a game through `startUserTurn` and `userMove`); the list's rule is
  to stop and ask which parts are frozen. This change does not touch it (`packages/core` is
  identical to origin/main), so it went ahead; whether `analyseGame` is frozen is not decided
  here.
- **Skipped (open PRs):** not checked (no `gh` here)
- **Did:** ARCH-022, approved by William in session 2026-12-04. Commit 1 (tests):
  `apps/web/test/storage.test.ts`, twelve tests through a fake `fetch`: `loadActiveGame` (none in
  progress → null; the latest game, a version 2 save brought up to date; null when it has no
  opponent's rating, as an imported one may not; asked afresh each time), `createGame` (the
  request, with `source: "played"`, and the game returned; a 500 is not retried), `importGame`
  (the request; it refreshes finished games, progress and `/me`; a refusal refreshes nothing),
  `Saver` (only
  the latest snapshot saved, each on the version the last returned; a finished game refreshes
  `/me`; a 409 reports `ConflictError` and stops; a 500 is reported and not retried). Commit 2
  (move): `savedGameQuery`, `createGameMutation`, `importGameMutation` (added by the import
  work, so moved too) and `saveGame` move unchanged from `game/storage.ts` to `api/queries.ts`
  (now exported; `storage.ts` exports its `NewGame` type, which `queries.ts` imports as a type
  with `SavedGame` and `LoadedGame`, which stay in `storage.ts`); `createGame`, `importGame` and
  `loadActiveGame` stay in `storage.ts`; `LessonFeedback`'s inline mutation becomes
  `feedbackMutation(gameId, lessonId)` in `queries.ts`, same body; `PastGame.tsx` imports
  `savedGameQuery` from `queries.ts`. 134 lines in `--numstat`, of which 45 lines moved
  unchanged (90 counted on both sides): about 44 lines changed.
- **Proven:** i18n generated (web and lesson-text). Commit 1 on unrefactored code:
  `npx vitest run test/storage.test.ts` 12 of 12; `npx tsc --noEmit` in `apps/web`, `npx eslint .`,
  `npx prettier --check` on the test pass; `apps/web` Vitest 148 of 148. Commit 2, tests
  unchanged: `npx tsc --noEmit` in `apps/web` (nothing else imports it), `npx eslint .`,
  `npx prettier --check` on the touched files pass; `apps/web` Vitest 148 of 148. Not run in the
  agent's sandbox, where pnpm 10 could not be installed: `pnpm check`, the full
  `pnpm exec prettier --check .`, `pnpm smoke`, a look in light and dark, and CI. The
  per-package equivalents above were run instead. William runs the smoke on the final tree
  before the PR.
- **Left deliberately:** `Practice.tsx:203` defines its own mutation (practice results), added
  since the item was written; not in the item's files, so left for the next survey. The optional
  ESLint rule (only `api/` imports `api/client.ts`) is not added: this change does not fix every
  importer (`App.tsx:7` and `SignIn.tsx:2` take `authClient`, `Practice.tsx:16` takes `api`,
  `storage.ts` takes `HttpError`). `saveGame` keeps its name in `queries.ts`, as the item asked
  for an unchanged move. No test drives `LessonFeedback`: the web tests have no DOM, and the
  smoke test does not send feedback (the item's **Needs** said it did).
- **Bugs seen:** none

## 2026-12-04: tend ARCH-023 (part: `Shell` and the account menu)

- **Base:** origin/main 136f054; branch `claude/gardener-arch-023-shell`; PR not opened (no push
  from the agent)
- **Frozen list:** re-derived on this branch's tree with the commands in the skill's
  `references/frozen-code.md`: every entry point, private helper, constant and rule-lesson
  symbol the list names is still declared in `packages/core/src`, `packages/board/src` and
  `packages/pack/src`. `git log 8a29877..origin/main` over the rule-lesson paths is empty;
  `git log 6d22bfa..origin/main` over the frozen files shows five commits: the game import work
  (`9715966`, `9744c3e`, `8e07db8`, `2e57611`) and ARCH-021 (`8ba89f0`), as earlier entries
  record. `analyseGame` (`packages/core/src/session.ts:593`, added by the import work) is not on
  the frozen list, and this change does not touch it. No frozen file is touched: the branch
  changes only `apps/web/src/App.tsx`, `components/Shell.tsx`, `components/AccountMenu.tsx` and
  `apps/web/scripts/smoke.ts`, and a `git grep` of those files for the frozen names finds only
  `App.tsx`'s and `smoke.ts`'s existing imports from `@chess-teacher/core`.
- **Skipped (open PRs):** not listed; other runs in parallel move other concepts out of
  `App.tsx`, so this one only deletes the two blocks and adds their imports and one call
- **Did:** commit 1 (tests): the smoke test now asserts that a page (progress) has the app's
  name as a header link and Licences as a footer link, and that a game screen has no footer.
  The account menu was already driven by the smoke test (allowance, Practice under Play, your
  progress, your games, Licences, sign out). No plain-TS test: neither block holds logic that
  could be lifted out without changing it. Commit 2 (move): `Shell` moves unchanged to
  `apps/web/src/components/Shell.tsx` (now exported); the account menu moves to
  `components/AccountMenu.tsx` as `AccountMenu({ userName, me })`, with `g.me` read as `me`
  and `hrefOf(PLAY)` spelled `hrefOf({ page: "play" })`, because `PLAY` stays in `App.tsx`.
  `App.tsx` loses the unused `ReactNode`, `Link`, `Menu` and `hrefOf` imports. 185 lines in
  `--numstat` (`App.tsx` +5 -83, `Shell.tsx` +41, `AccountMenu.tsx` +56), of which 36 lines of
  `Shell` moved unchanged and 42 of the menu moved with four lines edited (`me`) and one
  re-wrapped by Prettier: about 40 lines changed. `App.tsx` is 509 lines.
- **Proven:** i18n generated (web and lesson-text). Commit 1: `npx tsc --noEmit` in `apps/web`,
  `npx eslint .` and `npx prettier --check .` pass; `smoke.ts` (outside the web tsconfig) type
  checks on its own (`tsc --ignoreConfig --strict --allowImportingTsExtensions --module nodenext`);
  `apps/web` Vitest 158 of 158. Commit 2: the same three pass, Vitest 158 of 158; `Shell`'s
  text is identical to `origin/main` `App.tsx:66` to `:101` apart from `export`, and the menu
  identical apart from the edits above. `git diff --name-only` over the fixtures, recordings,
  golden files, vectors and packs prints nothing. Not run (pnpm 10 not installable here):
  `pnpm check`, `pnpm smoke` (so the new smoke assertions have not run yet), a look in light
  and dark, and CI. William runs the smoke on the final tree.
- **Left deliberately:** the rest of ARCH-023 (page titles and focus into `lib/router.ts`, the
  undo shortcuts into a hook, `useGame.ts`), each its own run; the reveal's rules (ARCH-019).
  The header's home link keeps its literal `href="/app/"`, as the move is unchanged.

## 2026-12-04: tend ARCH-023 (page titles and focus)

- **Base:** origin/main 136f054; branch `claude/gardener-arch-023-title`; PR not opened (no
  push, no `gh` here). One concept of ARCH-023 only; the others (`Shell`, the account menu, the
  undo shortcuts, the drawer, the moves panel) are left to their own runs, and the reveal's rules
  stay with ARCH-019.
- **Frozen list:** re-derived on this branch's tree with the commands in the skill's
  `references/frozen-code.md` ("Re-derive at the start of every run"): every entry point, private
  helper, constant and rule-lesson symbol those `git grep`s look for is still declared where the
  list puts it. Outside `packages` and `tools`, the frozen functions are called only by
  `apps/web/src/lib/balance.ts` and `lib/practice.ts` (`balanceOf`) and three tests
  (`apps/api/test/api.test.ts`, `apps/web/test/explanation-lead.test.ts`,
  `full-strength.test.ts`), as the list says.
  `git log --oneline 8a29877..origin/main -- packages/pack/src packages/core/src/rules.ts apps/web/src/engine/rules.ts`
  is empty; `git log --oneline 6d22bfa..origin/main -- packages/core/src packages/board/src packages/engine/src/eval-trace.ts`
  shows the four game import commits named in the ARCH-022 entry and `8ba89f0` (ARCH-021, new
  core helpers beside the frozen code, frozen bodies left as they were, by its own entry). The
  files this change touches (`apps/web/src/App.tsx`, `apps/web/src/lib/router.ts`,
  `apps/web/scripts/smoke.ts`) hold no frozen symbol; `git diff --stat origin/main...HEAD -- packages tools apps/web/src/engine`
  is empty. `analyseGame` (`packages/core/src/session.ts:593`) is still not on the frozen list
  (the open question in the ARCH-022 entry); this change does not touch it.
- **Skipped (open PRs):** not checked (no `gh` here)
- **Did:** ARCH-023, the page titles and focus concept, approved by William in session
  2026-12-04. `lib/router.ts` is not pure (it already holds `usePathname` and
  `usePreviousRoute`, with `window` and `useSyncExternalStore`), so the move goes there, not to
  a hook beside it. Commit 1 (tests): the behaviour lives in React effects and the web tests have
  no DOM, so no plain-TS test could pin it on the unrefactored code; `apps/web/scripts/smoke.ts`
  gets 10 lines instead: Back to your games moves focus to its heading and the tab reads "Your
  games | Chess Teacher"; the game page's tab reads "Chess Teacher" (until now one title, the
  review's, was checked, and focus on navigation not at all). Commit 2 (move): `PAGE_TITLE` and
  `useFocusOnNavigate` move unchanged from `App.tsx` to `lib/router.ts` (the hook now exported);
  the `document.title` effect moves unchanged into `usePageTitle(route, signedIn)` there, which
  `App` calls where the effect was. `git diff --numstat origin/main...HEAD`: `App.tsx` 12
  added, 34 removed; `lib/router.ts` 38 added, 1 removed; `scripts/smoke.ts` 10 added, 0
  removed. Most of those lines are the move; the rest are imports (`App.tsx`'s router import is
  now wrapped by Prettier) and the 10 smoke lines.
- **Proven:** i18n generated (web and lesson-text). Commit 1 on unrefactored code:
  `npx tsc --noEmit` in `apps/web`, `npx eslint .` and `npx prettier --check .` (whole repo) pass;
  `apps/web` Vitest 158 of 158. Commit 2, smoke unchanged: the same three pass; `apps/web`
  Vitest 158 of 158. Not run in the agent's sandbox, where pnpm 10 could not be installed:
  `pnpm check`, `pnpm smoke` (so the new smoke assertions have not run yet, on either commit), a look in light
  and dark, and CI. William runs the smoke on the final tree before the PR.
- **Left deliberately:** the other ARCH-023 concepts; `PLAY` stays in `App.tsx` (the redirect
  and the routes use it, not the titles). No pure title function was lifted out of the effect, so
  the move stays unchanged; a plain-TS test of the title rule would need one.
- **Bugs seen:** none

## 2026-12-04: tend ARCH-023 (the undo shortcuts)

- **Base:** origin/main 136f054; branch `claude/gardener-arch-023-undo`; PR not opened (no push
  from this run)
- **Frozen list:** re-derived on this branch's tree with the commands in the skill's
  `references/frozen-code.md` ("Re-derive at the start of every run"): all 20 entry points, the
  15 private helpers and constants (`activeLesson` to `missedMate`), every threshold constant,
  `VALUES`, `material`, `legalCaptures`, `settledBalance` and the rule-lesson symbols
  (`engines.rules`, `ruleLessons`, `advisedMove`, `ruleLesson`, `hasLanded`, `describeLanded`,
  `describeReply`, the `rules.ts` and pack names) are still declared where the list puts them.
  Outside `packages` and `tools`, frozen functions are called only by `apps/web/src/lib/balance.ts`
  and `lib/practice.ts` (`balanceOf`) and the three tests the ARCH-022 entry names.
  `git log --oneline 8a29877..origin/main -- packages/pack/src packages/core/src/rules.ts apps/web/src/engine/rules.ts`
  is empty; `git log --oneline 6d22bfa..origin/main -- packages/core/src packages/board/src packages/engine/src/eval-trace.ts`
  shows five commits: the four game import commits the ARCH-022 entry lists, and `8ba89f0`
  (ARCH-021, lesson and line facts worked out in the core). No difference from the list. The
  files this change touches (`apps/web/src/App.tsx`, the new `apps/web/src/game/useUndoShortcuts.ts`
  and `apps/web/test/undo-shortcuts.test.ts`) hold no frozen symbol: the frozen-name `git grep`
  over them finds only `App.tsx`'s import of `gameOf` and `isUserTurn`, neither on the list.
  `git diff --stat origin/main...HEAD -- packages tools apps/web/src/engine` is empty, so the
  declaration proof was not needed. `analyseGame` (`packages/core/src/session.ts:593`) is still
  not on the frozen list and is untouched here; whether it is frozen is still William's open
  question from the ARCH-022 entry.
- **Skipped (open PRs):** not checked (no `gh` here). Other ARCH-023 concepts (`Shell`, the
  account menu, page titles and focus) are being moved from the same `App.tsx` on other
  branches at the same time; this branch only deletes the shortcut block and adds one import
  and one call, so rebases stay mechanical.
- **Did:** ARCH-023, one concept of several, approved by William in session 2026-12-04 ("do
  another batch"). The evidence still held on 136f054: `stepKey` at `App.tsx:48` to `:64` and the
  `keydown` effect at `:234` to `:244`. Commit 1 (tests): `apps/web/test/undo-shortcuts.test.ts`,
  eleven tests that dispatch a keydown on fake elements (a stubbed `HTMLElement` with
  `closest`) and assert what it asks for: Ctrl+Z and Cmd+Z undo; Ctrl+Shift+Z and Cmd+Shift+Z
  redo, whatever the key's case; Ctrl+Y redoes, Cmd+Y, Ctrl+Cmd+Y and Ctrl+Shift+Y do nothing;
  no modifier, Alt, or another key do nothing; a key already handled does nothing; inside an
  `input`, `textarea`, `select` or `dialog`, or editable text, nothing; on the page itself,
  undo. To reach `stepKey`, this commit adds `export` to it in `App.tsx` (one word, on the line
  commit 2 removes). Commit 2 (move): `stepKey` and the `keydown` effect move unchanged from
  `App.tsx` into `apps/web/src/game/useUndoShortcuts.ts` (next to `useGame.ts` and
  `useReplay.ts`), the effect as `useUndoShortcuts(undo, redo)`; `App.tsx` imports and calls it
  and keeps `const { undo, redo } = g`, which the Undo and Redo buttons use. The test's import
  moves to the new file; its assertions are unchanged. `--numstat` (non-test): `App.tsx` 2 added,
  29 removed; `useUndoShortcuts.ts` 34 added. Of those, 28 lines moved unchanged
  (`git diff --color-moved`); 7 lines changed: the import and the call in `App.tsx`, and in the
  new file the `react` import, the hook's doc comment and signature, and `export` on `stepKey`
  (one line removed, one added).
- **Proven:** i18n generated (web and lesson-text). Commit 1, before the move: `npx vitest run
test/undo-shortcuts.test.ts` 11 of 11; with `stepKey`'s `!e.metaKey && !e.shiftKey` and
  `dialog` taken out by hand (then restored), 2 tests fail, so they do pin it. `npx tsc --noEmit`
  in `apps/web`, `npx eslint .` and `npx prettier --check .` (whole repo) pass; `apps/web`
  Vitest (`--maxWorkers=2`) 16 files, 169 of 169. Commit 2, assertions unchanged: the same four
  pass, Vitest 16 files, 169 of 169. Not run in the agent's sandbox, where pnpm 10 could not be
  installed: `pnpm check`, `pnpm smoke`, a look in light and dark, and CI. William runs the
  smoke on the final tree.
- **Left deliberately:** `APPLE` (the Cmd-or-Ctrl test) stays in `App.tsx`: only the Undo and
  Redo buttons' shortcut labels in the moves panel read it, so it goes with the moves panel
  concept. The hook's effect itself (one listener on `window`, `preventDefault`, undo or redo,
  removed on unmount) is not pinned: the web tests have no DOM or React renderer, and the smoke
  test never presses Ctrl+Z. The other ARCH-023 concepts and `useGame.ts` are not touched; the
  reveal's rules go with ARCH-019. ARCH-024's evidence for the text-field check (`App.tsx:50` to
  `:53`) now lives in `useUndoShortcuts.ts:10` to `:13`; that item is not touched here.
- **Bugs seen:** filed as ARCH-042 (Cmd/Ctrl+Z most likely still undoes behind a React Aria
  confirm dialog, which is a `<section>`, not the `<dialog>` `stepKey` skips; not reproduced in
  a browser).

## 2026-12-05: fix ARCH-039

- **Base:** origin/main 1da1a48; branch `claude/fix-rule-sweep-timeout`; PR not opened (no push
  from this run)
- **Frozen list:** re-derived on this branch's tree with the commands in the skill's
  `references/frozen-code.md`: the 20 entry points, the 15 private helpers and constants, the
  rule-lesson symbols and the `rules.ts` and pack names are still declared where the list puts
  them; `git log 6d22bfa..origin/main` on the frozen paths shows the same five commits the
  ARCH-023 (undo shortcuts) entry lists, and `8a29877..origin/main` on the rule-lesson paths is
  empty. `analyseGame` (`packages/core/src/session.ts:593`) is not on the frozen list and is
  untouched. No source file is touched: only `packages/pack/test/rules.test.ts`.
- **Skipped (open PRs):** not checked (no `gh` here)
- **Did:** ARCH-039, a flaky-test fix William approved in session 2026-12-04, option (a): the
  sweep "every rule on every move of the seeded random games > with an engine" gets its own
  timeout, `withEngine ? 180_000 : undefined` as the third argument of `it(...)`, with a
  one-line comment saying why; "without an engine" keeps the config's 60s. The test body and
  `vitest.config.ts` are unchanged: Prettier re-indents the body (the function is no longer
  the last argument), and `git diff -w` shows 7 lines added and 2 removed, none in the body.
- **Proven:** no red/green unit test is possible for a timeout. On origin/main,
  `npx vitest run packages/pack/test/rules.test.ts --testTimeout=1000`: "with an engine"
  fails with `TestTimeoutError: Test timed out in 1000ms` (ran 57.5s on a busy machine). On
  this branch, the same command: "with an engine" passes in 80.4s, so its own timeout applies;
  the other three slow tests in the file fail at 1s on both, as expected. The file alone with
  the config's timeout: 72 of 72, the sweep in 15.0s. i18n generated (web and lesson-text);
  `npx tsc --noEmit` in `packages/pack`, `npx eslint .` and `npx prettier --check .` (whole
  repo) pass; `packages/pack` Vitest (`--maxWorkers=2 --testTimeout=60000`) 8 files, 454 of 454.
  Not run here, where pnpm 10 could not be installed: `pnpm check` and CI.
- **Left deliberately:** the sweep is not made cheaper (option (b), judging each position's
  rules once for both passes). "without an engine" took 15.4s and the random-games hanging
  pieces check 11.8s under load: well inside 60s, so left on the config's timeout.
- **Bugs seen:** none new.

## 2026-12-05: fix ARCH-025 (the progress page's retry)

- **Base:** origin/main 1da1a48; branch `claude/fix-progress-retry`; PR not opened (no push from
  this run)
- **Kind:** a `bug`, not a `refactor`: William approved it in session on 2026-12-04 as a bug
  fix in its own PR, so the tend steps were followed where they apply. Behaviour changes on
  purpose: the progress page's error now has a way to try again.
- **Frozen list:** re-derived on this branch's tree with the commands in the skill's
  `references/frozen-code.md` ("Re-derive at the start of every run"): all 20 entry points, the
  15 private helpers and constants, every threshold constant, `VALUES`, `material`,
  `legalCaptures`, `settledBalance` and the rule-lesson symbols are still declared where the
  list puts them. Outside `packages` and `tools`, frozen functions are called only by
  `apps/web/src/lib/balance.ts` and `lib/practice.ts` (`balanceOf`) and three tests
  (`apps/api/test/api.test.ts`, `apps/web/test/explanation-lead.test.ts`,
  `full-strength.test.ts`). `git log --oneline 6d22bfa..origin/main` over the frozen core paths
  shows the same five commits the ARCH-023 entries list; `8a29877..origin/main` over the
  rule-lesson paths is empty. No difference from the reference. `analyseGame`
  (`packages/core/src/session.ts:593`) is not on the frozen list and is untouched here; whether
  it is frozen is still William's open question from the ARCH-022 entry. No frozen file is
  touched (`git diff --name-only origin/main -- packages tools` is empty), so the declaration
  proof was not needed.
- **Skipped (open PRs):** not checked (no `gh` here). Other jobs run at the same time in other
  worktrees on other files; this branch touches only `Progress.tsx`, `apps/web/scripts/smoke.ts`
  and `docs/gardener/`.
- **Did:** the evidence still held on 1da1a48 (`Progress.tsx:15` and `:30`). `Progress.tsx`
  now does what `Games.tsx` does: `isError`, `isFetching` and `refetch` from the query, the error
  shown only when no retry is in flight (so a retry shows as loading), and inside the
  `mb-4` alert a `link` button that refetches. It reuses `games_retry` ("Try again"), as
  `Principle.tsx`, `PastGame.tsx` and `Practice.tsx` already do, so no message was added.
  `Games.tsx` is not touched. Non-test lines: `Progress.tsx` 13 added, 2 removed.
- **Test:** a smoke step, not a plain-TS test. The retry state is one expression
  (`isError && !isFetching`) repeated in five pages; a shared helper would touch `Games.tsx` and
  leave the other three copies, and a test of it would never render the progress page. The step
  (after "progress page, from the account menu") answers `/api/me/progress` with 503 until the
  alert "Couldn't load your progress" shows (the app's own two retries included), then holds the
  next answer, presses the alert's "Try again", checks the page shows "Loading…" with the alert
  gone, lets the answer through and waits for "Your focus". The console filter lets those 503s
  through. On `main` it would fail at the click: the alert has no "Try again".
- **Proven:** i18n generated (web and lesson-text). `npx tsc --noEmit` in `apps/web` passes;
  `smoke.ts`, which that tsconfig leaves out, type-checks clean with a throwaway config
  (`include: scripts/smoke.ts`). `npx eslint .` and `npx prettier --check .` (whole repo)
  pass. `apps/web` Vitest (`--maxWorkers=2`) 169 of 169. Not run in the agent's sandbox, where
  pnpm 10 could not be installed and Chromium is missing: `pnpm check`, `pnpm smoke` (so the
  new step was seen neither red on `main` nor green here), a look in light and dark, and CI.
  William runs the smoke on `main` and on this branch.
- **Left deliberately:** the four other copies of the retry pattern stay as they are; no
  rendering test (the web tests have no DOM or React renderer).

## 2026-12-05: fix ARCH-042 (Cmd/Ctrl+Z behind a confirm dialog)

- **Base:** origin/main 1da1a48; branch `claude/fix-undo-behind-dialog`; PR not opened
- **Frozen list:** re-derived on this branch's tree with the commands in the skill's
  `references/frozen-code.md`: the 20 entry points, the 15 private helpers and constants, the
  threshold constants, the board's `VALUES`, `material`, `legalCaptures` and `settledBalance`, and
  the rule-lesson and contract symbols are still declared where the list puts them. Outside
  `packages` and `tools`, frozen functions are still called only by `apps/web/src/lib/balance.ts`
  and `lib/practice.ts` (`balanceOf`) and the three tests the ARCH-022 entry names.
  `git log --oneline 8a29877..origin/main -- packages/pack/src packages/core/src/rules.ts apps/web/src/engine/rules.ts`
  is empty; `git log --oneline 6d22bfa..origin/main -- packages/core/src packages/board/src packages/engine/src/eval-trace.ts`
  shows the same five commits the ARCH-023 undo-shortcuts entry lists. No difference from the
  list. The files this change touches (`apps/web/src/game/useUndoShortcuts.ts`,
  `apps/web/test/undo-shortcuts.test.ts`, `apps/web/scripts/smoke.ts`) hold no frozen symbol in
  the lines changed (`smoke.ts` imports frozen session functions from `@chess-teacher/core` at
  its top; the added step does not use them). `git diff --stat origin/main...HEAD -- packages tools apps/web/src/engine`
  is empty, so the declaration proof was not needed. `analyseGame`
  (`packages/core/src/session.ts:593`) is not on the frozen list and is untouched here.
- **Skipped (open PRs):** not checked (no `gh` here). Other jobs run in parallel on other
  branches and files; this branch touches only the three files above and `docs/gardener/`.
- **Did:** ARCH-042, a `bug`, approved by William in session 2026-12-04 with option (a). The
  evidence still held on 1da1a48: `stepKey` (`useUndoShortcuts.ts:7` to `:19`) skipped only
  `input, textarea, select, dialog` and editable text. Commit 1 (tests, RED): in
  `undo-shortcuts.test.ts` the fake element's `closest` now reads a tag, a role or both
  (`section[role="alertdialog"]`), and four tests are added: Ctrl+Z, Cmd+Z and Ctrl+Y on or inside
  a `role="alertdialog"`, `role="dialog"` or `role="menu"` element ask for nothing, and Ctrl+Z
  inside some other role still undoes. In `smoke.ts`, a step after 2. Nf3: with four moves played,
  open the new-game confirmation (focus on "Keep playing"), press Ctrl+Z, close it with Escape,
  and check the move list's moves are the same and it is still the player's move. (The new-game
  confirmation rather than resign's, so the game carries on for the steps after it.) Commit 2
  (fix): `stepKey`'s `closest` also matches `[role="dialog"], [role="alertdialog"], [role="menu"]`.
  Commit 3 (records): `stepKey`'s doc comment says which dialogs and menus keep the keys, and
  these records. Non-test lines (`--numstat`): `useUndoShortcuts.ts` 5 added, 2 removed.
- **Proven:** i18n generated (web and lesson-text). Commit 1, on the unfixed `stepKey`:
  `npx vitest run test/undo-shortcuts.test.ts` fails 3 of 15 (the alertdialog, dialog and menu
  tests, "expected 'undo' to be null"), so the tests catch the bug. `npx tsc --noEmit` in
  `apps/web`, `npx eslint .` and `npx prettier --check .` (whole repo) pass; `smoke.ts`, which
  `apps/web`'s tsconfig does not include, type-checks with a throwaway config adding node types.
  Commit 2: 15 of 15; `apps/web` Vitest (`--maxWorkers=2`) 173 of 173; tsc, eslint and prettier
  pass. Commit 3: the same. Not run in the agent's sandbox, where pnpm 10 could not be installed
  and there is no Chromium: `pnpm check`, `pnpm smoke` (so the smoke step's RED on commit 1 and
  green on commit 2 are William's to see), a look in light and dark, and CI.
- **Left deliberately:** other roles that hold focus (`listbox`, `grid`, `tree`, `combobox` not
  on an `input`) are not skipped: option (a) named three roles. The hook's effect (the `window`
  listener) is still pinned only by the smoke test: the web unit tests have no DOM. ARCH-024's
  evidence for the text-field check (`useUndoShortcuts.ts:10` to `:13` since ARCH-023) is now
  `:12` to `:16`; that item is not touched here.
- **Bugs seen:** none.

## 2026-12-05: tend ARCH-023 (the drawer)

- **Base:** origin/main 5a8e3c7; branch `claude/gardener-arch-023-drawer`; PR not opened (no push
  from this run)
- **Frozen list:** re-derived on this branch's tree with the commands in the skill's
  `references/frozen-code.md` ("Re-derive at the start of every run"): the 20 entry points, the
  15 private helpers and constants, the threshold constants, the board's `VALUES`, `material`,
  `legalCaptures` and `settledBalance`, and the rule-lesson and contract symbols are still
  declared where the list puts them.
  `git log --oneline 8a29877..origin/main -- packages/pack/src packages/core/src/rules.ts apps/web/src/engine/rules.ts`
  is empty. Two differences from the ARCH-042 entry, both already on `main` and neither touched
  here: `git log --oneline 6d22bfa..origin/main -- packages/core/src packages/board/src packages/engine/src/eval-trace.ts`
  now shows twelve commits, seven since 1da1a48 (`578707c`, `850c5f1`, `9ee943a`, `11d584a`,
  `541cafc`, `2ff8a61`, `5a8e3c7`): `pgn.ts` changes, and in `session.ts` the frozen
  `startUserTurn` and `checkConsequences` take a new `paced` parameter (`850c5f1`; live play
  passes `true`, by default or explicitly, and `analyseGame`'s replay `false`, which skips
  `sendWaitingToReview`), plus a recorded `result` read by `gameOutcome`. And outside `packages`
  and `tools`, `detectMistake` is now also called by `apps/web/test/replay-lessons.test.ts`
  (added in `cfb92e2`). Whether `paced` belongs in the frozen list is for William; this entry
  only records it. The files this change touches (`apps/web/src/App.tsx`, the new
  `apps/web/src/game/useDrawer.ts` and `apps/web/test/drawer.test.ts`) hold no frozen symbol:
  `App.tsx` imports only `gameOf` and `isUserTurn` from the core, neither on the list.
  `git diff --stat origin/main...HEAD -- packages tools apps/web/src/engine` is empty, so the
  declaration proof was not needed, and
  `git diff --name-only origin/main -- tools/sim/fixtures tools/sim/games packages/engine/test/fixtures`
  prints nothing. `analyseGame` (now `packages/core/src/session.ts:616`) is not on the frozen
  list and is untouched here.
- **Skipped (open PRs):** not checked (no `gh` here). Another job moves the toasts out of
  `useGame.ts` (ARCH-023) on its own branch at the same time; this branch does not touch
  `useGame.ts`, and in `App.tsx` only replaces the drawer block, adds one import and changes the
  two `onExpandedChange` props, so rebases stay mechanical.
- **Did:** ARCH-023, the drawer concept only, approved by William in session 2026-12-05 ("tend
  some more open tasks"). The evidence still held on 5a8e3c7: `App.tsx:166` to `:173`, a
  `useState` of `{ panel, canMove, expanded }` corrected during render when `panel` or `canMove`
  changes, and `setDrawerExpanded`. Commit 1 (tests): the rule was an expression inside
  `GameApp`, which no plain-TS test can call, and the web tests have no React renderer, so this
  commit lifts it verbatim into `nextDrawer(drawer, panel, canMove)` in the new
  `apps/web/src/game/useDrawer.ts` (not yet used; it returns `drawer` itself when nothing
  changed, where `App.tsx` skipped the `setDrawer`), with the `Panel` and `DrawerState` types, and
  adds `apps/web/test/drawer.test.ts`, six tests: a lesson or a review opens it, whatever it was;
  the moves coming back after a lesson close it; the player's move closes it; waiting for the
  opponent leaves it as the player set it, open or closed; the new state remembers the panel and
  the turn; with neither changed it is the same object. Commit 2 (move): `useDrawer(panel,
canMove)` holds the `useState`, applies `nextDrawer` during render (`setDrawer` only when it
  returns a new state), and returns `{ expanded, setExpanded }`, `expanded` read from the state
  as before and `setExpanded` the old `setDrawerExpanded`. `App.tsx` calls it, types `panel` as
  the hook's `Panel` (prettier puts the ternary on one line) and passes `drawer.setExpanded` where
  it passed `setDrawerExpanded`; the comment on the rule moves to `nextDrawer`. Non-test lines
  (`git diff --numstat origin/main`): `App.tsx` 5 added, 15 removed; `useDrawer.ts` 33 added.
  Moved unchanged (`git diff --color-moved`): 4 lines (the `useState`, the `if`, the `expanded`
  rule and the closing brace); carried over with an edit: the two comment lines (rewrapped, one
  sentence added), the setter (renamed) and the `setDrawer` call (now a `return`). The rest is
  new: the types, the hook's signature, return and doc comment, and the import and call in
  `App.tsx`.
- **Proven:** i18n generated (web and lesson-text). Commit 1, before the move: `npx vitest run
test/drawer.test.ts` 6 of 6; four hand mutations of `nextDrawer` (keeping the drawer as it was on
  the player's move; always opening on a new panel; ignoring a change of turn; always closing
  while waiting) each fail one test, then restored. `npx tsc --noEmit` in `apps/web`, `npx eslint
.` and `npx prettier --check .` (whole repo) pass; `apps/web` Vitest (`--maxWorkers=2`) 22
  files, 234 of 234. Commit 2, tests unchanged: the same four pass, Vitest 22 files, 234 of 234.
  Not run in the agent's sandbox, where pnpm 10 could not be installed and there is no
  Chromium: `pnpm check`, `pnpm smoke` (its phone step already checks that a lesson opens the
  drawer and its handle closes it), a look in light and dark, and CI. William runs the smoke on
  the final tree.
- **Left deliberately:** the hook itself (its state, the update during render, the setter) is
  not unit-tested: the web tests have no DOM or React renderer; the smoke test's phone step
  covers a lesson opening the drawer and the handle closing it, but not a move closing it. `panel`
  is still worked out in `App.tsx`: its rules (`finished`, `reveal`) are the game's, and the
  reveal's rules go with ARCH-019. `canMove` stays too: the board's `onMove` reads it. The moves
  panel and `useGame.ts` are not touched.

## 2026-12-05: tend ARCH-023 (the toasts)

- **Base:** origin/main 5a8e3c7; branch `claude/gardener-arch-023-toasts`; PR not opened (no push
  from this run)
- **Frozen list:** re-derived on this branch's tree with the commands in the skill's
  `references/frozen-code.md`: the 20 entry points, the 15 private helpers and constants, the
  board's `VALUES`, `material`, `legalCaptures` and `settledBalance`, and the rule-lesson and
  contract symbols are still declared where the list puts them. Outside `packages` and `tools`,
  frozen functions are still called only by `apps/web/src/lib/balance.ts` and `lib/practice.ts`
  (`balanceOf`) and the three tests the ARCH-022 entry names.
  `git log --oneline 8a29877..origin/main -- packages/pack/src packages/core/src/rules.ts apps/web/src/engine/rules.ts`
  is empty. `git log --oneline 6d22bfa..origin/main -- packages/core/src packages/board/src packages/engine/src/eval-trace.ts`
  now shows twelve commits, seven more than the earlier entries list: `578707c`, `11d584a`,
  `2ff8a61` and `5a8e3c7` (`pgn.ts` only), `9ee943a` (`pgn.ts`, and in `session.ts` the result an
  imported game records, read by the game's outcome), and `850c5f1` and `541cafc`, which give the frozen `startUserTurn` and
  `checkConsequences` (and `replyPlayed`) a `paced` parameter so that `analyseGame` replays
  without sending waiting lessons to the review; live play passes `paced` true (`startUserTurn`'s
  default, `opponentMove`'s `true`), so its path reads as before. These are William's own
  commits, not a gardener's; noted here as a difference from the list, which still names the
  same symbols. `analyseGame` (`packages/core/src/session.ts:616`) is not on the frozen list and
  is untouched here; whether it is frozen is still William's open question from the ARCH-022
  entry. The files this change touches (`apps/web/src/game/useGame.ts`, the new
  `apps/web/src/game/useToasts.ts` and `apps/web/test/toasts.test.ts`) hold no frozen symbol:
  `useGame.ts` imports session functions from `@chess-teacher/core` (`opponentMove`,
  `startUserTurn` and `userMove` among them), but this change does not touch those imports or
  their calls. `git diff --stat origin/main...HEAD -- packages tools apps/web/src/engine` is
  empty, so the declaration proof was not needed.
- **Skipped (open PRs):** not checked (no `gh` here). Another job moves the drawer out of
  `App.tsx` on another branch at the same time; this branch does not touch `App.tsx`, and in
  `useGame.ts` only removes the toast lines and adds one import and one call.
- **Did:** ARCH-023, the toasts concept, approved by William in session 2026-12-05 ("tend some
  more open tasks"; one PR per concept). The evidence held on 5a8e3c7: `toastId` at
  `useGame.ts:50`, the `toasts` state at `:62`, `toast` at `:132` to `:136`, called from `handle`
  at `:159` and `:166`. Commit 1 (move): `toastId`, the `toasts` state and the `toast` callback
  (default tone `info`, gone after 6 seconds) move unchanged into `apps/web/src/game/useToasts.ts`
  as `useToasts()`, returning `{ toasts, toast }`; `useGame` calls it where the state was, still
  returns `toasts`, and `handle` still calls `toast` (its dependency list unchanged).
  The `ToastMessage` import moves with them. No tests-first commit: before the move, `toast` was
  a closure inside `useGame`, reached only through a played move, and the web tests have no DOM
  or React renderer; the smoke test never shows a toast (no step plays easy mode or fixes a
  lesson before it lands). Commit 2 (tests): `apps/web/test/toasts.test.ts`, five tests of the
  moved hook with React's `useState` and `useCallback` mocked: none at the start; shown in order,
  `info` unless told otherwise; ids rising; each gone 6 seconds after it was shown, the others
  staying; two with the same text going separately. `--numstat` (non-test): `useGame.ts` 2
  added, 10 removed; `useToasts.ts` 17 added. Of those, 8 code lines moved unchanged (the
  `ToastMessage` import, `toastId`, the state and the five lines of `toast`;
  `git diff --color-moved`); changed: in `useGame.ts` the new import and the `useToasts()` call,
  and in the new file the `react` import, the doc comment, the signature, the `return` and the
  closing brace.
- **Proven:** i18n generated (web and lesson-text). Baseline on 5a8e3c7: `npx tsc --noEmit` in
  `apps/web` passes; `apps/web` Vitest (`--maxWorkers=2`) 21 files, 228 of 228. With both
  commits: `npx vitest run test/toasts.test.ts` 5 of 5; with the hook changed by hand (then
  restored), each change fails tests: 5000 for 6000 ms (2 fail), `success` as the default tone
  (1), removing by text rather than id (1), newest first (3). `npx tsc --noEmit` in `apps/web`,
  `npx eslint .` and `npx prettier --check .` (whole repo) pass; `apps/web` Vitest 22 files, 233
  of 233. Not run in the agent's sandbox, where pnpm 10 could not be installed: `pnpm check`,
  `pnpm smoke`, a look in light and dark, and CI. William runs the smoke on the final tree.
- **Left deliberately:** the redo stack, the reveal (its rules go with ARCH-019) and the rest of
  `useGame.ts`; the `Toasts` component in `ui/Toast.tsx` and its two places in `App.tsx`. Nothing
  shows the toasts on screen in a test: the web tests have no DOM or React renderer, and a smoke
  step would need a game that fixes a lesson or plays easy mode. The hook's `useState` and
  `useCallback` are mocked in its test, so React's own handling (the stable `toast`, the update
  after unmount) is not pinned.
- **Bugs seen:** none.

## 2026-12-05: survey

- **Base:** origin/main e5e66f2; branch `claude/gardener-survey-2026-12-05`; PR not opened
  (committed locally only, as William asked: no push, no `gh`)
- **Frozen list:** re-derived with the commands in `references/frozen-code.md`. Every symbol it
  names is still declared, now at: `diagnose` `diagnose.ts:90` (`winChance` :55, `isMate` :57,
  `missedMate` :124, `DIAGNOSE_CONFIG` :42); `balanceOf` `engine.ts:17` (`MATE_SCORE` :5,
  `MATE_BAND` :8); `detectMistake` `lessons.ts:270`, `consequenceLanded` :451, `lostMaterial`
  :461, `describeConsequence` :485 (`DEFAULT_CONFIG` :83); `lessonFromDossier` `reveals.ts:34`,
  `awaitedHappened` :121, `describeAwaited` :151, `describeReply` :193, `chanceStillThere` :203;
  `chooseConcepts` `concepts.ts:191`, `rankConcepts` :140; `chooseOpponentMove` `opponent.ts:18`,
  `towardsEvent` :89; in `session.ts`, `activeLesson` :244, `chanceStillOpen` :273,
  `startUserTurn` :295, `keepsMate` :332, `userMove` :342 (the packs' block :417 to :453),
  `ruleLessons` :474, `advisedMove` :483, `ruleLesson` :508, `opponentMove` :550, `hasLanded`
  :656, `describeLanded` :668, `checkConsequences` :684, `sendWaitingToReview` :724;
  `classicalVerdict` and `verifyLesson` `validate.ts:69`, :150; the board's `VALUES`, `material`,
  `legalCaptures`, `settledBalance`; the rule contract and the pack's named symbols. Outside
  `packages` and `tools`, frozen functions are called only by `apps/web/src/lib/balance.ts:10`,
  `:26` and `lib/practice.ts:124` (`balanceOf`) and tests. `git log 8a29877..origin/main` on the
  rule-lesson paths is empty. Different from the reference (all William's own commits, none a
  gardener's): `git log 6d22bfa..origin/main` on the frozen paths lists twelve commits, among them
  `9715966` and `9744c3e` (`analyseGame`, `session.ts:616`, which creates and reveals lessons
  through `startUserTurn`, `userMove` and `replyPlayed`) and `850c5f1` and `541cafc` (the `paced`
  parameter: `startUserTurn`'s `paced = true` :298 and its check :325, `replyPlayed` :567 to
  :583, `checkConsequences`'s :689 and :715). Neither is on the list. **Open for William, not
  decided here:** whether `analyseGame`, the `paced` checks and `replyPlayed` are frozen, and
  whether `isGameFen` (`game.ts:98`, the start-position check `analyseGame` and the API share)
  is; filed as ARCH-047, a guidance item, as ARCH-040 was for the rule lessons. The other commits
  touch `pgn.ts` (not frozen: it reads PGN and creates no lesson), `gameOutcome` and
  `SessionState.result` (`9ee943a`), and ARCH-021's move of the lesson and line facts (`8ba89f0`).
- **Skipped (open PRs):** none. No `gh` here and, as William said, no open PRs. He first named
  two remote branches with no PR, `feat/games-list-source` and `feat/import-by-username`, as in
  flight, and the first pass held back the files they touch. Both were already merged: `git cherry
origin/main origin/<branch>` marks every commit on both with `-`, and `git diff
origin/feat/import-by-username 89bc9e1` and `git diff origin/feat/games-list-source 5a8e3c7` are
  both empty (rebase-merged, the old branches left behind). William confirmed it and lifted the
  hold in the same session, and this survey then covered those files too (below). `git branch -r
--no-merged origin/main` lists 23 branches; only these two were judged, as asked.

- **Did:** started where William pointed: the new import code. Read `analyseGame` and the `paced`
  path in `packages/core/src/session.ts` and `packages/core/src/pgn.ts` in full, then
  `apps/web/src/components/PastGame.tsx`, `game/storage.ts`, `api/queries.ts` and
  `engine/engines.ts`; two read-only agents swept the web import (`ImportGames.tsx`,
  `lib/import.ts`, `lib/result.ts`, `Games.tsx`) and the API's (`app.ts`, `sites.ts`, the
  contract), and a third ran drift checks 1 to 14. Every claim below was re-read on e5e66f2;
  claims that could not be confirmed were dropped. Then the concept pass: replay, imported game,
  game result and source traced through core, contract, API, web and `tools/sim`.
  - Once the hold was lifted: read `packages/core/src/pgn.ts`, `apps/api/src/app.ts`'s import
    routes (`/games`, `/games/imported/check`, `/import/fetch`), `apps/api/src/sites.ts`, the
    contract's import schemas, `apps/web/src/components/ImportGames.tsx`, `Games.tsx`,
    `lib/import.ts`, `lib/result.ts`, `docs/architecture.md` §6 and §7 and ADR 0003, and
    confirmed or dropped each candidate the first pass had noted on them (below).
  - Added: ARCH-043 (refactor, T0: "replay" names the review's stepping and the import's
    analysis), ARCH-044 (refactor, T0: the session state sent to the API through `as never`),
    ARCH-045 (refactor, T0: `analyseGame` takes an opponent it never asks; needs ARCH-047),
    ARCH-046 (guidance: README and concept don't describe import or practice), ARCH-047 (guidance,
    FROZEN: is `analyseGame`, and `paced`, frozen?), ARCH-048 (guidance: the drift checks' "Found"
    is stale and check 7's grep misses arrow functions), ARCH-049 (refactor, T0: two exported
    functions no other file uses); then, on the files the hold had covered, ARCH-050 (bug, T1:
    without `crypto.subtle` an import analyses every game, then fails each as a network error),
    ARCH-051 (bug, T1: the chooser shows a PGN date the core refuses), ARCH-052 (bug, T1: a
    fetched username's Forget line is lost if the request ends after Analyse), ARCH-053
    (refactor, T0: the date limits and recorded result declared on both sides of the API),
    ARCH-054 (refactor, T0: `gameFacts` names three things), ARCH-055 (refactor, T0: five import
    exports no other file uses) and ARCH-056 (refactor, T0: move the import's result views out of
    `ImportGames.tsx`).
  - Updated the evidence of ARCH-015 (still true; more stale lines: the `games` row's columns,
    §4's worker, §9's `POST /moves`), ARCH-016 (still true, lines moved), ARCH-023 (the moves panel
    and the redo stack, the two parts left, re-anchored) and ARCH-030 (code unchanged, lines
    moved; not looked at in a browser).
  - Glossary: new rows for replay, imported game and game result; the lesson kind, reveal and FEN
    rows no longer cite drift that ARCH-011, ARCH-010 and ARCH-007 fixed.
  - Drift checks, what differs from their "Found" (ARCH-048 for the reference itself): 1 clean
    (the core also depends on `@chess-teacher/board`, documented); 2 clean (`checkGame` now
    `app.ts:177`; `sites.ts:9` imports only `PGN_LIMITS` from the core); 3 clean apart from
    `apps/web/scripts/smoke.ts:189`, a test script; 4 only the board's grid (`Board.tsx:269`,
    `:283`) and `tabIndex={-1}` on import headings (focus targets); 5 nothing new (the import's
    " · " joins are allowed by UX-33, below); 6 the `idea` and `Engines.weak` drift gone, the rest as the
    glossary says, plus `source`/`service` (glossary); 7 the contract now holds three predicates
    (ARCH-048); 8 new duplicates below, `ExplanationParts` and the second `sanToUci` gone,
    `GameOutcome` and `RevealState` in core and contract left as before (deliberate); 9 clean;
    10 45 names, ARCH-049 for the two functions, the rest types in exported signatures or public
    package names; 11 `detectMistake` hand-built in four more test files
    (`apps/web/test/explanation-lead.test.ts:10`, `full-strength.test.ts:11`,
    `replay-lessons.test.ts:24`, `packages/core/test/practice.test.ts:34`), not filed: each builds
    the lesson its test needs; 12 `ImportGames.tsx` (962) is now the largest source file,
    `session.ts` 886, `app.ts` 741; 13 env, LLM output and requests are Zod now; 14 ARCH-015,
    ARCH-016 and ARCH-046.
- **Candidates on the files the hold covered, confirmed or dropped** (the first pass had noted
  them in this entry only; each re-read on e5e66f2):
  - Filed as above: the possible bugs (1) to (3) as ARCH-050 to ARCH-052; `PLAYED_FROM_YEAR`,
    `PLAYED_AHEAD_MS` and the recorded result as ARCH-053; the date regex and UTC day formatter
    inside ARCH-051, whose fix removes them; `gameFacts` as ARCH-054 (it has a third meaning, the
    pack's `gameFacts`, `packages/pack/src/move.ts:235`, frozen); `ImportGames.tsx`'s size as
    ARCH-056.
  - Dropped: possible bug (4), the 413. A game's PGN is kept only up to 100,000 UTF-16 units
    (`packages/contract/src/index.ts:183`), at most about 300 KB as JSON for real text (three
    bytes a unit for CJK), so a request past the 512 KB body limit (`apps/api/src/app.ts:143`)
    also needs a state of over about 200 KB, which was not measured; only contrived text (control
    characters, escaped to six bytes each) passes the limit on its own. Not confirmed.
  - Dropped: the `IMPORTED_CHECK_LIMIT` and `PGN_LIMITS.games` pair (pinned by
    `apps/web/test/import.test.ts:91`) and `PgnService` against `PLAYER_SERVICES` (typecheck pins
    the direction that matters, `lib/import.ts:215` to `:217`): noted in ARCH-053's evidence.
  - Dead exports: filed `nameToRemember`, `USER_AGENT`, `CHESSCOM_MONTHS`, `PGN_HEADERS` and
    `Fetched` (ARCH-055); dropped `PgnHeaderName`, `PlayedAt`, `PgnService` (types in exported
    signatures) and `GAME_SOURCES`, `FETCH_SERVICES` (they define the contract's exported types),
    by ARCH-049's rule.
  - Dropped: the " · " joins (`ImportGames.tsx:162`, `Games.tsx:79`, `Principle.tsx:100`). UX-33
    (`docs/design/ux-principles.md:208`) says "Join inline facts with `·`", and each fact comes
    from the catalogue or `Intl`; the joined facts are a list, not a sentence, so UX-32's word
    order rule doesn't apply. Not a violation.
  - `docs/architecture.md` §6 and §7's import parts match the code (ARCH-015's evidence says so).
    ADR 0003 still reads "proposed ... for William to confirm" though its pacing consequence is
    William's (2026-12-05): his to settle, not filed.
- **Proven:** no source changes. `npx prettier --write docs/gardener`, then
  `npx prettier --check .` (whole repo) passes; `git status` shows changes under `docs/gardener/`
  only. The `as never` probe (ARCH-044) was a file written in `apps/web/src`, type-checked with
  `npx tsc --noEmit` and deleted; `git status` was clean after it. ARCH-050 and ARCH-051 were
  reproduced by a throwaway `apps/web/test/` vitest file, run once with `npx vitest run` from the
  repo root (after compiling the git-ignored paraglide output) and deleted; `git status` was clean
  after it. `pnpm` 10 could not be
  installed here, so no `pnpm` command ran.
- **Left deliberately:**
  - `startUserTurn`'s `paced = true` default is what nearly every caller wants (every live
    call); only `analyseGame` passes `false`. That meets `AGENTS.md`'s rule for defaults: not filed.
  - `apps/web/src/game/storage.ts:47` takes a game with no opponent rating as imported where the
    contract has `isImportedGame`; it narrows `opponentRating` to a number for `SavedGame`, so it
    is a type guard as much as a test of the source. Not filed.
  - The `as` casts over our own database rows in the API (`app.ts:201`, `:531`,
    `progress.ts:36`, `:68`, `practice.ts:32`) are reads of our own data, which `AGENTS.md` says
    not to validate.
  - ADR 0003 calls the analysis a replay; ARCH-043 leaves the record as it
    is whatever word William picks.
- **Bugs seen:** ARCH-050 and ARCH-051 (reproduced in a throwaway test) and ARCH-052 (by reading
  only, not reproduced). None fixed.

## 2026-12-05: tend ARCH-049 and ARCH-055 (exports no other file uses)

- **Base:** origin/main 8a29913; branch `claude/gardener-arch-049-055`; PR not opened (no push
  from this run)
- **Frozen list:** re-derived on this branch's tree with the commands in the skill's
  `references/frozen-code.md`: the 20 entry points, the 15 private helpers and constants, the
  board's `VALUES`, `material`, `legalCaptures` and `settledBalance`, and the rule-lesson and
  contract symbols are still declared where the list puts them. Outside `packages` and `tools`,
  frozen functions are still called only by `apps/web/src/lib/balance.ts` and `lib/practice.ts`
  (`balanceOf`), the three web tests the ARCH-022 entry names, and `apps/api/test/api.test.ts`
  (`detectMistake`, as before). `git log --oneline 8a29877..origin/main -- packages/pack/src packages/core/src/rules.ts apps/web/src/engine/rules.ts`
  is empty; `git log --oneline 6d22bfa..origin/main -- packages/core/src packages/board/src packages/engine/src/eval-trace.ts`
  shows the same twelve commits as the toasts entry, none new. `analyseGame`
  (`packages/core/src/session.ts:616`) is not on the frozen list and is untouched here; whether it
  is frozen is still William's open question from the ARCH-022 entry. The files this change
  touches hold no frozen symbol: `practice.ts` is not frozen (William, 2026-12-04), and
  `ruleCopy` in `packages/lesson-text` picks a rule's text by locale; its wording is content and
  is unchanged (only the keyword went). `git diff origin/main...HEAD -- packages tools` changes
  only the `export` keyword on three lines, none a frozen name, so the declaration proof was not
  needed.
- **Skipped (open PRs):** not checked (no `gh` here). Other jobs work at the same time on
  ARCH-053 (`pgn.ts`, `apps/api/src/app.ts`) and ARCH-044 (`lib/import.ts`); this branch changes
  one line in each of `pgn.ts` and `lib/import.ts`, so a rebase stays mechanical.
- **Did:** ARCH-049 and ARCH-055 together, approved by William in session 2026-12-05 ("do a few
  tends" after the survey; he picked the items). First re-checked each name with `git grep -nw`
  over the whole repo (packages, apps with their tests and scripts, tools, docs): every one is
  used only in its own file, apart from the backlog and ledger and the word "Fetched" in two
  comments. `PGN_HEADERS` reaches `packages/core/src/index.ts` only through `export * from
"./pgn.ts"`, which needs no name; `PgnHeaderName` (`typeof PGN_HEADERS`) stays exported, and the
  core is read from source with no declaration output, so the type needs nothing more. Commit 1:
  `export` dropped from `practiceJudging` (`packages/core/src/practice.ts:37`), `ruleCopy`
  (`packages/lesson-text/src/index.ts:562`), `nameToRemember` (`apps/web/src/lib/import.ts:215`),
  `USER_AGENT` and `CHESSCOM_MONTHS` (`apps/api/src/sites.ts:13`, `:23`), `PGN_HEADERS`
  (`packages/core/src/pgn.ts:20`) and `Fetched` (`apps/web/src/components/ImportGames.tsx:70`).
  None kept: all seven were unused elsewhere. No tests-first commit: typecheck is the proof (T0).
  `--numstat` (non-test): 7 added, 7 removed in six files (two lines in `sites.ts`, one in each
  of the others), each line only losing `export`; no moves.
- **Proven:** i18n generated (web and lesson-text). Baseline on 8a29913: `npx tsc --noEmit` passes
  in `apps/web`, `apps/api`, `packages/core` and `packages/lesson-text`. After the change:
  `npx tsc --noEmit` passes in those four and `tools/sim`; `npx eslint .` and
  `npx prettier --check .` (whole repo) pass; `apps/web` Vitest (`--maxWorkers=2`) 23 files, 239
  of 239. Not run in the agent's sandbox, where pnpm 10 could not be installed: `pnpm check`,
  `pnpm smoke` and CI. William runs the smoke on the final tree.
- **Left deliberately:** as both items say, the exported types other exports' signatures use
  (`PgnHeaderName`, `PlayedAt`, `PgnService`), the contract's `GAME_SOURCES` and `FETCH_SERVICES`,
  and the rest of drift check 10's list.
- **Bugs seen:** none.

## 2026-12-05: tend ARCH-053

- **Base:** origin/main 8a29913; branch `claude/gardener-arch-053`; PR not opened (no push from
  this run)
- **Frozen list:** re-derived on this branch's tree with the commands in the skill's
  `references/frozen-code.md`: the 20 entry points, the 15 private helpers and constants, the
  board's `VALUES`, `material`, `legalCaptures` and `settledBalance`, and the rule-lesson and
  contract symbols are still declared where the list puts them. Outside `packages` and `tools`,
  frozen functions are still called only by `apps/web/src/lib/balance.ts` and `lib/practice.ts`
  (`balanceOf`) and the tests the ARCH-022 entry names. `git log --oneline 8a29877..origin/main
-- packages/pack/src packages/core/src/rules.ts apps/web/src/engine/rules.ts` is empty;
  `git log --oneline 6d22bfa..origin/main -- packages/core/src packages/board/src packages/engine/src/eval-trace.ts`
  shows the same twelve commits as the ARCH-023 toasts entry, none since. `analyseGame`
  (`packages/core/src/session.ts:616`) is not on the frozen list and is untouched here; whether
  it is frozen is still William's open question from the ARCH-022 entry. The files this change
  touches (`packages/core/src/pgn.ts`, `apps/api/src/app.ts` and the new
  `apps/web/test/import-contract.test.ts`) hold no frozen symbol, so the declaration proof was
  not needed; `git diff --name-only origin/main -- tools/sim/fixtures tools/sim/games packages/engine/test/fixtures`
  prints nothing.
- **Skipped (open PRs):** not checked (no `gh` here). Other jobs work on other branches at the
  same time, some near `pgn.ts` and `lib/import.ts`: this branch adds one `export` and two
  comment lines in `pgn.ts`, does not touch `lib/import.ts` or `import.test.ts`, and puts its
  tests in a new file so a rebase stays mechanical.
- **Did:** ARCH-053, approved by William in session 2026-12-05 ("do a few tends" after the
  survey). The evidence held on 8a29913: `PLAYED_AHEAD_MS` at `app.ts:93` (used `:407`) and
  `pgn.ts:248` (used `:297`), both `24 * 60 * 60 * 1000`; `PLAYED_FROM_YEAR` at contract
  `index.ts:165` (`:173`) and `pgn.ts:246` (`:262`), both 1000; `RecordedResult` at
  `session.ts:761` against `z.enum(["won", "drawn", "lost"])` at contract `index.ts:78`. The API
  already depends on the core (`apps/api/package.json`, and `app.ts` imports from it). Commit 1
  (tests): `apps/web/test/import-contract.test.ts`, beside `import.test.ts:91`'s pin of
  `IMPORTED_CHECK_LIMIT` (the web app is where both packages meet: the core cannot import the
  contract, and the contract depends on `zod` alone). Two tests: a game the core dates in the
  contract's `PLAYED_FROM_YEAR` is taken by the contract's `playedAt`, and the year before is
  dated by neither; the results `resultOf` gives for 1-0, 0-1 and 1/2-1/2, as either colour, are
  exactly the contract's `result` enum. Commit 2 (move): `pgn.ts` exports `PLAYED_AHEAD_MS` (its
  doc comment says the API holds an imported game's date to it too) and `app.ts` imports it
  from `@chess-teacher/core` and drops its own. `--numstat` (non-test): `app.ts` 1 added, 2
  removed; `pgn.ts` 5 added, 2 removed. Nothing moved between files beyond the one constant.
- **Proven:** i18n generated (web and lesson-text). Baseline on 8a29913: `npx tsc --noEmit` in
  `apps/web` passes. Commit 1: the new tests pass (2 of 2) against the unchanged code; with
  each side changed by hand (then restored), they fail: the core's year 1001 or 999, the
  contract's check 1001 or 999, an extra `aborted` in the contract's enum, `resultOf` giving
  `won` for a draw (1 failure each). `npx eslint .` and `npx prettier --check .` (whole repo)
  pass; `apps/web` Vitest (`--maxWorkers=2`) 24 files, 241 of 241. Commit 2: `npx tsc --noEmit`
  passes in `apps/web`, `apps/api` and `packages/core`; `npx eslint .` and
  `npx prettier --check .` pass; `apps/web` Vitest 24 files, 241 of 241; with `FAKE_LLM=1` and
  no `DATABASE_URL`, `apps/api/test/api.test.ts` and `packages/core/test/pgn.test.ts` 132 of
  132, none skipped (they pin a day ahead on each side: `api.test.ts` "imports a game dated
  more than a day ahead...", `pgn.test.ts` "is unknown when more than a day ahead of now").
  With the core's `PLAYED_AHEAD_MS` set to two days by hand (then restored), the API's test
  fails, so `app.ts` reads the core's value. Not run in the agent's sandbox, where pnpm 10
  could not be installed: `pnpm check`, `pnpm smoke` and CI. Nothing in `apps/web/src` changed.
- **Left deliberately:** `PLAYED_FROM_YEAR` and the recorded result stay declared in both the
  core and the contract, pinned by the new test; whether the contract may depend on the core is
  William's to decide (the item's other option). `GameOutcome` (contract `index.ts:292`, core
  `session.ts:750`) stays in both, as the item says. The `as never` that hides the state from
  the contract's type (ARCH-044) is untouched. The core's comment on its `PLAYED_FROM_YEAR` ("As
  the API's") is kept as it is. The test reads the contract's `playedAt` through
  `CreateGameBody.options[1]` (the imported game's body, second in the union), as the field's
  schema is not exported; reordering the union fails typecheck there.
- **Bugs seen:** none.

## 2026-12-05: tend ARCH-044 (the session state sent through one cast)

- **Base:** origin/main 8a29913; branch `claude/gardener-arch-044`; PR not opened (no push from
  this run)
- **Frozen list:** re-derived on this branch's tree with the commands in the skill's
  `references/frozen-code.md`: the 20 entry points, the 15 private helpers and constants, the
  board's `VALUES`, `material`, `legalCaptures` and `settledBalance`, and the rule-lesson and
  contract symbols are still declared where the survey's entry puts them. Outside `packages` and
  `tools`, frozen functions are still called only by `apps/web/src/lib/balance.ts` and
  `lib/practice.ts` (`balanceOf`) and tests. `git log --oneline 8a29877..origin/main` on the
  rule-lesson paths is empty; `6d22bfa..origin/main` on the frozen paths lists the same twelve
  commits as the survey's entry, and `e5e66f2..origin/main` on them is empty. No difference from
  the survey's list. `analyseGame` (`packages/core/src/session.ts:616`) is not on the frozen list
  (ARCH-047 is still William's question) and is untouched here. The files this change touches
  (`apps/web/src/api/client.ts`, `api/queries.ts`, `game/storage.ts`, `lib/import.ts` and the
  new `apps/web/test/contract-state.test.ts`) hold no frozen symbol: `lib/import.ts` calls
  `analyseGame` through the core, and this change does not touch that call.
  `git diff --stat origin/main...HEAD -- packages tools apps/web/src/engine` is empty, so the
  declaration proof was not needed.
- **Skipped (open PRs):** not checked (no `gh` here). Other jobs tend ARCH-049 with ARCH-055 and
  ARCH-053 on other branches at the same time, near `lib/import.ts`; this branch changes there
  only the `../api/client.ts` import and the `state` line of `bodyOf` (with its comment).
- **Did:** ARCH-044, approved by William in session 2026-12-05 ("do a few tends" after the
  survey; he picked the items). The evidence held on 8a29913: `as never` at
  `apps/web/src/api/queries.ts:139`, `game/storage.ts:91` and `lib/import.ts:254`. Commit 1
  (move): `contractState(state: SessionState): CreateGameBody["state"]` in
  `apps/web/src/api/client.ts` (next to the typed `api` calls the bodies go to) holds the one
  cast, with a comment saying why: the core's interfaces have no index signature for the
  contract's `z.looseObject`. A plain `as` is refused (`TS2352`, "Index signature for type
  'string' is missing in type 'TeachingConfig'", on `config`), so the cast goes through
  `unknown`, as `queries.ts` already does when loading a saved state. The three call sites call
  it; `lib/import.ts`'s comment on the cast went with it. The function returns its argument, so
  the bodies sent are unchanged. Commit 2 (tests): `apps/web/test/contract-state.test.ts`, two
  tests: it returns the state itself, not a copy; and the contract's `SessionStateSchema` accepts
  what it returns for a new game, a game analysed with `analyseGame` that has a lesson, and that
  game with an imported result. Not tests-first: the function did not exist before the move, and
  two of the three call sites already had what they send pinned: `createGame`'s whole body
  (`apps/web/test/storage.test.ts:135`) and the import's state, by its fields (`apps/web/test/import.test.ts:256`,
  `:258`, `:443-451`), through a fake `fetch`. The third is not: the Saver's `PUT`
  (`game/storage.ts:91`) is checked only for `opponentRating` and `expectedVersion`
  (`storage.test.ts:203-206`), so no web test pins the state it sends. That gap is left as found;
  `apps/api/test/api.test.ts` sends the core's states to the real routes, but not through the
  Saver. `--numstat` (non-test): `client.ts` 10 added; `queries.ts`,
  `storage.ts` 2 added, 2 removed each (an import and a call); `lib/import.ts` 2 added, 3
  removed. 16 added, 7 removed, nothing moved.
- **Proven:** i18n generated (web and lesson-text). Baseline on 8a29913: `npx tsc --noEmit` in
  `apps/web` passes; `apps/web` Vitest (`--maxWorkers=2 --testTimeout=60000`) 23 files, 239 of 239. With both commits: `npx vitest run test/contract-state.test.ts` 2 of 2; with the function
  changed by hand (then restored), each change fails tests: returning a copy (1 fails), renaming
  each lesson's `fenBefore` (2 fail). `npx tsc --noEmit` in `apps/web`, `npx eslint .` and
  `npx prettier --check .` (whole repo) pass; `apps/web` Vitest 24 files, 241 of 241.
  `git grep -nE ' as never\b' -- apps/web` finds none. Not run in the agent's sandbox, where pnpm 10
  could not be installed: `pnpm check`, `pnpm smoke`, a look in light and dark, and CI. William
  runs the smoke on the final tree.
- **Left deliberately:** whether the contract could type the state so no cast is needed (the
  item leaves it to William); the reverse cast when loading, `g.state as unknown as
SavedSessionState` (`queries.ts:129`), which `upgradeSession` then brings up to date; the
  `as never` in `apps/api/src/explain.ts` (the Anthropic SDK, ARCH-003's ledger) and in
  `apps/api/test/api.test.ts` (tests sending bodies the server should refuse or old saves).
- **Bugs seen:** none.

## 2026-12-06: tend ARCH-054 (`gameFacts` names three different things)

- **Base:** origin/main d41d6c1 (rebased onto PR #103; the work was cut on 33818ea); branch `claude/gardener-arch-054`; PR not opened (no push from
  this run)
- **Frozen list:** re-derived on this branch's tree with the commands in the skill's
  `references/frozen-code.md`: the 20 entry points, the 15 private helpers and constants, the
  board's `VALUES`, `material`, `legalCaptures` and `settledBalance`, and the rule-lesson and
  contract symbols are still declared where the list puts them, the pack's `gameFacts` among
  them (`packages/pack/src/move.ts:235`). Outside `packages` and `tools`, frozen functions are
  still called only by `apps/web/src/lib/balance.ts` and `lib/practice.ts` (`balanceOf`), the
  three web tests the ARCH-022 entry names and `apps/api/test/api.test.ts`.
  `git log --oneline 8a29877..origin/main` on the rule-lesson paths is empty;
  `6d22bfa..origin/main` on the frozen paths now lists fourteen commits, the two since the
  survey (`d7e822a`, ARCH-049 and ARCH-055; `f225701`, ARCH-053) touching only `pgn.ts` and
  `practice.ts`, neither frozen. No difference from the survey's list. `analyseGame`
  (`packages/core/src/session.ts:616`) is not on the frozen list (ARCH-047 is still William's
  question) and is untouched here. The one file this change touches,
  `apps/web/src/components/ImportGames.tsx`, holds no frozen symbol;
  `git diff --name-only origin/main -- packages tools` prints nothing, so the declaration proof
  was not needed.
- **Skipped (open PRs):** not checked (no `gh` here). Another job will split `ImportGames.tsx`
  (ARCH-056); this branch changes two lines there, so a rebase stays mechanical.
- **Did:** ARCH-054, approved by William in session 2026-12-05 ("let's do a few more"). The
  evidence held on 33818ea: `gameFacts` at `ImportGames.tsx:158`, called once at `:606`; no
  `whereAndWhen` in the repo. Commit 1: the private function renamed to `whereAndWhen`, after its
  comment "Where and when it was played"; the `facts` variable at its call site kept its name.
  `--numstat` (non-test): 2 added, 2 removed in one file; no moves. No tests-first commit:
  typecheck is the proof (T0).
- **Proven:** i18n generated (web and lesson-text). After the change: `npx tsc --noEmit` in
  `apps/web` passes; `npx eslint .` and `npx prettier --check .` (whole repo) pass; `apps/web`
  Vitest (`--maxWorkers=2 --testTimeout=60000`) 243 of 243. `git grep -nw gameFacts -- apps/web`
  finds only `lib/result.ts`'s and its callers. Not run in the agent's sandbox, where pnpm 10
  could not be installed: `pnpm check`, `pnpm smoke`, a look in light and dark, and CI. Nothing a
  player sees changed.
- **Left deliberately:** `lib/result.ts`'s `gameFacts` and the pack's, as the item says.
  ARCH-051's **Files** still says "shown by `gameFacts` in `ImportGames.tsx`"; the next survey
  updates it. The rest of `ImportGames.tsx` (ARCH-056).
- **Bugs seen:** ARCH-057 (three 2026-12-05 ledger entries spliced into one another; not
  rewritten here, the ledger is append-only).

## 2026-12-06: tend ARCH-023 (the moves panel)

- **Base:** origin/main 77c7b8d (rebased; the work was cut on d41d6c1); branch `claude/gardener-arch-023-moves`; PR not opened (no push
  from this run)
- **Frozen list:** re-derived on this branch's tree with the commands in the skill's
  `references/frozen-code.md`: the 20 entry points, the 15 private helpers and constants, the
  board's `VALUES`, `material`, `legalCaptures` and `settledBalance`, and the rule-lesson and
  contract symbols are still declared where the list puts them. Outside `packages`, `tools` and
  tests, frozen functions are still called only by `apps/web/src/lib/balance.ts` and
  `lib/practice.ts` (`balanceOf`). `git log --oneline 8a29877..origin/main` on the rule-lesson
  paths is empty. `6d22bfa..origin/main` on the frozen paths now lists fourteen commits, two more
  than the ARCH-044 entry: `d7e822a` (ARCH-049 and ARCH-055: `export` dropped from `PGN_HEADERS`
  in `pgn.ts` and `practiceJudging` in `practice.ts`) and `f225701` (ARCH-053: `pgn.ts` exports
  `PLAYED_AHEAD_MS`). Neither touches a frozen symbol; the list is otherwise as the ARCH-044
  entry has it. `analyseGame` (`packages/core/src/session.ts:616`) is not on the frozen list
  (ARCH-047 is still William's question) and is untouched here. The files this change touches
  (`apps/web/src/App.tsx`, the new `apps/web/src/components/MovesPanel.tsx` and
  `apps/web/scripts/smoke.ts`) hold no frozen symbol: `App.tsx` imports only `gameOf` and
  `isUserTurn` from the core, neither on the list. `git diff --stat origin/main...HEAD -- packages
tools apps/web/src/engine` is empty, so the declaration proof was not needed, and
  `git diff --name-only origin/main -- tools/sim/fixtures tools/sim/games packages/engine/test/fixtures`
  prints nothing.
- **Skipped (open PRs):** not checked (no `gh` here). Another job tends another item on its own
  branch at the same time, and a third PR renames one helper in `ImportGames.tsx`; this branch
  does not touch `ImportGames.tsx`, and in `App.tsx` only replaces the moves panel block with one
  `MovesPanel` element and removes the imports and the `APPLE` constant only it used, so rebases
  stay mechanical.
- **Smoke harness:** commit 1 also makes a failing smoke step print the first four lines of the
  error instead of the first (`smoke.ts:324`), because the Playwright call log (which locator
  timed out) is on lines 2 to 4; the maintainer ran the step on the pre-move code and on the
  final tree, and it passes on both.
- **Did:** ARCH-023, the moves panel concept only, picked in session, 2026-12-06, under the item's
  approval of one PR per concept. The evidence held on d41d6c1: `App.tsx` 449 lines, the panel
  at `:404` to `:442`, `APPLE` (`:55` to `:56`) used only by it. Commit 1 (tests): no test pinned
  the panel (the smoke reads the move list's buttons, never the heading, the hints, or the Undo
  and Redo buttons; the ARCH-042 step presses Ctrl+Z, not a button), and the web tests have
  no DOM or React renderer, so the panel's outcomes go in a smoke step, "the moves panel's Undo
  and Redo take back a move and play it again", after the Ctrl+Z-in-a-dialog step: the "Moves"
  heading (level 2) and the two hints show; Undo announces `Control+Z Meta+Z` and Redo
  `Control+Shift+Z Meta+Shift+Z Control+Y` (`aria-keyshortcuts`); focusing Undo (the earlier steps used the keyboard) shows the tooltip
  "Undo Ctrl+Z" (headless Chromium on Linux is not an Apple platform); with nothing undone Undo is
  on and Redo off; Undo takes back the player's move and the reply (two moves fewer); Redo plays
  the same moves again and is off after. Commit 2 (move): the heading, the two `IconButton`s, the
  `MoveList`, the two hints, the comment and `APPLE` move into `MovesPanel({ startFen, moves,
orientation, onUndo, onRedo, canUndo, canRedo })` in `apps/web/src/components/MovesPanel.tsx`;
  `GameApp` renders it where the block was, passing `state.startFen`, `state.moves`,
  `orientation`, `undo`, `redo`, `g.canUndo` and `g.canRedo`. Markup, classes, labels, shortcuts
  and the message keys are as before. `--numstat` (non-test): `App.tsx` 10 added, 46 removed;
  `MovesPanel.tsx` 65 added. Of those 65, 32 lines moved unchanged but for indentation (the
  `ParaglideMessage` and `lucide-react` imports, `APPLE` and its comment, and the panel's markup);
  changed in the move: the three imports' paths, the four props read from `onUndo`, `onRedo`,
  `canUndo`, `canRedo` in place of `undo`, `redo`, `g.canUndo`, `g.canRedo`, and the `MoveList`
  element on one line (prettier) reading `startFen` and `moves` in place of `state.startFen` and
  `state.moves`; new: the `m` and `Orientation` imports, the doc comment, the signature and its
  types, and the `return`. In `App.tsx`, new: the import and the nine-line element.
- **Proven:** i18n generated (web and lesson-text). Baseline on d41d6c1: `npx tsc --noEmit` in
  `apps/web` passes; `apps/web` Vitest (`--maxWorkers=2 --testTimeout=60000`) 25 files, 243 of 243.
  Commit 1: `npx eslint apps/web/scripts/smoke.ts` and `npx prettier --check` pass; the smoke is
  not typechecked by `apps/web`'s `tsc` (ARCH-058), so it was checked with a throwaway config
  including it, which reports only the file's missing Node types, none in the new step. Commit 2,
  smoke step unchanged: `npx tsc --noEmit` in `apps/web`, `npx eslint .` and
  `npx prettier --check .` (whole repo) pass; `apps/web` Vitest 25 files, 243 of 243. Not run in
  the agent's sandbox, where pnpm 10 could not be installed and there is no Chromium: `pnpm
check`, `pnpm smoke` (so the new step has not yet run, on either commit), a look in light and
  dark, and CI. William runs the smoke on the final tree; the new step should pass on both
  commits.
- **Left deliberately:** the redo stack in `useGame.ts` (the item's last part); `useUndoShortcuts`
  and where `undo` and `redo` come from (`App.tsx` still destructures them from `g` for both the
  shortcuts and the panel); the `Reveal` the panel alternates with, and the ternary that chooses
  between them (the reveal's rules go with ARCH-019). The panel on a phone (the smoke's phone step
  reads the drawer, not the Undo and Redo buttons), and the tooltip's ⌘ text on an Apple platform,
  are not pinned.
- **Bugs seen:** ARCH-058, nothing typechecks `apps/web/scripts/smoke.ts`; filed, not fixed.

## 2026-12-06: tend ARCH-056 (the import's analysing and results views)

- **Base:** origin/main 90d33c6 (rebased onto the moves-panel merge; the work was cut on d41d6c1);
  branch `claude/gardener-arch-056`; PR not opened (no push from this run)
- **Frozen list:** re-derived on this branch's tree with the commands in the skill's
  `references/frozen-code.md`: the 20 entry points, the 15 private helpers and constants, the
  board's `VALUES`, `material`, `legalCaptures` and `settledBalance`, and the rule-lesson and
  contract symbols are still declared where the list puts them. Outside `packages` and `tools`,
  frozen functions are still called only by `apps/web/src/lib/balance.ts` and `lib/practice.ts`
  (`balanceOf`), the three web tests the ARCH-022 entry names and `apps/api/test/api.test.ts`.
  `git log --oneline 8a29877..origin/main` on the rule-lesson paths is empty;
  `6d22bfa..origin/main` on the frozen paths lists the same fourteen commits as the ARCH-054
  entry. No difference from that entry's list. `analyseGame`
  (`packages/core/src/session.ts:616`) is not on the frozen list (ARCH-047 is still William's
  question) and is untouched here: `ImportGames.tsx` calls it through `analyse`, which stays
  where it was. The files this change touches (`apps/web/src/components/ImportGames.tsx`, the new
  `components/ImportResults.tsx`, `apps/web/src/lib/import.ts`, and the tests `import-results`,
  `import-choose` and `import-fetch`) hold no frozen
  symbol; `git diff --name-only origin/main -- packages tools` prints nothing, so the
  declaration proof was not needed, and
  `git diff --name-only origin/main -- tools/sim/fixtures tools/sim/games packages/engine/test/fixtures`
  prints nothing.
- **Skipped (open PRs):** not checked (no `gh` here). ARCH-054 renamed `gameFacts` to
  `whereAndWhen` in `ImportGames.tsx` and merged while this ran; the rename is in the part that
  stays, and the rebase was clean. Another job tends another item in parallel; this branch
  touches no file outside the three above and `docs/gardener/`.
- **Did:** ARCH-056, picked in session, 2026-12-06. The evidence held on d41d6c1:
  `ImportGames.tsx` was 962 lines, with `Analysing` at `:795`, `Results` `:815`,
  `RememberedName` `:889` and `ResultRow` `:929`. Which views go where, re-read: the item's four
  later-stage views move, with `REMEMBERED` and `FORGOT`, which only `RememberedName` reads;
  `ChooseGames`, `FetchForm`, `FetchMore`, `ImportedBefore` and `SideChoice` stay, with the
  page's state, handlers and `importStatus`, because they are the edit and choose stages, two
  tests render `ChooseGames` from `ImportGames.tsx`, and `whereAndWhen` (ARCH-054) is theirs.
  Commit 1 (tests): `apps/web/test/import-results.test.ts`, six tests rendering the views with
  `renderToStaticMarkup`, as `import-choose.test.ts` does (`Results` inside a
  `QueryClientProvider`, for `RememberedName`'s mutations): while analysing, the game and move
  it is on (counting only the games chosen that read, before the first progress), the progress
  bar's value and name, the note and Stop; once stopping, the message and Stop disabled; the
  results' summary, each game read or analysed listed with its outcome or why it couldn't be
  read, a game not chosen left out; a review link for each game saved now or before, and only
  those; Practise only once a game is saved, Retry only for games failed, unanalysed or
  cancelled, Import more and See your games; each remembered name said, with Forget. To render
  them, `Analysing` and `Results` gain `export` (prettier then wraps `Analysing`'s signature).
  Commit 2 (move): the 168 lines from `Analysing` to the end of the file (174 after that wrap)
  move to `components/ImportResults.tsx`, byte for byte the same as commit 1's
  (`cmp` of the two blocks). `ImportGames.tsx` imports `Analysing` and `Results` from it. In the first version it
  also exported `Stage`, `Ready`, `isReady`, `problemText` and `gameTitle` for the moved views;
  the cycle section below replaces that (they now live in `lib/import.ts`). The test's one import
  line becomes two; its assertions are unchanged.
  `--numstat` against origin/main (non-test, final tree): `ImportGames.tsx` 12 added, 251
  removed; `ImportResults.tsx` 198 added; `lib/import.ts` 69 added. Moved: the 168 lines of the
  views (174 in the new file) and the 69 lines of helpers and types. New: the new file's import
  lines and the `export` keywords. `ImportGames.tsx` is now 723 lines, `ImportResults.tsx` 198.
- **Proven:** i18n generated (web and lesson-text). Baseline on d41d6c1: `npx tsc --noEmit` in
  `apps/web` passes; `apps/web` Vitest (`--maxWorkers=2 --testTimeout=60000`) 243 of 243.
  Commit 1, before the move: `npx vitest run test/import-results.test.ts` 6 of 6; eight hand
  mutations of the views (then restored) each fail one test: saved only when imported; cancelled
  games not retried; every row shown; the review link only when imported; analysing counting
  every row; Stop never disabled; Stop always disabled; remembered names not shown. (Stop never
  disabled passed at first: the test's pattern matched a `data-disabled:` class name; it now
  looks for the `disabled` attribute, and the mutation fails.) After the
  first rebase (onto 77c7b8d), at commit 1: `npx tsc --noEmit`, `npx eslint .`, `npx prettier --check .`
  (whole repo) pass, Vitest 26 files, 249 of 249. At commit 2: the same pass, Vitest 26 files,
  249 of 249, the six new tests unchanged but for their import line. `npx vite build` was tried
  for the import cycle below: all 4261 modules transformed, then it stopped on
  `models/maia3-5m-int8.onnx`, a downloaded model not in this worktree, so no bundle was made. Not
  run in the agent's sandbox, where pnpm 10 could not be installed and there is no Chromium:
  `pnpm check`, `pnpm smoke` (its import steps read the results' summary, the remembered name,
  Forget and Undo, Import more and See your games), a look in light and dark, and CI. William runs
  the smoke on the final tree. Nothing a player sees changed.
- **Import cycle, fixed in this PR:** the first version of the move left `ImportResults.tsx` importing
  `gameTitle`, `isReady`, `problemText` and the `Stage`, `Ready` and `ImportRow` types from
  `ImportGames.tsx`, which imports the views: a cycle (harmless at run time, as the values are read
  only while rendering, but the repo has no rule for or against cycles). A reviewer asked for it to
  go in this PR, so those helpers and types (and `Fetched`, which `Stage` uses) moved, unchanged but for
  `export`, to `lib/import.ts`; `ImportResults.tsx` no longer imports `ImportGames.tsx`, and the tests' import
  lines changed with them (`import-choose`, `import-fetch`, `import-results`). After it, on the tree rebased onto 90d33c6: `npx tsc --noEmit`, `npx eslint .`,
  `npx prettier --check .` (whole repo) pass, Vitest 26 files, 249 of 249, and the smoke passes.
- **Left deliberately:** the views of choosing games, and lifting logic out of `ImportGames` itself (T1, as the item
  says). The test does not press anything: the web tests have no DOM or event renderer, so Stop,
  Retry, Forget and Undo are pinned by what they show, and pressed only in the smoke (Forget, Undo,
  Import more, See your games).

## 2026-12-06: ARCH-047 (the imported-game replay is frozen)

- **Base:** origin/main a3b7bba; branch `claude/gardener-arch-047`; docs only.
- **Did:** William's answer in session, 2026-12-06: freeze `analyseGame` and the `paced` checks
  with `replyPlayed`; leave `isGameFen` unfrozen, covered by unit tests (separate branch
  `claude/test-is-game-fen`). `frozen-code.md`: new section 6, a "Decided" note, `analyseGame` and
  `replyPlayed` in the re-derive greps. ARCH-047 shipped; ARCH-045's `Needs` now says what was decided. William also approved ARCH-045 and ruled that
  type-only signature changes of frozen symbols are fine when no runtime caller is affected
  (`frozen-code.md`, "What a legitimate move is").
- **Proven:** `git diff --stat origin/main...HEAD` shows `docs/gardener/` and the one skill reference
  only; no source changed, so the declaration proof was not needed.
- **Left deliberately:** whether `lessonGap` is frozen (still open, section 4).

## 2026-12-06: tend ARCH-045 (`analyseGame` asks for no opponent)

- **Base:** origin/main 9cb08c0; branch `claude/gardener-arch-045`.
- **Did:** William approved ARCH-045 in session, 2026-12-06, and ruled that type-only signature changes of
  frozen symbols are fine when no runtime caller is affected (PR #106 puts that in `frozen-code.md`). `analyseGame` takes
  `Omit<Engines, "opponent">` and builds the full `Engines` once, with a `PLAYED_ALREADY` opponent
  that rejects if asked (`session.ts`); the web's `PLAYED_ALREADY` and the throwing opponents in
  `apps/api/test/api.test.ts`, `apps/web/test/scholars.ts` and the core's `analyse.test.ts` are gone.
  The frozen body changes by one line (`const engines: Engines = { ...withoutOpponent, opponent:
PLAYED_ALREADY };`) and the parameter name and type; nothing it does changed.
- **Left deliberately:** the test `needs no opponent` already ran at runtime before the change (the
  opponent was never read); the change is in the type.
- **Bugs seen:** none.

## 2026-12-06: tend ARCH-043 (the import's analysis is not a replay)

- **Base:** origin/main e18f68f; branch `claude/gardener-arch-043`.
- **Did:** William approved the survey's words in session, 2026-12-06: "replay" is the review's
  board stepping through a finished game; what `analyseGame` does is "analyse an imported game".
  `getReplayEngines` is `getImportEngines` (`apps/web/src/engine/engines.ts`, its one caller
  `ImportGames.tsx`), no alias, and its doc comment says analysing. The doc comments of
  `startUserTurn` and `checkConsequences` (`session.ts`) say "the analysis of an imported game".
  `GLOSSARY.md`: the replay and imported game rows.
- **Proven:** the declaration script from `frozen-code.md` on `packages/core/src
packages/board/src packages/engine/src packages/pack/src`, `--rev origin/main` against the
  branch: empty diff (the comments are outside the bodies). Typecheck of core, web, API and sim;
  the import and imported-review web tests and `packages/core/test/analyse.test.ts`.
- **Left deliberately:** ADR 0003's title and file name ("is replayed", a decision record, and the
  path `analyseGame`'s doc comment cites); `recentUserMoves`'s local `replay` (a frozen body,
  and a game rebuilt to read its moves, not the import); the test name in `analyse.test.ts`
  ("as a replay doesn't", the analysis sense, but tests were out of scope); the recorded-game
  replays in `tools/sim`.

## 2026-12-06: ARCH-050 (an import id without `crypto.subtle`)

- **Base:** origin/main fa87d80; branch `claude/fix-import-id-no-subtle`.
- **Did:** William's decision in session, 2026-12-06: polyfill. New `apps/web/src/lib/sha256.ts`, a
  small synchronous pure-TypeScript SHA-256; `importIdOf` uses it only when `crypto.subtle` is
  missing (plain http other than localhost), and `crypto.subtle.digest` otherwise. The id is
  unchanged: the first 32 lowercase hex characters of SHA-256 of `${startFen}\n${moves}` as UTF-8, so
  ids already stored in the games table still match. The comments on `importedBefore` and `save`
  that said the id fails without secure crypto are gone or reworded. The two tests that mocked a
  rejecting `crypto.subtle.digest` stay (the code still catches a failing digest in both places),
  renamed to no longer claim it is what plain http does. The server's own sha256
  (`apps/api/src/app.ts`) is untouched.
- **Proven:** a red test first (commit "a failing test"): with `vi.stubGlobal("crypto", {})`,
  `importIdOf` rejected with `TypeError: Cannot read properties of undefined (reading 'digest')`;
  after the fix it gives the same ids as with `crypto.subtle` for no moves, Scholar's mate and a
  200-ply game. `apps/web/test/sha256.test.ts` checks the published digests of "" and "abc" and
  agrees with `node:crypto` on 0, 3, 55, 56, 57, 63, 64, 65 and 1000 bytes. `npx tsc --noEmit`
  (apps/web), `npx eslint` on the changed files, `npx prettier --check .`, and Vitest on the
  sha256, import, imported-review, import-choose and import-fetch files (62 of 62) pass.
- **Left deliberately:** no README note that the dev server needs https. Whether the rest of the
  app (sign-in cookies, say) works on plain http other than localhost is unchecked.
- **Bugs seen:** none.

## 2026-12-06: ARCH-048 (the drift checks' "Found" lines, and check 7's grep)

- **Base:** origin/main 21e447d; branch `claude/gardener-arch-048`; docs only.
- **Did:** William's answer in session, 2026-12-06: the contract may hold small type-guard
  predicates. `drift-checks.md`: check 7's "Found" says so and lists the four predicates;
  the check gets a second grep, `export const X = (...)`, that finds arrow functions. That grep
  also found `isRuleId` (`packages/contract/src/index.ts:25`), which the survey's three missed.
  "Found" of checks 1, 3, 8 and 13 refreshed against the code on origin/main: 1 the core also
  depends on `@chess-teacher/board`; 3 the FEN parsing left is `maia.ts:41` and
  `tools/sim/src/bench/build-items.ts:93`; 8 `GameOutcome` and `RevealState` in core and contract
  are deliberate, `ExplanationParts`, the second `sanToUci` and the web's `RevealState` re-export
  are gone; 13 env, LLM output and requests are Zod. Checks 2, 4, 5, 6, 9 to 12 and 14 still
  describe `0c2a6da`, and say so in the file's intro.
- **Proven:** `git diff --stat origin/main...HEAD` shows `docs/gardener/` and the one skill
  reference only; `npx prettier --check .` passes; each symbol the refreshed lines name was
  found with `git grep` on origin/main.
- **Left deliberately:** the "Found" lines of checks 2, 4, 5, 6, 9, 10, 11, 12 and 14.

## 2026-12-06: ARCH-052 (a name a fetch remembers after Analyse)

- **Base:** origin/main 46d0b2d; branch `claude/gardener-arch-052`.
- **Did:** William's decision in session, 2026-12-06: Analyse waits for the remember request. New
  `FetchedName` (`apps/web/src/lib/import.ts`) keeps the latest fetch's request to remember its
  username as a promise that never rejects (a failed request remembered nothing); `read(fetch)`
  waits for it, at most 3 seconds (the API client sets no timeout, so a hung request would
  otherwise hold the analysis), and gives the name if it was new and no other fetch came since.
  `ImportGames`'s `onAnalyse` awaits it before setting `remembered` and starting the run. Pressing
  Analyse again, Edit, Fetch more or leaving the page while it waits bumps `paste`, and the
  waiting Analyse then doesn't start. Review fix: while it waits, the choose stage is pending
  (`waiting` on the `choose` stage): Analyse shows as pending, "Starting the analysis…" shows by
  the buttons and is said by the status region, and the tick boxes, side choices, Edit and Fetch
  more are disabled (UX-11, UX-12). `Checkbox` and `RadioGroup` gained `isDisabled` for it; a
  disabled `RadioGroup` is muted, not struck through like a ruled-out option (UX-36). The
  `paste` guards stay as defence, and a dropped Analyse clears the pending state. Second review
  fix: after the wait, `onAnalyse` reads the choices again from the current choose stage (a
  `latestStage` ref), through the new pure `rowsToAnalyse(rows)` that the press-time check uses
  too, so a game the server says was imported before during the wait (which unticks it) is left
  out and counted as already imported; with nothing left to analyse, the wait just ends. The
  `waiting` flag is set before the await and cleared on every path, and it can't stick: a stage
  change replaces the stage, `read` never rejects, and unmounting bumps `paste`. A flag like this
  is what UX-11 warns against; it is kept on purpose, as the choices must hold still while the
  name is awaited.
- **Proven:** a red test first (commit "a failing test", `apps/web/test/import-fetched-name.test.ts`):
  the remember request is a deferred promise resolved only after Analyse reads the name, and the
  results must show "Remembered alice as your Lichess name." with one Forget. On unchanged source
  it failed with `TypeError: FetchedName is not a constructor`; with `FetchedName` holding the old
  logic (the name set when the request resolves, read once) it failed the assertion (the results
  had no remembered line). The web tests can't render `ImportGames` itself (no DOM in Vitest), so
  the test drives `FetchedName` and renders `Results` with what it gives. After the fix:
  `npx tsc --noEmit` (apps/web), `npx eslint` on the changed files, `npx prettier --check .`, and
  Vitest on the import-fetch, import-choose, import and import-fetched-name files (57 of 57; 60 of
  60 after the review fix, 61 of 61 after the second, with a
  `rowsToAnalyse` test of a game found imported before during the wait) pass.
- **Left deliberately:** the player can't change the choices during the wait (at most 3
  seconds): the controls are disabled. Only the server's answer about games imported before can
  change them, and the choices are re-read after the wait for it. No browser run.
- **Bugs seen:** none.

## 2026-12-06: ARCH-030 (a line of moves wraps with its sentence)

- **Base:** origin/main 5b37d2c; branch `claude/gardener-arch-030`.
- **Did:** William approved in session, 2026-12-06: a pressable inline span, because a `<button>`
  is one box in any display and cannot break across lines. New `apps/web/src/ui/InlineButton.tsx`:
  a `<span>` made a button by React Aria's `useButton({ elementType: "span" })`, `useHover` and
  `useFocusRing` (role, tab stop, Enter and Space through `usePress`, press, hover, focus ring),
  setting the data attributes `Button`'s styles read, with the `inline` look (now `inlineLook` in
  `ui/Button.tsx`, shared) plus `box-decoration-clone`. `LineButton` uses it; the space before its
  screen-reader text moved inside that text (outside, it was a place to break before the full
  stop), which is also `select-none`, so copying the sentence copies what is on screen.
  `react-aria` 3.53.1 (the version react-aria-components already pulled in) is now a direct
  dependency of `apps/web`, and ESLint keeps it out of feature code like react-aria-components.
- **Proven:** `apps/web/test/line-button.test.ts` (static render: one `role="button"` span with
  `tabindex="0"` and `aria-expanded="false"`, no `aria-disabled`, nothing pressable around it,
  named by the line then the line spoken, the sentence in order). In headless Chromium, the real
  `LineButton` in a paragraph swept from 140 to 420px wide: the full stop was alone on its line
  at 112 of 141 widths before, 0 after; the text before the line was alone with room for the
  line's first move at 129 widths before, 0 after (at 25 widths it ends its line because that
  move doesn't fit, as any word would). At 300px: "The engine expects" and the line's first line
  share top 18, the full stop and the line's last line share top 42. Tab focuses it with a 2px
  outline; Enter and Space open the popover on key up, Space without scrolling (scrollY 0, 0, 0;
  Space on the page scrolls to 525); Escape closes it and focus returns to it; five held Enter
  keydowns open it once; dragging off cancels the press; a tap opens it; light, dark and forced
  colours keep the outline. Smoke passes (37 steps); `4-reveal-explain`, `4a-reveal-line`,
  `6f-mate-line` and `6g-missed-mate` show wrapped lines followed by their text.
- **Left deliberately:** `MoveButton` stays a `Button`: a single move never wraps, and the move
  list gives it a 44px coarse-pointer target an inline span can't take. Its full stop can still
  drop alone when the move ends within a few pixels of the edge (148 to 152px in the sweep).
  Enter activates on key up, as with every React Aria button, not on key down like a native one.
  Pressed with a mouse, the inline look shows its hover background (`bg-fg/10` as rendered), not
  the pressed one: the classes are the `Button` it had, unchanged.
- **Bugs seen:** the three above, and in `4-reveal-explain` a threatened line ("22...f6 ... Bb4")
  that `MoveText` couldn't place shows bold with only one move pressable.

## 2026-12-06: ARCH-058 (nothing typechecks the smoke test)

- **Base:** origin/main dae5a52; branch `claude/gardener-arch-058`; PR not opened.
- **Did:** a bug, its own PR (William's rule: red then green). New
  `apps/web/tsconfig.scripts.json` extends the app's `tsconfig.json`, includes `scripts` and sets
  `"types": ["node"]` for the scripts only (the app keeps `vite/client`). `apps/web`'s `typecheck`
  now runs `tsc --noEmit && tsc --noEmit -p tsconfig.scripts.json`; root `pnpm typecheck` (and so
  `pnpm check` and CI's `pnpm typecheck` step) runs every package's `typecheck`, so CI runs it.
  `@types/node` is already a root devDependency (26.6.6); no dependency added. `smoke.ts` needed
  no type fixes: with Node's types it compiles clean.
- **Proven:** RED, on the unchanged tree with `.click()` at `scripts/smoke.ts:153` edited to
  `.click({ timeout: "fast" })`: `npx tsc --noEmit` in `apps/web` exits 0. GREEN, same edit with
  the new config: `tsc --noEmit -p tsconfig.scripts.json` fails with
  `scripts/smoke.ts(153,69): error TS2322: Type 'string' is not assignable to type 'number'.`
  (exit 2). Edit reverted both times; the clean tree passes both `tsc` runs, and `--listFiles`
  shows `scripts/smoke.ts` and `@types/node` read. `npx eslint apps/web/scripts/smoke.ts` and
  `npx prettier --check .` pass. Smoke and vitest not run (no behaviour change).
- **Left deliberately:** `scripts/*.mjs` (`copy-stockfish.mjs`, `fetch-maia.mjs`) stay
  unchecked: plain JavaScript, no `allowJs` or `checkJs`.

## 2026-12-06: tend ARCH-023 (the redo stack)

- **Base:** origin/main cf415f1; branch `claude/gardener-arch-023-redo`
- **Frozen list:** not re-derived in this run. The change touches no file under `packages` or
  `tools`: `git diff --stat origin/main...HEAD -- packages tools apps/web/src/engine` is empty, and
  `git diff --name-only origin/main -- tools/sim/fixtures tools/sim/games packages/engine/test/fixtures`
  prints nothing. In `useGame.ts` only the `type SessionState` import from the core goes (it moved
  with the stack); no call of a core function changes.
- **Skipped (open PRs):** not checked (no `gh` here). This branch touches `useGame.ts` only where
  the stack was declared, and the two dependency lists of `undo` and `redo`.
- **Did:** ARCH-023, the redo stack, the last concept, picked in session, 2026-12-06, under the
  item's approval of one PR per concept. The evidence held on dae5a52: `useGame.ts` 382 lines,
  the stack at `:70` to `:76` (`redoStates`, `redoRef`, `setRedoStates`), emptied at `:113` (the
  saver's conflict: another device's version loaded), `:162` (`handle`, when a lesson is
  revealed), `:235` (`move`), `:278` (`newGame`) and `:316` (`rewindTo`), pushed by `undo`
  (`:330`), popped by `redo` (`:338` to `:340`), read by `canRedo` (`:377`). Commit 1 (tests):
  the smoke step from the moves-panel PR pins undo then redo and Redo off after, but none of the
  five places the stack is emptied. `apps/web/test/redo-stack.test.ts` drives `useGame` itself with
  a stand-in for React's hooks (as `toasts.test.ts` does; no DOM library), the server, the engines
  and the four engine-bound core steps stubbed: the stack is empty on load; it gives back the
  undone states latest first, and redo does nothing once it is empty; and it is emptied by a new
  move, a revealed lesson (seen after the lesson is closed, as the reveal itself turns Redo off),
  rewinding to a lesson, a new game, and loading another device's version after a conflict. The
  seven pass on the unmoved code; with each of the five `setRedoStates([])` calls replaced by a
  no-op in turn, exactly its own test fails. Commit 2 (move): the comment, the state, the ref and
  the setter move unchanged into `useRedoStack()` in `apps/web/src/game/useRedoStack.ts`,
  returning `{ redoStates, redoRef, setRedoStates }`; `useGame` calls it where they were, so the
  hooks run in the same order, and every clearing point, `undo`, `redo` and `canRedo` read as
  before. New: the file's imports, a doc comment, the signature and the `return`; `redoRef` is
  added to `undo`'s and `redo`'s dependency lists, because `react-hooks/exhaustive-deps` cannot
  see that a ref from a custom hook is stable (it is the same object every render, so the
  callbacks change exactly when they did).
- **Proven:** `npx tsc --noEmit` (apps/web), `npx eslint` on the three changed files (no
  warnings), `npx prettier --check .`, and Vitest on `redo-stack.test.ts` (7 of 7) on both
  commits.
- **Left deliberately:** the stack's API stays as it was (a setter and a ref, not push, pop and
  clear), so the move changes no line that uses it. No smoke run and no browser look in this run.
- **Bugs seen:** none.

## 2026-12-06: ARCH-015, ARCH-016 (architecture and test docs) and ARCH-051 (declined)

- **Base:** origin/main 3a9f2cd; branch `claude/gardener-docs-015-016`.
- **Frozen list:** not re-derived: docs only, no code touched.
- **Skipped (open PRs):** not checked; no source file changed.
- **Did:** picked in session, 2026-12-06 (William: "tend a few more open tasks"). Docs only,
  one commit each. ARCH-015: `docs/architecture.md` §3 (diagram: Stockfish and Maia-3 workers,
  schemas from `packages/contract`, what the server does, the tables), §4 (layout: `engine`'s
  adapters without the `Engine` interface, which core declares; `contract`, `lesson-text` and
  `tools/maia` added; `packages/api` gone; the Stockfish and Maia workers in `apps/web`), §5
  (`Engine`, `Engines`, `GameEvent`, `SessionState` and the step functions as the core declares
  them; saved to the server, not locally first; the resume test compares state, not events), §7
  (`/health`, `/me/progress`, `/me/progress/:source/:id` and lesson feedback in the endpoint
  list; validation as `checkGame` does it; the data model from the schema, with Better Auth's
  tables and `lesson_feedback`, no `users` or `lessons`; lessons live in `games.state`; auth is
  Better Auth), §8 (explanations written when the reveal asks, D5, no `waitUntil`), §12 (Maia-3
  has played the opponent's normal moves since D16). ARCH-016: §11 item 5 says the parity was
  with the prototype at the time and what the fixtures and the re-recorded games pin now; the
  "parity test" in §11's known gaps is the feature test; README's Tests says a recording holds
  steps and engine results only, so lessons are not pinned, that its opponent is a weakened
  Stockfish, and that the verdict rules are a check games no longer run; `AGENTS.md` names the
  feature-fixture and recorded-game replay tests and says `html.d.ts` is created when first
  needed. ARCH-051: rejected by William (the imported date as a fallback is fine).
- **Proven:** each rewritten claim read in the code on dae5a52. Server: `createApp`'s routes and
  `requireUser` paths, `checkGame` (line ids, `isGameFen`, `Game` per line, `result` only on an
  imported source the board didn't decide), `bodyLimit` (512 KB), the explanation POST (writes
  in the request, `factsHash`, `MAX_ATTEMPTS`), the feedback PUT, `isPrinciple`,
  `PROGRESS_GAMES`, `createAuth` (email and password, Google, 30-day session). Schema: `user`,
  `session`, `account`, `verification`, `games`, `gameColumns`, `playerNames`, `explanations`,
  `coachedGames`, `lessonFeedback`, `practiceItems`. Contract: `SessionStateSchema` bounds,
  `FeedbackBody`, `ExplanationBody`, `IMPORTED_SOURCES`. Core: `Engine`, `AnalyseOptions`,
  `Engines`, `GameEvent`, `GameEventKind`, `SessionState`, `Branch`, `StepResult`,
  `startUserTurn`, `userMove`, `opponentMove`, `rewind`, `takeBack`, `recordFoundCause`,
  `resign`, `finish`, `OpponentMode`, `chooseOpponentMove`. Engine: `UciEngine`, `UciTransport`,
  `processTransport`, `MaiaEngine`, `RecordedEngine`, `parseEvalTrace`. Web: `getEngines`,
  `getImportEngines` and the worker setup in `apps/web/src/engine/engines.ts`, the queued save in
  `apps/web/src/game/storage.ts` (no local storage of games). Tests and recordings:
  `RecordedGame`, `RecordedStep`, `enginesFor`, the resume, scores, rewind, takeback, features
  and verify tests, `record-games.ts` (opponent at Stockfish skill 3), `features.json` (268
  rows, 11 features, hanging and settled, both colours); `classicalVerdict` called only from
  `tools/sim`. `npx prettier --check .` passes. No test or smoke run (docs only, as asked).
- **Left deliberately:** design questions, for William: whether the server should check a
  lesson's facts against the game, as §7 used to say (it now says it doesn't); §9's
  `POST /moves` for offline sync (a plan, not the server today); D9's "OpenAPI is generated"
  (none is; §2 is settled, untouched); §5's `TeachingConfig` "later served from the server" and
  §7.1's token-based mobile sessions (plans). Out of scope: §6 says 1.7 MB and §12 1.8 MB for
  the same Stockfish build; §11's "no checkmate or king-activity lessons occur in the recorded
  games" was not re-checked (recordings no longer hold lessons); README's smoke and layout drift
  stays ARCH-046.
- **Bugs seen:** none filed. Noticed: `explanations.facts_hash` is written but never read (the
  row is one per lesson, not a cache by hash); `startUserTurn`'s `paced` defaults to true, a
  behaviour only `analyseGame` turns off (AGENTS.md: such a parameter should be required).

## 2026-12-07: survey

- **Base:** origin/main 665729f; branch `claude/gardener-survey-2026-12-07`; PR not opened
  (committed locally only, as William asked: no push)
- **Frozen list:** re-derived with the commands in `references/frozen-code.md`. Every symbol it
  names is still declared: `diagnose` `diagnose.ts:90` (`DIAGNOSE_CONFIG` :42, `winChance` :55,
  `isMate` :57, `missedMate` :124); `balanceOf` `engine.ts:17` (`MATE_SCORE` :5, `MATE_BAND` :8);
  `detectMistake` `lessons.ts:270`, `consequenceLanded` :451, `lostMaterial` :461,
  `describeConsequence` :485 (`DEFAULT_CONFIG` :83, `OPPORTUNITY_FEATURES` :26,
  `LOWER_BAR_FROM_MOVE` :32); `lessonFromDossier` `reveals.ts:34`, `positionalEvents` :79,
  `awaitedFor` :107, `awaitedHappened` :121, `describeAwaited` :151, `describeReply` :193,
  `chanceStillThere` :203; `chooseConcepts` `concepts.ts:191`, `rankConcepts` :140
  (`CONCEPT_FAMILIES` :18, `MOTIF_CONCEPT` :65, `MOTIF_ORDER` :75); `judgeLine`, `moveFacts`,
  `winFacts`, `positionalFacts`, `findMotifs` in `claims.ts`; `chooseOpponentMove`
  `opponent.ts:18`, `towardsEvent` :89; in `session.ts`, `activeLesson` :244, `chanceStillOpen`
  :273, `startUserTurn` :295 (`paced = true` :298, its check :325), `keepsMate` :332, `userMove`
  :342 (the packs' block from `engines.rules` :423), `ruleLessons` :474, `advisedMove` :483,
  `ruleLesson` :508, `opponentMove` :550, `replyPlayed` :567, `analyseGame` :622, `hasLanded`
  :663, `describeLanded` :675, `checkConsequences` :692 (its `paced` check :723),
  `sendWaitingToReview` :732; `classicalVerdict` and `verifyLesson` `validate.ts:69`, :150; the
  board's `VALUES`, `material`, `legalCaptures`, `settledBalance`; the rule contract and the
  pack's named symbols. Outside `packages`, `tools` and tests, frozen functions are still called
  only by `apps/web/src/lib/balance.ts:10`, `:26` and `lib/practice.ts:124` (`balanceOf`).
  `git log 8a29877..origin/main` on the rule-lesson paths is empty. `git log e5e66f2..origin/main`
  on the frozen paths lists four commits, none changing frozen logic: `d7e822a` (ARCH-049 and
  ARCH-055: `export` dropped in `pgn.ts` and `practice.ts`), `f225701` (ARCH-053: `pgn.ts`
  exports `PLAYED_AHEAD_MS`), `9c99e40` (ARCH-045: `analyseGame` takes `Omit<Engines,
"opponent">`, approved as a type-only signature change) and `a522aab` (ARCH-043: doc comments).
  **Differences from the reference:** (1) `playedAlready` and `PLAYED_ALREADY`
  (`session.ts:603` to `:606`), added by ARCH-045 after section 6 was written, are read by
  `analyseGame`'s body (`:638`) but declared outside it, and the list doesn't name them; (2) the
  `isGameFen` tests the Decided note places "on branch `claude/test-is-game-fen` until it merges"
  are on `main` (`packages/core/test/game-fen.test.ts`). Both filed as ARCH-068 (guidance, for
  William); nothing here proposes a logic change to a frozen symbol.
- **Skipped (open PRs):** none. No `gh` here; William said no PRs are open, so no file was held
  back.
- **Did:** read the 62 commits since the last survey (`git log --oneline e5e66f2..origin/main`,
  `git diff --stat e5e66f2 origin/main -- apps packages tools`: 43 files) and, in full,
  `ImportGames.tsx`, `ImportResults.tsx`'s imports, `lib/import.ts`'s `importIdOf`,
  `importedBefore`, `rowsToAnalyse`, `FetchedName` and `Stage`, `lib/sha256.ts`,
  `ui/InlineButton.tsx`, `ui/Button.tsx`, `ui/Checkbox.tsx`, `ui/RadioGroup.tsx`,
  `components/MoveButton.tsx`, `MoveText.tsx`, `MovesPanel.tsx`, `game/useRedoStack.ts`,
  `apps/web/tsconfig.scripts.json`, `analyseGame`, `replyPlayed`, `startUserTurn` and
  `checkConsequences` in `session.ts`, the explanation routes and `sha256` in
  `apps/api/src/app.ts`, the `explanations` and `games` tables, `docs/design/components.md`,
  `docs/architecture.md` §2 (D9), §6, §8, §9. The diffs of `apps/api/src/sites.ts`, `pgn.ts`,
  `practice.ts` and `packages/lesson-text` since e5e66f2 are export drops and `PLAYED_AHEAD_MS`
  only. Concept pass: imported game, replay, move and explanation, traced through core,
  contract, API, web and tests.
  - Added: ARCH-059 (bug, T1: a single move in a sentence is still a `<button>`, so its full stop
    can drop alone; an in-sentence variant apart from the move list's 44px one), ARCH-060 (bug,
    T1: three handlers of the import's choose stage set it from the render's copy and can undo
    an "imported before" mark that just arrived; not reproduced), ARCH-061 (decision, T0 or a
    migration: `explanations.facts_hash` is written and never read), ARCH-062 (refactor, T0: the
    contract says `externalId` is the source's id; it is the app's hash of the moves), ARCH-063
    (refactor, T0: `ImportGames.tsx` 761 lines; move the fetch form and Fetch more), ARCH-064
    (refactor, T0: `session.ts` 894 lines; move rewind and take-back out of the frozen flow),
    ARCH-065 (refactor, T0: three import tests write the same PGN reader and Scholar's mate),
    ARCH-066 (guidance: architecture §6 still says the import "replays"), ARCH-067 (decision:
    D9 says OpenAPI is generated; nothing generates it), ARCH-068 (guidance, FROZEN:
    section 6 of the frozen list lags `main`).
  - Updated: ARCH-046's evidence (still true on 665729f).
  - Glossary: new rows for import id, fetched name, pending Analyse and inline button; the
    imported game and game result rows' anchors moved to 665729f.
  - What William asked about, answered:
    (a) `waiting` is set before the await (`ImportGames.tsx:443`) and cleared on every path: the
    run replaces the stage, the dropped branch clears it (`:450`), Edit and Fetch more replace
    the stage, unmounting bumps `paste`, and `FetchedName.read` never rejects (its 3 s timer,
    `lib/import.ts:272`). `latestStage` is written by `setStage` itself, so it is never behind a
    render. The stale reads are elsewhere: ARCH-060.
    (b) `InlineButton` has one use, `LineButton` (`MoveButton.tsx:80`); it takes no `onPress`, so
    any other use compiles and is a tab stop that does nothing, which its doc comment and
    `components.md:28` say. Not filed: nothing uses it so. `MoveButton` is still a `Button`
    (`:38`): ARCH-059.
    (c) Not two implementations of the same id. The import id is made only on the client
    (`importIdOf`, `crypto.subtle` or `lib/sha256.ts`); the server stores and compares the string
    it is sent. The API's `sha256` (`app.ts:735`) hashes the coach's facts for `facts_hash`, a
    different input; it goes if ARCH-061 drops the column.
    (d) `getReplayEngines` and `PLAYED_ALREADY` appear nowhere in `apps/web` or docs (the core's
    `PLAYED_ALREADY` is ARCH-045's); "replay" for the import is left in `docs/architecture.md:197`
    and `:201` (ARCH-066) and in what ARCH-043 left deliberately (the ADR's file name, cited by
    `session.ts:617` and `frozen-code.md:127`; the test name at `analyse.test.ts:348`).
    (e) to (g): drift checks 12, 10 and 11 below.
    (h) `docs/design/components.md` already names `InlineButton`, its `react-aria` hooks
    (`:28`) and the ESLint ban on `react-aria` in feature code (`:17`), which `eslint.config.js:81`
    enforces; `ui/` has every file it implies. The move list's 44px target through `className`
    goes against its "placement only" (`:46`): inside ARCH-059.
    (i) `facts_hash`: confirmed, ARCH-061. `startUserTurn`'s `paced = true` is frozen (section 6):
    only a note. Every caller but `analyseGame` (`session.ts:649`, `:659`) takes the default:
    `useGame.ts:178`, the five `tools/sim` scripts, the smoke and the tests, so it meets
    `AGENTS.md`'s rule (what nearly every caller wants), as the 2026-12-05 survey found. If William
    prefers it required, William's 2026-12-06 rule on type-only signature changes would allow it;
    not filed.
    (j) D9: ARCH-067. §9's `POST /moves` is not filed: §9 ("Doors left open") says it is still
    needed, a plan, as ARCH-015's evidence already says.
  - Drift checks, what differs from their "Found": 1 clean (core depends on `chess.js` and
    `@chess-teacher/board`). 2 clean (no engine or `analyseGame` in `apps/api/src`). 3 the hand
    parsing in `maia.ts` and `build-items.ts` is gone; left are the core's own `game.ts:34`,
    `:35`, `:77`, the smoke (`smoke.ts:189`) and two tests. 4 the board's grid (`Board.tsx:269`,
    `:283`) and `tabIndex={-1}` on the import's headings (`ImportGames.tsx:355`, `:549`,
    `ImportResults.tsx:78`, focus targets). 5 only comments and `console.error` text; the
    `Intl` formatters take the locale. 6 unchanged; new names in the glossary. 7 the four
    predicates William allows, nothing else; the engine imports core types, `MATE_SCORE`,
    `Game` and `turnOf`. 8 new duplicate name `sha256` (web and API, different jobs: (c));
    `GameOutcome`, `RevealState`, `FiredRule` and `Feature` duplicates as before. 9 clean. 10
    40 names, all types in exported signatures or the contract's and the pack's public names
    (`GAME_SOURCES`, `FETCH_SERVICES`, `API_ERROR_CODES`, `PRIMITIVES`, `DEF_TYPES`,
    `RULE_OUTCOMES`, `CAPABILITIES`); widened to `components`, `game`, `ui`, `engine` and `api`
    it adds the types `KnownMoves` and `SettingsStorage`. No dead function: nothing filed. 11
    `detectMistake` hand-built in one more web test (`redo-stack.test.ts:116`), not filed as
    before; the import tests' PGN reader, ARCH-065. 12 over 700 lines: `session.ts` 894
    (ARCH-064), `claims.ts` 766 (frozen whole file: a split is a move, not proposed),
    `ImportGames.tsx` 761 (ARCH-063), `apps/api/src/app.ts` 740 (below). 13 clean: Zod on env,
    LLM output, requests and the sites' JSON (`sites.ts:178`). 14 ARCH-046 (still true),
    ARCH-066, ARCH-067; `components.md` matches `ui/`.
- **Proven:** no source changes. `npx prettier --write docs/gardener`, then
  `npx prettier --check .` (whole repo) passes; `git status` shows changes under
  `docs/gardener/` only. Which of `data-disabled:text-fg-muted` and
  `data-selected:text-on-primary` wins on a disabled group's chosen option (UX-47): a throwaway
  script outside the repo compiled both with the repo's Tailwind 4.3.5 and found the selected
  rule later, so the chosen option keeps its `on-primary` text; deleted after. No vitest file was
  needed: ARCH-060 needs a DOM the web tests lack, ARCH-059 a browser. `pnpm check`, vitest and
  the smoke were not run (docs only, as asked).
- **Left deliberately:**
  - `apps/api/src/app.ts` (740 lines): its routes share `createApp`'s closure (`ownGame`,
    `usedThisMonth`, `remaining`, `period`, `db`, `llm`), so moving the explanation routes out
    is not a pure move. Not filed; for William if he wants the API split.
  - ARCH-030's other notes: Enter activating on key up (every React Aria button does), and the
    inline look showing its hover background when pressed with a mouse (cosmetic, not looked at
    in a browser here). Not filed. Its "threatened line that `MoveText` couldn't place shows bold
    with only one move pressable" (`4-reveal-explain`) was not confirmed: reproducing it needs the
    smoke's lesson; `MoveText` shows an unplaced move as plain bold text by design
    (`MoveText.tsx:43` to `:48`, "a move we can't place stays text").
  - ARCH-051 stays rejected: the chooser's date was not re-raised.
  - A disabled `RadioGroup`'s chosen option looks the same as an enabled one (only the others
    are muted). Not a UX-47 problem (above); whether it should look disabled was not judged.
- **Bugs seen:** ARCH-059 (measured by ARCH-030; not measured again) and ARCH-060 (by reading;
  not reproduced). None fixed.

## 2026-12-07: tend ARCH-063 (the import's fetch form and Fetch more)

- **Base:** ac11f5a (origin/main, after #118 merged), the head of the survey PR #118 (`claude/gardener-survey-2026-12-07`):
  ARCH-063 exists only there, so this branch is stacked on it, not on `origin/main` (William:
  stacked PRs are fine for tending); branch `claude/gardener-arch-063`.
- **Did:** ARCH-063, picked in session, 2026-12-07 (William: "tend 3 of the ready ones"). The
  evidence held on ebac2e9: `ImportGames.tsx` was 761 lines, `FetchProblem` at `:59`,
  `USERNAME_LABEL` `:61`, `FETCH_WHAT` `:65`, `FETCHING` `:69`, `countOptions` `:78`, `countOf`
  `:80`, `FetchForm` `:611` to `:676`, `FetchMore` `:679` to `:710`. All of them moved unchanged,
  doc comments included, to the new `apps/web/src/components/ImportFetch.tsx` (132 lines).
  `ImportGames.tsx` is now 637 lines; it keeps `USERNAME_EMPTY` and imports `FETCHING`,
  `FetchForm`, `FetchMore` and `type FetchProblem`, the four names `ImportFetch.tsx` exports.
  `FETCHING` is exported because the page's status region (`ImportGames.tsx:358` before) reads it;
  the item listed it among the moved names but not among the shared ones. `TextField`'s import
  moved with `FetchForm`, its only user. No symbol renamed, no markup or class changed. No test
  changed: the tests import only `ChooseGames` and `importStatus`, which stay.
- **Proven:** `git diff --color-moved=dimmed-zebra --color-moved-ws=allow-indentation-change`
  on `apps/web/src` shows every moved block as moved; the only new lines are `ImportFetch.tsx`'s
  imports, three blank lines between blocks, the `export` keyword on `FetchProblem`, `FETCHING`,
  `FetchForm` and `FetchMore`, and `ImportGames.tsx`'s import from `./ImportFetch.tsx`. No cycle:
  `ImportFetch.tsx` imports nothing from `components/`. In `apps/web`: `npx tsc --noEmit` passes;
  `npx eslint` on the two files passes; `npx vitest run test/import-fetch.test.ts
test/import-choose.test.ts test/import-fetched-name.test.ts test/import.test.ts` passes (4
  files, 61 tests). `npx prettier --check .` passes. `pnpm check`, the full vitest suite and the
  smoke were not run (not asked for this run); no browser look (no visible change).
- **Left deliberately:** `USERNAME_EMPTY` stays in `ImportGames.tsx`, read only by `fetchGames`.
  The fetch state and `fetchGames` stay with the page's state, as the item proposed.

## 2026-12-07: tend ARCH-065 (the import tests' PGN reader)

- **Base:** 717bba1 (stacked on survey PR #118, where ARCH-065 was filed); branch
  `claude/gardener-arch-065`.
- **Frozen list:** not re-derived: tests only, no file under `src/`, `packages` or `tools`.
- **Skipped (open PRs):** not checked (no `gh` here).
- **Did:** picked in session, 2026-12-07 (William chose it). The evidence held on ebac2e9: the
  same `game(pgn)` in `import-choose.test.ts:8`, `import-fetch.test.ts:18` and
  `import-results.test.ts:11`; the scholar's mate PGN in all three, "Alice" only in the fetch
  test; `ILLEGAL` and `OTHER` identical in the choose and results tests. New
  `apps/web/test/pgn.ts`, beside `scholars.ts`: `game(pgn)` (the reader, text unchanged),
  `scholarsPgn(white)` (the scholar's mate with White's name as the parameter, against bob),
  `ILLEGAL` and `OTHER`. Each test imports what it used and keeps its own `SCHOLARS` constant:
  `scholarsPgn("alice")` in the choose and results tests, `scholarsPgn("Alice")` in the fetch
  test, with a comment on why it is capitalised (`sideOf` is case-blind).
- **Proven:** before and after, Vitest on the three files: import-choose 3, import-fetch 13,
  import-results 6 (22 of 22), the same test names. With the helper broken (Black renamed, the
  result made `*`), 2 of the 22 fail (the fetch test's side and the results test's summary), so
  the tests read the shared PGN. `npx tsc --noEmit` (apps/web), `npx eslint` on the four files,
  `npx prettier --check .`. `git diff --stat` shows `apps/web/test` and `docs/gardener` only.
- **Left deliberately:** the `row` builders (`already` in the choose test, `chosen` in the
  results test) differ on purpose and stay. `import.test.ts` keeps its own `readable` (it demands
  a game that reads) and `SCHOLARS_PGN(headers)` (any headers, not just White's name); `THIRD`
  is used by the results test only and stays there. `import-fetched-name.test.ts` had a fourth copy of the PGN
  and its own reader (found in review): it now uses `scholarsPgn("alice")` and `game` too, with its
  three unreachable `if (!game)` guards gone.

## 2026-12-07: tend ARCH-066 (architecture §6 says the import analyses a game)

- **Base:** 31c35f7 (ARCH-066 exists only there); branch
  `claude/gardener-arch-066`.
- **Did:** William chose ARCH-066 in session, 2026-12-07; the words are ARCH-043's ("analyse an
  imported game"). Both sentences read against `analyseGame` (`session.ts:622`: each move goes
  through `userMove` or `replyPlayed`, with `paced` false) and `lib/import.ts:3`:
  - `docs/architecture.md:197`: "is read by the core (`parsePgn`) and replayed through the live
    game's code" is now "is read by the core (`parsePgn`) and analysed through the live game's
    code".
  - `docs/architecture.md:201`: "A replay isn't paced one lesson at a time as a live game is" is
    now "The analysis isn't paced one lesson at a time as a live game is".
- **Proven:** `git grep -niE 'replay' -- docs README.md AGENTS.md ':!docs/gardener'` after: no
  hit in the import sense. Left are the review's board (`concept.md:69`,
  `ux-principles.md:340`, `:345`), the recorded-game replays and the replay engine
  (`AGENTS.md:7`, `:26`, `README.md:24`, `:49`, `:91`, `:92`, `:107`, `architecture.md:84`,
  `:441`, `:452`, `:466`, `spec/README.md:243`, `spec/benchmark.md:157`) and a game rebuilt move by move with chess.js
  (`spec/README.md:117`, `:118`, `spec/benchmark.md:101` to `:154`, `spec/findings.md:90`,
  `spec/primitives.md:65`, `spec/rules.md:456`, `:457`). `npx prettier --check .` passes; the
  diff is under `docs/` only. No tests run (docs only).
- **Left deliberately:** ADR 0003, title, file name and body (`:10`, `:22`, `:39`, `:42`, `:52`,
  `:55` call the analysis a replay): a decision record, as ARCH-043 and the 2026-12-07 survey
  left it. `GLOSSARY.md` already says it. The test name at `analyse.test.ts:348` (code, out of
  scope). Ledger and backlog history.
- **Bugs seen:** none.

## 2026-12-07: fix ARCH-060 (the import's choose stage set from the render's copy)

- **Base:** origin/main 774eb85; branch `claude/fix-choose-stage-stale-copy`.
- **Did:** William in session, 2026-12-07: do the suggested fix, as a bug (a failing test first,
  then the fix). Two pure functions in `apps/web/src/lib/import.ts`: `applyRowChange(stage,
number, change)` changes one row's `chosen` or `side` in the choose stage and keeps the others,
  and `withChoose(stage, patch)` sets `showErrors` or `waiting` and keeps the rows; both leave any
  other stage as it is. In `ImportGames.tsx` the handlers now update from the latest stage through
  `setStage((s) => ...)`: `onChange` (`:410`) applies the change with `applyRowChange`, and
  `onAnalyse`'s validation failure (`:419`) and pending set (`:427`) use `withChoose`; the
  existing `waiting: false` updater (`:434`) uses it too (same result). `ChooseGames`'s
  `onChange` prop is now `(number, change: RowChange) => void` (`:515`): it passes the change, not
  a whole `rows` array built from its own `stage.rows` prop, and its `update` helper is gone. The
  three test files that render `ChooseGames` pass `onChange: () => {}`, which fits the new type,
  so they are unchanged. `onAnalyse` still reads `latestStage` after its await.
- **Proven:** commit "a failing test" (`apps/web/test/import-choose-latest.test.ts`): a rendered
  choose stage, and the latest stage in which row 2 was just marked imported before (`already:
"game-2"`, `chosen: false`). The test first held the old handlers' logic in a stub
  (`applyRows(stage, rows)`, the rows rebuilt from the rendered stage, and `withChoose` from the
  rendered stage) and failed, 2 of 3:
  `AssertionError: expected { number: 2, …(4) } to match object { already: 'game-2', chosen: false }`
  (received `already: null`, `chosen: true`) for both the row change and the two flags. After the
  fix the test applies the change and the flags to the latest stage, as the handlers now do, and
  passes. `npx tsc --noEmit` (apps/web), `npx eslint` on the three changed files,
  `npx prettier --check .`, and Vitest on import-choose, import-fetch, import-fetched-name, import,
  import-results and import-choose-latest: 70 of 70.
- **Left deliberately:** the race itself was not reproduced in a browser (the web tests have no
  DOM, and the window is between the server's answer and the next render): the pure functions pin
  the rule, and the handlers only pass them to `setStage`. Between the commits the test changed
  how it calls the functions (from the rendered stage to the latest), since the bug was in which
  stage the handlers started from. `onAnalyse`'s press-time check still reads `stage.rows` (the
  item named only the setters; after the await it reads `latestStage`, as before). Nothing a
  player sees changes.

## 2026-12-07: ARCH-059 (a move inside a sentence is a span)

- **Base:** origin/main 42a20f9; branch `claude/fix-in-sentence-move-button`; PR not opened.
- **Did:** a bug, its own PR (William's rule: red then green). William decided in session,
  2026-12-07: a single move inside a sentence is a span with role button that behaves like a
  button, as `InlineButton` does for `LineButton`. `MoveButton` (`moveMarkup` and its callers in
  `Reveal`, `Explanation`, `AiExplanation` and `Practice`, `MoveText`, `Practice`'s `MoveName`,
  `Futures`) is now an `InlineButton`, with the space before its spoken text inside the
  `sr-only select-none` span, and loses its `className` prop. New `ListMoveButton` for
  `MoveList`'s moves in play: still a `Button variant="inline"`; the 44px coarse-pointer target
  moved from `MoveList`'s `className` into the `inline` variant, now used only there
  (`docs/design/components.md` is not changed here: AGENTS.md puts guidance in its own PR, so its
  three lines are a separate docs PR). Both open the same popover (`MovePopover`, extracted).
- **Proven:** RED, commit 7884425 on the unchanged source: new `apps/web/test/move-button.test.ts`
  fails 3 of 3 (`expected 'button' to be 'span'`; no `role="button"` on the element,
  `Target cannot be null or undefined`; the spoken span's classes `[ 'sr-only' ]` lack
  `select-none`); the new move-list test (each move in play a `<button>` with
  `pointer-coarse:min-h-11` and `pointer-coarse:min-w-11`) passes before and after. GREEN:
  `move-button`, `move-list`, `line-button` and `line-steps` pass (4 files, 30 tests), the older
  tests unchanged. In headless Chromium (a throwaway Vite page rendering the real component,
  deleted), "Your move was e4." swept from 120 to 260px every 1px: the full stop alone on its
  line at 5 of 141 widths (148 to 152px) with the old `MoveButton`, 0 with the new. The new one,
  light and dark: Tab focuses it with a 2px solid outline offset 2px (rgb(47, 111, 79) light,
  rgb(95, 184, 138) dark); Enter and Space open the popover, Space without scrolling (scrollY 0;
  Space on the page scrolls to 630); Escape closes it and focus returns to it; its name is
  "e4 (White's move 1: pawn to e4)"; selecting the sentence and pressing Control+C copies
  "Your move was e4." (the old one copied "Your move was \ne4\n(White's move 1: pawn to e4).").
  `npx tsc --noEmit` (apps/web), `npx eslint` on the changed files, `npx prettier --check .`.
  The smoke was not run here.
- **Left deliberately:** the move list's review moves (`variant="item"`) and its marks link keep
  the 44px target through `className` (`size` in `MoveList.tsx`): not the move this item is
  about. `Futures`' moves take the sentence variant: a wrapping row of moves that had no 44px
  target before. The list move was not driven in a browser (no change to it but where its target
  classes come from; the static test pins them).
- **Bugs seen:** none new.

## 2026-12-07: tend ARCH-061 (drop `explanations.facts_hash`)

- **Base:** origin/main f054711; branch `claude/gardener-arch-061-drop-facts-hash`.
- **Did:** William decided in session, 2026-12-07: drop it if we don't use it. Nothing reads it,
  so the column is gone: `factsHash` from `apps/api/src/db/schema.ts`; from `app.ts` the hash's
  computation, its two writes (the claim's update and insert) and the API's `sha256`, whose only
  caller it was (the only `crypto.subtle` use in the API). The lesson's facts are still read
  inside the `try`, so a malformed lesson is still a 400 (`malformed_lesson`) before any work is
  claimed; only the unused `lessonFacts` variable went. Migration
  `0012_explanation_drop_facts_hash` generated with `npx drizzle-kit generate --name
explanation_drop_facts_hash` in `apps/api` (pnpm 10.28 isn't installable here): the SQL is
  `ALTER TABLE "explanations" DROP COLUMN "facts_hash";` and nothing else; the snapshot differs
  from 0011's by the column and the ids only. `docs/architecture.md`: the `explanations` row no
  longer lists `facts_hash` (`:364`), and §8 no longer says it is stored "with a hash of what was
  sent" (`:409`). No test added: "generates once, caches, and counts against the allowance"
  already pins that a second POST returns the stored explanation with one LLM call.
- **Proven:** the grep (BACKLOG Evidence) before. `db:check` equivalent after the commit
  (`npx drizzle-kit generate` in `apps/api`, then `git status --porcelain -- drizzle`): "No schema
  changes, nothing to migrate", porcelain empty. `npx vitest run apps/api --maxWorkers=2
--testTimeout=60000` from the root: 109 of 109 before, the same 109 after (PGlite runs the real
  migrations, 0012 included). `npx tsc --noEmit` in apps/api and apps/web, `npx eslint` on the
  changed files, `npx prettier --check .`.
- **Left deliberately:** production data: the column and its values are dropped when the
  migration runs during the next Vercel build; nothing reads them, and they can't be rebuilt.
  The old migrations and snapshots keep the column (history). The web's `lib/sha256.ts` (the
  import id's fallback) is a different hash and stays.

## 2026-12-07: tend ARCH-067 step 1 (the contract's responses as Zod schemas)

- **Base:** 774eb85 (origin/main); branch `claude/gardener-arch-067-response-schemas`.
- **Did:** William chose option 1 in session, 2026-12-07: the response types become Zod schemas,
  then an OpenAPI spec is generated from them and CI fails when it differs. This is step 1 only.
  In `packages/contract/src/index.ts` the 18 response interfaces (`CheckImportedResponse`,
  `FetchGamesResponse`, `GameRecord`, `GameSummary`, `RememberPlayerNameResponse`,
  `SaveGameResponse`, `ExplanationResponse`, `MeResponse`, `ConfigResponse`, `ApiError`,
  `PrincipleProgress`, `ProgressResponse`, `PrincipleLesson`, `PrincipleGame`,
  `PrincipleDetailResponse`, `PracticeItem`, `PracticeResponse`, `PracticeResultResponse`) and the
  unions `GameOutcome`, `ExplanationStatus` and `PrincipleSource` are each a `FooSchema` with
  `type Foo = z.infer<typeof FooSchema>` under the old name. Two answers that had no type get one:
  `OkResponse` (`{ ok: true }`: health, forgetting a name, rating a lesson) and
  `PlayerNamesResponse` (GET /me/player-names, without `PlayerNameBody`'s trimming and "?" check,
  which are about what a client sends). `app.ts` types its four untyped answers
  (`c.json<OkResponse>` three times, `c.json<SaveGameResponse>` on PUT /games/:id) and the names
  list; the web client reads the same two types. Compile-time only: nothing parses a response in
  production.
- **Proven:** the API tests' `call` checks every JSON answer against its route's schema (and every
  failure against `ApiErrorSchema`); a new test calls GET /health, the one route no test called.
  An instrumented run (not committed) logged a 2xx answer passing its schema on all 19 routes.
  `packages/contract/test/responses.test.ts` pins valid and invalid cases. Vitest: api 96 of 96,
  env 14 of 14, contract 5 of 5, web `contract-state` and `storage` 14 of 14. `npx tsc --noEmit` in
  contract, api, web and sim; `npx eslint` on the changed files; `npx prettier --check .`. A
  wrong type in `c.json<SaveGameResponse>` fails `tsc`.
- **Left deliberately:** steps 2 and 3 (the route table, `buildOpenApi()`, `docs/spec/openapi.json`,
  the CI test) and D9's wording. Response schemas that reuse a request schema keep its `.refine`
  checks, which a JSON Schema can't show: `GameRecord.state` (`SessionStateSchema`: a rule
  lesson's id and text) and `ExplanationResponse.parts` (`ExplanationPartsSchema`: no blank
  part). A lesson sent whole (`PrincipleLesson.lesson`, `PracticeItem.lesson`) is a plain object
  of its id, as the type was: a loose one would need an index signature the core's lesson
  interfaces lack, so step 2 decides how the spec shows the other fields.
- **Bugs seen:** none.

## 2026-12-07: tend ARCH-067 step 2 (the OpenAPI generator and docs/spec/openapi.json)

- **Base:** 499499d (origin/main, step 1 merged as PR 128); branch `claude/gardener-arch-067-openapi`.
- **Did:** step 2 of William's option 1. `packages/contract/src/openapi.ts` (exported as
  `@chess-teacher/contract/openapi`, so `index.ts` and the web bundle are untouched) holds
  `API_ROUTES`, one row per route of `app.ts` but Better Auth's (19: method, path, summary,
  sign-in, parameters, body, success, error codes by status), and `buildOpenApi()`, which turns
  the contract's schemas into components with `z.toJSONSchema` on two local registries (bodies as
  `input`, responses as `output`, draft 2020-12, `$ref`s to `#/components/schemas/...`; `$id` and
  `$schema` stripped) and builds the paths from the table. Every signed-in operation names the
  `session` cookie scheme (`__Secure-better-auth.session_token`, or `better-auth.session_token`
  over plain HTTP, read from Better Auth's `createCookieGetter`). `scripts/generate-openapi.ts`
  (npm script `openapi`, run by `tsx`) writes `docs/spec/openapi.json` through prettier. The
  lesson a principle page or a practice item sends (step 1's open question) is an open `Lesson`
  component: its `id`, and `additionalProperties` allowed, as the server sends the core's whole
  lesson. Tests: `packages/contract/test/openapi.test.ts` (deterministic, versioned as the
  package, the dropped checks described, `Lesson` open, and structurally well formed: every
  `$ref` resolves, path parameters match the template, one success status, unique operation ids,
  known security schemes); `apps/api/test/openapi-routes.test.ts` (the table's routes equal
  `app.routes` but `/api/auth/*`; its 413s equal the routes with `bodyLimit`; its `body` and
  `queryFrom` equal the `zValidator` schemas in `app.ts`, read from the source, as Hono keeps no
  name for a validator). Review fixes: the table's `signedIn` is checked against the app (each
  signed-in route answers a request without a cookie 401 `not_signed_in`; `/health` and `/config`
  answer their row's success status), so the drift guard now also pins sign-in and the public
  routes' status; the 413s say the 512 KB (524288-byte) body limit; `ExplanationStatus` says what
  each value means, and the explain operation mentions `quota` and `canRetry`; `Retry-After` says
  Lichess's 60-second fallback; the cookie scheme says the `__Secure-` prefix follows an https
  auth base URL (or, with none, production); a rule's id in `/me/progress/{source}/{id}` is
  percent-encoded; `api.test.ts`'s `expectContract` also checks that parsing an answer (an object,
  or each object of an array) keeps every key the API sent, as the spec closes those objects.
- **Proven:** no OpenAPI validator is installed (only ajv 6, draft-07): a throwaway script
  compiled all 38 components with ajv 6 and validated samples (a record, extra fields on a loose
  object and on a lesson, a rating off the slider's step refused). Each new test was seen to fail
  on a mutated table (a body renamed, a 413 dropped, a path changed, a broken `$ref`, a path
  parameter renamed). The generator run twice writes the same file. `npx tsc --noEmit` in
  contract and api (and the script and test with a throwaway tsconfig: contract's covers `src`
  only); `npx eslint` on the changed files; `npx prettier --check .`; vitest `packages/contract`
  and `apps/api/test/openapi-routes.test.ts`. Review fixes: the sign-in test was seen to fail with
  `/config` marked signed in, and the key check with a field added to `/health`'s answer; all 96
  tests of `apps/api/test/api.test.ts` pass with the key check (in three `-t` runs), so no answer
  sends a field its schema doesn't name at the top level.
- **Left deliberately:** step 3 (the test that the committed file equals `buildOpenApi()`); D9's
  wording. The `.refine` checks the conversion drops appear only as descriptions: a rule lesson's
  `rule` and `text` (`SessionState`, `SessionStateInput`), the year-1000 floor on `playedAt`
  (`CreateGameBody`), the trimmed username's pattern (`FetchGamesBody`), the trimmed name and
  its "?" (`PlayerNameBody`, and the forget-name operation's query), non-blank explanation parts
  (`ExplanationParts`). `checkGame`'s checks are in the create and save operations' descriptions.
- **Bugs seen:** a malformed JSON body on a signed-in route answers 500 `internal`, not 400:
  Hono's validator throws an `HTTPException(400)` and `app.onError` answers every error with 500. The spec says what the server does (the `default` response); not fixed here.

## 2026-12-07: tend ARCH-067 step 3 (CI fails when docs/spec/openapi.json and the contract differ)

- **Base:** 169b592 (origin/main, steps 1 and 2 merged as PRs 128 and 130); branch
  `claude/gardener-arch-067-spec-ci`.
- **Did:** step 3 of William's option 1, which finishes the item.
  `packages/contract/scripts/openapi-file.ts` holds where the document is committed
  (`OPENAPI_FILE`) and its text exactly as the script writes it (`openApiText()`: `buildOpenApi()`
  through prettier with the repo's config); `generate-openapi.ts` now only writes that text, so the
  generator and the test share one formatting. `packages/contract/test/openapi-file.test.ts`
  checks that the committed file parses to `buildOpenApi()` (deep equal) and that its text is
  exactly `openApiText()` (so a reordered key or broken formatting with the same data fails too);
  each failure says to run `pnpm --filter @chess-teacher/contract openapi` and commit the file.
  CI's `pnpm test` is the root `vitest run`, whose `include` has `packages/*/test/**/*.test.ts`,
  so it runs the test with nothing wired. D9 says where the document is generated, by what
  command, and that CI fails when it and the schemas differ; `README.md` (Tests) and
  `docs/spec/README.md` say a schema or route change means running the script and committing the
  file; AGENTS.md says it in one line, in a commit of its own (guidance).
- **Proven:** the test passes on the committed file. Each change below, made without
  regenerating, failed it with "docs/spec/openapi.json is not what the contract generates. Run
  `pnpm --filter @chess-teacher/contract openapi` and commit docs/spec/openapi.json.", and was
  reverted: (a) a `nickname` field added to `MeResponseSchema`'s `user` (both tests fail);
  (b) `/health`'s summary hand-edited in `docs/spec/openapi.json` (both); (c) `/health`'s
  summary changed in `API_ROUTES` (both); and `info` moved to the end of the document and
  reformatted by prettier (the text test alone). The generator run twice writes the committed
  file byte for byte. `npx tsc --noEmit` in contract (and the scripts and test with a throwaway
  tsconfig); `npx eslint` on the changed files; `npx prettier --check .`; vitest
  `packages/contract`.
- **Left deliberately:** no external OpenAPI validator (only ajv 6, draft-07, is installed; step
  2's structural tests stand in). The `.refine` checks the conversion drops still live only in
  descriptions.
- **Bugs seen:** none new (step 2's malformed-JSON 500 stands).

## 2026-12-07: fix ARCH-069 (a body that is not JSON answers 500)

- **Base:** 169b592 (origin/main); branch `claude/fix-malformed-json-500`.
- **Did:** a bug PR, William's call (2026-12-07): a failing test first, then the fix. The test
  (`errors` describe in `apps/api/test/api.test.ts`): signed in, POST `/api/games` and POST
  `/api/me/player-names` with the body `{` as `application/json` answer 400
  `{ error: "invalid_request" }` and log nothing. The fix: `app.onError` answers an
  `HTTPException` with status 400 (Hono's validator throws one for a body it can't parse, before
  our hook runs) with 400 `invalid_request`, and doesn't log it; everything else stays 500
  `internal` and logged. Filed as ARCH-069.
- **Proven:** RED on the unchanged source: `AssertionError: expected [ '/api/games', 500 ] to
deeply equal [ '/api/games', 400 ]`, and stderr `HTTPException [Error]: Malformed JSON in request
body`. GREEN: the `errors` describe (2 tests) passes; the 413 test ("says which games the player
  imported before...") passes; `apps/api/test/openapi-routes.test.ts` passes (4). The generator
  rewrote `docs/spec/openapi.json` with no change: every route with a JSON body already lists 400
  `invalid_request`. `npx tsc --noEmit` in apps/api; `npx eslint` on the changed files;
  `npx prettier --check .`. Only `onError` changed, so the rest of `api.test.ts` was not run.
- **Left deliberately:** other `HTTPException` statuses stay 500 `internal`: none reaches
  `onError` today, and no `ApiErrorCode` names one generically. A missing `Content-Type` already
  answered 400 (the schema sees `{}`), so it has no test of its own.
- **Bugs seen:** none.

## 2026-12-07: tend ARCH-062 (the contract says `externalId` is the source's id)

- **Base:** 270abc3 (origin/main); branch `claude/gardener-arch-062`. William chose it in
  session, 2026-12-07. T0, comments only.
- **Did:** reworded the comments that describe `externalId` to say what it is: the client's hash
  of the game's start and moves (`importIdOf`, `apps/web/src/lib/import.ts`), the same from any
  source and never a site's own game id, which is why a second import of the same game from
  another site is refused, so a new source must send this hash. `ImportedGameBody`'s and
  `GameRecordSchema`'s comments in `packages/contract/src/index.ts`, and the `games` table's in
  `apps/api/src/db/schema.ts`. Null: a game played here, or an import a client sent without one
  (the contract allows it; the web always sends one). The glossary's note that the contract was
  wrong is gone. `docs/architecture.md` already said it right.
- **Proven:** comments only: each changed `.ts` file, old (origin/main) and new, transpiled by
  TypeScript with `removeComments` gives identical output (`EQUAL` for both; the same script
  says `DIFFERENT` for two different files). The OpenAPI generator reads no comments; the spec
  test passes and `docs/spec/openapi.json` is unchanged. `npx tsc --noEmit` in contract and
  apps/api; `npx eslint` on the changed files; `npx prettier --check .`; vitest
  `packages/contract` (3 files, 12 tests).
- **Left deliberately:** renaming `externalId` to `importId` through every layer (DB column,
  contract, API, web, tests) is William's call: T1 with a migration. The API tests' made-up ids
  (`pgn:1`, `same-game`) stay: the server only needs them to be strings.

## 2026-12-07: ARCH-068 (`playedAlready` and `PLAYED_ALREADY` frozen; the `isGameFen` note and the drift checks brought up to date)

- **Base:** 270abc3 (origin/main); branch `claude/gardener-arch-068`. Guidance only: no source
  change.
- **Did:** William decided in session (2026-12-07) that `playedAlready` and `PLAYED_ALREADY`
  (`packages/core/src/session.ts:604` to `:606`), the imported game's stand-in opponent, are
  frozen with `analyseGame`. `references/frozen-code.md`: section 6 names them, with why (they
  throw if the analysis ever asks the opponent; answering instead would invent an opponent move
  and nothing would flag it; declared outside the frozen body, which reads them at `:638`); a
  Decided note of 2026-12-07; the 2026-12-06 note no longer places the `isGameFen` tests on a
  branch (`packages/core/test/game-fen.test.ts` is on `main` since `a3b7bba`, #105); the
  re-derive grep of private helpers and constants names the two, so a re-derive lists them;
  the header says section 6 was re-checked on 270abc3. `references/drift-checks.md`: the
  "Found" of checks 2, 4, 5, 6, 9, 10, 11, 12 and 14 re-run and dated 270abc3; the header says
  which checks were refreshed when. ARCH-068 shipped.
- **Proof:** the re-derive commands of `frozen-code.md`, run on 270abc3: every symbol the list
  names is still declared, at the lines the 2026-12-07 survey gave (`diagnose` `diagnose.ts:90`,
  `balanceOf` `engine.ts:17`, `detectMistake` `lessons.ts:270`, `lessonFromDossier`
  `reveals.ts:34`, `startUserTurn` `session.ts:295`, `userMove` :342 with `engines.rules` :423,
  `opponentMove` :550, `replyPlayed` :567, `analyseGame` :622, `hasLanded` :663,
  `checkConsequences` :692, `sendWaitingToReview` :732, the board's and the pack's named
  symbols). Outside `packages/core`, `tools` and tests, frozen functions are still called only
  from `apps/web/src/lib/balance.ts:10`, `:26` and `lib/practice.ts:124` (`balanceOf`).
  `git log --oneline 8a29877..origin/main -- packages/pack/src packages/core/src/rules.ts apps/web/src/engine/rules.ts`
  is empty; `git log --oneline 665729f..origin/main` on every frozen path (core, board,
  `eval-trace.ts`, pack, `apps/web/src/engine/rules.ts`) is empty, so nothing lags but what
  this item fixes: no frozen symbol gone, no new path that creates or reveals lessons. The
  declaration proof (the file's script, run read-only from outside the repo, `--rev origin/main`
  against the tree) names no symbols: it prints every top-level declaration of
  `packages/core/src`, `board/src`, `engine/src` and `pack/src` (499), `playedAlready` and
  `PLAYED_ALREADY` among them, so it already covers the two; the diff is empty. Drift checks on
  270abc3: 2 clean (no engine, no `analyseGame` in `apps/api/src`). 4 the board's grid and
  three `tabIndex={-1}` headings (focus targets). 5 comments, `console.error` text and one Maia
  worker error that reaches the player only through the catalogue. 6 `Engines.weak` gone and
  the API's `idea` gone; the recordings still key the opponent's calls `weak` (recorded data);
  the rest unchanged. 9 clean (18 lines: parity notes, Maia's Python tooling, history). 10 43
  names, all types or public names (4 new from ARCH-067's `openapi.ts`), no dead function. 11
  `detectMistake` built by hand in 11 test places; `RecordedEngine` built only in
  `tools/sim/test/games.ts`. 12 `session.ts` 894 (ARCH-064), `claims.ts` 766, `app.ts` 739,
  `ImportGames.tsx` 639 (after ARCH-063). 14 the four `0c2a6da` drifts are fixed in the docs;
  ARCH-046 stays open. No violation. `npx prettier --check .` passes. No test or smoke run
  (docs only, as asked).
- **Left deliberately:** the "Found" of checks 1, 3, 7, 8 and 13 (refreshed on 21e447d, not
  asked). Whether `lessonGap` is frozen (section 4) stays for William. The recordings' `weak`
  key is recorded data: not renamed.

## 2026-12-07: tend ARCH-064 (going back out of session.ts)

- **Base:** 270abc3 (origin/main); branch `claude/gardener-arch-064`. Picked by William in session,
  2026-12-07. Frozen list re-derived: the 17 frozen declarations in `session.ts` (`activeLesson`,
  `chanceStillOpen`, `startUserTurn`, `keepsMate`, `userMove`, `awaitsMaterial`, `ruleLessons`,
  `advisedMove`, `ruleLesson`, `opponentMove`, `replyPlayed`, `PLAYED_ALREADY`, `analyseGame`,
  `hasLanded`, `describeLanded`, `checkConsequences`, `sendWaitingToReview`) are where the
  reference says; no difference from it.
- **Did:** a pure move. `backTo`, `LineRecords`, `firstMoves`, `rewind`, `lastUserMoveIndex`,
  `canTakeBack` and `takeBack` moved, with their comments, to `packages/core/src/going-back.ts`
  (no `export` added or removed). `clone` and `currentLine` moved to
  `packages/core/src/session-copy.ts`, which `index.ts` does not re-export; each gained `export`
  and nothing else. `lineOf` stays in `session.ts`: it was listed only because it calls
  `currentLine`, which it now imports. `index.ts` gains `export * from "./going-back.ts"`. In
  `session.ts` the only lines added are imports: `clone, currentLine` from `./session-copy.ts`,
  and the `./game.ts` import without `turnOf` (only `lastUserMoveIndex` used it), which Prettier
  put on one line. `session.ts` 894 to 783 lines; `going-back.ts` 103, `session-copy.ts` 14.
- **Proven:** (1) the declaration script of `references/frozen-code.md` over `packages/core/src`,
  `board`, `engine`, `pack`: origin/main against the working tree, 998 lines each, `diff` empty.
  A stricter raw-text check (no whitespace folding) of every top-level declaration in
  `session.ts`: all 45 that remain are byte-identical to origin/main, the 17 frozen ones
  included; with leading comments counted too, 44 are, and `gameOf` differs only because the
  `// --- helpers` section header now sits above it rather than above `clone`. (2) Moved,
  byte-identical with their leading comments: `backTo`, `LineRecords`, `firstMoves`, `rewind`,
  `lastUserMoveIndex`, `canTakeBack`, `takeBack`; identical after stripping the added `export`:
  `clone`, `currentLine`. (3) `@chess-teacher/core`'s public API unchanged: the runtime keys of
  `await import("packages/core/src/index.ts")` via tsx, 128 names, identical; the type checker's
  exports of `index.ts` with each one's kind and type, 211 lines, identical; neither lists
  `clone`, `currentLine`, `backTo`, `firstMoves`, `lastUserMoveIndex` or `LineRecords`. (4) No
  import cycle: a script following the runtime relative imports (skipping `import type`) in
  `packages/core/src` finds 0 cycles in 24 files (0 in 22 on origin/main); `session-copy.ts`
  has no runtime import, `going-back.ts` imports `game.ts` and `session-copy.ts`, and both take
  `Branch`, `SessionState` (and `Lesson`) as types only. (5) vitest
  `packages/core tools/sim --maxWorkers=2`, in two runs (`rewind.test.ts`, `takeback.test.ts`,
  `core.test.ts`: 3 files, 74 tests; the rest: 10 files, 180 tests): 13 files and 254 tests
  passing before the move and the same after. `npx tsc --noEmit` in `packages/core`,
  `tools/sim`, `apps/web` and `apps/api`; `npx eslint` on the four changed source files;
  `npx prettier --check .`. No recorded data, expected value or test file changed.
- **Also done (after the run, in review):** `references/tiers.md`'s T0 row said rewind and take
  back are in `session.ts`; it now names `session.ts` and `going-back.ts` (the cc run had no
  permission to edit `.claude/`). Prettier realigned the whole table, hence the 48-line diff for
  one cell. `frozen-code.md` names none of the moved functions. Drift check
  12's file sizes are left for the next survey. `docs/architecture.md` §5 names the functions,
  not the file, so stays true.
- **Bugs seen:** none.

## 2026-12-07: survey (2)

- **Base:** origin/main 67ce887; branch `claude/gardener-survey-2026-12-07b`; PR not opened
  (committed locally only, as asked: no push)
- **Frozen list:** re-derived with the commands in `references/frozen-code.md`. Every symbol it
  names is still declared, and nothing frozen changed logic. `git log --oneline 665729f..origin/main`
  on every frozen path (core, board, `eval-trace.ts`, pack, `apps/web/src/engine/rules.ts`)
  lists one commit, `68922d4` (ARCH-064: going back moved to `going-back.ts`, proven a pure move
  in its own entry); `git log 8a29877..origin/main` on the rule-lesson paths is empty. The only
  difference from the reference is line numbers in `session.ts` (783 lines, was 894):
  `activeLesson` :188, `chanceStillOpen` :217, `startUserTurn` :239 (`paced = true` :242, its
  check :269), `keepsMate` :276, `userMove` :286 (`engines.rules` :367), `awaitsMaterial` :403,
  `ruleLessons` :418, `advisedMove` :427, `ruleLesson` :452, `opponentMove` :494, `replyPlayed`
  :511, `playedAlready` :548, `PLAYED_ALREADY` :550, `analyseGame` :566, `hasLanded` :607,
  `describeLanded` :619, `checkConsequences` :636 (its `paced` check :667),
  `sendWaitingToReview` :676. Elsewhere as on 665729f: `diagnose` `diagnose.ts:90`, `balanceOf`
  `engine.ts:17`, `detectMistake` `lessons.ts:270`, `lessonFromDossier` `reveals.ts:34`,
  `chooseConcepts` `concepts.ts:191`, `classicalVerdict` and `verifyLesson` `validate.ts:69`,
  `:150`, the board's and the pack's named symbols. Outside `packages`, `tools` and tests, frozen
  functions are still called only by `apps/web/src/lib/balance.ts:10`, `:26` and
  `lib/practice.ts:124` (`balanceOf`). No new path creates or reveals lessons: `userMove`,
  `opponentMove` and `startUserTurn` are unchanged. No item here proposes a logic change to a
  frozen symbol.
- **Skipped (open PRs):** none: no PR is open, so no file was held back.
- **Did:** read the 37 commits since the last survey (`git log --oneline 665729f..origin/main`,
  `git diff --stat 665729f origin/main -- apps packages tools Dockerfile docs`: 70 files), and in
  full: `apps/api/src/node-server.ts`, `node.ts`, `server.ts`, `dev.ts`, `vercel.ts`, `env.ts`,
  `db/client.ts`, `db/migrate-cli.ts`, `Dockerfile`, `.dockerignore`,
  `scripts/build-node.mjs`, `build-vercel.mjs`, `serve-vercel-output.mjs`, `check-env.mjs`,
  `apps/api/.env.example`, `apps/api/test/node-server.test.ts`, `db-client.test.ts`,
  `openapi-routes.test.ts`, the games-filter commit (`dc8f12c`: `GET /games`, `fillOutcomes`,
  `outcomeOf`, `games.outcome`, `GamesQuery`, `lib/filters.ts`, `useSearch`, `replaceSearch`,
  `Games.tsx`), `app.onError` (ARCH-069), `openapi.ts`'s route table and how the test holds it
  to the app; `README.md`, `docs/architecture.md` §1 to §4, §7, §7.1, §13, §16, `AGENTS.md`,
  `docs/spec/README.md`. Concept pass: hosting, settings, game result and the games list,
  traced through contract, API, web, docs and the build scripts.
  - Added: ARCH-070 (guidance: the README, architecture, `AGENTS.md:47` and `.env.example`
    describe Vercel and Neon, not the Node server, Docker image, standard Postgres or
    `PUBLIC_URL`), ARCH-071 (decision: D7 and D8 name Neon and Vercel Functions only), ARCH-072
    (bug, T1: Vercel's routes answer a missing `/app/` file with the app's page, `immutable`
    under `assets/`; the Node server answers 404; not reproduced), ARCH-073 (refactor, T0:
    `MIGRATE`, `STATIC_DIR`, `FAKE_LLM`, the dev port and the migrate CLI's variables read
    outside the env schemas; `DATABASE_DRIVER` checked twice), ARCH-074 (refactor, T0: `app.ts`
    792 lines; move the explanation routes out), ARCH-075 (refactor, T0: `Env.authUrl` is the
    public URL, named for Better Auth), ARCH-076 (guidance: drift check 7 doesn't allow
    `buildOpenApi`; tiers.md has no row for the Node server, the build scripts or `openapi.ts`).
  - Updated: ARCH-046's evidence (still true on 67ce887).
  - Glossary: new rows for game origin, game filters, public URL, database driver and
    self-hosted server; the imported game and game result rows' anchors moved to 67ce887
    (ARCH-064 shifted `session.ts`), the game result row names `games.outcome`.
  - Looked at and not filed: the games filters (`GamesQuery` validated, the OpenAPI table holds
    it, `finishedGamesQuery({})`'s key is every filtered list's prefix, so an import
    invalidates them all; the colour filter reads `state->>'userColour'`, as `summaryOf` reads
    the state); `outcomeOf` sits in `progress.ts` beside `summaryOf`, its one other user, which
    is where the list's summary is made; ARCH-069's `onError` is as filed; the Node server and
    the Vercel function share `createServer` and so `createApp`'s `onError`, its 404s and its
    headers (neither host adds headers of its own but caching). The Dockerfile's list of
    workspace manifests (`Dockerfile:13` to `:22`) matches the 9 `package.json`s today; a new
    package would need a line, and nothing checks it (noted, not filed). `node.ts` logs the
    database as "DATABASE_URL" where `dev.ts` names Neon or Postgres (`DATABASE_LABELS`):
    cosmetic, not filed. The two test helpers named `sentence` (`move-button.test.ts:10`,
    `line-button.test.ts:10`) render different components: not duplication.
- **Proven:** the re-derive commands of `frozen-code.md`, and drift checks 1 to 14 on 67ce887:
  1 clean (`packages/core` depends on `@chess-teacher/board` and `chess.js`). 2 clean (no engine,
  no `analyseGame` in `apps/api/src`; core imports at `app.ts:54`, `explain.ts:19`,
  `practice.ts:15`, `progress.ts:30`, `sites.ts:9`). 3 `game.ts`'s own FEN helpers, two tests and
  the smoke (`smoke.ts:189`); the known hand parsing in `packages/engine/src/maia.ts:41` and
  `tools/sim/src/bench/build-items.ts:93` is still there, as a destructured or indexed
  `split(" ")` the grep no longer matches; the web
  compares kinds through the core's constants or its own unions. 4 the board's grid, the
  `tabIndex={-1}` headings (now also `Games.tsx:66`, a focus target for Clear filters). 5
  comments, `console.error` text, one Maia worker error; every `Intl` formatter takes
  `getLocale()` or a locale passed in; no English API error. 6 unchanged (`Engines.weak` gone; a
  "weakened" in a `claims.ts` comment). 7 the four predicates and `buildOpenApi`
  (`openapi.ts:604`, ARCH-067): ARCH-076; the contract still depends on `zod` only. 8 duplicate
  function names in tests and `tools/sim` `main`s only, beside the known `find`, `detailText`,
  `triggerText`; duplicate types `GameOutcome`, `RevealState`, `FiredRule` and `Feature` as
  before (the last two in frozen files). 9 clean (20 lines, all the parity notes, Maia's tooling
  and history). 10 44 names: the 43 of 270abc3 and `NodeServerOptions`, a type in an exported
  signature; no dead function. 11 `detectMistake` by hand in 11 test places, `RecordedEngine`
  only in `tools/sim/test/games.ts:35`, `:36`. 12 `app.ts` 792 (ARCH-074), `session.ts` 783,
  `claims.ts` 766, the lesson-text renderer 684, `openapi.ts` 661, `ImportGames.tsx` 639,
  `contract/src/index.ts` 624; tests `api.test.ts` 2275, `smoke.ts` 1584, `core.test.ts` 1105.
  13 Zod at the env (`env.ts`, `node-server.ts`'s `PORT`), the sites' answers and the LLM's
  output; the reads outside it are ARCH-073. 14 ARCH-046 still open; ARCH-070 and ARCH-071 new.
  `prettier --write docs/gardener` and `prettier --check .`. No test, build or smoke run (docs
  only, as asked; the worktree has no `node_modules`).
- **Left deliberately:** whether other `MIGRATE` values should be refused, and a bad dev port
  (ARCH-073 proposes the pure move only). The Docker image was not built and the bundle not
  run: the image's contents are taken from `build-node.mjs` and the Dockerfile as read, and
  whether esbuild bundles `pg` cleanly is not checked. Whether `lessonGap` is frozen stays for
  William. The recordings' `weak` key is recorded data.
- **Bugs seen:** ARCH-072 (not reproduced: needs a production build).
