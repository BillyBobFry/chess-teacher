import type { PrincipleProgress, PrincipleSource } from "@chess-teacher/contract";
import { isConceptId, isPrincipleId } from "@chess-teacher/core";
import {
  baseLocale,
  conceptText,
  conceptTitle,
  conceptWhy,
  principleText,
  principleTitle,
  principleWhy,
  type Locale,
} from "@chess-teacher/lesson-text";
import { m } from "../paraglide/messages.js";

/**
 * A principle as the progress pages show it: its title and its one-line text, in the player's
 * locale. Null for an id this version of the core doesn't know, and for a rule whose title
 * hasn't come with it. A rule's title is its pack's (`PrincipleProgress.title`), and it has no
 * text here: its pack's is about one move, and a built-in rule's own is on its page (`lessonAbout`).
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

/** One of the player's principles, with its words. */
export interface KnownPrinciple {
  progress: PrincipleProgress;
  title: string;
  text: string | null;
}

/**
 * The player's principles, in the server's order (most common first, so the first is their
 * focus), each with its words. Ids this version of the core doesn't know are left out.
 */
export const knownPrinciples = (principles: readonly PrincipleProgress[], locale: Locale): KnownPrinciple[] =>
  principles.flatMap((progress) => {
    const copy = principleCopy(progress, locale);
    return copy ? [{ progress, ...copy }] : [];
  });

/**
 * What a lesson is and why it matters, for its page (UX-130). Known from its id alone, so it
 * shows before the page's data arrives. Null for a lesson the app has no such text for: a rule
 * from a pack that isn't built in, or an id this version of the core doesn't know.
 */
export function lessonAbout(
  { source, id }: { source: PrincipleSource; id: string },
  locale: Locale,
): { what: string; why: string } | null {
  switch (source) {
    case "diagnosis":
      return isConceptId(id) ? { what: conceptText(id, locale), why: conceptWhy(id, locale) } : null;
    case "features":
      return isPrincipleId(id) ? { what: principleText(id, locale), why: principleWhy(id, locale) } : null;
    case "rule":
      return ruleAbout(id, locale);
  }
}

/** The built-in rules' (`LESSON_RULES`; a test keeps every one of them here). */
function ruleAbout(id: string, locale: Locale): { what: string; why: string } | null {
  const o = { locale };
  switch (id) {
    case "chess-teacher/material/hanging_piece":
      return { what: m.rule_hanging_piece_what({}, o), why: m.rule_hanging_piece_why({}, o) };
    case "chess-teacher/material/lost_in_exchanges":
      return { what: m.rule_lost_in_exchanges_what({}, o), why: m.rule_lost_in_exchanges_why({}, o) };
    case "chess-teacher/material/missed_free_piece":
      return { what: m.rule_missed_free_piece_what({}, o), why: m.rule_missed_free_piece_why({}, o) };
    case "chess-teacher/pieces/bishop_pair_given_up":
      return { what: m.rule_bishop_pair_given_up_what({}, o), why: m.rule_bishop_pair_given_up_why({}, o) };
    case "chess-teacher/opening/early_queen":
      return { what: m.rule_early_queen_what({}, o), why: m.rule_early_queen_why({}, o) };
    case "chess-teacher/opening/same_piece_twice":
      return { what: m.rule_same_piece_twice_what({}, o), why: m.rule_same_piece_twice_why({}, o) };
    case "chess-teacher/opening/castling_delayed":
      return { what: m.rule_castling_delayed_what({}, o), why: m.rule_castling_delayed_why({}, o) };
    default:
      return null;
  }
}
