---
name: architecture-gardener
description: Use when William asks to survey the architecture, tidy a concept, or ship a gardener item ("survey the architecture", "tidy how moves are named", "tend ARCH-004"). A survey changes nothing in the repo and reports new and updated items as a run result; tend ships one approved, behaviour-neutral refactor as one PR.
---

# Architecture gardener

Keeps Chess Teacher's structure tidy without changing what it teaches. Two modes, run when
William asks, by hand in a Claude Code session or through a prompt that hands over the files
below. There is no scheduler, no cron and no auto-merge.

- **survey**: read the code and report new and updated items. No file in the repo changes; no
  branch, commit or PR.
- **tend ARCH-n**: ship exactly one approved item as one PR.

"Tidy a concept" is a survey scoped to one concept (start there, then the usual whole-app pass).

The backlog of items and the ledger of runs are kept outside the repo. The invoking prompt may
give `ITEMS_FILE` (the whole backlog, read only) and `RESULT_FILE` (the run result, written at
the end). Without them, William pastes or names the items in the conversation, and the result is
printed in the chat. Formats and rules: `references/items-format.md`. Never write a backlog, a
ledger or a result file into the repo.

## Read at run time (they win on conflict)

This skill points at the repo's rules; it does not copy them. Read these at the start of every
run, and when one disagrees with this skill, the repo file wins:

- `AGENTS.md`: conventions, PR rules, commands. Mandatory.
- `docs/architecture.md` §2: the settled decisions (D1 to D16 at the time of writing; read the
  table, it grows). Never reopen one: file a `decision` item instead.
- `docs/concept.md`: what a lesson is and when it fires, before judging any teaching code.
- `docs/design/ux-principles.md` and `docs/design/components.md`: for anything in `apps/web`.
  Cite a UX rule by number only after reading it.
- `docs/design/README.md`: for anything that touches a user-facing string.
- `docs/gardener/GLOSSARY.md` and `docs/gardener/adr/`: the pinned vocabulary and William's
  decisions about it.

| Reference                                                | Read when                                                           |
| :------------------------------------------------------- | :------------------------------------------------------------------ |
| [references/frozen-code.md](references/frozen-code.md)   | Every run: re-derive the frozen list; before touching core teaching |
| [references/tiers.md](references/tiers.md)               | Giving an item a tier, or before tending one                        |
| [references/drift-checks.md](references/drift-checks.md) | Running a survey                                                    |
| [references/items-format.md](references/items-format.md) | Every run: reading items, filing them, writing the run result       |

## The rules a gardener PR most often breaks

All are in `AGENTS.md` (Rules, Conventions, User-facing text); read the detail there.

- Named exports only, no default exports, no barrel files inside a package (a package's
  `index.ts` is its public API).
- No `any`, no `@ts-` comments, no hiding `as` casts, no TypeScript `enum`; avoid `!`.
- A rename goes through every layer (DB column, contract, types, functions, UI, tests) with no
  compatibility alias or re-export of the old name.
- Every user-visible string comes from the message catalogue (`m.key()`); lesson text goes
  through `packages/lesson-text`.
- Zod only at untrusted boundaries (API requests and responses, env vars, LLM output), never
  over our own data.
- A behaviour tied to one caller is a required parameter, not an optional one with a default.
- `packages/core` stays platform-independent (D3); the server never runs Stockfish (D4).
- One change per PR; agent guidance (`AGENTS.md`, `CLAUDE.md`, `.claude/skills/**`) only in its
  own PR. `docs/design/**` changes ship in the PR of the change they describe. The gardener never
  edits guidance, `docs/design/**`, `docs/architecture.md` or `docs/concept.md`: it files a
  `guidance` item for William instead.

## Frozen code and content

William's decision: the app has no users, so almost anything may change, **except the
internals of lesson detection, the classical-evaluation check, and triggers**. They may be
moved, renamed, split across files, re-imported and have their call sites changed; their logic,
constants, thresholds and ordering may not change. The list, how to re-derive it and how to
prove a move changed nothing are in `references/frozen-code.md`.

What players are taught is content: the LLM prompts in `apps/api/src/explain.ts`, the lesson
text in `packages/lesson-text` and the message catalogue. Move code around them; never reword
them.

If an item would change what a lesson says or when it fires, do not ship it. File it as a
`finding` (a lesson-quality finding) for William to decide.

