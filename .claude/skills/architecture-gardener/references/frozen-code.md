# Frozen code

William's decision: the internals of **lesson detection**, the **classical-evaluation check**
and **triggers** are frozen. They may be moved, renamed, split across files, re-imported and
have their call sites changed. Their logic, constants, thresholds and ordering may not change.

The list below was derived from `origin/main` at `6d22bfa` (after the rules in the lesson flow,
practice, and the shared board). It names symbols, not line numbers: lines go stale with every
change. Files move: re-derive it at the start of every run (next section) and trust what you find.

## Re-derive at the start of every run

```sh
# The entry points and their callers
git grep -nE 'export (async )?function (detectMistake|diagnose|lessonFromDossier|consequenceLanded|describeConsequence|lostMaterial|awaitedHappened|describeAwaited|classicalVerdict|verifyLesson|chooseConcepts|judgeLine|moveFacts|winFacts|positionalFacts|chooseOpponentMove|startUserTurn|userMove|opponentMove|balanceOf)\b' -- packages/core/src
git grep -nE '\b(detectMistake|diagnose|verifyLesson|classicalVerdict|consequenceLanded|awaitedHappened|balanceOf)\(' -- packages apps tools
# Private helpers, constants and thresholds
git grep -nE 'function (activeLesson|chanceStillOpen|hasLanded|checkConsequences|sendWaitingToReview|awaitedFor|positionalEvents|towardsEvent|findMotifs|rankConcepts)\b|const (keepsMate|chanceStillThere|isMate|winChance|missedMate)\b' -- packages/core/src
git grep -nE '\b(DEFAULT_CONFIG|DIAGNOSE_CONFIG|DEFAULT_VERDICT_OPTIONS|FEATURE_TERMS|IGNORED_TERMS|OPPORTUNITY_FEATURES|LOWER_BAR_FROM_MOVE|CONCEPT_FAMILIES|MOTIF_ORDER|MOTIF_CONCEPT|MATE_SCORE|MATE_BAND)\b' -- packages/core/src
git grep -nE '(function|const) (VALUES|material|legalCaptures|settledBalance)\b' -- packages/board/src
# What changed in the frozen files since this list was written
git log --oneline 6d22bfa..origin/main -- packages/core/src packages/board/src packages/engine/src/eval-trace.ts
```

Then read `userMove`, `opponentMove` and `startUserTurn` in `session.ts`: whatever they call to
create, reveal, expire or supersede a lesson is frozen. If a frozen symbol has gone, or a new
path creates or reveals lessons, stop and ask William which parts are frozen before tending
anything near it. Record the re-derived list in the ledger entry when it differs from this one.

**Not yet decided** (ask William before tending near them): the rule lessons, a lesson path
`userMove` now has beside diagnosis (`engines.rules`, `advisedMove`, `ruleLesson`,
`ruleLessons`, `hasLanded`'s and `describeLanded`'s `rule` cases in `session.ts`, and
`describeReply` in `reveals.ts`), with `packages/core/src/rules.ts` and the pack evaluator
behind it (`packages/pack`, which shares `packages/board` with the core); `packages/core/src/practice.ts`
(how an answer to a past mistake is judged and when it comes back); and
`packages/core/src/saved.ts` (saved-game upgrades). None of them is on the list below, and none
is cleared to change either.

## The list

### 1. Lesson detection

Live play creates **diagnosed lessons**: `userMove` calls `diagnose`, then `lessonFromDossier`.

