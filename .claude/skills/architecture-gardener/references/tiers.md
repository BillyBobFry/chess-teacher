# Tiers

The app has no users, so tiers come from **what the tests pin** and the frozen list, not from
production risk. "Pinned" means a test that runs in `pnpm check` (typecheck, lint, then Vitest
over `packages/*/test`, `tools/*/test` and `apps/*/test`; see `vitest.config.ts`) fails if the
behaviour changes. CI also runs `prettier --check .`, `db:check`, `pnpm build` and the smoke
test (`.github/workflows/ci.yml`); the smoke test is not part of `pnpm check`.

| Tier       | Meaning                                                                                                                                                           | How it ships                                                                                                             |
| :--------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------- |
| **T0**     | The behaviour is pinned by tests in `pnpm check`, or the change is mechanical: a rename, a move, dead code, a duplicated helper, import clean-up, a platform leak | One PR                                                                                                                   |
| **T1**     | Open to change but thinly tested                                                                                                                                  | A `tests-first` item adding tests of observable outcomes, then the `refactor`: two PRs, or one PR of two commits (below) |
| **FROZEN** | Logic in `frozen-code.md`                                                                                                                                         | Moves and renames only, proven unchanged; anything else is a `finding` for William                                       |

A T1 `refactor` may ship as one PR of two commits. Commit 1 adds the tests-first item's tests
only, pinning current behaviour, and must pass `pnpm check` and `prettier --check` on its own
before commit 2 is made. Commit 2 is the refactor, and `pnpm check` must pass again. The PR
description says which commit is which, with the check result for each. A separate
tests-first PR, shipped before the refactor, is still allowed.

## Extra guards (not frozen, never mechanical)

Auth, the explanation allowance and usage ledger, quotas and the database schema can change, but:

- Migrations are only generated with Drizzle from `apps/api/src/db/schema.ts`
  (`pnpm --filter @chess-teacher/api db:generate`), and `pnpm --filter @chess-teacher/api db:check`
  must pass. Nothing runs against a real `DATABASE_URL`.
- The server stays the trust boundary and never runs Stockfish (D4). Moving logic across that
  line (engine or teaching work into `apps/api`, or a server check into the client) is not a
  refactor: file a `decision` item.
- Renaming a field that saved games hold (`SessionState`, `Lesson` and what they contain) needs a
  `SESSION_STATE_VERSION` bump and an `upgradeSession` step (`packages/core/src/session.ts`):
  T1, with a test that an old save still loads.

## Finding what pins an area

Tests get added and moved, so derive what pins a file each time instead of trusting a list.
For each exported name in the file, this prints the tests (and the smoke script) that use it;
run it from the run's worktree (`SKILL.md`):

```sh
f=packages/core/src/review.ts   # the file the item touches
for name in $(grep -oE '^export (async )?(function|const|class|interface|type) [A-Za-z_][A-Za-z0-9_]*' "$f" | awk '{print $NF}'); do
  echo "$name: $(git grep -lw "$name" -- '*.test.ts' apps/web/scripts/smoke.ts | tr '\n' ' ')"
done
```

A hit is only a lead, not proof of coverage: `git grep -lw` matches common names (`facts`,
`Game`) in tests that never exercise this file. Read those tests: a name a test only imports,
or whose result it never asserts, is not pinned. A name that only typecheck and the smoke test
reach is T1 for anything but a mechanical change.

Standing rules that the command does not show:

- The frozen areas (`frozen-code.md`) are FROZEN whatever their tests: fixtures and replays pin
  them, and what diagnosed lessons say only the declaration proof covers.
- `apps/web/src/ui/`, `components/`, `game/`, `engine/` and `App.tsx` are reached only by the
  smoke test, outside `pnpm check`. Tests first there means plain-TS tests of logic lifted into
  `lib/` or `game/`, or extending the smoke test.
- `packages/engine/test/node.test.ts` runs only where Stockfish is installed (skipped locally
  without it, required in CI): code it alone covers is T1.
- Wording is content whatever pins it: lesson text, the catalogue's text and the LLM prompts
  (`SYSTEM_PROMPT`, `DIAGNOSIS_PROMPT`, `MISTAKE_DESCRIPTION` in `apps/api/src/explain.ts`) are
  never reworded. `tools/sim/src/prototype-text.ts` keeps the prototype's wording.
- Message catalogues (`apps/web/messages/*.json`), their keys and structure, are T0, pinned by
  `apps/web/test/messages.test.ts` (keys, placeholders, no em dashes or emoji); the command
  scans `.ts` exports only and cannot see them.
- `packages/lesson-text` is T1: it has no tests of its own (`api.test.ts` checks the en-GB
  wording of facts, `apps/web/test/messages.test.ts` checks keys).
- `packages/core/src/explain.ts` is T1 for the code around the facts; what the facts say is
  frozen.
- `apps/api/src/env.ts` and `db/client.ts` are T0 (`env.test.ts`, `db-client.test.ts`) and
  `node-server.ts` is T0 (`node-server.test.ts`); the extra guards above apply to all three.
  `auth.ts` and `server.ts` stay T1, reached indirectly through `api.test.ts` and
  `openapi-routes.test.ts`.
- `apps/api/src/node.ts`, `apps/api/src/vercel.ts` and the root `scripts/build-node.mjs` and
  `scripts/build-vercel.mjs` are T1: typecheck pins the two `.ts` files, lint pins all of
  them. `pnpm build` and the smoke run only the Vercel build, and nothing in CI runs
  `build-node.mjs` or starts `node.ts` (the Dockerfile does).
- `packages/contract/src/openapi.ts` is T0 (`openapi.test.ts`, `openapi-file.test.ts` and
  `apps/api/test/openapi-routes.test.ts`).
- A schema change in `packages/contract` carries the trust-boundary guard above, whatever its
  tier.
- `tools/sim/src` scripts (`simulate`, `near-miss`, `audit-real-games`, `validate-lessons`,
  `bench/`) are T1: typecheck pins them, nothing else; their output is reports and benchmarks.
- `packages/engine/src/recorded.ts` is pinned by every recorded-game replay, through
  `enginesFor` in `tools/sim/test/games.ts`: an indirect use the command does not see.
- `apps/api/src/db/schema.ts` and `apps/api/drizzle/` are T1 plus the guard above.
- `tools/sim/src/record-games.ts`, `tools/sim/fixtures/` and `tools/sim/games/` are guarded:
  re-record only as `AGENTS.md` allows, never in a gardener PR; fixtures are never edited.
- `eslint/`, `eslint.config.js` and `scripts/` are exercised by `pnpm lint` and `pnpm build`
  only; the platform rule for `packages/core` is never disabled.

A pinning test the frozen code lacks (for example, the lessons each recorded game produces,
asserted as observable outcomes) is a `tests-first` item William may approve. It adds new
expected values; it never edits a recording.

## Counting lines

The limit is about 300 changed non-test lines per PR. Count them with

```sh
git diff --numstat -M origin/main...HEAD -- . ':(exclude)**/test/**' ':(exclude)**/*.test.ts'
```

and report pure file moves and renames apart: a rename with no edits shows as `0 0` in
`--numstat -M`, and blocks moved inside or between files show as moved in
`git diff --color-moved`. Say in the PR, for example, "62 lines changed, plus 210 moved
unchanged from `session.ts` to `triggers.ts`". If an item will not fit, stop and propose
splitting it into several items in the run result before starting.