## Guard rails

- Never spend LLM tokens. Tests use a fake client; anything that runs the API runs with
  `FAKE_LLM=1`. Never read, print or save a real API key (the coach's key is set in Instance settings, D23,
  not in the environment), and never read
  `apps/api/.env`.
- Never run a migration or any command against a real `DATABASE_URL`. Locally the API uses
  embedded PGlite when `DATABASE_URL` is unset; keep it unset.
- Never edit recorded data or an expected value to make a test pass: `tools/sim/fixtures/`,
  `tools/sim/games/`, `packages/engine/test/fixtures/`. A replay that fails with "no recorded
  analysis" means the change altered what the core asks the engine: it is not behaviour-neutral.
- Never approve an item on William's behalf. Naming an item for tend in the invoking prompt is
  his approval of that item, for that run; nothing else is. Never merge, never enable
  auto-merge, never schedule anything.
- Every PR targets `main`, branched from `origin/main`; `main` keeps a linear history.

## Mode: survey

0. If `RESULT_FILE` is given, check it is outside the repo (`references/items-format.md`).
1. `git fetch origin`, then `wt=$(mktemp -d)` and `git worktree add --detach "$wt" origin/main`.
   Run every read and every check of this survey from inside `$wt`, never from William's
   checkout, which is never switched. Make no branch.
2. Read the run-time files above and the items: `ITEMS_FILE`, or what William pasted or named.
   If there are none, ask William for the items and the next free id: write a result with
   `question_for_william` set (or print it if there is no usable `RESULT_FILE`), remove `$wt`
   and stop.
   Go on only if he says to survey with no backlog to check against; then every new item is
   marked undeduped (`references/items-format.md`). Re-derive the frozen list
   (`references/frozen-code.md`, "Re-derive"); note any difference in `ledger.frozen_list`.
3. List files touched by open PRs (`gh pr list --state open --json number,files`; without
   `gh`, `git branch -r --no-merged origin/main` and `git diff --name-only origin/main...<branch>`
   per branch, or ask William). Skip those files: no new items on them; `ledger.skipped` says
   which.
4. Start where William pointed (an area, a file or a concept); with no pointer, start at
   `packages/core/src/session.ts`. Follow imports out of it, file by file, and note each
   concept you meet.
5. Then one concept-first pass across the whole app: take each concept in `GLOSSARY.md` and
   trace it through every layer: core, lesson-text, contract, API, web, tools/sim. Run the
   checks in `references/drift-checks.md`.
6. For each candidate: confirm it in the code with `path:line`; check it against every item,
   whatever its status (update the evidence of an existing item in `changed_items` instead of
   filing a duplicate; leave rejected items rejected unless the evidence is new, and say what is
   new); give it a concept tag, a kind and a tier (`references/tiers.md`) and the next free id
   (`references/items-format.md`, "Id"). If it waits for William (a `decision`, a `needs`, or
   `FROZEN`), write its `question_for_will`: the one decision he makes, the options and what each
   leads to, and your recommendation (`references/items-format.md`, "Question for William"). Add
   one to every existing item that waits for him without one. Obey the newest comments on an item.
7. Write the run result (`references/items-format.md`): new items in `new_items`, updated ones
   in `changed_items`, glossary changes in `glossary_notes`, one `ledger` entry, `branch` empty.
   A survey that finds nothing new is a valid result: the ledger says so. With `RESULT_FILE`,
   write it there and check it parses; without, print it in the chat as a markdown block.
8. `git worktree remove --force "$wt"`. Check: `git status` in William's checkout shows no
   change. Report the new items to William by id, tier and one line each.

## Mode: tend ARCH-n

Each step ends with its check; do not go on until it holds. A run that stops, at any step,
still writes the run result (step 11): `mode` `tend`, `tended` set, `branch` `""` unless the
branch was already made, and the reason in `question_for_william`; it also removes its worktree
if it made one.

0. **Result file.** If `RESULT_FILE` is given, check it is outside the repo
   (`references/items-format.md`).
1. **Approved.** The item was named for tend in the invoking prompt; that is William's
   approval for this run, whether it arrives as `proposed` or `approved`, so it ships as
   `shipped`. Take its text from `ITEMS_FILE`, or from what William pasted; if neither has it,
   ask him for it and stop. If its status is `rejected`, `deferred` or `shipped`, or its newest
   comments say not to, stop and ask. Its kind is `refactor` or `tests-first`. A T1 `refactor`
   either has its tests-first item shipped, or ships its tests as this PR's first commit (step
   6). Check: none of `finding`, `guidance`, `decision`, `bug`, and nothing that changes frozen
   logic; the newest comments on the item are obeyed.
