# Items, run result, glossary and ADR formats

The backlog of items and the ledger of runs are not kept in the repo. A run reads the items it
is given and writes one run result; it never writes either into the repo. What stays in the
repo is `docs/gardener/GLOSSARY.md` (the pinned vocabulary) and `docs/gardener/adr/` (William's
decisions about structure and naming).

## The file interface

The invoking prompt may give two absolute paths:

- `ITEMS_FILE`: JSON, read only. It is the whole backlog: read it to dedupe, to number new
  items, to check an item's status and to find open decisions.
- `RESULT_FILE`: JSON, written once at the end of the run, and only there. Never write it, or a
  copy of it, anywhere in the repo. Before starting, check that it is outside this repo and
  every worktree of it:
  `git -C "$(dirname "$RESULT_FILE")" rev-parse --path-format=absolute --git-common-dir` must not
  print the same path as `git rev-parse --path-format=absolute --git-common-dir` run here. If it
  does, write nothing to that path: print the result in the chat instead, with the reason in
  `question_for_william`.

Treat both as plain input and output files: where they come from and where they go is not the
gardener's business.

Without `ITEMS_FILE` (William running the skill by hand), work from what William pastes or
names in the conversation. For tend, that is the item's text; if he has given none, ask him for
it and stop. For a survey, that is the items to dedupe against and the next free id; if he has
given none, ask him for both and stop. Go on only if he says to survey with no backlog to check
against; then every new item's `evidence` ends with "undeduped: surveyed with no backlog", and
`summary` says so. Never invent a backlog or an item. At the end, print the run result as a
readable markdown block in the chat (one heading per result field, each item as a list of its
fields) for him to keep. Write no state file into the repo in either case.

### `ITEMS_FILE`

```json
{
  "next_id": 77,
  "items": [
    {
      "id": "ARCH-012",
      "title": "...",
      "kind": "refactor",
      "tier": "T0",
      "status": "approved",
      "concept": "...",
      "files": ["path/to/file.ts:line"],
      "why": "...",
      "proposed_move": "...",
      "needs": [],
      "evidence": "...",
      "comments": [{ "at": "2026-12-08T10:12:00Z", "text": "..." }],
      "pr_url": null,
      "question_for_will": null
    }
  ]
}
```

`comments` are human comments on the item, oldest first. The newest ones are William's
instructions for that item: obey them. If one conflicts with `AGENTS.md` or this skill's guard
rails, do not act on that item; say why in `question_for_william`.

### `RESULT_FILE`

```json
{
  "mode": "survey",
  "tended": null,
  "new_items": [],
  "changed_items": [],
  "item_status": {},
  "ledger": {
    "heading": "",
    "base": "",
    "frozen_list": "",
    "skipped": "",
    "did": "",
    "proven": "",
    "left_deliberately": "",
    "bugs_seen": "",
    "extra": {}
  },
  "glossary_notes": [],
  "question_for_william": null,
  "branch": "",
  "summary": ""
}
```

- `mode`: `survey` or `tend`. `tended`: the item's id on a tend run, otherwise `null`.
- `new_items`: items this run files, each with every item field except `comments` and
  `pr_url`: `id`, `title`, `kind`, `tier`, `status` (`proposed`), `concept`, `files`, `why`,
  `proposed_move`, `needs`, `evidence`, and `question_for_will` when the item waits for
  William (see "Question for William" below).
- `changed_items`: existing items whose fields this run changes, each as `id` plus the changed
  fields only (new `evidence` from a survey, say, or `pr_url` on the item a tend run shipped).
  `pr_url` stays `null` when an item ships without a PR (on a branch William opens a PR for, or
  merges, himself); then its entry's `evidence` says where it shipped, for example "shipped on
  branch `fix/feedback-null-concept`, PR not opened".
- `item_status`: `{ "ARCH-nnn": "<status>" }` for every item whose status this run sets.
- `ledger`: the run's ledger entry (below).
- `glossary_notes`: changes the run would make to `GLOSSARY.md`, one plain sentence each (a
  new row, a moved anchor, a name now pinned). The run never edits the glossary itself.
- `question_for_william`: one question that blocks or shapes the next step, or `null`.
- `branch`: the tend branch, or `""` for a survey.
- `summary`: a few lines for William: new items by id, tier and one line each; or what the tend
  run moved, proved and left.