| File                            | Frozen symbols                                                                                                                                                                                                                                                                                                                                                                                                                 |
| :------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core/src/diagnose.ts` | `DIAGNOSE_CONFIG`, `winChance`, `isMate`, `diagnose` (with its `missedMate` rule: a forced mate let go is taught past the `decidedBelow`, `decidedAbove` and `minDrop` cutoffs, and forces the kind `misses_mate`), `shift`, `sameIdea`                                                                                                                                                                                        |
| `packages/core/src/engine.ts`   | `balanceOf`, `MATE_BAND` and `MATE_SCORE` (which `balanceOf` reads): `isMate` and `keepsMate` decide by them. The app's balance words and graph (`apps/web/src/lib/balance.ts`) and practice (`apps/web/src/lib/practice.ts`) call `balanceOf` too, so change how a score is shown from the `Balance` it returns, never inside `balanceOf`. `MATE_SCORE` is frozen also because the frozen `scoreAfter` (`lessons.ts`) uses it |
| `packages/core/src/claims.ts`   | Whole file: `judgeLine`, `netKey`, `findMotifs`, `moveFacts`, `winFacts`, `nullMoveFen`, `plainBalance`, `positionalFacts`, and every private helper and constant between them                                                                                                                                                                                                                                                 |
| `packages/core/src/concepts.ts` | `CONCEPT_FAMILIES` (including `missed_mate`, which `rankConcepts` gives a missed mate), `MOTIF_CONCEPT`, `MOTIF_ORDER`, `motifConcept`, `ignoredThreat`, `king`, `quiet`, `rankConcepts`, `chooseConcepts`                                                                                                                                                                                                                     |
| `packages/core/src/reveals.ts`  | `lessonFromDossier`, `positionalEvents`, `awaitedFor`                                                                                                                                                                                                                                                                                                                                                                          |
| `packages/core/src/session.ts`  | Inside `userMove`: the "fixed" check (with `keepsMate`, section 3), superseding material lessons (`awaitsMaterial`), the `diagnose` call and credit assignment                                                                                                                                                                                                                                                                 |

**Feature lessons** are the older path. Live play no longer creates them, but saved games hold
them, their triggers still run, and tests and `tools/sim` call `detectMistake`.

| File                            | Frozen symbols                                                                                                                                                                                                                                                                                   |
| :------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core/src/lessons.ts`  | `OPPORTUNITY_FEATURES`, `LOWER_BAR_FROM_MOVE`, `DEFAULT_CONFIG` (the thresholds), `scoreAfter`, `queensAfter`, `lineValues`, `detectMistake`                                                                                                                                                     |
| `packages/core/src/features.ts` | Whole file: the measurements detection and triggers read (`hanging`, `FEATURES`, `FEATURES_BY_NAME`, `measureAll`), with `material` and `settledBalance`, which now live in `packages/board/src/settled.ts` (re-exported by the core's `board.ts`). Pinned by `tools/sim/fixtures/features.json` |

### 2. The classical-evaluation check (D14)

| File                                | Frozen symbols                                                                                                                         |
| :---------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core/src/validate.ts`     | Whole file: `FEATURE_TERMS`, `IGNORED_TERMS`, `gamePhase`, `DEFAULT_VERDICT_OPTIONS`, `classicalVerdict`, `lineEndFen`, `verifyLesson` |
| `packages/engine/src/eval-trace.ts` | `parseEvalTrace` (the check's input: Stockfish 11's `eval` table)                                                                      |

Live play does not call the check: `verifyLesson` and `classicalVerdict` are called only from
`tools/sim` (`near-miss.ts`, `audit-real-games.ts`, `validate-lessons.ts`,
`bench/teacher-current.ts`) and `tools/sim/test/verify.test.ts`. Its wiring in the app went with
ARCH-014 (William's D14 decision, 2026-12-03): the web app no longer starts Stockfish 11, and
`Engines.classical`, `TeachingConfig.verifyStrategic` and `SessionState.unverified` are gone.
The check itself stays frozen.

### 3. Triggers

| File                           | Frozen symbols                                                                                                                                                                                                                            |
| :----------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core/src/lessons.ts` | `consequenceLanded`, `lostMaterial`, `describeConsequence`, and `triggerAt` as `detectMistake` sets it                                                                                                                                    |
| `packages/core/src/reveals.ts` | `awaitedHappened`, `moveRef`, `describeAwaited`, `chanceStillThere`                                                                                                                                                                       |
| `packages/core/src/session.ts` | `activeLesson`, `chanceStillOpen`, `startUserTurn`, `keepsMate` (it ends a missed chance: any move that still forces mate fixes a missed mate), `hasLanded`, `checkConsequences`, `sendWaitingToReview`, and the expiry rules inside them |

### 4. Treated as frozen: they decide when a lesson fires or what it says

Not named by William, but changing their logic changes lessons, so the same rule applies. If in
doubt, ask him.

| File                            | Symbols and why                                                                                                                                                                                                                                  |
| :------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core/src/opponent.ts` | `chooseOpponentMove`, `towardsEvent`: the levelled-up opponent steers towards the trigger                                                                                                                                                        |
| `packages/core/src/explain.ts`  | `facts`, `hints`, `CLAIM_PLIES`, `claimFact`, `diagnosisFacts`: which facts a lesson shows the player and the coach                                                                                                                              |
| `packages/core/src/game.ts`     | `plyOf` and the game-over rules in `Game` (python-chess's automatic draws, with `hasInsufficientMaterial` in the core's `board.ts`): they decide ply numbers, expiry and when a game ends; pinned by the fixtures                                |
| `packages/board/src/`           | `VALUES` (`board.ts`), `legalCaptures` (`settled.ts`) and the attack helpers (`attacksFrom`, `attackersOf`): material and exchanges are measured with them. The core re-exports them from its `board.ts`; the pack evaluator uses the same board |

Shapes that saved games hold (`Lesson`, `Awaited`, `Claim`, `SessionState`, `TeachingConfig`)
are not frozen logic, but renaming a field changes saved JSON: it needs a
`SESSION_STATE_VERSION` bump and an `upgradeSession` step, so it is T1, never mechanical.

## What a legitimate move is

Allowed:

- Moving a frozen declaration to another file, or splitting a frozen file into several, with
  the declaration's text unchanged.
- Renaming a frozen symbol everywhere (every layer, no alias), so that the only difference in
  any frozen body is the new name.
- Changing imports and `export` keywords, and updating call sites outside frozen bodies.
- Lifting a helper verbatim (same body) so two frozen files share one copy, with every call site
  inside frozen bodies left byte-identical (for example the identical `find` helpers in
  `reveals.ts` and `concepts.ts`).
- Moving or editing comments outside frozen bodies.

Not allowed (these are `finding` items, not refactors): changing a constant, threshold,
condition, ordering, tie-break, rounding, default, loop bound or the order of claims; inlining
or replacing a helper inside a frozen body with a "same" one that is written differently;
changing which positions the engine is asked about, at what depth or MultiPV; and anything that
changes a lesson's wording, kind, concept, principle, awaited event or timing.

## Proving nothing changed

Do all four whenever a frozen file or symbol is touched, and quote the results in the PR.

**1. Declarations are identical apart from imports and exports.** Write this script to a
temporary file outside the repo (for example `/tmp/gardener-decls.mjs`) and run it from the
repo root. It prints every top-level declaration, with `export` and layout normalised, so moves
between files and Prettier re-wrapping don't count; comments inside a body do.

```js
// node /tmp/gardener-decls.mjs [--rev <git-rev>] [--rename old=new ...] <dir> [<dir> ...]
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const ts = createRequire(join(process.cwd(), "package.json"))("typescript");
const args = process.argv.slice(2);
let rev = null;
const renames = [];
const dirs = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--rev") rev = args[++i];
  else if (args[i] === "--rename") renames.push(args[++i].split("="));
  else dirs.push(args[i]);
}
const git = (...a) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 1 << 26 });
const files = dirs
  .flatMap((d) =>
    rev
      ? git("ls-tree", "-r", "--name-only", rev, "--", d).split("\n").filter(Boolean)
      : readdirSync(d, { recursive: true }).map((f) => join(d, String(f))),
  )
  .filter((f) => f.endsWith(".ts"));
