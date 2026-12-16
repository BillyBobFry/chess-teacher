import { LESSON_RULES, type LessonRule, type ProgressResponse } from "@chess-teacher/contract";
import { packOf } from "@chess-teacher/core";
import { m } from "../paraglide/messages.js";

interface Copy {
  label: () => string;
  description: () => string;
}

/**
 * What the player calls each lesson a rule gives, and when it comes up, in a line: never "pack"
 * or "rule" (UX-59). The label is the title the rule's lessons have (`packs/*.yaml`).
 */
export const LESSON_COPY: Record<LessonRule, Copy> = {
  "chess-teacher/material/hanging_piece": {
    label: m.lesson_settings_hanging_piece,
    description: m.lesson_settings_hanging_piece_description,
  },
  "chess-teacher/material/missed_free_piece": {
    label: m.lesson_settings_missed_free_piece,
    description: m.lesson_settings_missed_free_piece_description,
  },
  "chess-teacher/pieces/bishop_pair_given_up": {
    label: m.lesson_settings_bishop_pair_given_up,
    description: m.lesson_settings_bishop_pair_given_up_description,
  },
  "chess-teacher/opening/early_queen": {
    label: m.lesson_settings_early_queen,
    description: m.lesson_settings_early_queen_description,
  },
  "chess-teacher/opening/same_piece_twice": {
    label: m.lesson_settings_same_piece_twice,
    description: m.lesson_settings_same_piece_twice_description,
  },
  "chess-teacher/opening/castling_delayed": {
    label: m.lesson_settings_castling_delayed,
    description: m.lesson_settings_castling_delayed_description,
  },
};

/** The kinds the lessons are listed under, by the pack their rules come from, in the app's order. */
export const LESSON_GROUPS: { label: () => string; rules: LessonRule[] }[] = [
  { label: m.lesson_settings_material, pack: "chess-teacher/material" },
  { label: m.lesson_settings_pieces, pack: "chess-teacher/pieces" },
  { label: m.lesson_settings_opening, pack: "chess-teacher/opening" },
].map(({ label, pack }) => ({ label, rules: LESSON_RULES.filter((rule) => packOf(rule) === pack) }));

/** The lessons each rule gave in the recent games the progress page counts. */
export function lessonsByRule(progress: ProgressResponse): Record<LessonRule, number> {
  const counts: Record<LessonRule, number> = {
    "chess-teacher/material/hanging_piece": 0,
    "chess-teacher/material/missed_free_piece": 0,
    "chess-teacher/pieces/bishop_pair_given_up": 0,
    "chess-teacher/opening/early_queen": 0,
    "chess-teacher/opening/same_piece_twice": 0,
    "chess-teacher/opening/castling_delayed": 0,
  };
  for (const p of progress.principles) {
    const rule = LESSON_RULES.find((known) => known === p.id);
    if (p.source === "rule" && rule) counts[rule] += p.lessons;
  }
  return counts;
}