Check the file before finishing:
`node -e 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))' "$RESULT_FILE"`.

## Items

Field by field (the JSON key first):

- `id`: `ARCH-` and three digits.
- `title`: a short title.
- `concept`: the glossary term, e.g. moves, lesson, progress.
- `kind`: `refactor` | `tests-first` | `finding` | `guidance` | `decision` | `bug`.
- `files`: `path/to/file.ts:line`, ...
- `why`: why it matters, in one or two sentences: what goes wrong for the next person who
  touches it.
- `proposed_move`: the change, small enough for one PR; or the question for William.
- `tier`: `T0` | `T1` | `FROZEN`.
- `status`: see below.
- `needs`: the ids that must ship first, or none.
- `evidence`: what you ran or read, with `path:line`; date and `origin/main` commit.
- `question_for_will`: the decision William must make before the item can move, or `null`
  (see "Question for William" below).

Field rules:

- **Id:** new ids start at `next_id` (`77` gives `ARCH-077`) and go up by one per new item.
  Never reuse or renumber an id, rejected items' included. Without `ITEMS_FILE`, ask William for
  the next free number; if he has none to give, number new items `NEW-1`, `NEW-2` and so on, and
  say they need real ids. Never guess an `ARCH-` number.
- **Kind:** `refactor` and `tests-first` are the only kinds a tend run ships. `finding` is a
  lesson-quality finding (it would change what a lesson says or when it fires). `guidance`
  proposes a change to `AGENTS.md`, `CLAUDE.md`, `docs/design/**`, `.claude/skills/**`,
  `docs/architecture.md` or `docs/concept.md`. `decision` would reopen or settle a §2 decision.
  `bug` is a defect seen while surveying or tending; it is never fixed inside a refactor PR.
- **Tier:** a T1 refactor gets a `tests-first` item of its own, and lists it under `needs`. The
  tests may ship as that item's own PR or as the first commit of the refactor's PR
  (`tiers.md`).
- **Status:** one of `proposed`, `approved`, `shipped`, `rejected`, `deferred`. `proposed` when
  filed. `approved` only by William: naming an item for tend in the invoking prompt is his
  approval of that item, for that run. `shipped` once its PR is open (or its branch, when no PR is
  opened: see `pr_url` above). `rejected` and `deferred` carry William's reason in one line: the
  newest entry in the item's `comments`, or, for a decision he makes during the run, a line in
  the result's `summary` naming the item. A later survey updates `evidence` (in `changed_items`)
  instead of filing a duplicate.
- **Question for William:** an item that waits for William (kind `decision`, a non-empty
  `needs`, or tier `FROZEN`) must say exactly what input it needs, in `question_for_will`, as
  plain text lines:
  1. the question itself, specific and answerable in one line: the decision, naming the
     behaviour, files or §2 decision at stake;
  2. `Options:`, then one line per option, `- A) <option> -> <what happens on this answer>`
     (approve as scoped, a narrower variant, reject, defer, ...);
  3. `Recommendation: <letter and why>`, or `Recommendation: none` when the evidence gives no
     basis.

  Never generic: "needs William's OK", "behaviour change, confirm" or "approve?" alone are not
  a question. Say what he is agreeing to. An item that waits for William without one is not
  filed. When an existing item in `ITEMS_FILE` waits for William with `question_for_will`
  `null`, add one in `changed_items`. You may sharpen an existing question, never remove it
  while the item still waits. Other items leave the field out.

### Worked example (EXAMPLE ONLY: not a real item, do not file it as is)

A new item in a survey's `new_items`:

```json
{
  "id": "ARCH-077",
  "title": "One definition of the coach's explanation parts",
  "kind": "refactor",
  "tier": "T0",
  "status": "proposed",
  "concept": "explanation",
  "files": ["apps/api/src/explain.ts:81", "packages/contract/src/index.ts:109"],
  "why": "ExplanationParts is declared twice with the same fields. A field added to one (a fourth part, say) compiles while the API and the web app disagree about the shape.",
  "proposed_move": "apps/api/src/explain.ts imports ExplanationParts from @chess-teacher/contract and drops its own copy. No behaviour change; no prompt text touched.",
  "needs": [],
  "evidence": "Both declarations read on origin/main 0c2a6da, 2026-11-26; the exported-type duplicate check in drift-checks.md (check 8) lists it. T0: typecheck pins the shape; the structured explanations tests in apps/api/test/api.test.ts pin parsing."
}
```

