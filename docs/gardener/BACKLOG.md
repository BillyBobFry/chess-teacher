# Architecture backlog

Written by the architecture gardener (`.claude/skills/architecture-gardener/`). Only William
approves an item: he says so in a session, or sets its status to `approved` here.

Statuses: proposed, approved, shipped, rejected, deferred. Tiers: T0, T1, FROZEN (see the
skill's `references/tiers.md`).

## ARCH-001: One name for what progress counts: "principle"

- **Concept:** principle
- **Kind:** refactor
- **Files:** `apps/api/src/progress.ts:39`, `:47`, `:70` (`ideaOf`, `isIdea`, `byIdea`),
  `apps/api/src/app.ts:196` to `:200`, `packages/contract/src/index.ts:182` to `:198`
  (`PrincipleKind`, `PrincipleProgress.kind`), `apps/web/src/lib/router.ts:17`, `:70`, `:71`,
  `apps/web/src/components/Principle.tsx`, `apps/web/src/components/Progress.tsx`,
  `apps/web/src/api/client.ts`, `apps/web/src/api/queries.ts`; also `apps/web/src/App.tsx` and
  `apps/web/src/components/PastGame.tsx`, which the survey missed (the typecheck found them)
- **Why it matters:** "Principle" named both the umbrella and one of its two members
  (`PrincipleKind = "principle" | "concept"`), and the API called the same umbrella an "idea".
  Code that reads `principle` couldn't tell whether it meant a curriculum principle only, and the
  drill-down page (04be4af) spread the ambiguity to routes and queries.
- **Proposed move:** As decided in ADR 0001: "principle" is the umbrella everywhere.
  - API: `ideaOf`, `isIdea` and `byIdea` become `principleOf`, `isPrinciple` and `byPrinciple`.
  - The discriminator says where the id comes from, with the values `Lesson.source` already has:
    `PrincipleKind = "principle" | "concept"` becomes `PrincipleSource = "features" | "diagnosis"`
    (declared in the contract, which doesn't depend on the core), and `PrincipleProgress.kind`
    becomes `source`. The API route's segment follows (`/api/me/progress/:source/:id`).
  - Web: the router's `{ page: "principle"; kind }` becomes `{ page: "principle"; source }`. The
    page's URLs stay `/app/progress/principle/:id` and `/app/progress/concept/:id`; the router maps
    each segment to its source.
  - Unchanged: the core's `PrincipleId` and `ConceptId`, `principleTitle` and `conceptTitle`, every
    catalogue key, saved JSON, and the `lesson_feedback.principle` column, which is now correctly
    named (it holds a principle in the umbrella sense).
- **Tier:** T0 (typecheck across contract, API and web; `apps/api/test/api.test.ts` progress
  tests; `apps/web/test/router.test.ts`)
- **Status:** shipped (approved by William in session, 2026-11-27)
- **Needs:** none (the word is decided: ADR 0001)
- **Evidence:** read on origin/main 7f729e3, 2026-11-27. Drift check 6. The contract's own
  comment says "What a progress id names: a principle (older lessons) or a concept". Decision
  recorded 2026-11-27 (ADR 0001). Shipped on branch `claude/gardener-arch-001-principle`, PR #25.

## ARCH-002: Feedback on a diagnosed lesson with no concept stores the text "null"

- **Concept:** concept
- **Kind:** bug
- **Files:** `apps/api/src/app.ts:332`, `packages/core/src/lessons.ts:180`
- **Why it matters:** `DiagnosedLesson.concept` is `ConceptId | null`, and the feedback route
  stores `String(lesson.concept)` in `lesson_feedback.principle`. A rating on a lesson with no
  concept is saved under the concept "null", so analysis by concept counts a concept that
  doesn't exist. `apps/api/src/progress.ts:42` already skips these lessons for progress.
- **Proposed move:** For William: store the mistake kind, an empty string or make the column
  nullable (a migration). Not fixed in any refactor PR.
- **Tier:** T0 (`api.test.ts` covers feedback)
- **Status:** shipped (approved by William in session, 2026-12-03: make the column nullable)
- **Needs:** none
- **Evidence:** read on origin/main 7f729e3, 2026-11-27, while tracing "concept" through the API.
  Still true on ea03d9c, 2026-11-28, unchanged by ARCH-001. Re-read on origin/main c0a6cb6,
  2026-11-29: the route now writes `String(lesson.concept)` at `apps/api/src/app.ts:336`; the
  field is `lessons.ts:179`, and `principleOf` (`apps/api/src/progress.ts:39` to `:44`) still
  skips these lessons for progress. Re-read on origin/main b952352, 2026-12-03: still true,
  `String(lesson.concept)` in `feedbackLabels` (`apps/api/src/app.ts:558`). William's decision,
  2026-12-03: make `lesson_feedback.principle` nullable and store NULL, converting existing
  `'null'` rows. Shipped on branch `fix/feedback-null-concept` (migration
  `0007_lesson_feedback_principle_nullable`), PR not opened.

## ARCH-003: The coach's explanation parts: one schema in the contract, used to parse the LLM's output

- **Concept:** explanation
- **Kind:** refactor
- **Files:** `apps/api/src/explain.ts:81` (`ExplanationParts`), `apps/api/src/explain.ts:140`
  (`parseParts`), `packages/contract/src/index.ts:116` (`ExplanationParts`)
- **Why it matters:** `ExplanationParts` is declared twice with the same fields, so a field
  added to one compiles while the API and the web app disagree. And `AGENTS.md` asks for Zod at
  LLM output; `parseParts` checks the JSON by hand with an `as` cast.
- **Proposed move:** Declare `ExplanationPartsSchema` (Zod) in `packages/contract`, derive the
  type from it, and have `parseParts` use `safeParse` with the same rules (three non-blank
  strings, optional string `concept`). `apps/api/src/explain.ts` drops its own interface. No
  prompt text touched.
- **Tier:** T0 (typecheck pins the shape; the "structured explanations" and guardrail tests in
  `apps/api/test/api.test.ts` pin parsing)
- **Status:** shipped (approved by William in session, 2026-11-28)
- **Needs:** none
- **Evidence:** both declarations and `parseParts` read on origin/main 7f729e3, 2026-11-27;
  drift checks 8 and 13. Re-read on origin/main c8ca4c1, 2026-11-29: unchanged, at the same
  lines. Shipped on `claude/gardener-arch-3-explanation-parts`, PR #36.

## ARCH-004: Tests for reading the server's environment

- **Concept:** configuration
- **Kind:** tests-first
- **Files:** `apps/api/src/env.ts:31`, `apps/api/test/api.test.ts:132`, `:464` to `:500`
- **Why it matters:** `readEnv` is only tested through trusted origins and the allowance. Before
  ARCH-005 changes how it parses, its observable outcomes need pinning: defaults (model,
  allowance of 30, PGlite when `DATABASE_URL` is unset), production without
  `BETTER_AUTH_SECRET` throwing, Google only with both id and secret.
- **Proposed move:** Add those cases to `apps/api/test/` with fake environment objects. No source
  change.
- **Tier:** T1
- **Status:** shipped (approved by William in session, 2026-11-29)
- **Needs:** none
- **Evidence:** test file read on origin/main 7f729e3, 2026-11-27.
  Re-read on origin/main 54281c0, 2026-11-29: still true; `env.ts` unchanged, the test lines
  moved (`setup` calls `readEnv` at `api.test.ts:111`, trusted origins `:459` to `:492`).
  Shipped on `claude/gardener-arch-4-env-tests` as `apps/api/test/env.test.ts`.

## ARCH-005: Environment variables through a Zod schema

- **Concept:** configuration
- **Kind:** refactor
- **Files:** `apps/api/src/env.ts:66` to `:88`
- **Why it matters:** `AGENTS.md` asks for Zod at env vars; `readEnv` reads them by hand. A
  mistyped `FREE_COACHED_GAMES_PER_MONTH` becomes `NaN` silently (`env.ts:58`), and the
  allowance then compares against `NaN` instead of failing at start-up.
- **Proposed move:** Parse the variables with a Zod schema in `apps/api/src/env.ts`, keeping
  every default and the production secret rule. Whether a bad number should fail at start-up
  (a behaviour change) is William's call; the refactor itself keeps today's results for valid
  input.
- **Tier:** T1, with the extra guard for auth and the allowance (`references/tiers.md`)
- **Status:** shipped (approved by William in session, 2026-12-03: keep today's results for
  every input, bad numbers included)
- **Needs:** ARCH-004
- **Evidence:** read on origin/main 7f729e3, 2026-11-27; drift check 13.
  Re-read on origin/main 6d22bfa, 2026-12-04: still true; `readEnv` is now `env.ts:31` to `:55`
  and the `NaN` at `:53`. Shipped on `claude/gardener-arch-005`.
  Follow-up (the bad-number question): William decided in session, 2026-12-04, that a bad
  allowance fails the build, not start-up, and an empty one means 30. Filed and shipped as
  ARCH-041.

## ARCH-006: Drop `export` from names no other file uses

- **Concept:** (structure)
- **Kind:** refactor
- **Files:** `packages/core/src/index.ts` (`export *` from all 16 modules), and these exports with
  no user outside their own file: core `attacksFrom`, `attackersOf`, `Capture` (`board.ts`),
  `MotifFound`, `netKey`, `positionBefore` (`claims.ts`), `ConceptFamily`, `rankConcepts`
  (`concepts.ts`), `DiagnoseConfig`, `winChance`, `ScanResult`, `PreviousMove` (`diagnose.ts`),
  `ClaimFact` (`explain.ts`), `kingShield`, `kingZoneAttacks`, `centreControl`, `PawnStructure`,
  `pawnStructure`, `pawnWeaknessCount`, `describePawns`, `rooksOnOpenFiles`, `isEndgame`,
  `centreDistance` (`features.ts`), `UciParts` (`game.ts`), `PRINCIPLE_IDS` (`principles.ts`),
  `ReviewItem` (`review.ts`), `GameEventKind`, `StepResult`, `activeLesson` (`session.ts`),
  `FEATURE_TERMS`, `gamePhase`, `VerdictOptions`, `DEFAULT_VERDICT_OPTIONS`, `lineEndFen`
  (`validate.ts`); engine `MAIA_HISTORY`, `MAIA_FEATURES` (`maia.ts`), `UciScore`, `InfoLine`
  (`uci.ts`); lesson-text `pieceOnText`, `mistakeTitle`; API `AppDeps` (`app.ts`),
  `SYSTEM_PROMPT`, `languageName`, `systemPrompt`, `ExplanationResult`, `GameSoFar`
  (`explain.ts`), `restorePath` (`vercel.ts`); web `Segment` (`lib/moves.ts`), `MAX_RETRIES`,
  `shouldRetry` (`api/queries.ts`), `GameApi` (`game/useGame.ts`)
- **Why it matters:** Because the core's `index.ts` re-exports every module whole, every helper
  is public API, and nothing tells the next person which ones other packages rely on. Unused
  exports also hide dead code from the linter.
- **Proposed move:** Drop `export` from the names above where the type isn't part of another
  export's signature (a type used in an exported signature stays exported). Many are frozen
  declarations: dropping `export` is an allowed move; run the declaration proof in
  `references/frozen-code.md`. Whether the core's `index.ts` should list its public API
  explicitly instead of `export *` is a separate question for William.
- **Tier:** T0 (typecheck and lint)
- **Status:** shipped (approved by William in session, 2026-11-28)
- **Needs:** none
- **Evidence:** drift check 10 on origin/main 7f729e3, 2026-11-27 (54 names, rechecked by hand for
  the ones above).
  Re-read on origin/main 899b47d, 2026-11-29: every name above still has no user outside its
  file, except `ClaimFact`, which `packages/lesson-text/src/index.ts` imports (it did on 7f729e3
  too) and which `DiagnosisFacts.claims` uses. 17 more are types in another export's
  signature and stay exported. Shipped on `claude/gardener-arch-6-unused-exports`, PR #37.

## ARCH-007: FEN fields read by hand where the core has `turnOf` and `fullmoveOf`

- **Concept:** FEN
- **Kind:** refactor
- **Files:** `apps/web/src/components/MoveList.tsx:37`, `packages/engine/src/maia.ts:100`,
  `tools/sim/src/record-games.ts:73`, `tools/sim/src/simulate.ts:97`,
  `tools/sim/src/validate-lessons.ts:82`, `tools/sim/src/audit-real-games.ts:212`,
  `tools/sim/src/bench/build-items.ts:181`
- **Why it matters:** Each site splits the FEN and indexes a field itself; the core has
  `turnOf` and `fullmoveOf` (`packages/core/src/game.ts:34`, `:35`), and these sites drift from
  them unnoticed if the core's handling changes.
- **Proposed move:** Call `turnOf` / `fullmoveOf` at each site. Same results for every valid FEN.
  `packages/engine/src/maia.ts` already imports from the core. Recordings untouched.
- **Tier:** T0 (mechanical; `maia.test.ts` pins Maia's encoding)
- **Status:** shipped (approved by William in session, 2026-11-28)
- **Needs:** none
- **Evidence:** drift check 3 on origin/main 7f729e3, 2026-11-27. Re-read on origin/main
  8c8e3bc, 2026-11-28: all seven sites unchanged. Shipped on `claude/gardener-arch-7-fen-fields`,
  PR #30.

## ARCH-008: `tools/sim` writes `sanToUci` and `winPct` twice, with its own mate band

- **Concept:** winning chances
- **Kind:** refactor
- **Files:** `tools/sim/src/audit-real-games.ts:70`, `:75`, `tools/sim/src/bench/build-items.ts:39`,
  `:46`, `:120`; core `winChance` (`packages/core/src/diagnose.ts:56`), `balanceOf`
  (`packages/core/src/engine.ts:15`)
- **Why it matters:** The two copies of each give the same results today but are written
  differently, so a fix to one misses the other. Both treat a score within 500 of `MATE_SCORE` as
  mate, while the core uses 300 (`MATE_BAND`), so the benchmark and the teacher disagree about
  scores between 9500 and 9700.
- **Proposed move:** Lift one copy of each into a shared `tools/sim/src` module, unchanged, and
  import it from both scripts. Whether the tools should use the core's `winChance` and
  `balanceOf` instead (which changes benchmark numbers) is a question for William, not part of
  this move.
- **Tier:** T0 (a duplicated helper; typecheck)
- **Status:** shipped (approved by William in session, 2026-11-28)
- **Needs:** none
- **Evidence:** both copies read on origin/main 7f729e3, 2026-11-27; drift check 8. Re-read on
  origin/main fd8ec57, 2026-11-28: unchanged, now at `audit-real-games.ts:71`, `:76` and
  `bench/build-items.ts:39`, `:120`. Shipped on `claude/gardener-arch-8-sim-win-pct`,
  PR #31.

## ARCH-009: `Engines.weak` is Maia now, not a weakened engine

- **Concept:** opponent mode
- **Kind:** refactor
- **Files:** `packages/core/src/engine.ts:41`, `:44`, `packages/core/src/opponent.ts:20`,
  `apps/web/src/engine/engines.ts:85`, `:86`, `tools/sim/test/games.ts:29`,
  `apps/api/test/api.test.ts:50`, `apps/web/scripts/smoke.ts:67`, `tools/sim/src/*` (86 uses)
- **Why it matters:** Since D16 the normal opponent is Maia at the chosen rating, a different
  kind of engine from "weakened Stockfish". The name and its comment ("a weakened opponent")
  point the next person at the wrong model of how the opponent plays.
- **Proposed move:** Rename `Engines.weak` to `Engines.opponent` (or William's word) everywhere,
  and fix the comment. The recorded games keep their `engineCalls.weak` key: recordings are never
  edited, so the replay set-up maps that key to the new field. `opponent.ts:20` is inside
  `chooseOpponentMove`, which is treated as frozen: the rename is the only change in its body;
  run the declaration proof with `--rename`.
- **Tier:** T0 (typecheck; every recorded-game replay)
- **Status:** shipped (approved by William in session, 2026-11-28; named `opponent`)
- **Needs:** none
- **Evidence:** drift check 6 on origin/main 7f729e3, 2026-11-27. Every site re-read on
  origin/main 5ccf1f7, 2026-11-28, unchanged; the field itself is used at five sites in
  `tools/sim/src` (the "86 uses" counted every `weak`, most of them skill-limited Stockfish
  locals and the recording key). Shipped on `claude/gardener-arch-9-engines-weak`, PR #32.

## ARCH-010: `game/storage.ts` re-exports `RevealState`

- **Concept:** reveal
- **Kind:** refactor
- **Files:** `apps/web/src/game/storage.ts:13`, `apps/web/src/components/Reveal.tsx:15`
- **Why it matters:** `AGENTS.md` allows no re-exports. `Reveal.tsx` imports the contract's type
  through the storage module, so the type seems to belong to storage.
- **Proposed move:** `Reveal.tsx` imports `RevealState` from `@chess-teacher/contract`; drop the
  re-export.
- **Tier:** T0 (typecheck)
- **Status:** shipped (approved by William in session, 2026-11-28)
- **Needs:** none
- **Evidence:** read on origin/main 7f729e3, 2026-11-27; drift check 8. Re-read on origin/main
  4c373f8, 2026-11-28: the re-export at `storage.ts:13`, the import at `Reveal.tsx:16`, its only
  user. Shipped on `claude/gardener-arch-10-reveal-state`, PR #29.

## ARCH-011: Lesson kinds compared as string literals in the web app, as a constant in one place

- **Concept:** lesson kind
- **Kind:** refactor
- **Files:** `apps/web/src/components/AiExplanation.tsx:126`, `LessonRow.tsx:20`, `:22`,
  `Reveal.tsx:60`, `:71`, `:87`, `Explanation.tsx:107`, `apps/web/src/game/useGame.ts:159`;
  `"mate"` for `MATE_FEATURE` at `Explanation.tsx:99`; the constant in
  `apps/web/src/components/BalanceGraph.tsx:59` and `MoveList.tsx:98`; core `CONSEQUENCE`,
  `MISSED_CHANCE`, `MATE_FEATURE` (`packages/core/src/lessons.ts:21`, `:23`). `Reveal.tsx:85`
  also uses the kind as a CSS class, matched in `styles.css`: leave that one.
- **Why it matters:** Two spellings of the same comparison. The type catches a typo either way,
  but a reader can't tell whether the core's constants are the way to name a kind.
- **Proposed move:** Use the core's constants at every site, matching the core and
  `BalanceGraph.tsx`. Or, if William prefers literals, drop the constants' use in the web app
  instead; either way one spelling.
- **Tier:** T0 (typecheck; mechanical)
- **Status:** shipped (approved by William in session, 2026-11-28; the core's constants at every
  site)
- **Needs:** none
- **Evidence:** drift check 3 on origin/main 7f729e3, 2026-11-27. Every site re-read on
  origin/main ea03d9c, 2026-11-28, unchanged. Shipped on `claude/gardener-arch-11-lesson-kinds`, PR #28.

## ARCH-012: The docs still describe the classical check as what gates lessons

- **Concept:** diagnosis
- **Kind:** guidance
- **Files:** `docs/concept.md` §5.1 (lines 120 to 133; its "§12" points at the prototype
  findings), §5.5 (line 180), §6 (line 206), status line 9; `docs/architecture.md` D14 (line 39),
  §6 (line 162), §14; `docs/lesson-core-design.md` line 4 ("Not yet built"), §5, §6; `README.md`
  status
- **Why it matters:** Live play makes diagnosed lessons (`packages/core/src/session.ts:293`,
  `diagnose` with `DIAGNOSE_CONFIG`, `packages/core/src/diagnose.ts:43`) and never calls
  `verifyLesson` or `classicalVerdict`; diagnosed lessons carry claims and a concept, not one
  principle. Someone reading the docs will tune the wrong thresholds.
- **Proposed move:** For William: mark D14 as superseded by diagnosis (or as kept for the
  older path only; see ARCH-014), say how diagnosis decides (the scan at depth 12, the confirm at
  depth 16, the drop in winning chances), mark `docs/lesson-core-design.md` steps 2 and 3 as
  built, and describe what the LLM is sent for a diagnosed lesson.
- **Tier:** T0
- **Status:** shipped on branch `claude/gardener-arch-012` (approved by William in session,
  2026-12-03: mark D14 superseded by diagnosis, its check kept in `tools/sim` only)
- **Needs:** ARCH-014 (what D14 becomes): shipped on `claude/gardener-arch-014` (2026-12-03).
  D14's check is kept for `tools/sim` only: live play neither runs nor ships it. Also stale
  since: `docs/architecture.md` §14 (line 392, `pnpm sim -- --verify`, which no longer exists),
  §6 (line 172, "Stockfish 11 for its classical evaluation (D14), loaded on first use"), and
  `README.md:9` (the status says strategic lessons are checked against Stockfish 11's classical
  evaluation before they're taught)
- **Evidence:** a read-only comparison of the docs with the code on origin/main 7f729e3,
  2026-11-27; drift check 14. New on 4419a85, 2026-11-29: diagnosis now teaches a forced mate let
  go however decided the game already is (`packages/core/src/diagnose.ts:123` to `:129`, the
  `missedMate` exception to `decidedBelow`, `decidedAbove` and `minDrop`). No doc says how
  diagnosis decides, so the rewrite should name this exception with the cutoffs. Re-read on
  origin/main 6d22bfa, 2026-12-04: still true, and ARCH-014 had shipped (play never calls
  `verifyLesson` or `classicalVerdict`; `userMove` calls `diagnose` with `DIAGNOSE_CONFIG`,
  passing the game's own analysis as the scan). Also stale, beyond the Needs:
  `docs/architecture.md` §8 ("Only the structured facts are sent") and `README.md`'s recorded
  games, which no longer test the classical check.

## ARCH-013: The frozen list misses `balanceOf`, which diagnosis now calls

- **Concept:** balance (of power)
- **Kind:** guidance
- **Files:** `packages/core/src/diagnose.ts:58` (`isMate`), `packages/core/src/engine.ts:6`
  (`MATE_BAND`), `:15` (`balanceOf`); `.claude/skills/architecture-gardener/references/frozen-code.md`
- **Why it matters:** 7b12c99 changed the frozen `isMate` from
  `Math.abs(score) >= MATE_SCORE - 300` to `balanceOf(score).kind === "mate"`. It decides the
  same for every score, but `balanceOf` and `MATE_BAND` also drive the balance-of-power words and
  graph (`apps/web/src/lib/balance.ts`). A display change to them would now change which lessons
  are made, and the frozen list doesn't say so.
- **Proposed move:** For William: either add `balanceOf` and `MATE_BAND` to the frozen list, or
  decide that `isMate` should keep its own threshold so display code stays free to change (that
  would be a frozen-code change for William, not a gardener move).
- **Tier:** FROZEN
- **Status:** shipped on branch `claude/gardener-arch-013-037` with ARCH-037 (approved by William in
  session, 2026-12-03: option (a), `balanceOf` and `MATE_BAND` join the frozen list)
- **Needs:** none
- **Evidence:** `git diff 0c2a6da origin/main -- packages/core/src/diagnose.ts` on 7f729e3,
  2026-11-27, while re-deriving the frozen list. Wider on 4419a85, 2026-11-29: `balanceOf` now
  also decides when a missed-mate lesson is fixed, in the frozen "fixed" check (`keepsMate`,
  `packages/core/src/session.ts:265` to `:273`, called at `:299`), and which mating lines are
  saved (`recordScore`, `session.ts:155`). Three frozen and display uses now ride on one
  function; the frozen-list refresh is ARCH-037.

## ARCH-014: The classical check's wiring is still in place, unused by play

- **Concept:** diagnosis
- **Kind:** decision
- **Files:** `apps/web/src/engine/engines.ts:48` to `:56`, `:86`; `apps/web/scripts/copy-stockfish.mjs:19`;
  `packages/core/src/engine.ts:45` (`Engines.classical`); `packages/core/src/lessons.ts:75`, `:94`
  (`TeachingConfig.verifyStrategic`); `packages/core/src/session.ts:68` (`SessionState.unverified`);
  `tools/sim/src/near-miss.ts:172`, `tools/sim/src/audit-real-games.ts:166`,
  `tools/sim/src/validate-lessons.ts:98`, `tools/sim/src/simulate.ts` (`--verify`)
- **Why it matters:** Nothing in play calls the check, so Stockfish 11 never loads but still
  ships in the build. The core never writes `unverified` any more, so `near-miss.ts` and
  `audit-real-games.ts` always report 0 for it, and `validate-lessons.ts` skips diagnosed lessons,
  so its report is empty for games played now.
- **Proposed move:** For William (D14): keep the check for a future use, or retire its wiring
  (the web worker and build copy, `verifyStrategic`, `unverified`, `--verify`) while keeping the
  frozen check itself for `tools/sim`. Either way the stale tool reports need a note or a fix.
- **Tier:** FROZEN (the check); the wiring around it is T1
- **Status:** shipped (approved by William in session, 2026-12-03, decision D14: retire the
  wiring, keep the frozen check for `tools/sim`). One frozen exception, per D14: `DEFAULT_CONFIG`
  lost `verifyStrategic: true`; every other frozen declaration is unchanged.
- **Needs:** none
- **Evidence:** read on origin/main 7f729e3, 2026-11-27; `references/frozen-code.md` section 2.
  Re-read on origin/main b952352, 2026-12-03: still true (`engines.ts` :50 to :58, :103;
  `session.ts:90`; `lessons.ts:75`, `:100`). Shipped on `claude/gardener-arch-014`, PR not
  opened. The web app no longer starts or ships Stockfish 11 (worker, build copy, dependency,
  cache route and Licences entry gone); `verifyStrategic`, `unverified`, `Engines.classical` and
  `--verify` are gone, and `upgradeSession` drops the setting and the count from old saves
  without a version bump. `validate.ts` and `parseEvalTrace` are unchanged.

## ARCH-015: `docs/architecture.md` §3 to §8 describe an earlier server, types and layout

- **Concept:** lesson
- **Kind:** guidance
- **Files:** `docs/architecture.md` §3 (lines 54, 63), §4 (lines 71 to 87), §5 (lines 98 to 134),
  §6 (line 163), §7 (lines 172 to 214), §8 (lines 238, 239), §12 (lines 293, 294)
- **Why it matters:** The docs are what a newcomer reads first, and these sections disagree with
  the code: §7 says the server checks lesson facts, but `checkGame` (`apps/api/src/app.ts:133`)
  checks line ids and move legality only; there is no `users` or `lessons` table (lessons live in
  `games.state`, `apps/api/src/db/schema.ts`); the endpoint list lacks `/health`,
  `/me/progress`, `/me/progress/:kind/:id` and lesson feedback; §8 says explanations are made
  in the background when a lesson is recorded, but the API writes one when the reveal asks (D5);
  §5's `Engine`, `GameEvent`, `SessionState` and `step()` don't match `packages/core/src/engine.ts`
  and `session.ts`; §4 names `packages/api` and omits `packages/contract`, `packages/lesson-text`
  and `tools/maia`; §6 and §12 say a weakened Stockfish plays the opponent (Maia since D16); the
  auth paragraph still lists candidates.
- **Proposed move:** For William: bring those sections in line with the code (the read-only
  comparison in the ledger entry lists each line).
- **Tier:** T0
- **Status:** shipped on branch `claude/gardener-docs-015-016` (picked in session, 2026-12-06:
  William said "tend a few more open tasks")
- **Needs:** none
- **Evidence:** a read-only comparison of the docs with the code on origin/main 7f729e3,
  2026-11-27; drift check 14. Re-read on origin/main e5e66f2, 2026-12-05 (survey): still true,
  lines moved. §3 still says "schemas from packages/api" (`docs/architecture.md:54`) and tables
  "users · games · lessons · explanations · usage" (`:63`); §4 still puts the Stockfish worker in
  `packages/engine` (`:79`; it is `apps/web/src/engine/engines.ts`) and names `api/` for the
  schemas (`:81`); §7 still says the server checks each lesson's facts (`:318` to `:322`;
  `checkGame`, `apps/api/src/app.ts:177`, checks line ids, FENs and legality). The data model's
  `games` row (`:329`) now has the import's columns (`source`, `external_id`, `played_at`,
  `played_time_known`, `pgn`) but still lists `colour`, `settings`, `moves`, `status` and `result`,
  which are not columns (`result` lives in `state`), and lacks `opponent_rating`, `reveal` and
  `finished` (`apps/api/src/db/schema.ts:91` to `:119`); `users` (`:328`) and `lessons` (`:331`)
  are still there, and `lesson_feedback` and Better Auth's `session`, `account` and
  `verification` are not. §8 still says explanations are made in the background with `waitUntil`
  (`:373` to `:374`; no `waitUntil` in `apps/api/src`). §9 names `POST /moves` (`:385`), an
  endpoint that does not exist. The endpoint list still lacks `/me/progress`,
  `/me/progress/:source/:id` and lesson feedback (`app.ts:257`, `:262`, `:570`). The game-import
  parts of §6 and §7 (endpoints, sources, dates, the PGN kept, player names, fetching and its
  limits) match the code, re-read once the hold on the import branches was lifted (both were
  already merged; see the 2026-12-05 survey's ledger entry). Re-read on origin/main dae5a52,
  2026-12-06: still true; §3 to §8 and §12 rewritten against the code (the symbols checked are in
  the 2026-12-06 ledger entry for ARCH-015, ARCH-016 and ARCH-051). §9's `POST /moves` is left: a
  plan for offline, not a description of the server.

## ARCH-016: Test and command docs still describe prototype parity

- **Concept:** (tests)
- **Kind:** guidance
- **Files:** `docs/architecture.md` §11 item 5 (lines 271 to 274); `README.md` Tests and the
  `pnpm sim -- --verify` and `validate-lessons` commands; `AGENTS.md` line 25 ("parity"), line 77
  (`apps/web/src/html.d.ts`, which doesn't exist yet)
- **Why it matters:** The recorded games hold steps and engine calls only
  (`tools/sim/src/recorded-game.ts`); the replays pin state, save and reload, rewind, take back
  and scores, not the prototype's lessons or the classical check. Only
  `tools/sim/fixtures/features.json` is still the prototype's recording. A reader trusting the
  docs believes lesson content is pinned when it isn't (`references/frozen-code.md` says the same).
- **Proposed move:** For William: reword those lines; say `html.d.ts` is created when first
  needed.
- **Tier:** T0
- **Status:** shipped on branch `claude/gardener-docs-015-016` (picked in session, 2026-12-06:
  William said "tend a few more open tasks")
- **Needs:** none
- **Evidence:** a read-only comparison of the docs with the code on origin/main 7f729e3,
  2026-11-27. Re-read on origin/main e5e66f2, 2026-12-05 (survey): still true, lines moved.
  `docs/architecture.md` §11 is now `:407` to `:424` (`:410`: "Python prototype exactly, both
  straight through and with the state saved and reloaded"); `AGENTS.md:26` still says "parity",
  and `AGENTS.md:78` still names `apps/web/src/html.d.ts`, which still does not exist. `README.md`
  no longer shows `--verify`; `validate-lessons` is at `:54`, and Tests (`:93` to `:94`) still
  speaks of the classical-evaluation verdict rules, which only
  `tools/sim/test/verify.test.ts` still tests. README's other drift (status, layout, smoke) is
  ARCH-046. Re-read on origin/main dae5a52, 2026-12-06: still true for §11 item 5, `AGENTS.md:26`
  and `:78` (`apps/web/src/html.d.ts` still absent); README's Tests already said what the replays
  test, but not that they don't pin lessons or that their opponent is a weakened Stockfish;
  `--verify` is gone and `validate-lessons` already says its report is empty on games played now.

## ARCH-017: The recorded-game replay loop is written three times

- **Concept:** (tests)
- **Kind:** refactor
- **Files:** `tools/sim/test/games.ts:26` to `:45` (`enginesFor`, `startOf`, `step`),
  `apps/api/test/api.test.ts:39` to `:60`, `apps/web/scripts/smoke.ts:57` to `:83`
- **Why it matters:** The API test and the smoke test each declare their own fixture type and
  step loop. A change to how a recorded game is replayed (a new step type, a renamed engine)
  has to be found in three places, and the copies already differ (the smoke test's loop also
  records the first reveal).
- **Proposed move:** The API test and the smoke test use the loader, `enginesFor` and `step` from
  one place. Where that place lives (`tools/sim/test/games.ts` imported across workspaces, or a
  small module `tools/sim` exports) is a question for William. Recordings untouched.
- **Tier:** T0 (they are the tests; the smoke test runs in CI)
- **Status:** shipped (approved by William in session, 2026-11-28; the shared code stays in
  `tools/sim/test/games.ts`, imported by relative path)
- **Needs:** none
- **Evidence:** the three loops read on origin/main 7f729e3, 2026-11-27; drift check 11.
  Re-read on origin/main 3297113, 2026-11-28, unchanged apart from line numbers (`games.ts:27`
  to `:44`, `api.test.ts:39` to `:60`, `smoke.ts:56` to `:83`). Shipped on
  `claude/gardener-arch-17-replay-loop`, PR #33.

## ARCH-018: Move saved-game upgrades out of `session.ts`

- **Concept:** (structure)
- **Kind:** refactor
- **Files:** `packages/core/src/session.ts:544` to `:637` (`LessonV4`, `LessonV1`,
  `SavedSessionState`, `upgradeSession`, `upgradedLesson`, `upgradedDetails`)
- **Why it matters:** `session.ts` (637 lines) mixes the frozen trigger flow with rewind, take
  back, lines of play and saved-game upgrades. The upgrades are a separate concern that grows with
  every `SESSION_STATE_VERSION`, and keeping them beside frozen code makes every change to them
  look riskier than it is.
- **Proposed move:** Move that section, unchanged, to `packages/core/src/saved.ts`, exported
  through `index.ts` as today. No frozen symbol moves.
- **Tier:** T0 (`upgradeSession` tests in `packages/core/test/core.test.ts`; every
  recorded-game replay)
- **Status:** shipped (approved by William in session, 2026-11-29)
- **Needs:** none
- **Evidence:** read on origin/main 7f729e3, 2026-11-27; drift check 12. On 4419a85, 2026-11-29,
  `session.ts` is 685 lines and the section is `:586` to `:685`; version 7 (`mateLines`) added
  to `SavedSessionState` and `upgradeSession`, the growth the item expects.
  Re-read on origin/main a1d8f35, 2026-11-29: still true; `session.ts` is 684 lines and the
  section is `:585` to `:684`, no frozen symbol in it. Shipped on
  `claude/gardener-arch-18-upgrades` (PR not opened) as `packages/core/src/saved.ts`.

## ARCH-019: The find-the-cause rules live in the web app's game hook

- **Concept:** reveal
- **Kind:** refactor
- **Files:** `apps/web/src/game/useGame.ts:150` to `:153` (skip "find" when the mistake was the
  player's last move), `:296` to `:322` (three wrong guesses end the search),
  `packages/contract/src/index.ts:44` (`RevealSchema`)
- **Why it matters:** These are teaching rules, and D3 puts teaching logic in the core so a
  native app reuses it. Today a second client would copy them from a React hook, and only the
  smoke test notices if they change.
- **Proposed move:** Pure functions in the core (for example `openReveal(state, lesson)` and
  `guessCause(reveal, lesson, ply)`) over a core type shaped like the contract's `RevealState`;
  `useGame` calls them. The contract keeps its schema (it doesn't depend on the core). Same
  results; the core gets unit tests of them.
- **Tier:** T1 (web components are covered only by the smoke test)
- **Status:** shipped (approved by William in session, 2026-11-29)
- **Needs:** ARCH-020 (shipped)
- **Evidence:** read on origin/main 7f729e3, 2026-11-27, in a read-only pass over `apps/web/src`.
  Re-read on origin/main 91c692c, 2026-11-29: still true (`useGame.ts:151` to `:153`, `:297`
  to `:333`, with "Show me the answer" at `:325`; `RevealSchema` now at
  `packages/contract/src/index.ts:50`). Shipped on `claude/gardener-arch-19-find-cause-rules`
  (PR not opened): `openReveal`, `guessCause` and `showCause` in
  `packages/core/src/find-cause.ts`.

## ARCH-020: Smoke-test the reveal's rules and the replay's line facts

- **Concept:** reveal
- **Kind:** tests-first
- **Files:** `apps/web/scripts/smoke.ts`
- **Why it matters:** ARCH-019 and ARCH-021 move logic out of components that only the smoke
  test covers. Before they move, the outcomes a player sees need pinning: a lesson from the last
  move opens on the explanation; three wrong guesses show the answer; the reveal's headline for
  missed material; "Back to the game" from an earlier try lands where the lines part.
- **Proposed move:** Add the checks the smoke test doesn't make yet (read it first: some may be
  there), driven through the UI. No source change.
- **Tier:** T1
- **Status:** shipped (approved by William in session, 2026-11-29)
- **Needs:** none
- **Evidence:** read on origin/main 7f729e3, 2026-11-27. On 4419a85, 2026-11-29, the smoke test
  checks the missed-mate headline ("Your last move missed a forced checkmate.",
  `apps/web/scripts/smoke.ts:613`); the missed-material headline is still unchecked.
  Re-read on origin/main fdae9e8, 2026-11-29: still true (`useGame.ts:151` to `:153`, `:296` to
  `:322`; `Reveal.tsx:57`, `:58`; `useReplay.ts:81` to `:83`; `ReplayBoard.tsx:88` to `:92`).
  The smoke test posted every reveal with its step already set, so the hook's skip to the
  explanation never ran. Shipped on `claude/gardener-arch-20-smoke-reveal` (PR not opened).

## ARCH-021: Lesson and line facts worked out in web components

- **Concept:** line (of play)
- **Kind:** refactor
- **Files:** `apps/web/src/components/Reveal.tsx:57`, `:58` ("missed material" from `source`,
  `feature` and `mistake`); `apps/web/src/game/useReplay.ts:81` to `:83` and
  `apps/web/src/components/ReplayBoard.tsx:88` to `:92` (where two lines part, counted by hand;
  the core has `commonPrefix`, `packages/core/src/review.ts:25`, unexported);
  `lesson.ply - plyOf(state.startFen)` at `useReplay.ts:40`, `:57`, `BalanceGraph.tsx:54`, `:62`,
  `Reveal.tsx:140`
- **Why it matters:** The same facts about a lesson or a line are derived in several components,
  each a little differently, and a native app would derive them again.
- **Proposed move:** Small core helpers (where two lines part, a lesson's index in its line's
  moves, whether a lesson is about missed material) with unit tests, called from those sites.
  `packages/core/src/session.ts:284` does a similar material test inside frozen code: leave it
  as it is.
- **Tier:** T1
- **Status:** shipped on branch `claude/gardener-arch-021` (approved by William in session,
  2026-12-04; PR not opened)
- **Needs:** ARCH-020 (shipped)
- **Evidence:** read on origin/main 7f729e3, 2026-11-27, in a read-only pass over `apps/web/src`.
  Grown on 4419a85, 2026-11-29: the reveal also works out "missed mate" itself
  (`apps/web/src/components/Reveal.tsx:60`, beside "missed material" at `:58`), and
  `Explanation.tsx:74` reads the lesson's raw `missed_win` claim for its full line, where every
  other claim comes through `diagnosisFacts`.
  Re-read on origin/main 09c5b54, 2026-12-04: still true, lines moved (`Reveal.tsx:58-62`;
  `useReplay.ts:47`, `:65` to `:66`, `:89` to `:93`; `ReplayBoard.tsx:91` to `:95`;
  `commonPrefix` at `review.ts:25`; `awaitsMaterial` at `session.ts:445`). `BalanceGraph.tsx`
  now takes each lesson's index from the replay (`replay.lessons[].at`) and subtracts the start
  ply only from `resolvedPly` (`:56`, `:64`); `Reveal.tsx:156` subtracts it from the player's
  recent moves, not a lesson's. `Explanation.tsx:119` still reads the raw `missed_win` claim.
  Shipped: `whereLinesPart` and `lessonIndex` in `packages/core/src/review.ts`, `missesMaterial`
  and `missesMate` in `packages/core/src/lessons.ts`.

## ARCH-022: Queries and mutations defined outside `api/queries.ts`

- **Concept:** (requests)
- **Kind:** refactor
- **Files:** `apps/web/src/game/storage.ts:28` to `:63` (`savedGameQuery`, `createGameMutation`,
  `saveGame`), `apps/web/src/components/LessonFeedback.tsx:15` (an inline mutation)
- **Why it matters:** D17 says queries and mutations are defined once in `api/queries.ts`. Two
  places define their own, so the next one has no single file to look in for keys and retries.
- **Proposed move:** Move those definitions into `api/queries.ts`, unchanged, and import them.
  Optionally an ESLint rule so only `api/` imports `api/client.ts` (ESLint config is T1).
- **Tier:** T1 (smoke test only)
- **Status:** shipped (approved by William in session, 2026-12-04)
- **Needs:** none (the smoke test covers saving and feedback)
- **Evidence:** read on origin/main 7f729e3, 2026-11-27, in a read-only pass over `apps/web/src`.
  Re-read on origin/main ff8eb4e, 2026-12-04: `savedGameQuery` at `storage.ts:26`,
  `createGameMutation` `:52`, `saveGame` `:61`, the inline mutation at `LessonFeedback.tsx:16`.
  Rebased onto origin/main 09c5b54 (game import): `savedGameQuery` at `storage.ts:42`,
  `createGameMutation` `:72`, `importGameMutation` `:86` (new, moved too), `saveGame` `:96`.
  The smoke test does not cover feedback (`apps/web/scripts/smoke.ts` never sends any), so the
  tests came first: `apps/web/test/storage.test.ts` (loading, creating, importing, saving). Since
  November, `Practice.tsx:203` also defines its own mutation (practice results); left for the next survey.
  Shipped on branch `claude/gardener-arch-022`.

## ARCH-023: `App.tsx` and `useGame.ts` hold several jobs each

- **Concept:** (structure)
- **Kind:** refactor
- **Files:** `apps/web/src/App.tsx` (538 lines: `Shell` :61 to :96, focus and page titles :101 to
  :125, undo shortcuts :40 to :59 and :226 to :237, the account menu :295 to :326, the moves
  panel :499 to :531, the drawer :246 to :253); `apps/web/src/game/useGame.ts` (413 lines: toasts,
  the redo stack, the reveal)
- **Why it matters:** The largest web files; a change to the account menu or the drawer means
  reading the whole game page.
- **Proposed move:** Move, unchanged, in one PR per concept: `Shell` and the account menu into
  components; page titles and focus into `lib/router.ts`; the undo shortcuts into a hook. The
  reveal's rules go with ARCH-019, not here.
- **Tier:** T1 (smoke test only)
- **Status:** approved by William in session, 2026-12-04, one PR per concept; parts shipped: `Shell` and
  the account menu on branch `claude/gardener-arch-023-shell`; page titles and focus on branch
  `claude/gardener-arch-023-title`; the undo shortcuts on branch `claude/gardener-arch-023-undo`; the
  drawer on branch `claude/gardener-arch-023-drawer`; toasts on branch `claude/gardener-arch-023-toasts`; the moves panel
  (picked in session, 2026-12-06) on branch `claude/gardener-arch-023-moves`; the redo stack
  (picked in session, 2026-12-06) on branch `claude/gardener-arch-023-redo`; no concept is left
- **Needs:** none for pure moves; the smoke test and a look in light and dark for each PR
- **Evidence:** read on origin/main 7f729e3, 2026-11-27; drift check 12. On ea03d9c, 2026-11-28,
  `App.tsx` is 544 lines and everything below the imports sits 2 lines lower, the moves panel
  now with two `IconButton`s (5d6b186). Re-read on origin/main c0a6cb6, 2026-11-29: `App.tsx`
  still 544 lines (`Shell` :63, focus and page titles :104 to :127, undo shortcuts :43 to :61
  and :228 to :239, the account menu :297 to :328, the drawer :250 to :255, the moves panel from
  :501); `useGame.ts` is 389 lines, the find-the-cause rules gone to the core with ARCH-019.
  Re-read on origin/main 136f054, 2026-12-04: `App.tsx` 587 lines, `Shell` :66 to :101, the
  account menu :302 to :343; both moved to `components/Shell.tsx` and `components/AccountMenu.tsx`,
  with smoke assertions for the header's home link and the page-only footer first, on branch
  `claude/gardener-arch-023-shell`.
  Re-read on origin/main 136f054, 2026-12-04: `App.tsx` is 587 lines (`stepKey` :52, `Shell`
  :66, `PAGE_TITLE` :107 to :116, `useFocusOnNavigate` :122 to :132 and its title effect :152
  to :155, undo shortcuts from :234, the drawer :255 to :260, the account menu from :302);
  `useGame.ts` is 390 lines.
  Re-read on origin/main 136f054, 2026-12-04, for branch `claude/gardener-arch-023-undo`:
  `App.tsx` is 587 lines, the undo shortcuts at :48 to :64 and :234 to :244.
  Re-read on origin/main 5a8e3c7, 2026-12-05, for branch `claude/gardener-arch-023-drawer`:
  `App.tsx` is 459 lines, the drawer at :166 to :173 (its state set during render from `panel`
  and `canMove`), used at :364 to :365 and :381 to :382.
  Re-read on origin/main 5a8e3c7, 2026-12-05, for branch `claude/gardener-arch-023-toasts`:
  `useGame.ts` is 390 lines, the toasts at :50 (`toastId`), :62 (the `toasts` state) and :132 to
  :136 (`toast`), called from `handle` at :159 and :166; moved to `game/useToasts.ts`.
  Re-read on origin/main e5e66f2, 2026-12-05 (survey), for the two parts left: `App.tsx` is 449
  lines, the moves panel at :404 to :443 (heading, the undo and redo `IconButton`s :409 to :424,
  `MoveList` :427 to :432, the two hints :433 to :441); `useGame.ts` is 382 lines, the redo stack
  at :70 to :76 (`redoStates`, `redoRef`, `setRedoStates`), cleared at :113, :162, :235, :278 and
  :316, used by `undo` and `redo` at :325 to :341 and `canRedo` at :377.
  Re-read on origin/main d41d6c1, 2026-12-06, for branch `claude/gardener-arch-023-moves`:
  `App.tsx` is 449 lines, the moves panel at :404 to :442 (its comment, heading, the two
  `IconButton`s :409 to :424, `MoveList` :427 to :432, the two hints :433 to :441), with `APPLE`
  at :55 to :56 used only by it; moved to `components/MovesPanel.tsx`, with a smoke step for the
  panel's heading, hints, shortcuts, Undo and Redo first.
  Re-read on origin/main dae5a52, 2026-12-06, for branch `claude/gardener-arch-023-redo`:
  `useGame.ts` is 382 lines, the redo stack at :70 to :76, cleared at :113, :162, :235, :278 and
  :316, used by `undo` and `redo` at :325 to :343 and `canRedo` at :377; moved to
  `game/useRedoStack.ts`, with a test of what redo gives back and of each place it is emptied first.

## ARCH-024: Small helpers written twice in the web app

- **Concept:** (structure)
- **Kind:** refactor
- **Files:** the spoken move label, `apps/web/src/components/MoveList.tsx:79` to `:82` and
  `MoveButton.tsx:40` to `:43`; "is focus in a text field", `App.tsx:50` to `:53` and
  `ReplayBoard.tsx:21`, `:65`; a game's colour, result and date line, `Games.tsx:26`, `:55` to
  `:60` and `Principle.tsx:78` to `:82`; the move list rebuilt by hand, `MoveList.tsx:33` to `:37`,
  where `lib/moves.ts` has `lineMoves`
- **Why it matters:** Each pair already reads the same; a wording or rule change to one misses
  the other.
- **Proposed move:** One helper each in `apps/web/src/lib/`, with a test in `apps/web/test/` where
  it is plain TypeScript (the spoken label, the game line).
- **Tier:** T1
- **Status:** shipped (approved by William in session, 2026-11-28; tests first as the PR's first
  commit; the "is focus in a text field" pair left alone, see **Evidence**)
- **Needs:** none
- **Evidence:** read on origin/main 7f729e3, 2026-11-27, in a read-only pass over `apps/web/src`.
  Re-read on origin/main 78c4793, 2026-11-28. Correction: the "is focus in a text field" pair
  is not a duplicate. `App.tsx:50` to `:53` keeps undo and redo out of text fields and dialogs
  (`input, textarea, select, dialog`); `ReplayBoard.tsx:20` and `:65` keep the arrow keys, Home
  and End out of those and of every widget where they already mean something (`KEEPS_KEYS`
  adds grid, slider, menu, listbox, radio group, tab list and toolbar roles). Different
  selectors for different keys, so it stays as it is. The spoken label had a third copy, in
  `LineButton` (`MoveButton.tsx:83` to `:89`). Shipped on
  `claude/gardener-arch-24-web-helpers`.

## ARCH-025: The progress page offers no retry when it fails to load

- **Concept:** (requests)
- **Kind:** bug
- **Files:** `apps/web/src/components/Progress.tsx:14`, `:27`; compare `Games.tsx:24`, `:29`,
  `Principle.tsx:31`, `:33`, `PastGame.tsx:46`
- **Why it matters:** Every other page that loads data shows an error with a way to try again;
  the progress page shows the error only.
- **Proposed move:** For William: give it the same retry as the other pages.
- **Tier:** T1
- **Status:** shipped on branch claude/fix-progress-retry (approved by William in session,
  2026-12-04, the same retry as the other pages)
- **Needs:** none
- **Evidence:** read on origin/main 7f729e3, 2026-11-27. Re-read on origin/main 1da1a48,
  2026-12-05: still true, `Progress.tsx:15` took `isError` alone and `:30` showed the alert with
  no button. Shipped on `claude/fix-progress-retry`.

## ARCH-026: The board's `marked` prop is never passed

- **Concept:** (structure)
- **Kind:** refactor
- **Files:** `apps/web/src/components/Board.tsx:39`, `:86`, `:180`, its `lesson` mark text, and
  the `board_mark_lesson` message in `apps/web/messages/*.json`
- **Why it matters:** Dead code with a translated string behind it: each locale added pays for a
  string nobody sees, and the next person assumes the board can mark a lesson's squares.
- **Proposed move:** Remove the prop, its mark and the message; or, if William wants lesson
  squares marked, file that as a feature instead.
- **Tier:** T0 (typecheck; `apps/web/test/messages.test.ts` checks keys)
- **Status:** shipped (approved by William in session, 2026-11-29; the `.sq-lesson` style is
  left, see ARCH-032)
- **Needs:** none
- **Evidence:** `git grep 'marked='` on origin/main 7f729e3, 2026-11-27 finds no caller.
  Re-read on origin/main b853252, 2026-11-29: still no caller; `marked` is at `Board.tsx:39`,
  `:86` and `:180`, and `board_mark_lesson` is read only by `Board.tsx:49`. Shipped on
  `claude/gardener-arch-26-board-marked`, PR #38.

## ARCH-027: Stepping a board through a line is written twice: the futures and the line popover

- **Concept:** engine line
- **Kind:** refactor
- **Files:** `apps/web/src/components/Futures.tsx:24` to `:35` (`view`), `:83` to `:90`;
  `apps/web/src/components/MoveButton.tsx:88` to `:121` (`LineSteps`)
- **Why it matters:** Both work out the board at step n of a line the same way: the position
  before the first move with its arrow at step 0, then the position after move n with it as the
  last move. e617b12 copied the rule into `LineSteps` rather than sharing it, so a change to how a
  line is shown (say, an arrow for the next move at every step) reaches one stepper and not the
  other, though UX-58 asks for every line to step alike (`Stepper.tsx:10`).
- **Proposed move:** One plain-TS helper in `apps/web/src/lib/moves.ts` (for example
  `boardAtStep(fenBefore, line, step)` returning `fen`, `lastMove` and the first move for the
  arrow), with a test in `apps/web/test/moves.test.ts`; `Futures` and `LineSteps` call it and keep
  their own arrow colours and labels. Same boards at every step.
- **Tier:** T1 (web components; the smoke test already steps both, the futures and the line
  popover's "Before the move" and "Move 1 of n" (`apps/web/scripts/smoke.ts:311`, `:313`), so it
  needs no separate tests-first item; the lift brings its own unit test)
- **Status:** shipped (approved by William in session, 2026-12-04)
- **Needs:** none
- **Evidence:** both read on origin/main ea03d9c, 2026-11-28, while following e617b12. Re-read on
  origin/main c0a6cb6, 2026-11-29: still two copies; `LineSteps` moved to `MoveButton.tsx:88`
  after ARCH-024 and ARCH-038, and ARCH-038 put the line helpers in `lib/moves.ts` beside where
  this one would go.
  Re-read on origin/main 09c5b54, 2026-12-04, after ARCH-028 and the review and replay work:
  still two copies, `view` at `Futures.tsx:26` to `:35` and `LineSteps` at `MoveButton.tsx:88` to
  `:121`; the replay's own stepping (`game/useReplay.ts`) steps the game board through a whole
  line with no arrow, so it is not a third copy. Shipped on branch `claude/gardener-arch-027`,
  three commits on origin/main 09c5b54 (tests, the move, these records); the PR number is added
  here when the PR is opened.

## ARCH-028: The line popover borrows the futures' messages for where it is

- **Concept:** engine line
- **Kind:** refactor
- **Files:** `apps/web/src/components/MoveButton.tsx:114`, `apps/web/src/components/Futures.tsx:99`;
  `futures_before`, `futures_step` in `apps/web/messages/en-GB.json:273`, `:274` and `en-US.json`
- **Why it matters:** Every `Stepper` shows its position as "Before the move" or "Move n of m",
  but the keys are named for the futures. Someone rewording `futures_before` for the futures
  ("Before your move") also changes the coach's line popover without knowing it, and a
  translator can't tell the key is shared.
- **Proposed move:** Rename the two keys to `stepper_before` and `stepper_step`, beside
  `stepper_start` and the other stepper keys (`en-GB.json:269` to `:272`), in every locale and at
  both call sites. Same text; keys only.
- **Tier:** T0 (`apps/web/test/messages.test.ts` checks keys and placeholders; typecheck finds
  every `m.` call)
- **Status:** shipped (approved by William in session, 2026-12-03)
- **Needs:** none
- **Evidence:** `git grep futures_before` on origin/main ea03d9c, 2026-11-28: the two call sites
  above, nowhere else. Same result on origin/main c0a6cb6, 2026-11-29, with the line numbers
  above.
  Re-read on origin/main b952352, 2026-12-03: still the two call sites only (`MoveButton.tsx:114`,
  `Futures.tsx:99`), the keys at `en-GB.json:273`, `:274`, right after the stepper keys (`:269` to
  `:272`). Shipped on branch `claude/gardener-arch-028`, one commit on origin/main b952352; the PR
  number is added here when the PR is opened.

## ARCH-029: The checkbox's tick is hand-drawn SVG, where the icon guidance says Lucide

- **Concept:** (controls)
- **Kind:** refactor
- **Files:** `apps/web/src/ui/Checkbox.tsx:36` to `:41`; `docs/design/components.md:50` to `:52`
  (Icons)
- **Why it matters:** ea03d9c says icons come from Lucide, with no hand-drawn SVG, and 5d6b186
  replaced the drawer's hand-drawn chevron (`ChevronUp`, `apps/web/src/ui/Drawer.tsx:87`). The
  checkbox's tick is the one hand-drawn icon left in `ui/` (the balance graph's SVG at
  `BalanceGraph.tsx:113` is a chart, not an icon), so the next person can't tell which rule holds.
- **Proposed move:** For William first: whether a primitive's own mark counts as an icon. If it
  does, draw it with Lucide's `Check` at the same size and in `on-primary`, shown only when
  selected, and look at it in light and dark. If not, reject this item.
- **Tier:** T1 (`ui/` is covered only by the smoke test; a visual check in light and dark)
- **Status:** shipped (approved by William in session 2026-12-03, which answers the question
  above: the mark counts as an icon)
- **Needs:** none
- **Evidence:** `git grep '<svg' apps/web/src` on origin/main ea03d9c, 2026-11-28 lists
  `Checkbox.tsx:36` and `BalanceGraph.tsx:93` only. Same two on origin/main c0a6cb6, 2026-11-29,
  the graph's now at `:113`. Same two, same lines, on origin/main b952352, 2026-12-03. Shipped on
  branch `claude/gardener-arch-029`.

## ARCH-030: Text after a wrapped line of moves drops to a line of its own

- **Concept:** move
- **Kind:** bug
- **Files:** `apps/web/src/components/MoveButton.tsx:93`, `apps/web/src/components/MoveText.tsx:59`
- **Why it matters:** When a line of moves is long enough to wrap, `LineButton` wraps it inside
  the button as one flex item, so the button fills the width and the text after it (the full
  stop in "The engine expects {line}.") sits alone on the next line. Seen in the reveal's "What
  the analysis found", in light and dark.
- **Proposed move:** for William: a layout fix in `LineButton` so text after the line follows on
  from it, checked against UX rules and the `modern-web-guidance` skill. Not a refactor.
- **Tier:** T1 (only the smoke test covers `apps/web/src/components/`)
- **Status:** shipped on branch `claude/gardener-arch-030` (approved by William in session,
  2026-12-06: a pressable inline span; a button cannot wrap)
- **Needs:** none
- **Evidence:** smoke screenshot `4-reveal-explain.png`, light and dark, on
  `claude/gardener-arch-10-reveal-state` (type-only change on origin/main 4c373f8), 2026-11-28.
  Numbered ARCH-030 because open PR #27 adds ARCH-027 to ARCH-029. On 4419a85, 2026-11-29, the
  two new `LineButton`s (the missed mate's claim, `Explanation.tsx:88`, and the balance's mating
  line, `BalanceGraph.tsx:87`) put the whole sentence inside the button, so they don't show it;
  the claims that use `MoveText` still can. Re-read on origin/main e5e66f2, 2026-12-05 (survey):
  the code is as described, lines moved: `LineButton` is `MoveButton.tsx:61`, its single flex
  item `:76` to `:79` (the comment "One flex item, so a long line wraps inside the button"), and
  `MoveText.tsx:59` still passes the line's segments as its children, with the text after them
  outside. Not looked at in a browser in this run.

## ARCH-031: UX-101 lists lesson squares, a board mark that no longer exists

- **Concept:** (structure)
- **Kind:** guidance
- **Files:** `docs/design/ux-principles.md:307`
- **Why it matters:** UX-101 names "lesson squares" among the board's marks. ARCH-026 removed
  that mark, which nothing drew, so the rule describes a mark the board cannot show and the next
  person may add it back to satisfy the rule.
- **Proposed move:** for William: drop "lesson squares" from UX-101, or keep it if marking a
  lesson's squares is a feature he wants (then file the feature).
- **Tier:** T0 (docs only)
- **Status:** shipped (approved by William in session, 2026-12-03: drop lesson squares from
  UX-101; marking a lesson's squares is not a wanted feature)
- **Needs:** none
- **Evidence:** UX-101 read on origin/main b853252, 2026-11-29, while tending ARCH-026.
  Re-read on origin/main b952352, 2026-12-03: UX-101 still names lesson squares
  (`ux-principles.md:315`), and `docs/spec/README.md:246` plans the mark as a next step citing
  UX-101; `Board.tsx:43`'s `Mark` has no lesson mark. Shipped on
  `claude/gardener-arch-031-032` (first commit).

## ARCH-032: The lesson-square style outlived its mark

- **Concept:** (structure)
- **Kind:** refactor
- **Files:** `apps/web/src/styles.css:11`, `:97` to `:100`
- **Why it matters:** After ARCH-026 nothing renders `sq-lesson`, so the `.sq-lesson` rule and
  the `--sq-marked` colour are dead CSS that reads as if the board still marks lesson squares.
- **Proposed move:** remove `--sq-marked` and the `.sq-lesson` rule with its comment. Wait for
  William's answer to ARCH-031: if he wants lesson squares marked, keep them for that feature.
- **Tier:** T0 (deleting dead code, mechanical; was T1 because only the smoke test covers
  `apps/web` styles, but nothing drew the style)
- **Status:** shipped (approved by William in session, 2026-12-03, with ARCH-031's answer:
  lesson squares dropped)
- **Needs:** ARCH-031
- **Evidence:** `git grep 'sq-lesson\|sq-marked'` on `claude/gardener-arch-26-board-marked`,
  2026-11-29, finds only `styles.css`; the class came from `Board.tsx`'s `lesson` mark. Left out
  of ARCH-026 because the item names `Board.tsx` and the catalogues only. Re-read on
  origin/main b952352, 2026-12-03: the same grep finds only `styles.css:11` and `:97` to `:100`;
  `Board.tsx:43`'s `Mark` (`last`, `selected`, `target`, `capture`) is the only source of
  `sq-${kind}` (`:249`), and the dark theme (`styles.css:18`) and `theme.css` do not set
  `--sq-marked`. Shipped on `claude/gardener-arch-031-032` (second commit).

## ARCH-033: The lesson benchmark drops the new `missed_mate` concept without a word

- **Concept:** concept
- **Kind:** bug
- **Files:** `tools/sim/bench/concept-map.json:15`, `tools/sim/bench/vocabulary.json:145`,
  `tools/sim/src/bench/score.ts:115` to `:127` (`mainConcept`), `:180`;
  `tools/sim/src/bench/teacher-next.ts:162`; `packages/core/src/concepts.ts:40`, `:174`
- **Why it matters:** 4419a85 made `missed_mate` the concept of every `misses_mate` lesson, where
  it was `mate_threat`. The benchmark scores a teacher's concept by looking it up in the
  vocabulary or `concept-map.json`, and `missed_mate` is in neither, so `mainConcept` skips it
  and scores the next concept or none. The "concept" rate for missed-mate items now measures
  something else, and nothing says so.
- **Proposed move:** For William: map `missed_mate` in `concept-map.json` (to `mate_threat`, the
  benchmark's nearest idea, or to `family:king`), or add it to the vocabulary. Either changes
  benchmark numbers, so it is his call; `score.ts` could also warn on a concept it can't place.
- **Tier:** T1 (`tools/sim/src` is typecheck only; its output is reports)
- **Status:** shipped (approved by William in session, 2026-11-29)
- **Needs:** none
- **Evidence:** on origin/main 4419a85, 2026-11-29: `grep missed_mate tools/sim/bench/*.json`
  finds nothing; `teacher-next.ts:162` passes the dossier's `concept` through; `score.ts:120`
  keeps an id only if the vocabulary or the map knows it.
  Shipped on `claude/gardener-arch-33-35-missed-mate` (PR not opened): `missed_mate` maps to
  `mate_threat` in `concept-map.json`, what misses_mate items scored as before 4419a85;
  `score.ts` warns about a concept it can't place; `tools/sim/test/bench.test.ts` fails if a
  `CONCEPT_IDS` entry has no place.

## ARCH-034: The web app's `playableMoves` rewrites the core's `cleanLine`

- **Concept:** engine line
- **Kind:** refactor
- **Files:** `apps/web/src/lib/moves.ts:95` to `:108` (`playableMoves`), `:90` (`lineMoves`);
  `packages/core/src/game.ts:119` (`cleanLine`)
- **Why it matters:** Both play a UCI line out from a position and stop before the first move
  that isn't legal. `AGENTS.md` asks for a search of `packages/core/src` before writing a
  helper; the next change to how a stale engine line is trimmed reaches one of them.
- **Proposed move:** `playableMoves` plays out what the core's `cleanLine` keeps
  (`lineMoves(fen, cleanLine(fen, line, line.length))`), or its two callers do that. `cleanLine`
  itself is untouched (detection calls it, `lessons.ts:248`). Same moves for every input.
- **Tier:** T0 (`apps/web/test/moves.test.ts:112` pins `playableMoves`, including the stop at
  an illegal move)
- **Status:** shipped (approved by William in session, 2026-11-29)
- **Needs:** none
- **Evidence:** both read on origin/main 4419a85, 2026-11-29, following d519d76. The frozen
  `chanceStillOpen` (`packages/core/src/session.ts:221` to `:224`) writes the same loop inline:
  leave it.
  Shipped on `claude/gardener-arch-33-35-missed-mate` (PR not opened).

## ARCH-035: A line of play's per-move records are looked up and copied field by field

- **Concept:** line (of play)
- **Kind:** refactor
- **Files:** `packages/core/src/session.ts:551` to `:572` (`movesOfLine`, `scoresOfLine`,
  `mateLinesOfLine`), `:165` to `:184` (`backTo`), `:603` to `:651` (`SavedSessionState`,
  `upgradeSession`); `apps/web/src/game/useReplay.ts:58`, `:95`, `:96`
- **Why it matters:** `moves`, `scores` and `mateLines` are parallel arrays on the session and on
  each `Branch`. Version 7 added `mateLines` in eleven places in `session.ts` alone, and a third
  copy of the same branch lookup (`mateLinesOfLine`). The next per-move record has to find them
  all, and a missed `slice` in `backTo` leaves one array longer than the moves.
- **Proposed move:** One `lineOf(s, line): Branch` that returns the current line or a branch with
  all its records; `backTo` slices through one helper. `movesOfLine`, `scoresOfLine` and
  `mateLinesOfLine` either become one-line reads of it or go (their web callers, `useReplay`
  and `Review`, take the record). No saved shape changes: holding the current line as a
  `Branch` in `SessionState` would, and is a separate T1 question for William.
- **Tier:** T0 (`packages/core/test/core.test.ts:245` to `:281`, mating lines on the line and on
  a branch, and the `upgradeSession` tests; `tools/sim/test/rewind.test.ts:55`,
  `takeback.test.ts:132` pin branches with their scores). No frozen symbol is touched: `backTo`
  and the lookups are outside the frozen list
- **Status:** shipped (approved by William in session, 2026-11-29)
- **Needs:** none; ship after ARCH-018 or before it, not in the same PR
- **Evidence:** `git diff 424a5af 4419a85 -- packages/core/src/session.ts` (d519d76), read on
  origin/main 4419a85, 2026-11-29.
  Shipped on `claude/gardener-arch-33-35-missed-mate` (PR not opened): `lineOf` replaces the
  three lookups; no saved shape changes.

## ARCH-036: A missed mate's line is written by the web app, every other claim's by the core

- **Concept:** engine line
- **Kind:** finding
- **Files:** `apps/web/src/components/Explanation.tsx:74` to `:91`;
  `apps/web/src/components/MoveButton.tsx:21` to `:34` (`SHOWN_PLIES`, `shortLineText`);
  `packages/core/src/explain.ts:175` to `:203` (`CLAIM_PLIES`, `claimFact`, frozen);
  `packages/core/src/game.ts:105` (`variationSan`); `move_black` in `apps/web/messages/*.json:505`
- **Why it matters:** "What the analysis found" lists a lesson's claims, each with a line the core
  writes with `variationSan` ("12...Qd4", python-chess's style, not localised). For a missed
  mate, the web app replaces that line with its own (`shortLineText`: the catalogue's move
  numbers, "12… Qd4", non-breaking spaces, six plies then "…"). The same kind of line reads two
  ways depending on the claim, and the coach is sent the core's version, so its text and the
  claim beside it can disagree on how the line looks and how much of it is shown.
- **Proposed move:** For William: which writer a lesson's lines use. If the catalogue's, the core
  sends moves and the web writes every claim's line (a change to frozen `claimFact` output, and
  to what the coach is sent); if the core's, the mate claim keeps `variationSan`'s line and only
  the popover steps through the full mate. Either changes what a lesson shows, so not a
  refactor.
- **Tier:** FROZEN (`claimFact` decides the facts a lesson shows); the web side is T1
- **Status:** rejected (William, in session, 2026-11-29): by design. The web's `shortLineText`
  follows UX-106 (one move formatter, the locale's move numbers, "12… Qd4", non-breaking spaces
  so a line never wraps inside a move, "…" when cut); the core's `variationSan` stays plain
  "12...Qd4" because the coach is sent it. The missed-mate line written by the web, beside other
  claims' lines written by the core, is accepted.
- **Needs:** none
- **Evidence:** read on origin/main 4419a85, 2026-11-29, following 4419a85 and d519d76;
  `claimText` (`packages/lesson-text/src/index.ts:548`) puts `c.line` into the sentence as
  given.

## ARCH-037: The frozen list misses the missed-mate rules and its anchors are stale

- **Concept:** trigger
- **Kind:** guidance
- **Files:** `.claude/skills/architecture-gardener/references/frozen-code.md` (sections 1 and 3);
  `packages/core/src/session.ts:265` (`keepsMate`), `:293` to `:304`;
  `packages/core/src/diagnose.ts:123` to `:129`, `:147` to `:158`;
  `packages/core/src/concepts.ts:40`, `:174`
- **Why it matters:** 4419a85 added a way for a lesson to be fixed (`keepsMate`, inside the frozen
  "fixed" check) and an exception to diagnosis's cutoffs (`missedMate`). Both decide when a
  lesson fires or ends, so they are frozen by the list's own rule, but the list doesn't name them,
  and its `session.ts` lines are now about 30 out (`activeLesson` :190, `startUserTurn` :232,
  `userMove` :275, `opponentMove` :355, `checkConsequences` :378, `sendWaitingToReview` :412).
  Its `const activeLesson` grep also misses the function it now is.
- **Proposed move:** For William, in a guidance PR: add `keepsMate` to section 3 (triggers: it
  ends a missed chance), the `missedMate` rule to `diagnose`'s row, and `missed_mate` to
  `CONCEPT_FAMILIES`' note; refresh the line anchors, or drop them for symbol names only, since
  they go stale with every change to `session.ts`. Settle ARCH-013 (`balanceOf`) in the same PR.
- **Tier:** FROZEN
- **Status:** shipped on branch `claude/gardener-arch-013-037` with ARCH-013 (approved by William in
  session, 2026-12-03: symbol names only, no line anchors; whether the rules path, `practice.ts`
  and `saved.ts` are frozen is left as his question in the ledger)
- **Needs:** none
- **Evidence:** re-derived with `references/frozen-code.md` ("Re-derive") on origin/main
  4419a85, 2026-11-29; the ledger entry lists every anchor. Wider on b952352, 2026-12-03 (the
  ARCH-014 tend): section 2's note on the web app starting Stockfish 11, `Engines.classical`,
  `verifyStrategic` and `unverified` is now history, as is `references/drift-checks.md` :168 to
  :170; `DEFAULT_CONFIG` no longer has `verifyStrategic`. Rule lessons (`ruleLesson`,
  `describeLanded`, `session.ts:486`, `:560`) are a lesson path the list doesn't name.

## ARCH-038: Move-text helpers live in a component file

- **Concept:** move
- **Kind:** refactor
- **Files:** `apps/web/src/components/MoveButton.tsx:17` (`moveTitle`), `:21` to `:34`
  (`SHOWN_PLIES`, `shortLineText`); imported by `BalanceGraph.tsx:11`, `Explanation.tsx:30`,
  `Reveal.tsx:22`, `ReplayBoard.tsx:13`
- **Why it matters:** Plain functions that turn moves into words sit in a component file, while
  their siblings (`spokenMove`, `spokenNumberedMove`, `lineMoves`, `playableMoves`) live in
  `apps/web/src/lib/moves.ts` with tests. `shortLineText` has no test of its own, and the next
  person looking for "how a line is written" searches `lib/` and doesn't find it.
- **Proposed move:** Move `moveTitle`, `SHOWN_PLIES` and `shortLineText`, unchanged, to
  `lib/moves.ts`, with a test of `shortLineText` in `apps/web/test/moves.test.ts` (numbering,
  the cut at six plies, no break inside a move); the four components import them from there.
  `shortLineText` stays: ARCH-036 was rejected as by design, so the web keeps writing the
  missed-mate line.
- **Tier:** T1 (no test pins `shortLineText` today; the item brings its own unit test)
- **Status:** shipped (approved by William in session 2026-11-29)
- **Needs:** none
- **Evidence:** `git grep -n 'shortLineText\|moveTitle' apps/web` on origin/main 4419a85,
  2026-11-29. Shipped on branch `claude/gardener-arch-38-move-text-helpers`.

## ARCH-039: The rule sweep "with an engine" times out when the machine is busy

- **Concept:** (tests)
- **Kind:** bug
- **Files:** `packages/pack/test/rules.test.ts:53`, `vitest.config.ts:6` (`testTimeout: 60_000`)
- **Why it matters:** "every rule on every move of the seeded random games > with an engine"
  takes 23.5s alone, but 69s when another full Vitest run shares the machine, so it fails the
  60s timeout and `pnpm check` goes red on unchanged code. The next person reads a failure that
  says nothing about their change.
- **Proposed move:** for William: give the sweep its own timeout, or make it cheaper (for
  example, judge each position's rules once for both passes). Not a refactor.
- **Tier:** T0 (the test is its own pin)
- **Status:** shipped on branch `claude/fix-rule-sweep-timeout` (approved by William in session,
  2026-12-04, option (a): the sweep's own 180s timeout)
- **Needs:** none
- **Evidence:** baseline `vitest run` on origin/main b952352, 2026-12-03, while tending ARCH-029,
  with a second tend job's Vitest running on the same four cores: 1 failed (`TestTimeoutError`,
  69.0s), 819 passed, 1 skipped, in 1281s. The file alone passes (72 tests), the sweep in
  23459ms.

## ARCH-040: The frozen list leaves the rule lessons undecided

- **Concept:** lesson
- **Kind:** guidance
- **Files:** `.claude/skills/architecture-gardener/references/frozen-code.md` (its "Not yet
  decided" note); `packages/core/src/session.ts` (`userMove`'s packs' block, `ruleLessons`,
  `advisedMove`, `ruleLesson`, `hasLanded`, `describeLanded`), `packages/core/src/reveals.ts`
  (`describeReply`), `packages/core/src/rules.ts`, `packages/pack/src/`
- **Why it matters:** the rule lessons are a second path by which live play creates and reveals
  lessons, but the frozen list only said "ask William": every tend near `session.ts`, `rules.ts`
  or `packages/pack` had to stop, and nothing said `practice.ts` and `saved.ts` were free.
- **Proposed move:** William's decision (in session, 2026-12-04): freeze the rule-lesson path
  only. A new section 4 in `frozen-code.md` lists it by symbol; `practice.ts` and `saved.ts` are
  recorded as not frozen; the re-derive greps, the declaration proof, the move diff, the tests
  and the recorded-data check cover the new names, `packages/pack` and its recorded data.
- **Tier:** FROZEN
- **Status:** shipped on branch `claude/gardener-freeze-rules` (approved by William in session,
  2026-12-04)
- **Needs:** none
- **Evidence:** re-derived on origin/main 8a29877, 2026-12-04: `git grep` finds every named
  symbol (`engines.rules` at the one judge call in `userMove`, the `rule` cases of
  `awaitsMaterial`, `hasLanded` and `describeLanded`, `ruleLessons`, `advisedMove`,
  `ruleLesson`, `describeReply`, `rules.ts`'s five interfaces, `loadPack`, `PRIMITIVES`,
  `Replay`, `moveFacts`, `gameFacts`, `RuleBook`, `BUILT_IN`); no commit touched the existing
  frozen files since 6d22bfa. Follows the question left by ARCH-013 and ARCH-037.

## ARCH-041: A bad coached-games allowance is accepted silently, and an empty one means 0

- **Concept:** configuration
- **Kind:** bug
- **Files:** `apps/api/src/env.ts:43`, `:77` to `:88`; `apps/api/src/app.ts:140`, `:448`;
  `scripts/build-vercel.mjs:21`, `scripts/check-env.mjs`
- **Why it matters:** a mistyped `FREE_COACHED_GAMES_PER_MONTH` became `NaN`:
  `remaining()` (`app.ts:140`) then returns `NaN`, the quota check `remaining(used) <= 0`
  (`app.ts:448`) is never true, so every player gets unlimited coached games (LLM spend), and
  `/me` sends `limit` and `remaining` as `null`. An empty value meant 0 coached games. Failing
  at start-up would not help on Vercel: `readEnv` runs on a function's cold start, after a
  green deploy, so it would turn into 500s.
- **Proposed move:** William's decision, in session 2026-12-04: the schema reads the allowance
  as up to 9 digits, unset or empty → 30; `validateEnv` reports a bad value by name and the build
  (`scripts/check-env.mjs`, first step of `build-vercel.mjs`) fails on it; `readEnv` stays
  lenient and falls back to 30.
- **Tier:** T1 (auth and the allowance)
- **Status:** shipped (approved by William in session, 2026-12-04; empty → 30 is a deliberate
  behaviour change)
- **Needs:** ARCH-005
- **Evidence:** `env.ts` and `app.ts` read on origin/main 8a29877, 2026-12-04;
  `Math.max(0, NaN - 2)` is `NaN`, `NaN <= 0` is `false`, `JSON.stringify` writes `null`.
  Shipped on `fix/env-allowance-validation`.

## ARCH-042: Cmd/Ctrl+Z still undoes a move while a confirm dialog is open

- **Concept:** (structure)
- **Kind:** bug
- **Files:** `apps/web/src/game/useUndoShortcuts.ts` (`stepKey`, the `closest("input, textarea,
select, dialog")` check); `apps/web/src/ui/Dialog.tsx` (`ConfirmDialog` through React Aria's
  `Dialog`)
- **Why it matters:** `stepKey`'s comment says "Text fields and dialogs keep their own
  shortcuts", but it only skips a native `<dialog>` element. The app's dialogs are React Aria
  `Dialog`s, which render a `<section role="alertdialog">` (read in
  `react-aria-components/dist/private/Dialog.mjs`, `dom.section`), so with the resign or new-game
  confirmation open and focus on one of its buttons, Cmd/Ctrl+Z most likely reaches the game's
  undo behind the modal. The account menu (`role="menu"`) is not skipped either. Not reproduced
  in a browser: the agent that saw it had no Chromium.
- **Proposed move:** For William: decide whether modals and menus should keep the keys (skip
  `[role="dialog"], [role="alertdialog"]` too, say), with a smoke step that presses Ctrl+Z
  with the resign confirmation open. Not fixed in the ARCH-023 move.
- **Tier:** T1
- **Status:** shipped on branch `claude/fix-undo-behind-dialog` (approved by William in session,
  2026-12-04, option (a): `stepKey` also skips `[role="dialog"]`, `[role="alertdialog"]` and
  `[role="menu"]`, keeping the text-field, `<dialog>` and editable-text checks)
- **Needs:** a look in a browser to confirm: the smoke step "Ctrl+Z inside a confirm dialog
  leaves the game alone (ARCH-042)" on the branch's first commit, which should fail there
- **Evidence:** read on origin/main 136f054, 2026-12-04, while moving the undo shortcuts out of
  `App.tsx` (ARCH-023, branch `claude/gardener-arch-023-undo`), where `stepKey` was
  `App.tsx:52` to `:64`.

## ARCH-043: "Replay" names both stepping through a finished game and analysing an imported one

- **Concept:** replay
- **Kind:** refactor
- **Files:** `apps/web/src/engine/engines.ts:117` to `:122` (`getReplayEngines`, "What replaying an
  imported game needs"); `packages/core/src/session.ts:293` and `:681` (doc comments of
  `startUserTurn` and `checkConsequences`: "a replay of a game played elsewhere", "Unpaced (a
  replay)"); against `apps/web/src/game/useReplay.ts:15`, `:56` (`Replay`, `useReplay`),
  `apps/web/src/components/ReplayBoard.tsx:46`, `GameReview.tsx:18`, `PastGame.tsx:34`
- **Why it matters:** In the web app a "replay" is the review's board stepping through a finished
  game (`useReplay`, `ReplayBoard`, `lib/replay.ts`); the import calls its engines for
  `analyseGame` `getReplayEngines`, and the core's comments call the analysis "a replay". The
  tests add a third sense, the recorded-game replays (`tools/sim/test/games.ts:2`). Someone
  looking for the import's engines among the replay code, or for the review's in the import, reads
  the wrong file.
- **Proposed move:** For William first: which word for what `analyseGame` does. The survey's
  suggestion: keep "replay" for the review (the most uses, and `GLOSSARY.md`'s new row), and say
  "analyse an imported game" for the import, as the function is named: `getReplayEngines` becomes
  `getImportEngines` (one caller, `ImportGames.tsx:24`, `:128`, a pure rename), and the two core
  doc comments say "the analysis of an imported game". Comments outside frozen bodies only; no
  behaviour change. ADR 0003's title ("is replayed") is a decision record and stays.
- **Tier:** T0 (a rename and comments; typecheck pins the call)
- **Status:** shipped on branch `claude/gardener-arch-043` (approved by William in session, 2026-12-06)
- **Needs:** none (William chose the survey's words, 2026-12-06)
- **Evidence:** read on origin/main e5e66f2, 2026-12-05 (survey);
  `git grep -nwiE 'replay|replays|replayed' -- packages/core/src apps/web/src`.

## ARCH-044: The session state is sent to the API through `as never`

- **Concept:** (structure)
- **Kind:** refactor
- **Files:** `apps/web/src/api/queries.ts:139` (`state: game.state as never`, creating a game),
  `apps/web/src/game/storage.ts:91` (`state: g.state as never`, saving one); the same cast in
  `apps/web/src/lib/import.ts:254` (importing one)
- **Why it matters:** `AGENTS.md` bans `as` casts that hide a type error. Each place casts the
  core's `SessionState` to the contract's `SessionStateSchema` input
  (`packages/contract/src/index.ts:47`), and `as never` accepts anything: a field the server checks
  (`moves`, `lessons[].fenBefore`, a rule lesson's text) renamed in the core would still compile.
  Checked with a probe file in `apps/web` (deleted after): assigning `SessionState` to
  `CreateGameBody["state"]` fails only because the core's interfaces (`TeachingConfig`, then each
  `Lesson` type) have no index signature for the contract's `z.looseObject`, not over any field.
- **Proposed move:** One function in `apps/web/src/api/` that takes a `SessionState` and returns
  the contract's state, with the one cast and a comment saying why (interfaces against
  `looseObject`); the three call sites use it. A cast narrowed to "a `SessionState`, and nothing
  else" is what the convention allows. Whether the contract could type the state so no cast is
  needed is for William.
- **Tier:** T0 (typecheck; `apps/web/test/storage.test.ts` and the import tests send real states)
- **Status:** shipped on branch `claude/gardener-arch-044` (approved by William in session,
  2026-12-05)
- **Needs:** none
- **Evidence:** read on origin/main e5e66f2, 2026-12-05 (survey);
  `git grep -nE 'as never' -- apps packages` (also `apps/api/src/explain.ts:329`, `:399`, the
  Anthropic SDK, left: ARCH-003's ledger). The probe's `tsc` errors: `Index signature for type
'string' is missing in type 'TeachingConfig'`, then `... in type 'FeatureLesson'`. Still true on
  origin/main 8a29913 (the three casts at the same lines). Shipped on branch
  `claude/gardener-arch-044`: `contractState` (`apps/web/src/api/client.ts:47`) holds the one
  cast, as `as unknown as` (a plain `as` is refused with the same index-signature error, on
  `config`), and the three call sites use it.

## ARCH-045: `analyseGame` takes an opponent it never asks, so its callers build one that throws

- **Concept:** opponent mode
- **Kind:** refactor
- **Files:** `packages/core/src/session.ts:616` to `:621` (`analyseGame(played, engines: Engines,
...)`); `packages/core/src/engine.ts:55` to `:60` (`Engines`, `opponent` required);
  `apps/web/src/engine/engines.ts:110` to `:115` (`PLAYED_ALREADY`, an `Engine` whose `analyse`
  and `play` reject); `apps/api/test/api.test.ts:71` to `:75` (the same stub again)
- **Why it matters:** `analyseGame` never chooses an opponent move (`replyPlayed` with the
  game's move, `:646`), and `startUserTurn` and `userMove` read only `engines.analyst` and
  `engines.rules` (`session.ts:258`, `:355`, `:392`, `:423`, `:493`); only `chooseOpponentMove`
  reads `engines.opponent` (`opponent.ts:26`). Yet its type asks for one, so every caller writes an
  engine that throws, with its own error text. The type should say what the function needs.
- **Proposed move:** `analyseGame` takes `Omit<Engines, "opponent">` and supplies the
  never-asked opponent itself, once, inside the core; the web's `PLAYED_ALREADY` and the API
  test's stub go. `startUserTurn`, `userMove` and every frozen body stay as they are.
- **Tier:** T0 (`apps/web/test/import.test.ts`, `imported-review.test.ts` and the API's
  `analyseGame` tests run it)
- **Status:** shipped on branch `claude/gardener-arch-045` (approved by William in session,
  2026-12-06)
- **Needs:** ARCH-047 (decided 2026-12-06: `analyseGame` is frozen; William approved this change in
  session the same day, and type-only signature changes that touch no runtime caller are allowed)
- **Evidence:** read on origin/main e5e66f2, 2026-12-05 (survey);
  `grep -nE 'engines\.(opponent|analyst|rules)' packages/core/src/session.ts packages/core/src/opponent.ts`.

## ARCH-046: The README and the concept don't describe game import or practice

- **Concept:** imported game
- **Kind:** guidance
- **Files:** `README.md:9` to `:13` (Status: "Milestone 4 done", no import, practice or principle
  packs), `:16` to `:25` (Layout: no `packages/board`, `packages/pack` or `packages/lesson-text`;
  `packages/core` described as "strategic features, lesson detection ..."), `:98` to `:101`
  (smoke: "playing against Stockfish", `:99` to `:100`; the normal opponent is Maia, D16); `docs/concept.md`
  (no section on importing games played elsewhere, or on practice)
- **Why it matters:** Game import is a way into the teaching loop of its own (ADR 0003: an
  imported game's lessons are revealed by the real opponent, and its review is worded for one),
  and practice is how a past mistake comes back. `AGENTS.md` sends feature decisions to
  `docs/concept.md`, which knows neither, so the next feature is judged against a product that no
  longer exists. The README is the first thing a newcomer reads.
- **Proposed move:** For William: a concept section on imported games (what they teach, and how
  their review differs, from ADR 0003) and on practice; the README's status, layout and smoke
  lines brought up to date. `docs/architecture.md` already documents the import (§6, §7).
- **Tier:** T0
- **Status:** proposed
- **Needs:** none
- **Evidence:** read on origin/main e5e66f2, 2026-12-05 (survey);
  `grep -niE 'import|pgn|lichess|practi' docs/concept.md` finds only Lichess's winning-chances
  formula (`:137`), its analysis board (`:270`) and its app-store precedent (`:329`);
  `ls packages` lists `board`, `contract`, `core`, `engine`, `lesson-text`, `pack`.
  Re-read on origin/main 665729f, 2026-12-07 (survey): still true. Since e5e66f2 only
  ARCH-015 and ARCH-016 touched `README.md` (Tests) and neither touched `docs/concept.md`; the
  README's Status (`:9` to `:13`) and Layout (`:16` to `:25`, still no `packages/board`,
  `packages/pack` or `packages/lesson-text`) are as filed, and the same grep of `docs/concept.md`
  finds the same three lines. Re-read on origin/main 67ce887, 2026-12-07 (survey 2): still true.
  Since 665729f, `README.md` gained only the API spec lines (`:101` to `:103`, ARCH-067) and
  `docs/concept.md` is untouched; Status (`:9` to `:13`) and Layout (`:16` to `:25`) unchanged,
  the same grep finds the same three lines. The README's deploy drift (Node server, Docker,
  standard Postgres) is filed apart, as ARCH-070.

## ARCH-047: The frozen list doesn't say whether `analyseGame` and `paced` are frozen

- **Concept:** imported game
- **Kind:** guidance
- **Files:** `.claude/skills/architecture-gardener/references/frozen-code.md` (sections 1 and 3);
  `packages/core/src/session.ts:616` (`analyseGame`), `:298` (`startUserTurn`'s `paced = true`),
  `:325` (`if (!shown && paced) sendWaitingToReview(...)`), `:567` to `:583` (`replyPlayed`,
  `paced` passed through), `:684` to `:717` (`checkConsequences(..., paced)`, `:715`)
- **Why it matters:** `analyseGame` creates and reveals lessons (it drives `startUserTurn`,
  `userMove` and `replyPlayed`), and `paced` sits inside two frozen bodies and decides whether
  waiting lessons go to the review. The list says a new path that creates or reveals lessons means
  asking William which parts are frozen; every tend run since 2026-12-04 has noted the question
  (the ledger, from the ARCH-021 entry on), and none could answer it.
- **Proposed move:** For William, not decided here: (a) whether `analyseGame` is frozen as lesson
  detection and triggers are; (b) whether the `paced` checks in `startUserTurn` and
  `checkConsequences`, and `replyPlayed`, are frozen with the bodies they sit in (they look it:
  they are inside them); (c) whether `isGameFen`, which `analyseGame` and the API use to refuse a
  start position, is. The answer goes into `frozen-code.md` in a guidance PR, as ARCH-040's did.
- **Tier:** FROZEN
- **Status:** shipped on branch `claude/gardener-arch-047` (approved by William in session,
  2026-12-06: (a) `analyseGame` and (b) the `paced` checks and `replyPlayed` are frozen; (c)
  `isGameFen` is not, and gets unit tests instead)
- **Needs:** none
- **Evidence:** the re-derive commands in `frozen-code.md` on origin/main e5e66f2, 2026-12-05
  (survey): every listed symbol is still declared; `git log 6d22bfa..origin/main` on the frozen
  paths shows `850c5f1` and `541cafc` (the `paced` parameter) and `9715966`, `9744c3e`
  (`analyseGame`); `git log 8a29877..origin/main` on the rule-lesson paths is empty. Known open
  question: the ledger entries for ARCH-021 to ARCH-023 (2026-12-04, 2026-12-05).

## ARCH-048: The drift checks' "Found" lines describe `0c2a6da`, and check 7's grep misses arrow functions

- **Concept:** (structure)
- **Kind:** guidance
- **Files:** `.claude/skills/architecture-gardener/references/drift-checks.md` (checks 1, 3, 7,
  8, 13)
- **Why it matters:** A survey compares what it finds with "Found", and much of "Found" has
  since shipped: check 1 says the core depends on `chess.js` only, but it also depends on
  `@chess-teacher/board` (`packages/core/package.json`, documented in `docs/architecture.md:74`);
  check 3's FEN parsing (ARCH-007) and the reveal's "missed material" (ARCH-021) are gone; check 8's
  `ExplanationParts` (ARCH-003) and second `sanToUci` (ARCH-008) are gone; check 13's hand-read env
  and LLM output are Zod now (ARCH-005, ARCH-003). Check 7 says "the contract has no functions",
  and its grep (`'^export (async )?function|=> *\{'`) cannot see `export const isImportedSource =
(...) => ...` (`packages/contract/src/index.ts:147`), `isImportedGame` (`:150`) or `isUsername`
  (`:244`), so the next survey would miss them too.
- **Proposed move:** For William: refresh each "Found" against the latest survey's ledger entry,
  and widen check 7's grep to `export const [A-Za-z]+ = (<[^>]*>)?\(`. Whether the contract may
  hold small predicates over its own types is for William (they look deliberate:
  `docs/architecture.md` §7 names `isImportedSource`).
- **Tier:** T0
- **Status:** shipped on branch `claude/gardener-arch-048` (approved by William in session,
  2026-12-06: the contract may hold small type-guard predicates; the widened grep also finds
  `isRuleId`, which the survey's three missed)
- **Needs:** none
- **Evidence:** every check run on origin/main e5e66f2, 2026-12-05 (survey); results in the
  ledger entry.

## ARCH-049: Two exported functions no other file uses

- **Concept:** (structure)
- **Kind:** refactor
- **Files:** `packages/core/src/practice.ts:37` (`practiceJudging`), `packages/lesson-text/src/index.ts:562`
  (`ruleCopy`)
- **Why it matters:** Both are used only inside their own file (`practice.ts:45`, `:99`, `:134`;
  `lesson-text` `:553`, `:570`), not by tests, yet exported, so they look like API the app relies
  on. ARCH-006 dropped such exports; these came after it. The rest of drift check 10's list are
  types other exports' signatures use, or the contract's and the pack's public names, and stay.
- **Proposed move:** Drop `export` from both. `ruleCopy`'s wording logic is content and stays as
  it is; only the keyword goes.
- **Tier:** T0 (typecheck)
- **Status:** shipped on branch `claude/gardener-arch-049-055` with ARCH-055 (approved by William
  in session, 2026-12-05)
- **Needs:** none
- **Evidence:** drift check 10 on origin/main e5e66f2, 2026-12-05 (survey);
  `git grep -nw 'practiceJudging\|ruleCopy' -- packages apps tools` finds only their own files.
  Re-checked on origin/main 8a29913, 2026-12-05: `git grep -nw` over the whole repo finds them
  only in their own files and `docs/gardener/`; both lost `export`, typecheck passes.

## ARCH-050: Without `crypto.subtle`, an import analyses every game, then fails each as a network error

- **Concept:** imported game
- **Kind:** bug
- **Files:** `apps/web/src/lib/import.ts:71` to `:75` (`importIdOf`, `crypto.subtle.digest`),
  `:84` to `:97` (`importedBefore`, which swallows the failure), `:256` (`bodyOf` computes the id
  again), `:334` to `:347` (`save`, whose comment knows); `apps/web/src/api/errors.ts:41`
  (`errorText`: a `TypeError` is "Couldn't reach the server")
- **Why it matters:** a page served over plain http from anything but localhost (a phone on the
  dev server's LAN address, say) has no `crypto.subtle`. `importedBefore` then takes every game as
  new, as its comment intends, but each game is still analysed in full (minutes on a phone) and
  only then refused: `save` computes the id again, `importIdOf` throws a `TypeError`, and the
  results tell the player the server couldn't be reached, which is not what went wrong and not
  something a retry fixes. Production is https, so players there never see it.
- **Proposed move:** For William: whether to check for `crypto.subtle` once before analysing
  anything (and say why the import can't run), or to word the failure for what it is. Not a
  refactor: what the player sees changes.
- **Tier:** T1 (`apps/web/test/import.test.ts` covers the id and the flow with crypto present;
  nothing covers its absence)
- **Status:** shipped on branch `claude/fix-import-id-no-subtle` (William's decision in session, 2026-12-06: polyfill)
- **Needs:** none
- **Evidence:** read on origin/main e5e66f2, 2026-12-05 (survey). Reproduced in a throwaway vitest
  file (`apps/web/test/`, run once from the repo root, then deleted; no tracked file changed):
  with `vi.stubGlobal("crypto", {})`, `importedBefore` resolves `[null]`, `importIdOf` rejects
  with `TypeError: Cannot read properties of undefined (reading 'digest')`, and `errorText` of
  it equals `m.error_network()`. The full import, analysis included, was not run.

## ARCH-051: The import shows a PGN date the core refuses, so the chooser and the saved game disagree

- **Concept:** imported game
- **Kind:** bug
- **Files:** `apps/web/src/lib/import.ts:381` to `:391` (`pgnDate`, shown by `gameFacts` in
  `apps/web/src/components/ImportGames.tsx:158` to `:163`); against `packages/core/src/pgn.ts:254`
  to `:263` (`dayOf`, with its round-trip check and `PLAYED_FROM_YEAR`) and `:293` (`playedAtOf`,
  what is saved); `apps/web/src/lib/result.ts:22` to `:34` (`gameDate`, what the lists show)
- **Why it matters:** `pgnDate` matches the same pattern as `dayOf` but builds the day with
  `Date.UTC` and no check, so a date that isn't a day shows as another: "2024.02.30" as 1 Mar 2024
  and "0050.01.01" as 1 Jan 1950 (`Date.UTC` reads years 0 to 99 as 1900 onwards). The core
  refuses both, so the game is saved with no `playedAt` and the lists then date it by when it was
  imported. The player chose a game "played 1 Mar 2024" and finds it listed under today. The two
  also restate the date pattern (`import.ts:383`, `pgn.ts:250`) and the UTC day formatter
  (`import.ts:388`, `result.ts:28`).
- **Proposed move:** For William, as the shown date changes for such headers: `pgnDate` shows
  the day the core would save, from `playedAtOf` (which prefers `UTCDate`, as the saved game
  does) through the day branch of `gameDate`'s formatter, so the regex and the formatter each
  live once. Rare in real exports; the mismatch is the point.
- **Tier:** T1 (no test of `pgnDate`; `packages/core/test/pgn.test.ts` pins `playedAtOf`)
- **Status:** rejected (William, in session, 2026-12-06: the imported date as a fallback is
  fine; the chooser still shows a malformed header's rolled-over day, unchanged)
- **Needs:** none
- **Evidence:** read on origin/main e5e66f2, 2026-12-05 (survey). Reproduced in the same
  throwaway vitest file as ARCH-050: `pgnDate({ Date: "2024.02.30" }, "en-GB")` gives
  "1 Mar 2024" and `playedAtOf` null; `pgnDate({ Date: "0050.01.01" }, "en-GB")` gives
  "1 Jan 1950" and `playedAtOf` null.

## ARCH-052: A username remembered by a fetch gets no Forget line if the request ends after Analyse

- **Concept:** imported game
- **Kind:** bug
- **Files:** `apps/web/src/components/ImportGames.tsx:317` to `:323` (`fetchGames` remembers the
  name in the background and sets `fetchedName` when it resolves), `:500` to `:505` (`onAnalyse`
  reads `fetchedName` once, into `remembered`), `:536` (`Results` shows `remembered`)
- **Why it matters:** the comment at `:501` says a username the fetch remembered is new to the
  player too, so it is shown with Forget (UX-15). If the remember request is still in flight when
  the player presses Analyse (a slow network, a quick choice), `fetchedName` is set after it was
  read and never read again: the name is stored and the results don't say so, so the player can't
  forget it there. `remember` (`:369` to `:376`), for names from saved games, has no such gap: it
  appends to `remembered` whenever it resolves, while the paste is the same.
- **Proposed move:** For William: the fetch's remember could, like `remember`, append to
  `remembered` when it resolves after Analyse (same paste), or Analyse could wait for it. Not
  reproduced: found by reading only.
- **Tier:** T1 (`apps/web/test/import-fetch.test.ts` covers fetching, not this timing)
- **Status:** shipped on branch `claude/gardener-arch-052` (William's decision in session, 2026-12-06: Analyse waits for the remember request)
- **Needs:** none
- **Evidence:** read on origin/main e5e66f2, 2026-12-05 (survey). Not reproduced (no browser
  run, no test written).

## ARCH-053: The import's date limits and recorded result are declared on both sides of the API

- **Concept:** imported game
- **Kind:** refactor
- **Files:** `PLAYED_AHEAD_MS`: `apps/api/src/app.ts:93`, `:407` and `packages/core/src/pgn.ts:248`,
  `:297`; `PLAYED_FROM_YEAR`: `packages/contract/src/index.ts:165`, `:173` and `pgn.ts:246`,
  `:262` ("As the API's"); the recorded result: `RecordedResult` (`packages/core/src/session.ts:761`)
  and `z.enum(["won", "drawn", "lost"])` (`packages/contract/src/index.ts:78`)
- **Why it matters:** each pair must agree and nothing checks it. If the core took a year the
  contract refuses, or a result value the contract lacks, the server would answer 400 and the
  game would fail to import after its analysis; the state reaches the contract through
  `as never` (`apps/web/src/lib/import.ts:254`, ARCH-044), so typecheck can't see the result
  drift. The API already imports the core (`apps/api/src/sites.ts:9`), so `PLAYED_AHEAD_MS` needs
  no second copy. The contract depends on `zod` alone and the core not on the contract, so the
  other two can't simply be imported, as with `GameOutcome` (left in both, deliberately).
- **Proposed move:** The core exports `PLAYED_AHEAD_MS` and `app.ts` imports it. For
  `PLAYED_FROM_YEAR` and the result, keep both declarations and pin them together with a test,
  as `apps/web/test/import.test.ts:91` already does for `IMPORTED_CHECK_LIMIT` and
  `PGN_LIMITS.games`; or William decides whether the contract may depend on the core.
- **Tier:** T0 (a moved constant; the new test is the pin)
- **Status:** shipped on branch `claude/gardener-arch-053` (approved by William in session,
  2026-12-05: "do a few tends" after the survey)
- **Needs:** none
- **Evidence:** read on origin/main e5e66f2, 2026-12-05 (survey);
  `git grep -nw 'PLAYED_FROM_YEAR\|PLAYED_AHEAD_MS\|RecordedResult' -- packages apps`. Not filed:
  `IMPORTED_CHECK_LIMIT` (`index.ts:213`) restating `PGN_LIMITS.games` (`pgn.ts:13`), already
  pinned by `import.test.ts:91`; `PgnService` (`pgn.ts:305`) against `PLAYER_SERVICES`
  (`index.ts:321`), already pinned where it matters by typecheck (`nameToRemember` returns the
  core's service as a contract `PlayerName`, `lib/import.ts:215` to `:217`).
  Shipped from origin/main 8a29913, 2026-12-05, branch `claude/gardener-arch-053`: still true
  there (the same lines). The core exports `PLAYED_AHEAD_MS` and `app.ts` imports it;
  `PLAYED_FROM_YEAR` and the recorded result stay declared in both and are pinned together by
  `apps/web/test/import-contract.test.ts`.

## ARCH-054: `gameFacts` names three different things

- **Concept:** imported game
- **Kind:** refactor
- **Files:** `apps/web/src/components/ImportGames.tsx:158` (private: a PGN's date and event, as
  one string; one caller, `:606`); `apps/web/src/lib/result.ts:48` (a listed game's colour,
  outcome and source, as strings; `Games.tsx:64`, `Principle.tsx:100`,
  `apps/web/test/import-fetch.test.ts:166`); `packages/pack/src/move.ts:235` (every move's facts
  for a rule pack; frozen, the pack's public name)
- **Why it matters:** the two web functions are both "the facts about a game" shown under its
  title, from different data, with different return types; search for one and you find the
  other. The pack's is a third meaning again.
- **Proposed move:** Rename the private one in `ImportGames.tsx` to say what it is
  (`whereAndWhen`, after its comment "Where and when it was played"). `lib/result.ts`'s and the
  pack's stay.
- **Tier:** T0 (a private rename; typecheck)
- **Status:** shipped on branch `claude/gardener-arch-054` (approved by William in session,
  2026-12-05: "let's do a few more")
- **Needs:** none
- **Evidence:** `git grep -nw gameFacts -- apps packages` on origin/main e5e66f2, 2026-12-05
  (survey). Still true on origin/main 33818ea (the definition at `ImportGames.tsx:158`, its one
  caller at `:606`, no `whereAndWhen` anywhere). Shipped on branch `claude/gardener-arch-054`:
  the private function is `whereAndWhen`; `lib/result.ts`'s and the pack's `gameFacts` are
  unchanged.

## ARCH-055: Five import exports no other file uses

- **Concept:** (structure)
- **Kind:** refactor
- **Files:** `apps/web/src/lib/import.ts:215` (`nameToRemember`, used only at `:294`);
  `apps/api/src/sites.ts:13`, `:23` (`USER_AGENT`, `CHESSCOM_MONTHS`, used only in the file);
  `packages/core/src/pgn.ts:20` (`PGN_HEADERS`, used at `:183` and in the type `PgnHeaderName` at `:36`, public through
  `packages/core/src/index.ts:12`); `apps/web/src/components/ImportGames.tsx:70` (`Fetched`, used
  only by the file's unexported `Stage`)
- **Why it matters:** as ARCH-049: exported, they look like API something relies on. No test
  imports them.
- **Proposed move:** Drop `export` from all five; could ship with ARCH-049. Left exported, as
  ARCH-049 left their kind: `PgnHeaderName`, `PlayedAt`, `PgnService` (types in exported
  signatures) and the contract's `GAME_SOURCES` and `FETCH_SERVICES` (they define its exported
  `GameSource` and `FetchService`).
- **Tier:** T0 (typecheck)
- **Status:** shipped on branch `claude/gardener-arch-049-055` with ARCH-049 (approved by William
  in session, 2026-12-05)
- **Needs:** none
- **Evidence:** `git grep -nw 'nameToRemember\|USER_AGENT\|CHESSCOM_MONTHS\|PGN_HEADERS\|Fetched' --
apps packages tools` on origin/main e5e66f2, 2026-12-05 (survey). Re-checked on origin/main
  8a29913, 2026-12-05: `git grep -nw` over the whole repo finds each only in its own file and
  `docs/gardener/` (`Fetched` also as a word in two comments, `api/queries.ts:91` and
  `ImportGames.tsx:597`); `core/index.ts` re-exports `pgn.ts` with `export *`, so nothing names
  `PGN_HEADERS` there. All five lost `export`, typecheck passes.

## ARCH-056: `ImportGames.tsx` holds the import page and its nine sub-views in 962 lines

- **Concept:** imported game
- **Kind:** refactor
- **Files:** `apps/web/src/components/ImportGames.tsx` (`ImportGames` `:172` to `:552`;
  `ChooseGames` `:575`, `FetchForm` `:653`, `FetchMore` `:721`, `ImportedBefore` `:748`,
  `SideChoice` `:769`, `Analysing` `:795`, `Results` `:815`, `RememberedName` `:889`,
  `ResultRow` `:929`)
- **Why it matters:** the largest source file in the app (drift check 12): the stage machine,
  fetching, the imported-before check, focus, file reading and running the import, then every
  view of every stage. A change to the results scrolls past the fetch form.
- **Proposed move:** Move the views of the later stages (`Analysing`, `Results`,
  `RememberedName`, `ResultRow`) to `components/ImportResults.tsx`, unchanged, as a pure move.
  Lifting logic out of `ImportGames` itself would be T1 and is not proposed here.
- **Tier:** T0 (a pure move; typecheck, and `apps/web/test/import-choose.test.ts` and
  `import-fetch.test.ts`, which render `ChooseGames`; smoke for the rest)
- **Status:** shipped on branch `claude/gardener-arch-056` (picked in session, 2026-12-06)
- **Needs:** none
- **Evidence:** `wc -l` and the file's top-level declarations on origin/main e5e66f2,
  2026-12-05 (survey).

## ARCH-057: Three ledger entries of 2026-12-05 are spliced into one another

- **Concept:** (records)
- **Kind:** bug
- **Files:** `docs/gardener/LEDGER.md`, the entries "tend ARCH-049 and ARCH-055", "tend
  ARCH-053" and "tend ARCH-044" (2026-12-05)
- **Why it matters:** the three headings sit together with only a **Base** line (ARCH-053's cut
  off mid-sentence), and the bodies follow under ARCH-044's heading, interleaved: ARCH-049 and
  ARCH-055's in full, then ARCH-053's from the middle of its **Frozen list** line, then the end
  of ARCH-044's **Frozen list** and the rest of its entry. A reader cannot tell which run proved
  what. Likely a merge of three branches that each appended at the same place.
- **Proposed move:** William decides: the ledger is append-only, so either a correcting entry
  that restates the three runs from their branches' own ledgers, or leave it as it stands.
- **Tier:** T0 (docs only)
- **Status:** shipped in PR #103 (`claude/fix-ledger-interleave`: the three entries rebuilt from their
  branches' own commits, text unchanged; a repair of the maintainer's own keep-both merge, not an
  approved item)
- **Needs:** none
- **Evidence:** read on origin/main 33818ea, 2026-12-06 (tend ARCH-054), `LEDGER.md` from the
  heading "2026-12-05: tend ARCH-049 and ARCH-055" to the end of ARCH-044's entry.

## ARCH-058: Nothing typechecks the smoke test

- **Concept:** (structure)
- **Kind:** bug
- **Files:** `apps/web/tsconfig.json:8` (`"include": ["src", "test", "vite.config.ts"]`);
  `apps/web/package.json:11` (`typecheck`), `:12` (`smoke`: `tsx scripts/smoke.ts`)
- **Why it matters:** `pnpm check` typechecks `apps/web` with that `include`, so
  `apps/web/scripts/smoke.ts` (about 1,500 lines) is never typechecked, and `tsx` strips types
  without checking them: a type error in a smoke step (a wrong locator option, a misspelt helper)
  shows only when someone runs the smoke, or not at all.
- **Proposed move:** For William: typecheck `scripts/` in `apps/web`'s `typecheck`, with Node's
  types for the scripts only (for instance a `tsconfig.scripts.json` that extends the app's and
  adds `"types": ["node"]`). Not fixed in the ARCH-023 move.
- **Tier:** T1
- **Status:** shipped on branch `claude/gardener-arch-058` (picked in session, 2026-12-06;
  William's rule: a bug is its own PR, red then green)
- **Needs:** none
- **Evidence:** seen on origin/main d41d6c1, 2026-12-06, while adding a smoke step for ARCH-023
  (branch `claude/gardener-arch-023-moves`): `npx tsc --noEmit` in `apps/web` passes without
  reading `scripts/`; a throwaway config extending `apps/web/tsconfig.json` with `include`
  `scripts/smoke.ts` reports only missing Node types (`TS2591` on `node:*`, `process`, `Buffer`;
  `TS7006` on the server's `req`, `res`), none on the smoke steps themselves.

## ARCH-059: A move inside a sentence is still a `<button>`, so its full stop can drop to a line alone

- **Concept:** move
- **Kind:** bug
- **Files:** `apps/web/src/components/MoveButton.tsx:19` (`MoveButton`), `:38` (`<Button variant="inline">`),
  `:39` (the space and the screen-reader text, without `select-none`); its in-sentence callers
  `moveMarkup` (`:128`, eleven calls on ten lines in `Reveal.tsx`, `Explanation.tsx`, `AiExplanation.tsx`
  and `Practice.tsx`), `MoveText.tsx:53`, `Practice.tsx:407`, `Futures.tsx:37`; its list caller
  `MoveList.tsx:139` (`size`, the 44px coarse-pointer target passed as `className`) and `:148`;
  `apps/web/src/ui/InlineButton.tsx:17`; `apps/web/src/ui/Button.tsx:57` (the `inline` variant)
- **Why it matters:** ARCH-030 made a line of moves an `InlineButton` (a span), so it wraps with
  its sentence; a single move stayed a `Button`, because the move list gives it a 44px target a
  span can't take. A `<button>` is one box, so when a move ends within a few pixels of the edge
  the full stop after it drops to a line of its own (measured at 148 to 152px in ARCH-030's
  sweep, ledger 2026-12-06). One component serves two places with different needs: in a sentence
  it should behave like text, in the move list like a control. The move list gets its target
  through `className`, which `docs/design/components.md:46` keeps for placement only. And
  `MoveButton`'s spoken text is selectable, so copying a sentence copies "(Black's move 1: pawn
  to e5)" too, which `LineButton` fixed for lines (`:82`, `select-none`).
- **Proposed move:** For William, as the wrapping changes what the player sees: two variants of
  the same move, one in a sentence (an `InlineButton`, as `LineButton` is, with the space inside
  the `select-none` spoken text) and one in the move list (a `Button` with the 44px target as a
  variant of the primitive rather than a `className`). `moveMarkup`, `MoveText`, `Practice` and
  `Futures` take the sentence one; `MoveList` the list one.
- **Tier:** T1 (`apps/web/test/move-list.test.ts:228` pins the spoken name only; the wrap is seen
  only in a browser)
- **Status:** shipped on branch `claude/fix-in-sentence-move-button` (picked in session, 2026-12-07;
  William: a span with role button, behaving like a button)
- **Needs:** none
- **Evidence:** read on origin/main 665729f, 2026-12-07 (survey); `git grep -n 'MoveButton\b\|moveMarkup('
-- apps/web/src`. The wrap was measured by ARCH-030 in headless Chromium (ledger 2026-12-06,
  "Left deliberately"); not measured again here. Re-read on origin/main 774eb85, 2026-12-07 (the
  files and lines above held); in headless Chromium, "Your move was e4." swept from 120 to 260px
  wide: the full stop alone on its line at 5 of 141 widths (148 to 152px) with the old
  `MoveButton`, 0 with the new.

## ARCH-060: The import's choose stage is set from the render's copy, which can undo a mark that just arrived

- **Concept:** imported game
- **Kind:** bug
- **Files:** `apps/web/src/components/ImportGames.tsx:115` to `:118` (`latestStage` and `setStage`),
  `:271` to `:291` (`markImportedBefore`, which marks games imported before through
  `setStage((s) => ...)`), `:426` (`onChange={(rows) => setStage({ ...stage, rows })}`) and `:523` to `:537` (`ChooseGames`'s `update`, which builds `rows` from its prop), `:435`
  (`setStage({ ...stage, showErrors: true })`), `:443` (`setStage({ ...stage, waiting: true })`)
- **Why it matters:** `latestStage` exists because "a render can come after the await resumes"
  (its comment, `:111` to `:114`), and `onAnalyse` reads it after waiting. But three handlers
  still build the next stage from `stage`, the copy the last render closed over. If the server's
  answer about games imported before lands and the player ticks a box, presses Analyse, or
  presses it with something missing before React renders that answer, the handler writes the
  older rows back: the games imported before are offered again, and Analyse analyses one the
  server will refuse after the analysis. The window is short (between the answer and the next
  render), so it is rare. The `waiting` flag itself is set before the await and cleared on every
  path (the run replaces the stage; otherwise `:450`), so it does not stick.
- **Proposed move:** For William: the three handlers update from the latest stage
  (`setStage((s) => (s.kind === "choose" ? { ...s, ... } : s))`), as `markImportedBefore` and the
  analysing stage's handlers already do. `onChange` needs more than that: `ChooseGames` builds the
  whole new `rows` array from its own `stage.rows` prop (`:537`), so it is the stale copy too.
  It passes the change instead (the row number and what changed) and the handler applies it to
  the latest stage's rows. Nothing else a player sees changes.
- **Tier:** T1 (the web tests have no DOM, so `ImportGames` itself is not rendered; the smoke
  drives the import, not this timing)
- **Status:** shipped on branch `claude/fix-choose-stage-stale-copy` (picked in session, 2026-12-07;
  William: do the suggested fix)
- **Needs:** none
- **Evidence:** read on origin/main 665729f, 2026-12-07 (survey). Not reproduced: the web tests
  can't render `ImportGames` (no DOM in Vitest), and no browser was run. Re-read on origin/main
  774eb85, 2026-12-07 (tend): the three handlers and `ChooseGames`'s `update` as described.

## ARCH-061: `explanations.facts_hash` is written and never read

- **Concept:** explanation
- **Kind:** decision
- **Files:** `apps/api/src/db/schema.ts:197` (`factsHash: text("facts_hash").notNull()`);
  `apps/api/src/app.ts:633` (computed), `:642` and `:667` (written), `:735` to `:738` (`sha256`,
  used only for it); `docs/architecture.md:364`, `:409` ("with a hash of what was sent")
- **Why it matters:** the hash looks like a cache key (the doc says it is stored "with a hash of
  what was sent"), but nothing compares it: the row is found by game and lesson (`existing`,
  `app.ts:535` to `:541`) and returned as it is. The next person may trust it to tell when the
  facts changed. It also keeps the API's own `sha256`, which drift check 8 lists beside the
  web's (`apps/web/src/lib/sha256.ts:20`, the import id's fallback; a different input and use, not
  the same id twice).
- **Proposed move:** For William: keep it as a record of what the coach was sent (then the schema
  says so in a comment), or drop the column with a Drizzle migration and the API's `sha256` with
  it. Either way no player sees a difference.
- **Tier:** T0 if kept as a record (a comment); a schema migration (`db:check`) if dropped, which
  gets its own tests-first item then
- **Status:** shipped on branch `claude/gardener-arch-061-drop-facts-hash` (William's decision in
  session, 2026-12-07: drop it if unused)
- **Needs:** none
- **Evidence:** `git grep -n 'factsHash\|facts_hash' -- apps packages docs ':!docs/gardener'` on
  origin/main 665729f, 2026-12-07 (survey): the schema, the three lines in `app.ts` and the
  architecture doc only. Noticed by the docs run (ledger 2026-12-06, ARCH-015 and ARCH-016).
  Re-read on origin/main 774eb85, 2026-12-07 (tend):
  `git grep -n 'factsHash\|facts_hash\|sha256' -- apps packages tools docs ':!docs/gardener'` finds
  nothing that reads it: the schema, the write in `app.ts` (`:633`, `:642`, `:667`), the API's
  `sha256` (`:735`, its only caller `:633`), `architecture.md:364`, and the column in the old
  migrations and snapshots. Every other `sha256` is a different one (the web's import id, the
  Maia download check, the pack goldens, the bench).

## ARCH-062: The contract says `externalId` is how the game's source knows it; it is the app's own hash of the moves

- **Concept:** imported game
- **Kind:** refactor
- **Files:** `packages/contract/src/index.ts:188` ("`externalId` is how its source knows the
  game ... null when nothing does"); against `apps/web/src/lib/import.ts:159` to `:170`
  (`importIdOf`: SHA-256 of the start and moves, "whichever site exported it"), `:390` (every
  import sends it), `apps/api/src/db/schema.ts:86` to `:88` ("from whichever source") and
  `apps/api/test/api.test.ts:604` to `:614` (one id refused across sources)
- **Why it matters:** the contract's comment describes a site's own game id, which the app does
  not use: the id is the same for a game pasted and fetched, which is how a second import from
  another site is refused. Someone adding a source could send the site's id, and the same game
  would then import twice. The web calls it the import id, the contract and the table
  `externalId`.
- **Proposed move:** Reword the contract's comment to say what the id is (the client's hash of
  the start and moves, the same from any source). Renaming `externalId` to `importId` through
  every layer (DB column, contract, API, web, tests) is William's call: T1 with a migration.
- **Tier:** T0 (a comment)
- **Status:** shipped on branch `claude/gardener-arch-062` (picked in session, 2026-12-07)
- **Needs:** none
- **Evidence:** read on origin/main 665729f, 2026-12-07 (survey); `git grep -n externalId -- apps
packages`. Re-read on origin/main 270abc3, 2026-12-07 (tend): the contract's comment still said
  it (`:188`, and `GameRecordSchema`'s `:283`, "How an imported game's source knows it").

## ARCH-063: `ImportGames.tsx` is 761 lines again

- **Concept:** imported game
- **Kind:** refactor
- **Files:** `apps/web/src/components/ImportGames.tsx` (`FetchProblem` `:59`, `USERNAME_LABEL`
  `:61`, `FETCH_WHAT` `:65`, `countOptions` `:78`, `countOf` `:80`, `FetchForm` `:611` to `:676`,
  `FetchMore` `:679` to `:710`)
- **Why it matters:** ARCH-056 left it at 723 lines; ARCH-052's pending Analyse brought it to 761,
  over drift check 12's line again. The fetch form and Fetch more are views of their own with
  their own message tables, read past by anyone changing how games are chosen.
- **Proposed move:** Move `FetchForm` and `FetchMore`, with `USERNAME_LABEL`, `FETCH_WHAT`,
  `countOptions`, `countOf` and `FETCHING` (used by them), unchanged, to `components/ImportFetch.tsx`,
  so the two files don't import each other. `FetchProblem` (`:59`) is used by `ImportGames`
  too (`:136`, `:226`): it moves and is exported. `USERNAME_EMPTY` is read only by `ImportGames`
  (`:242`) and stays. A pure move, as ARCH-056 was.
- **Tier:** T0 (a pure move; typecheck; `import-fetch.test.ts` renders `ChooseGames` with Fetch
  more; the smoke fetches from a fake Lichess)
- **Status:** shipped on branch `claude/gardener-arch-063` (picked in session, 2026-12-07)
- **Needs:** none
- **Evidence:** `wc -l` and the file's top-level declarations on origin/main 665729f, 2026-12-07
  (survey). Re-read on ebac2e9 (survey PR #118's head), 2026-12-07: the line numbers above all
  held; `FETCHING` is read by `ImportGames` too (`:358`, the status region), so it is exported
  with `FetchProblem`. After the move `ImportGames.tsx` is 637 lines and `ImportFetch.tsx` 132.

## ARCH-064: `session.ts` is 894 lines: rewind and take-back sit among the frozen trigger flow

- **Concept:** line (of play)
- **Kind:** refactor
- **Files:** `packages/core/src/session.ts` (`backTo` `:203`, `firstMoves` `:226`, `currentLine`
  `:236`, `rewind` `:783`, `lastUserMoveIndex` `:803`, `canTakeBack` `:809`, `takeBack` `:819`,
  `lineOf` `:877`; `clone` `:168`, used by both)
- **Why it matters:** the largest core file after drift check 12 (894 lines, up from 622 on
  `0c2a6da`; ARCH-018 moved the upgrades out). Going back (rewind, take back, branches) is T0 and
  pinned, but whoever changes it reads through frozen code (`startUserTurn`, `userMove`,
  `analyseGame`, `checkConsequences`) to find it, and a tend near it must re-derive the list.
- **Proposed move:** Move `backTo`, `firstMoves`, `rewind`, `lastUserMoveIndex`, `canTakeBack` and
  `takeBack` unchanged to `packages/core/src/going-back.ts`. `clone` and `currentLine` (`clone` is
  called in frozen bodies; `currentLine` by `lineOf`) move verbatim to a module `index.ts` does
  not re-export, so nothing new becomes public. No frozen declaration changes; the declaration
  proof shows only moves.
- **Tier:** T0 (`tools/sim/test/rewind.test.ts`, `takeback.test.ts`, the rewind tests in
  `packages/core/test/core.test.ts`)
- **Status:** shipped on branch `claude/gardener-arch-064` (picked in session, 2026-12-07)
- **Needs:** none
- **Evidence:** `wc -l` and `grep -n '^export\|^function\|^const'` on origin/main 665729f, 2026-12-07
  (survey); none of the six is on the frozen list (`references/frozen-code.md` sections 1, 3, 4, 6).
  Re-read on origin/main 270abc3, 2026-12-07: still 894 lines, the eight at `:203` to `:877`.
  After the move `session.ts` is 783 lines, `going-back.ts` 103 and `session-copy.ts` 14;
  `lineOf` stays in `session.ts` (it needs only `currentLine`, now imported).

## ARCH-065: Three import tests each write the same PGN reader and Scholar's mate

- **Concept:** imported game
- **Kind:** refactor
- **Files:** `function game(pgn)` in `apps/web/test/import-choose.test.ts:8`,
  `import-fetch.test.ts:18`, `import-results.test.ts:11` (identical); the Scholar's mate PGN in
  `import-choose.test.ts:20`, `import-fetch.test.ts:25` ("Alice"), `import-results.test.ts:18`,
  and `SCHOLARS_PGN` in `import.test.ts:43`; `ILLEGAL` and `OTHER` in `import-choose.test.ts:21`
  and `import-results.test.ts:19`
- **Why it matters:** a change to how a test reads a PGN (or a new field on `ImportRow`, which
  each file's `row` builder fills in) is made three times. `apps/web/test/scholars.ts` already
  shares the scholar's mate as moves.
- **Proposed move:** `game` and the shared PGNs go into `apps/web/test/scholars.ts` (or a
  sibling helper) and the three files import them. The `row` builders differ on purpose
  (`already`, `chosen`) and stay. No assertion changes.
- **Tier:** T0 (they are the tests)
- **Status:** shipped on branch `claude/gardener-arch-065` (picked in session, 2026-12-07)
- **Needs:** none
- **Evidence:** drift check 11 and `grep -n 'function game\|const SCHOLARS'` over `apps/web/test`
  on origin/main 665729f, 2026-12-07 (survey). Re-read on ebac2e9 (survey PR #118), 2026-12-07:
  still true, same lines.

## ARCH-066: `docs/architecture.md` §6 still says an imported game is "replayed"

- **Concept:** replay
- **Kind:** guidance
- **Files:** `docs/architecture.md:197` ("read by the core (`parsePgn`) and replayed through the
  live game's code"), `:201` ("A replay isn't paced one lesson at a time")
- **Why it matters:** ARCH-043 (William, 2026-12-06) pinned "replay" to the review's board and
  "analyse an imported game" to `analyseGame`, and renamed the code; §6 was rewritten the same
  day (ARCH-015) with the old word, so the architecture doc now says what the glossary says not
  to.
- **Proposed move:** For William: "analysed through the live game's code" and "The analysis isn't
  paced". Left as ARCH-043 left them, not part of this: the ADR's file name, and the test name
  "as a replay doesn't" (`packages/core/test/analyse.test.ts:348`, code, a T0 rename of its own).
- **Tier:** T0
- **Status:** shipped on branch `claude/gardener-arch-066` (picked in session, 2026-12-07)
- **Needs:** none
- **Evidence:** `git grep -niE 'replay' -- docs ':!docs/gardener'` on origin/main 665729f,
  2026-12-07 (survey); the glossary's replay row. Re-read on ebac2e9 (survey PR #118),
  2026-12-07, with `analyseGame` (`packages/core/src/session.ts:622`) and `lib/import.ts:3`.

## ARCH-067: D9 says OpenAPI is generated from the schemas; nothing generates one

- **Concept:** (structure)
- **Kind:** decision
- **Files:** `docs/architecture.md:34` (D9: "OpenAPI is generated from them for any future
  Swift/Kotlin app"); `packages/contract/src/index.ts` (Zod schemas only); no OpenAPI
  generator in any `package.json` or script
- **Why it matters:** §2 decisions are settled, so a reader takes D9 as describing the code, and
  would look for a spec that isn't there. Generating one is a plan for native apps that don't
  exist yet.
- **Proposed move:** For William: D9 says the generation is for later ("will be generated, when a
  non-TypeScript client needs it"), or a generator is added. Not reopened here. §9's `POST /moves`
  is not filed: §9 is "Doors left open" and says it is still needed.
- **Tier:** T0
- **Status:** shipped, all three steps of William's option 1 (approved in session, 2026-12-07):
  step 1 the responses as Zod schemas (PR 128), step 2 the generator and docs/spec/openapi.json
  (PR 130), step 3 the CI test that the committed file is what the contract generates, and D9's
  wording (branch `claude/gardener-arch-067-spec-ci`)
- **Needs:** none
- **Evidence:** `git grep -n -i openapi -- . ':!docs/gardener'` on origin/main 665729f, 2026-12-07
  (survey): D9 and `vercel.json`'s `$schema` URL only. Noted by the docs run (ledger 2026-12-06,
  ARCH-015 and ARCH-016, "Left deliberately"). Re-read on origin/main 774eb85, 2026-12-07 (step
  1): the same two hits, and the contract's 18 response shapes were plain `interface`s, with
  `GameOutcome`, `ExplanationStatus` and `PrincipleSource` plain unions. Re-read on origin/main 499499d, 2026-12-07
  (step 2): D9 and `vercel.json` still the only hits; the response shapes are Zod schemas; 19
  routes in `apps/api/src/app.ts` besides Better Auth's. Re-read on origin/main 169b592, 2026-12-07
  (step 3): `buildOpenApi()`, `scripts/generate-openapi.ts` and `docs/spec/openapi.json` present;
  no test compared the committed file with the generator; D9 still said OpenAPI "is generated
  ... for any future Swift/Kotlin app" without saying where.

## ARCH-068: The frozen list's section 6 lags `main`: `PLAYED_ALREADY`, and the `isGameFen` tests merged

- **Concept:** imported game
- **Kind:** guidance
- **Files:** `.claude/skills/architecture-gardener/references/frozen-code.md:38` to `:40` (the
  `isGameFen` tests "on branch `claude/test-is-game-fen` until it merges"), `:124` to `:137`
  (section 6); `packages/core/src/session.ts:603` to `:606` (`playedAlready`, `PLAYED_ALREADY`),
  `:638` (read in `analyseGame`'s body); `packages/core/test/game-fen.test.ts`;
  `references/drift-checks.md:4` to `:5` (the "Found" of checks 2, 4 to 6, 9 to 12 and 14 still
  describe `0c2a6da`)
- **Why it matters:** ARCH-045 (after section 6 was written) gave `analyseGame` an opponent of its
  own, `PLAYED_ALREADY`, declared outside the frozen body that reads it; the list doesn't say
  whether it is frozen with the body (if it answered instead of rejecting, the analysis would
  still never ask it, but nothing would say so). The `isGameFen` tests are on `main` now. A tend
  run reads both notes as current.
- **Proposed move:** For William: whether `playedAlready` and `PLAYED_ALREADY` are frozen with
  `analyseGame` (they look it: the body's one changed line reads them); then a guidance PR updates
  the Decided note and section 6, and refreshes the stale "Found" lines from this survey's ledger
  entry.
- **Tier:** FROZEN
- **Status:** shipped on branch `claude/gardener-arch-068` (decided by William in session,
  2026-12-07: frozen)
- **Needs:** none
- **Evidence:** the re-derive commands in `frozen-code.md` on origin/main 665729f, 2026-12-07
  (survey); `git log --oneline e5e66f2..origin/main -- packages/core/src` lists `9c99e40`
  (ARCH-045) and `a522aab` (ARCH-043); `git ls-files packages/core/test/game-fen.test.ts`.
  Re-read on origin/main 270abc3, 2026-12-07: `playedAlready` and `PLAYED_ALREADY` still at
  `session.ts:604` to `:606`, read at `:638`; `game-fen.test.ts` on `main` since `a3b7bba` (#105); the
  frozen-code note still said "on branch `claude/test-is-game-fen` until it merges"; nothing
  under the frozen paths changed since 665729f.

## ARCH-069: A body that is not JSON answers 500 `internal`, not 400 `invalid_request`

- **Concept:** (structure)
- **Kind:** bug
- **Files:** `apps/api/src/app.ts:121` to `:130` (`app.onError`), `:108` to `:111` (`zValidator`);
  `node_modules/hono` 4.13.21 `dist/validator/validator.js:14` to `:19`;
  `apps/api/test/api.test.ts:1994` (the test)
- **Why it matters:** Hono's validator parses a `json` body before our hook runs, and throws
  `HTTPException(400, "Malformed JSON in request body")` when it can't. `app.onError` answered
  every error 500 `internal` and logged it as a server error. So a client's malformed body (`{`,
  or an empty body sent as `application/json`) on any of the eight routes with a JSON body (POST
  `/games`, `/games/imported/check`, `/import/fetch`, `/me/player-names`,
  `/me/practice/:id/result`, `/games/:id/lessons/:lessonId/explanation`; PUT `/games/:id`,
  `/games/:id/lessons/:lessonId/feedback`) looked like a server fault, in the answer and in the
  logs. A missing or other `Content-Type` was never affected: the validator skips the parse, the
  schema sees `{}` and the hook answers 400 `invalid_request`. The 413 path is unaffected: our
  `bodyLimit` `onError` returns an answer and throws nothing.
- **Proposed move:** `app.onError` answers an `HTTPException` with status 400 with 400
  `invalid_request`, without Hono's English message, and doesn't log it. Every other error stays
  500 `internal` and is logged: no other `HTTPException` reaches `onError` today (the router's 404
  is `notFound`, not an error; `bodyLimit` has our `onError`; no code of ours throws one).
- **Tier:** T1
- **Status:** shipped on branch `claude/fix-malformed-json-500` (William, 2026-12-07: fix it as its
  own bug PR)
- **Needs:** none
- **Evidence:** re-read on origin/main 169b592, 2026-12-07. Found by the ARCH-067 step 2 job
  (ledger, "Bugs seen"), reproduced here by the failing test, which answered
  `[ '/api/games', 500 ]` and logged `HTTPException [Error]: Malformed JSON in request body`.

## ARCH-070: The README, architecture and env example describe Vercel and Neon, not the Node server, Docker image, standard Postgres or PUBLIC_URL

- **Concept:** hosting
- **Kind:** guidance
- **Files:** `README.md:13` (status: "a production build for Vercel + Neon"), `:21` (Layout:
  `apps/api` "Neon in production"), `:50` (`pnpm build` only; no `pnpm build:node`), `:59` to
  `:84` ("Deploying (Vercel + Neon)"; the variables table `:71` to `:76` names neither
  `PUBLIC_URL`, `DATABASE_DRIVER`, `PORT`, `STATIC_DIR`, `MIGRATE` nor `PGLITE_DIR`);
  `docs/architecture.md:19` (§1 Hosting; `:18` and D12 at `:37` already describe self-hosting, so only the rest lags), `:56` to `:62` (§3 diagram), `:98` (§4: `api/` "a
  Vercel Function in production, a Node server locally"), `:212` (§7: "on Vercel Functions,
  Neon Postgres"), `:391` (§7.1: "One Vercel project"), `:580` to `:581` (§16 lists the Docker
  image and self-hosting docs as next); `AGENTS.md:47` ("production migrates during the Vercel
  build"); `apps/api/.env.example` (no `PUBLIC_URL`, `PORT`, `STATIC_DIR`, `MIGRATE` or
  `PGLITE_DIR`); the code they should describe: `Dockerfile:1` to `:43`,
  `scripts/build-node.mjs:1` to `:10`, `apps/api/src/node.ts:1` to `:5`,
  `apps/api/src/node-server.ts:32` to `:44`, `:84` to `:87`, `apps/api/src/env.ts:85` to `:87`,
  `:119` to `:128`, `apps/api/src/db/client.ts:36` to `:52`
- **Why it matters:** #138 to #141 made the app self-hostable (one Node process, a Docker image,
  any Postgres, a neutral `PUBLIC_URL`) and changed no doc: nothing outside the code says how to
  build or run the image, which variables it reads, that it migrates on start (`MIGRATE=0` turns
  it off), that `PUBLIC_URL` also makes the server require `BETTER_AUTH_SECRET` and stop
  trusting localhost, or that a non-Neon host gets a standard connection pool. `AGENTS.md`
  tells agents production migrates only in the Vercel build. There is no `docs/self-host`. The
  Docker build also downloads the Maia model from GitHub (`.dockerignore` leaves out
  `apps/web/models`, and the web build runs `fetch-maia.mjs`), which nothing says.
- **Proposed move:** For William: a self-hosting section (README or a `docs/self-host.md`): the
  image, its volume and variables, `node dist-node/server.mjs`, migrate on start; the README's
  variables table gains `PUBLIC_URL` and `DATABASE_DRIVER`; §1, §3, §4, §7, §7.1 and §16 say
  there are two hosts; `AGENTS.md:47` says a self-hosted server migrates on start. The
  `.env.example` lines can ride in the same docs PR. D7 and D8 are ARCH-071.
- **Tier:** T0
- **Status:** proposed
- **Needs:** none
- **Evidence:** `git log --oneline 665729f..origin/main -- README.md docs/architecture.md AGENTS.md`
  on origin/main 67ce887, 2026-12-07 (survey 2): none of #138 to #141 among them (`git show
--stat 57be716 590470c 67ce887`); `git grep -nlE 'PUBLIC_URL|DATABASE_DRIVER|STATIC_DIR|MIGRATE\b|PGLITE_DIR|build:node|dist-node' -- . ':!docs/gardener'`
  lists code, tests, the Dockerfile and `.env.example` (`DATABASE_DRIVER` only), no doc;
  `ls docs` has no self-host page.

## ARCH-071: D7 and D8 name Neon and Vercel Functions; the API now also runs on any Postgres and as one Node process

- **Concept:** hosting
- **Kind:** decision
- **Files:** `docs/architecture.md:32` (D7 "Neon Postgres + Drizzle ORM": "serverless driver
  works from Vercel functions"), `:33` (D8 "a Hono API on Vercel Functions"), `:37` (D12, one
  codebase, hosted and self-hosted); `apps/api/src/db/client.ts:36` to `:52` (`pickDriver`:
  Neon's HTTP driver for a `*.neon.tech` host, node-postgres for any other),
  `apps/api/src/node-server.ts:1` to `:4`, `:92` (`startNodeServer`)
- **Why it matters:** §2 decisions are settled, so a reader takes D7 and D8 as the whole story
  and would not expect a second driver or a second host, or would read them as forbidding one.
  The code follows D12, which D7 and D8 predate.
- **Proposed move:** For William: whether D7 and D8 say the hosted site's choices (Neon, Vercel)
  and that self-hosting (D12) runs on any Postgres and as one Node process, or stay as they
  are. Not reopened here.
- **Tier:** T0
- **Status:** proposed
- **Needs:** none
- **Evidence:** D7, D8 and D12 read on origin/main 67ce887, 2026-12-07 (survey 2); `pickDriver`
  and `startNodeServer` read in full; `docs/architecture.md` untouched by #138 to #141.

## ARCH-072: Vercel answers a missing file under /app/ with the app's page, cached for a year under assets/; the Node server answers 404

- **Concept:** hosting
- **Kind:** bug
- **Files:** `scripts/build-vercel.mjs:77` (`^/app/(assets|stockfish)/` adds `immutable` and
  continues), `:79` (`filesystem`), `:83` (every other `/app/*` to `/app/index.html`);
  `scripts/serve-vercel-output.mjs:61`, `:75` to `:76` (`pnpm serve` applies the same: the
  headers gathered, then `index.html` sent with them); `apps/api/src/node-server.ts:18`, `:20`,
  `:120` to `:132` (404 for a hashed path or a file name); `apps/api/test/node-server.test.ts:129`
  to `:141` (the Node server's test)
- **Why it matters:** The two hosts of one site answer differently. After a deploy, a tab still
  running the old build asks for `/app/assets/<old hash>.js`: the Node server says 404, as its
  comment wants ("an old asset answered with the page would fail as a script, not as missing");
  Vercel's routes send `index.html` as that script, with `Cache-Control: public,
max-age=31536000, immutable`, so the browser keeps the page under the asset's name for a year
  (a rollback that brings the hash back still gets the page). Same for `/app/favicon.ico` or any
  missing file name (without the long cache). Nothing tests the Vercel routes' answer for a
  missing file.
- **Proposed move:** In `build-vercel.mjs`'s `config.json`, after `filesystem` and before the
  SPA fallback, a route answering 404 for `^/app/(assets|stockfish)/` and for a last segment
  with a dot, matching `node-server.ts`; a check that `pnpm serve` answers 404 for one (the
  smoke, or a test over `config.json`). The player sees the same failed load either way: no
  question for William.
- **Tier:** T1 (the Vercel routes are pinned only by the smoke, which never asks for a missing
  file)
- **Status:** proposed
- **Needs:** none
- **Evidence:** both route tables read on origin/main 67ce887, 2026-12-07 (survey 2), with
  `serve-vercel-output.mjs`, which follows `config.json` the way Vercel's Build Output API v3
  does (headers of a `continue` route kept for the response). Not reproduced: it needs a
  production build (`pnpm build`, then `pnpm serve` and a request for
  `/app/assets/missing.js`), out of a docs-only survey.

## ARCH-073: Settings read outside the env schemas: MIGRATE, STATIC_DIR, FAKE_LLM, the dev port and the migrate CLI's; DATABASE_DRIVER checked twice

- **Concept:** settings
- **Kind:** refactor
- **Files:** `apps/api/src/node-server.ts:32` to `:44` (`NodeEnvSchema`: `PORT` only), `:84`
  (`e.STATIC_DIR`), `:86` (`e.MIGRATE !== "0"`); `apps/api/src/server.ts:33`
  (`process.env.FAKE_LLM`, beside `env.local`); `apps/api/src/dev.ts:18`
  (`Number(process.env.API_PORT ?? process.env.PORT ?? 8787)`), `:27` (`FAKE_LLM` again, without
  `env.local`); `apps/api/src/db/migrate-cli.ts:7` to `:9` (`DATABASE_URL`, `DATABASE_DRIVER`,
  `PGLITE_DIR` raw); `apps/api/src/env.ts:79` (`DATABASE_DRIVER` through `z.enum`) and
  `apps/api/src/db/client.ts:43` to `:47` (`pickDriver` checks it again, `:62` typed `string`
  for the CLI's sake)
- **Why it matters:** `AGENTS.md` puts env vars behind Zod. Here two settings of the new server
  bypass its own schema (`MIGRATE=false` or `no` migrates: only `"0"` stops it), `FAKE_LLM` is
  decided in two places with two different rules (the dev banner can say "fake" where the server
  chose none), and one variable has two validators with two messages, kept because the migrate
  CLI cannot call `readEnv` (it would ask for `BETTER_AUTH_SECRET` during the Vercel build).
- **Proposed move:** Pure moves, same results: `STATIC_DIR` and `MIGRATE` into `NodeEnvSchema`
  (any value but `"0"` still migrates); `FAKE_LLM` read once by `readEnv` into `Env` (say
  `fakeLlm`), which `server.ts` and `dev.ts` use (the fake-LLM tests in
  `apps/api/test/api.test.ts:1655` pass it in `vars` instead of `vi.stubEnv`); the migrate CLI
  parses a database-only schema picked from `EnvSchema` (exported from `env.ts`), so `connect`
  takes `DatabaseDriver | undefined` and `pickDriver` loses its own check (its refusal test moves
  to `env.test.ts`). Refusing other `MIGRATE` values, or a bad dev port, would change behaviour:
  for William, not in this move.
- **Tier:** T0 (`apps/api/test/node-server.test.ts:178` to `:230`, `env.test.ts`,
  `db-client.test.ts`, the fake-LLM tests)
- **Status:** proposed
- **Needs:** none
- **Evidence:** `git grep -nE 'process\.env\.[A-Z_]+|\be\.[A-Z_]{3,}\b' -- apps/api/src scripts`
  on origin/main 67ce887, 2026-12-07 (survey 2); `git blame`: `node-server.ts:84` to `:86` from
  67ce887 (#141), `server.ts:33` from 590470c (#139), `dev.ts:18` from 982631d (2026-11-23).
  Read, not run: `nodeServerOptions({ BETTER_AUTH_SECRET, MIGRATE: "false" }, dir)` returns
  `migrate: true` by `:86`.

## ARCH-074: `apps/api/src/app.ts` is 792 lines: the explanation routes could live apart

- **Concept:** explanation
- **Kind:** refactor
- **Files:** `apps/api/src/app.ts:583` to `:771` (the explanations section: `lessonOf`,
  `existing`, `respond`, `canRetry` and the GET, PUT feedback and POST explanation routes),
  `:776` to `:781` (`feedbackLabels`); `apps/api/test/openapi-routes.test.ts:66` to `:68` (reads only
  `app.ts`'s source and expects one route declaration per row of `API_ROUTES`)
- **Why it matters:** `app.ts` grew from 739 to 792 lines with the games filters (`fillOutcomes`,
  `:425`) and is the largest non-test source file; one `createApp` closure holds every route.
  The explanation routes are about 200 lines with their own helpers and the LLM allowance, a
  concept of their own.
- **Proposed move:** Move the explanations section and `feedbackLabels`, unchanged, to
  `apps/api/src/explanations.ts`, as a function that registers the routes on the app with the
  deps it needs (`db`, `env`, `llm`, `now`, `usedThisMonth`, `coachedThisMonth`, `remaining`,
  `ownGame`); `createApp` calls it where the section was, so route order is unchanged. The
  OpenAPI route test reads both files' sources. No route, answer or prompt text changes.
- **Tier:** T0 (`apps/api/test/api.test.ts`: explanations, allowance, feedback;
  `openapi-routes.test.ts`)
- **Status:** proposed
- **Needs:** none
- **Evidence:** drift check 12 on origin/main 67ce887, 2026-12-07 (survey 2):
  `git ls-files '*.ts' '*.tsx' ':!**/paraglide/**' | xargs wc -l | sort -n | tail` gives
  `app.ts` 792 (739 on 270abc3); its sections read by their `// ----` headers (`:158` helpers,
  `:237` me, `:281` player names, `:330` practice, `:389` games, `:516` import, `:583`
  explanations).

## ARCH-075: `Env.authUrl` is the site's public URL, named for Better Auth

- **Concept:** settings
- **Kind:** refactor
- **Files:** `apps/api/src/env.ts:18` to `:22` (`authUrl`: "Public base URL of the site"),
  `:120` (`BETTER_AUTH_URL ?? PUBLIC_URL ?? VERCEL_URL`), `:135`, `:139`;
  `apps/api/src/auth.ts:12` (its one reader); `apps/api/test/env.test.ts:15`, `:83`, `:93`,
  `:101`, `:110`, `:120`, `:128`; `apps/api/test/api.test.ts:232`
- **Why it matters:** Since #139 the value comes from `BETTER_AUTH_URL`, else the neutral
  `PUBLIC_URL`, else Vercel's, and it is what `trustedOrigins` starts from: the next reader
  of `Env` takes `authUrl` for a Better Auth setting and goes looking for the site's URL
  elsewhere. (`siteUrl` is taken: `env.ts:75` names the helper for the Lichess and Chess.com
  URLs.)
- **Proposed move:** Rename `Env.authUrl` to `publicUrl` in every place listed, no alias. The
  environment variable names do not change.
- **Tier:** T0 (mechanical; `env.test.ts` pins every value)
- **Status:** proposed
- **Needs:** none
- **Evidence:** `git grep -nw authUrl -- apps packages tools scripts` on origin/main 67ce887,
  2026-12-07 (survey 2): the places listed, nothing else.

## ARCH-076: The gardener's own references lag `main`: check 7 doesn't know `buildOpenApi`, and tiers.md has no row for the Node server

- **Concept:** (structure)
- **Kind:** guidance
- **Files:** `.claude/skills/architecture-gardener/references/drift-checks.md:133` to `:138`
  (check 7: the contract holds "four small predicates ... Nothing else"), `:224` to `:232`
  (check 12's sizes, on 270abc3), `:34` to `:40` (check 2's anchors, e.g. `checkGame :182`);
  `references/tiers.md:54` (`env.ts`, `auth.ts`, `server.ts`, `db/client.ts`: "indirectly
  through `api.test.ts`"); `packages/contract/src/openapi.ts:604` (`buildOpenApi`);
  `apps/api/test/env.test.ts`, `db-client.test.ts`, `node-server.test.ts`,
  `openapi-routes.test.ts`; `apps/api/src/node-server.ts`, `node.ts`, `vercel.ts`
- **Why it matters:** Check 7 as written makes `buildOpenApi` (William's ARCH-067, a generator,
  not a predicate) look like drift to the next survey. The tiers table puts the server's wiring
  at T1 "indirectly" when test files pin it directly, and doesn't place
  `node-server.ts`, `node.ts`, `vercel.ts` or `openapi.ts` (`scripts/` is T1 at `tiers.md:62`), so the
  next item there gets its tier by guess.
- **Proposed move:** For William, one guidance PR: check 7 names `packages/contract/src/openapi.ts`
  (the OpenAPI document, ARCH-067) as allowed; checks 2, 10 and 12 take this survey's "Found"
  (ledger, 2026-12-07 survey 2); tiers.md gains rows for `node-server.ts` (T0:
  `node-server.test.ts`), `env.ts` and `db/client.ts` (T0: `env.test.ts`,
  `db-client.test.ts`), `node.ts`, `vercel.ts` and `scripts/build-*.mjs` (T1: the smoke runs
  the Vercel build only), and `packages/contract/src/openapi.ts` (T0: `openapi.test.ts`,
  `openapi-file.test.ts`, `openapi-routes.test.ts`).
- **Tier:** T0
- **Status:** proposed
- **Needs:** none
- **Evidence:** drift checks 2, 7, 10 and 12 run on origin/main 67ce887, 2026-12-07 (survey 2):
  check 7's grep lists `buildOpenApi` (`openapi.ts:604`) beside the four predicates; check 2's
  `apps/api/src` core imports are those listed, at new lines; check 10 lists 44 names (43 and
  `NodeServerOptions`, a type in `nodeServerOptions`' signature); `git ls-files apps/api/test`
  lists the three new test files.
