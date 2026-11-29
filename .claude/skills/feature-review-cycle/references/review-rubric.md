# Review rubric

For the reviewer. You are read-only: report findings, edit nothing. Review the diff you were
given against the spec you were given; if you were told there is no spec, judge against this
rubric only and do not invent one.

The repo's docs are the rules; this list points at them. Read the doc before citing it, and
cite a rule by its id (D-n, UX-n) only after reading that rule.

## What to check

- **Correctness against the spec.** Every acceptance criterion is met, and the main path works.
  Nothing the spec asks for is missing; nothing it rules out is done.
- **Tests assert outcomes.** What a user or caller can observe, not implementation detail; one
  test per behaviour, at the level that owns it; no `.skip` or `.only` (`AGENTS.md`,
  Conventions). UI tests select by role and accessible name, never classes or styles (UX-38).
  Recorded data in `tools/sim` is never edited to pass a test (`AGENTS.md`, Rules).
- **The server is the trust boundary** (D4 in `docs/architecture.md` §2; Validation in §7).
  Identity, saved games, LLM spend and quotas are checked on the server, whatever the UI shows
  (UX-16). Bad or malicious input gets a 4xx from validation, never a runtime 500. No real LLM
  tokens spent in tests (`FAKE_LLM=1`, `AGENTS.md`).
- **Types and the API contract match.** Request and response schemas are defined once with Zod
  in `packages/contract` and the types come from them (D9); client and server agree. Zod at
  untrusted boundaries only (`AGENTS.md`, Conventions).
- **Settled decisions.** Nothing reopens a decision in `docs/architecture.md` §2. `packages/core`
  stays platform-independent (D3).
- **UX, for anything in `apps/web`.** `docs/design/ux-principles.md`: cite the UX-n rule broken.
  Controls come from `ui/` (UX-37) and follow `docs/design/components.md`.
- **Localisation.** Every user-facing string comes from the message catalogue (UX-32), added as
  `docs/design/README.md` says. Copy follows ux-principles.md, Copy.
- **Scope.** One change per PR; no unrelated refactors, no guidance files mixed with code
  (`AGENTS.md`, Rules).
- **Conventions.** `AGENTS.md`, Conventions: strict types, no `any`, `enum` or default exports,
  renames through every layer, no new helper that duplicates one in `packages/core/src` or
  `apps/web/src/lib`.

## Severity

- **BLOCKER**: wrong behaviour; a broken API contract; the main path untested, or its test
  cannot fail; a security, trust-boundary or LLM-spend issue; a violation of a settled decision
  (D-n) or a UX-n rule.
- **SHOULD**: a likely maintenance or edge-case problem; a weak test; a breach of an `AGENTS.md`
  convention.
- **NIT**: style, naming or taste.

## Report

One line per finding, most severe first:

`SEVERITY file:line: the problem (rule id if any). Fix: one-line shape of the fix.`

If you were given a log of earlier rounds, do not re-raise a finding already fixed, skipped or
rejected unless the current diff gives new evidence; if you do, say what the evidence is. A
skipped NIT is never re-raised as a BLOCKER or SHOULD without it. Zero findings is a valid
report.