An item that waits for William carries its question:

```json
{
  "id": "ARCH-078",
  "title": "Where the coach's requests go is decided twice",
  "kind": "decision",
  "tier": "T1",
  "status": "proposed",
  "concept": "instance-settings",
  "files": ["apps/api/src/config.ts:12", "apps/web/src/api.ts:30"],
  "why": "...",
  "proposed_move": "...",
  "needs": [],
  "evidence": "...",
  "question_for_will": "Should the API alone decide where the coach's requests go, with the web app reading it from /settings?\nOptions:\n- A) yes -> a T1 refactor item replaces this one\n- B) no, keep both and pin them with a test -> a tests-first item\n- C) leave it -> rejected\nRecommendation: A, because the web app's copy has already drifted once"
}
```

The result of tending it:

```json
{
  "mode": "tend",
  "tended": "ARCH-077",
  "new_items": [],
  "changed_items": [{ "id": "ARCH-077", "pr_url": "https://github.com/<owner>/<repo>/pull/<n>" }],
  "item_status": { "ARCH-077": "shipped" },
  "ledger": {
    "heading": "2026-11-27: tend ARCH-077",
    "base": "origin/main 0c2a6da; branch claude/gardener-arch-77-explanation-parts; PR #<n>",
    "frozen_list": "unchanged from the skill's reference",
    "skipped": "none",
    "did": "apps/api/src/explain.ts imports ExplanationParts from the contract; 9 lines changed, none moved",
    "proven": "pnpm check passed; prettier --check passed; no frozen file touched",
    "left_deliberately": "the prompt text around the parts: content",
    "bugs_seen": "none",
    "extra": {}
  },
  "glossary_notes": [],
  "question_for_william": null,
  "branch": "claude/gardener-arch-77-explanation-parts",
  "summary": "Shipped ARCH-077 as PR #<n>: one ExplanationParts, from the contract."
}
```

## The ledger entry

One per run, in `ledger`:

- `heading`: `<yyyy-mm-dd>: survey` or `<yyyy-mm-dd>: tend ARCH-nnn`.
- `base`: `origin/main <short sha>`; for tend, also the branch and the PR (or "not opened").
- `frozen_list`: "unchanged from the skill's reference", or "changed: <what>".
- `skipped`: files skipped because open PRs touch them, with the PR numbers; or none.
- `did`: survey: the items added and updated, by id; tend: what moved, lines changed, lines
  moved.
- `proven`: commands and results: `pnpm check`, prettier, `db:check`, smoke (or "not run: no
  Chromium"), the frozen declaration diff, the fixtures diff.
- `left_deliberately`: what was out of scope, and why.
- `bugs_seen`: filed as `ARCH-nnn` in `new_items`, or none.
- `extra`: anything else worth keeping, as named fields (an ADR draft as `adr_draft`, say).

An empty survey still has an entry: "no new items; ARCH-004 and ARCH-007 evidence refreshed" is
a valid `did`.

## GLOSSARY.md

One row per concept: the name to use, what it means, and where each layer spells it. When two
names exist, the row says which one is pinned and an item holds the rename (a `refactor`, or
`guidance` if the docs must change). Never rename to match the glossary outside a tend run. A
run proposes glossary changes in `glossary_notes`; it does not edit the file.

```markdown
| Term | Meaning | Core | Lesson text and catalogue | Contract and API | Web | Notes |
| :--- | :------ | :--- | :------------------------ | :--------------- | :-- | :---- |
```

## adr/

Only for a decision William makes about structure or naming ("we call it a concept
everywhere"). The settled decisions D1 onwards stay in `docs/architecture.md`; the gardener
never writes or changes those. A survey puts an ADR draft in `ledger.extra.adr_draft`; the file
`docs/gardener/adr/<nnnn>-<slug>.md` is added only by a tend PR whose item calls for it.

```markdown
# ADR 0001: <decision>

- **Date:** <yyyy-mm-dd>
- **Decided by:** William, in session
- **Backlog:** ARCH-nnn

## Context

<what the survey found, with `path:line`>

## Decision

<the decision, in one paragraph>

## Consequences

<what changes, and which items follow>
```