2. **Branch.** `git fetch origin`, then `wt=$(mktemp -d)` and
   `git worktree add -b claude/gardener-arch-<n>-<slug> "$wt" origin/main`; run
   `pnpm install --frozen-lockfile` there. Do every later step inside `$wt`, never in William's
   checkout, which is never switched. Check: in `$wt`, `git merge-base HEAD origin/main` equals
   `git rev-parse origin/main`. If the item needs an unmerged PR, stop and tell William.
3. **Frozen list.** Re-derive it (`references/frozen-code.md`). Check: you can name every frozen
   symbol in the files this item touches.
4. **Still true.** Re-read the item's evidence on current `main`. Check: the lines still say
   what the item claims; if not, stop and report (the result carries the new evidence in
   `changed_items`).
5. **Baseline.** `pnpm check 2>&1 | tee /tmp/gardener-baseline.log`. Check: it passes. If it
   fails on `main`, stop and report; do not fix it inside the refactor.
6. **Change.** For a T1 `refactor` whose tests-first item has not shipped, first commit the
   tests-first item's tests only, pinning current behaviour. Check: on that commit, before
   touching the code, `pnpm check` and `pnpm exec prettier --check .` pass, and the new tests
   pass against the unrefactored code. Then, as the second commit, make the move the item
   proposes, one concept only, following `AGENTS.md`. Keep it to about 300 changed non-test
   lines, counting pure file moves and renames separately (see `references/tiers.md`,
   "Counting lines"). Check: `git diff --stat origin/main` shows only files the item names and
   the new tests, plus any docs the item itself is about. `docs/gardener/GLOSSARY.md` is never
   touched (glossary changes go in `glossary_notes`); the only `docs/gardener/` file a tend PR
   may add is a new ADR file its item calls for.
7. **Verify.** `pnpm check`; `pnpm exec prettier --check .`; when `apps/api/src/db/schema.ts`
   or `apps/api/drizzle/` changed, `pnpm --filter @chess-teacher/api db:check`. For `apps/web`
   changes only, `pnpm smoke <dir>` and a look in a browser in light and dark, as `AGENTS.md`
   says; if Playwright or Chromium is missing, say so plainly, never claim it passed. Check: all
   pass on the final commit, including the first commit's tests unchanged, and no test was
   skipped that passed in the baseline.
8. **Prove frozen code unchanged** if any frozen file was touched (`references/frozen-code.md`,
   "Proving nothing changed"). Check: the declaration diff is empty for frozen names, and
   `git diff --name-only origin/main -- tools/sim/fixtures tools/sim/games packages/engine/test/fixtures`
   prints nothing.
9. **PR.** Commit (ending with the session's attribution lines), push, and open one PR against
   `main`. The description says: the item and tier; what moved; non-test lines changed, with
   moves and renames counted apart; what was proven (commands and results); what was
   deliberately left. In a two-commit PR (step 6), it also says which commit is the tests and
   which the refactor, with the check results for each. A tests-first PR is titled and
   labelled as one; never pass a tests-only PR off as the refactor. Never merge. Check: the PR
   exists and targets `main`.
10. **Read it back.** `gh pr view <n>` and `gh pr diff <n> --name-only` (or
    `git diff --stat origin/main...HEAD` without `gh`). Check: files and description match what
    you did. Then `git worktree remove --force "$wt"`; the branch stays.
11. **Result.** Write the run result (`references/items-format.md`): `tended` and `branch`;
    `item_status` sets the item to `shipped`; `changed_items` gives it the `pr_url`; the
    `ledger` entry says what moved, what was proven, what was left and any bugs seen. Bugs are
    filed as `bug` items in `new_items`, never fixed in this PR; glossary changes go in
    `glossary_notes`. With `RESULT_FILE`, write it there and check it parses; without, print it
    in the chat. Check: the PR's files include no backlog, ledger, result or glossary file, and
    `git status` in William's checkout shows no change. Then report to William: PR link, what
    moved, what was proven, what was left.

Guidance changes (this skill included) are never made by a tend run: file a `guidance` item.
