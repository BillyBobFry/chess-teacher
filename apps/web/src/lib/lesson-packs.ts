import { LESSON_PACKS, type LessonPack, type ProgressResponse } from "@chess-teacher/contract";
import { packOf } from "@chess-teacher/core";
import { m } from "../paraglide/messages.js";

/**
 * What the player calls each pack a lesson can come from, and what it teaches, in a line: the
 * kind of lesson, never "pack" or "rule" (UX-59).
 */
export const LESSON_PACK_COPY: Record<LessonPack, { label: () => string; description: () => string }> = {
  "chess-teacher/material": {
    label: m.lesson_settings_material,
    description: m.lesson_settings_material_description,
  },
  "chess-teacher/pieces": {
    label: m.lesson_settings_pieces,
    description: m.lesson_settings_pieces_description,
  },
  "chess-teacher/opening": {
    label: m.lesson_settings_opening,
    description: m.lesson_settings_opening_description,
  },
};

/** The lessons each pack gave in the recent games the progress page counts, from its counts by rule. */
export function lessonsByPack(progress: ProgressResponse): Record<LessonPack, number> {
  const counts: Record<LessonPack, number> = {
    "chess-teacher/material": 0,
    "chess-teacher/pieces": 0,
    "chess-teacher/opening": 0,
  };
  for (const p of progress.principles) {
    if (p.source !== "rule") continue;
    const pack = LESSON_PACKS.find((known) => known === packOf(p.id));
    if (pack) counts[pack] += p.lessons;
  }
  return counts;
}
