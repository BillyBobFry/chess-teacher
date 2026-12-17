---
name: feature-review-cycle
description: Use when you have built or changed a feature and are about to open its PR. Runs at most 3 rounds of review by a fresh, read-only reviewer subagent, fixes what it finds, and writes a review log into the PR description.
---

# Feature review cycle

A bounded review loop for a feature you built, before its PR. A fresh reviewer with none of
your context reads the diff against the spec and reports findings; you fix them; at most three
rounds, then the PR goes up with whatever is left listed in it.

## Read at run time (they win on conflict)

This skill points at the repo's rules; it does not copy them. Read `AGENTS.md` first: it names
the check command (`pnpm check` here), the PR rules and the docs each area needs. When it
disagrees with this skill, `AGENTS.md` wins. The reviewer's rubric and severities are in
[references/review-rubric.md](references/review-rubric.md).

## The loop: at most 3 rounds

1. **Build.** Build the feature, then run the repo's checks until they pass. Do not review red
   code.
2. **Review.** Spawn a **fresh** reviewer subagent (the Task or Agent tool) every round; never
   reuse the previous round's reviewer. Give it only:
   - the diff: `git diff origin/main...HEAD` (include uncommitted work if there is any);
   - the spec or acceptance criteria, quoted inline. If none exist, say "There is no written
     spec; judge against the rubric only" so it does not invent one;
   - the path to `references/review-rubric.md`;
   - from round 2, the previous rounds' log (below);
   - the instruction: "You are read-only. Report findings; edit, stage or commit nothing."

   Nothing else: no build notes, no reasoning, no summary of what you meant. The point is a
   reader who sees only what the PR will show.

3. **Findings.** The reviewer returns a list, each tagged `BLOCKER`, `SHOULD` or `NIT` (defined
   in the rubric), with `file:line` and a one-line fix shape. Zero findings is a valid answer.
4. **Fix.** Fix every BLOCKER and SHOULD. Fix each NIT or skip it with a one-line reason. A fix
   must not widen scope: no unrelated refactor to satisfy a NIT, nothing outside the feature.
   If a finding is wrong, mark it rejected with the evidence. Re-run the checks until they pass.
5. **Again.** Start the next round from step 2, up to round 3.

- **Exit early** when a round returns zero BLOCKERs and zero SHOULDs.
- **Stop after round 3**, even if findings remain. Never start a 4th round. Every unresolved
  finding goes in the PR description.

## Carry the log forward

Your own fixes create the next round's findings, and a fresh reviewer does not know what was
already decided. So from round 2, pass the log of earlier rounds: each finding, and whether it
was fixed, skipped or rejected, and why. Tell the reviewer:

- review the current diff in full, including the fixes, which may have introduced new problems;
- do not re-raise a finding already fixed, skipped or rejected unless the current diff gives
  new evidence, and say what that evidence is;
- a skipped NIT is never re-raised as a BLOCKER or SHOULD without new evidence.

## Very large features

The subagent is the default. When the diff is too large for a subagent's context, run the
reviewer as a separate `claude -p` call instead, with the same inputs in the prompt and the
same read-only rule (give it read-only tools only). Everything else in the loop is unchanged.

## PR description: Review log

Add a "Review log" section to the PR description, one line per round that ran:

```
## Review log

- Round 1: 1 BLOCKER, 2 SHOULD, 3 NIT. Fixed: all BLOCKER and SHOULD, 1 NIT. Skipped: 2 NIT (name matches the glossary; out of scope). Unresolved: none.
- Round 2: 0 BLOCKER, 0 SHOULD, 1 NIT. Fixed: none. Skipped: 1 NIT (taste). Unresolved: none. Stopped early.
```

After a third round with findings left, add each unresolved one below the log, with its
severity, `file:line` and why it was not fixed.

## Guard rails

- The reviewer edits nothing. If it changed a file anyway, undo only its change (check
  `git status` and `git diff` first, so none of your own work goes with it); its findings
  still count for that round.
- Never spend real LLM tokens to test a fix; follow `AGENTS.md` (`FAKE_LLM=1`).
- The loop never merges and never changes agent guidance files (`AGENTS.md`, `CLAUDE.md`,
  `.claude/skills/**`). A finding about those goes in the PR description for William. A feature
  that adds or alters a UX rule, a glossary word or a primitive's documented props updates
  `docs/design/**` in the same PR, and the review checks that it did.
