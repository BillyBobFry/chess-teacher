import type { PrincipleProgress, PrincipleSource } from "@chess-teacher/contract";
import { isConceptId, isPrincipleId } from "@chess-teacher/core";
import {
  baseLocale,
  conceptText,
  conceptTitle,
  principleText,
  principleTitle,
  type Locale,
} from "@chess-teacher/lesson-text";

/**
 * A principle as the progress pages show it: its title and its one-line text, in the player's
 * locale. Null for an id this version of the core doesn't know, and for a rule whose title
 * hasn't come with it. A rule's title is its pack's (`PrincipleProgress.title`), and it has no
 * one-line text: its pack's text is about one move.
 */
export function principleCopy(
  p: { source: PrincipleSource; id: string; title?: PrincipleProgress["title"] },
  locale: Locale,
): { title: string; text: string | null } | null {
  switch (p.source) {
    case "diagnosis":
      return isConceptId(p.id)
        ? { title: conceptTitle(p.id, locale), text: conceptText(p.id, locale) }
        : null;
    case "features":
      return isPrincipleId(p.id)
        ? { title: principleTitle(p.id, locale), text: principleText(p.id, locale) }
        : null;
    case "rule": {
      const title = p.title?.[locale] ?? p.title?.[baseLocale];
      return title ? { title, text: null } : null;
    }
  }
}