const read = (f) => (rev ? git("show", `${rev}:${f}`) : readFileSync(f, "utf8"));

const blocks = new Map();
for (const f of files) {
  const sf = ts.createSourceFile(f, read(f), ts.ScriptTarget.Latest, true);
  for (const st of sf.statements) {
    const names = ts.isVariableStatement(st)
      ? st.declarationList.declarations.map((d) => d.name.getText(sf))
      : st.name
        ? [st.name.getText(sf)]
        : [];
    if (!names.length) continue;
    let text = st.getText(sf).replace(/^export\s+/, "");
    text = text
      .replace(/\s+/g, " ")
      .replace(/,\s*([)\]}])/g, "$1")
      .replace(/([([{])\s+/g, "$1")
      .replace(/\s+([)\]}])/g, "$1");
    for (const [from, to] of renames) text = text.replace(new RegExp(`\\b${from}\\b`, "g"), to);
    for (const n of names) {
      const name = renames.find(([from]) => from === n)?.[1] ?? n;
      blocks.set(name, [...(blocks.get(name) ?? []), text]);
    }
  }
}
for (const name of [...blocks.keys()].sort())
  for (const text of blocks.get(name).sort()) console.log(`### ${name}\n${text}`);
```

```sh
node /tmp/gardener-decls.mjs --rev origin/main packages/core/src packages/board/src packages/engine/src > /tmp/before.txt
node /tmp/gardener-decls.mjs packages/core/src packages/board/src packages/engine/src > /tmp/after.txt
diff /tmp/before.txt /tmp/after.txt
```

Pass `--rename old=new` on the `--rev` run for each symbol the PR renames. Any difference in a
frozen declaration fails the proof. A declaration that only exists on one side is fine if it is
not frozen (a new module's re-import, say) and must be explained in the PR.

**2. The diff shows moves as moves.**
`git diff --color-moved=dimmed-zebra --color-moved-ws=allow-indentation-change origin/main...HEAD -- packages/core/src packages/board/src`
shows every frozen line as moved, not added or removed. Paste the summary (which blocks moved
where) into the PR, not the coloured output.

**3. The tests that pin the teaching code pass, unchanged.** `pnpm check` runs them all; for a
quick loop while working, `pnpm exec vitest run packages/core tools/sim apps/api`. They are:
`tools/sim/test/features.test.ts` (every feature on about 270 positions against the frozen
recording), the recorded-game replays (`resume.test.ts`, `rewind.test.ts`, `takeback.test.ts`,
`scores.test.ts`, which fail with "no recorded analysis" if the core asks the engine anything
new), `tools/sim/test/verify.test.ts`, `packages/core/test/core.test.ts` and
`apps/api/test/api.test.ts`. `git diff origin/main...HEAD -- '*.test.ts'` shows at most import
changes and renamed symbols.

**4. No recorded data or expected value changed.**
`git diff --name-only origin/main...HEAD -- tools/sim/fixtures tools/sim/games packages/engine/test/fixtures`
prints nothing.

Know what the tests do not pin: the recorded games hold engine calls, not expected lessons, so
a change to a diagnosed lesson's claims, concept or wording that asks the engine nothing new can
pass every test. That is why step 1 is required, not optional. If the proof cannot be made, the
item does not ship: record it as a `finding`.
