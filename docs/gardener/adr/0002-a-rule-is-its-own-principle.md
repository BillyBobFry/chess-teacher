# ADR 0002: A pack's rule is its own principle

- **Date:** 2026-11-30
- **Decided by:** William, in session
- **Builds on:** ADR 0001

## Context

Principle packs judge the player's moves with **rules** (`docs/spec/rules.md`), and a rule
that fires makes a lesson, beside the feature lessons of old games and the lessons `diagnose`
finds. ADR 0001 made "principle" what a lesson teaches, whichever path made it, with the
path named by `Lesson.source` and `PrincipleSource`. A rule's lesson needed a place in that:
either it names one of the core's ids (a `ConceptId`, so a rule about the early queen counts
with diagnosis's `development` concept), or the rule is a principle of its own.

A rule is named by its full id, `pack/id` (`chess-teacher/opening/early_queen`), and can come
from a pack the app didn't ship (later: a coach's, a club's, an LLM's), which no closed set of
ids in the core can hold. Its title and text are in its pack, by locale, outside the message
catalogue, which is compiled into the app and can't take text loaded at run time.

## Decision

A rule is its own principle. `Lesson.source` and `PrincipleSource` gain `"rule"`, and a rule's
lesson teaches the principle whose id is the rule's full id. Its title and text come from the
pack, for built-in rules too: the catalogue holds none of them. A rule's lesson keeps the text
it was taught with (`RuleLesson.text`), so a saved game, the review and the progress pages
show it whether or not the app still has the pack, and the API reads a rule's title from its
newest lesson (`PrincipleProgress.title`). Pack text is shown as plain text only, never as
markup.

## Consequences

- **Duplicate progress rows.** A rule and a concept can teach the same idea under two ids:
  `hanging_piece` (a rule in `chess-teacher/material`) beside the concept `hanging_piece`, or
  `early_queen` beside the concept `development`. A player can see two rows for one idea, each
  counted on its own, one titled by the pack and one by the catalogue. This is the cost of a
  rule being its own principle, accepted for now; ADR 0001's `free_material` case is the same
  kind. A rule could later say which concept it shares a row with, as an addition to the format.
- The progress pages show a rule by its title only: a rule's text is about one move (`{move}`),
  and a rule has no summary (William, 2026-11-30).
- A rule's lesson gets no coach's explanation (the API answers `unavailable` and spends
  nothing): its text is the lesson, and a pack from an untrusted author must not write into a
  prompt.
- `lesson_feedback.principle` holds the rule's full id for a rule's lesson, and `feature`
  holds `rule`.
- UX-32 says every string comes from the catalogue. Pack text is one of its two exceptions,
  beside React Aria's own strings, and `docs/design/ux-principles.md` says so (William
  approved changing the guidance in the PR that wired rules in).
