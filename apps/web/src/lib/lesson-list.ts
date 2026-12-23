import type { LessonConcept, LessonId, LessonRule, ProgressResponse } from "@chess-teacher/contract";
import { conceptTitle } from "@chess-teacher/lesson-text";
import { m } from "../paraglide/messages.js";
import { getLocale } from "../paraglide/runtime.js";

/**
 * One switch in the Lessons settings: the lessons it turns on and off, what the player calls
 * them and when they come up, in a line. Never "pack", "rule" or "concept" (UX-59).
 */
export interface LessonRow {
  /**
   * Its lessons: one, or a diagnosed lesson and a rule's that the player sees under the same
   * title, which one switch turns on and off together.
   */
  lessons: readonly LessonId[];
  label: () => string;
  description: () => string;
}

/** The switches under one heading. */
export interface LessonGroup {
  label: () => string;
  rows: LessonRow[];
}

/** A diagnosed lesson's switch, called by the title its lessons have (`conceptTitle`). */
const concept = (id: LessonConcept, description: () => string, ...alike: LessonRule[]): LessonRow => ({
  lessons: [id, ...alike],
  label: () => conceptTitle(id, getLocale()),
  description,
});

/** A rule's switch, called by the title its lessons have (`packs/*.yaml`). */
const rule = (id: LessonRule, label: () => string, description: () => string): LessonRow => ({
  lessons: [id],
  label,
  description,
});

/**
 * Every lesson a player can turn off, under a heading for its kind: the diagnosed lessons by
 * their family (`CONCEPT_FAMILIES`), in its order, with a rule's lessons beside the family they
 * belong to. The opening's rules have no family of their own, so have their own heading, beside
 * Time, whose lessons (development, lost time) are the ones they teach.
 */
export const LESSON_GROUPS: LessonGroup[] = [
  {
    label: m.lesson_settings_material,
    rows: [
      // Each rule's lessons have the same title as the concept's: two switches of one name would
      // be one lesson to the player.
      concept(
        "hanging_piece",
        m.lesson_settings_hanging_piece_description,
        "chess-teacher/material/hanging_piece",
      ),
      concept(
        "count_attackers",
        m.lesson_settings_count_attackers_description,
        "chess-teacher/material/lost_in_exchanges",
      ),
      concept("free_material", m.lesson_settings_free_material_description),
      rule(
        "chess-teacher/material/missed_free_piece",
        m.lesson_settings_missed_free_piece,
        m.lesson_settings_missed_free_piece_description,
      ),
      concept("removed_own_defender", m.lesson_settings_removed_own_defender_description),
      concept("false_defender", m.lesson_settings_false_defender_description),
      concept("greedy_grab", m.lesson_settings_greedy_grab_description),
    ],
  },
  {
    label: m.lesson_settings_tactics,
    rows: [
      concept("fork", m.lesson_settings_fork_description),
      concept("pin", m.lesson_settings_pin_description),
      concept("skewer", m.lesson_settings_skewer_description),
      concept("discovered_attack", m.lesson_settings_discovered_attack_description),
      concept("opened_line", m.lesson_settings_opened_line_description),
      concept("trapped_piece", m.lesson_settings_trapped_piece_description),
      concept("in_between_move", m.lesson_settings_in_between_move_description),
      concept("remove_the_guard", m.lesson_settings_remove_the_guard_description),
    ],
  },
  {
    label: m.lesson_settings_threats,
    rows: [concept("missed_threat", m.lesson_settings_missed_threat_description)],
  },
  {
    label: m.lesson_settings_king,
    rows: [
      concept("mate_threat", m.lesson_settings_mate_threat_description),
      concept("missed_mate", m.lesson_settings_missed_mate_description),
      concept("back_rank", m.lesson_settings_back_rank_description),
      concept("king_in_centre", m.lesson_settings_king_in_centre_description),
      concept("king_shelter", m.lesson_settings_king_shelter_description),
      concept("escape_square", m.lesson_settings_escape_square_description),
      concept("perpetual_check", m.lesson_settings_perpetual_check_description),
      concept("stalemate", m.lesson_settings_stalemate_description),
      concept("attack_the_king", m.lesson_settings_attack_the_king_description),
    ],
  },
  {
    label: m.lesson_settings_time,
    rows: [
      concept("tempo_attack", m.lesson_settings_tempo_attack_description),
      concept("lost_time", m.lesson_settings_lost_time_description),
      concept("development", m.lesson_settings_development_description),
    ],
  },
  {
    label: m.lesson_settings_opening,
    rows: [
      rule(
        "chess-teacher/opening/early_queen",
        m.lesson_settings_early_queen,
        m.lesson_settings_early_queen_description,
      ),
      rule(
        "chess-teacher/opening/same_piece_twice",
        m.lesson_settings_same_piece_twice,
        m.lesson_settings_same_piece_twice_description,
      ),
      rule(
        "chess-teacher/opening/castling_delayed",
        m.lesson_settings_castling_delayed,
        m.lesson_settings_castling_delayed_description,
      ),
    ],
  },
  {
    label: m.lesson_settings_pawns,
    rows: [
      concept("pawn_break", m.lesson_settings_pawn_break_description),
      concept("passed_pawn", m.lesson_settings_passed_pawn_description),
      concept("pawn_weakness", m.lesson_settings_pawn_weakness_description),
      concept("centre_control", m.lesson_settings_centre_control_description),
    ],
  },
  {
    label: m.lesson_settings_pieces,
    rows: [
      concept("rook_activity", m.lesson_settings_rook_activity_description),
      concept("bad_placement", m.lesson_settings_bad_placement_description),
      concept("key_square", m.lesson_settings_key_square_description),
      rule(
        "chess-teacher/pieces/bishop_pair_given_up",
        m.lesson_settings_bishop_pair_given_up,
        m.lesson_settings_bishop_pair_given_up_description,
      ),
    ],
  },
  {
    label: m.lesson_settings_trades,
    rows: [
      concept("trade_decisions", m.lesson_settings_trade_decisions_description),
      concept("endgame_knowledge", m.lesson_settings_endgame_knowledge_description),
    ],
  },
];

/**
 * Whether a switch shows on: only while every one of its lessons teaches. One off shows the
 * switch off, as the player chose: a lesson they turned off shows as off, whichever of the row's
 * it was (`LessonRow.lessons`), and turning the switch on turns them all on (`switched`).
 */
export const isOn = (row: LessonRow, disabled: readonly LessonId[]): boolean =>
  row.lessons.every((id) => !disabled.includes(id));

/** The lessons turned off once `row` is switched `on` or off. */
export const switched = (row: LessonRow, on: boolean, disabled: readonly LessonId[]): LessonId[] => {
  const others = disabled.filter((id) => !row.lessons.includes(id));
  return on ? others : [...others, ...row.lessons];
};

/** The lessons each switch's lessons gave in the recent games the progress page counts. */
export function lessonCount(row: LessonRow, progress: ProgressResponse): number {
  let count = 0;
  for (const p of progress.principles)
    if (p.source !== "features" && row.lessons.some((id) => id === p.id)) count += p.lessons;
  return count;
}
