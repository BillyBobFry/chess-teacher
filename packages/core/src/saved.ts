/** Saved games from earlier versions of the session state, brought up to the current one. */

import { Position } from "./board.ts";
import { FEATURES_BY_NAME, type Measurement } from "./features.ts";
import { Game } from "./game.ts";
import {
  DEFAULT_CONFIG,
  MATE_FEATURE,
  MISSED_CHANCE,
  type FeatureLesson,
  type Lesson,
  type TeachingConfig,
} from "./lessons.ts";
import type { OpponentMode } from "./opponent.ts";
import {
  SESSION_STATE_VERSION,
  type BestLine,
  type Branch,
  type SessionState,
  type UndoneLoss,
} from "./session.ts";
import type { Detail } from "./text.ts";

/**
 * A lesson as version 13 and earlier saved it: whether the player found its cause in the reveal,
 * null if they were never asked, where it now says whether it was revealed.
 */
type LessonV13<L extends Lesson = Lesson> = L extends Lesson
  ? Omit<L, "revealed"> & { foundCause: boolean | null }
  : never;

/**
 * A lesson as versions 2 to 4 saved it: a feature lesson that didn't say so, and before
 * version 4 had no line, because there was only one.
 */
type LessonV4 = Omit<LessonV13<FeatureLesson>, "source" | "line"> & { line?: number };

/** A lesson as version 1 saved it: details and trigger as English text. */
type LessonV1 = Omit<LessonV4, "baselineDetail" | "userDetail" | "bestDetail" | "trigger"> & {
  baselineDetail: string;
  userDetail: string;
  bestDetail: string;
  triggerText: string;
};

/** A session as any version saved it. */
export type SavedSessionState = Omit<
  SessionState,
  | "config"
  | "lessons"
  | "scores"
  | "mateLines"
  | "modes"
  | "bestLines"
  | "resigned"
  | "line"
  | "branches"
  | "rewinds"
  | "takebacks"
  | "undone"
> & {
  // Version 7 and earlier had no rules to count, version 12 and earlier nothing turned off,
  // versions 13 and 14 turned off whole packs, and version 15 rules alone. Saves from before the classical check was retired
  // say whether to run it, and version 13 and earlier how many moves to offer when finding a
  // lesson's cause.
  config: Omit<TeachingConfig, "lessonsPerRule" | "disabledLessons"> & {
    lessonsPerRule?: number;
    disabledLessons?: string[];
    disabledRules?: string[];
    disabledPacks?: string[];
    verifyStrategic?: boolean;
    causeWindow?: number;
  };
  lessons: (Lesson | LessonV13 | LessonV4 | LessonV1)[];
  scores?: (number | null)[];
  mateLines?: (string[] | null)[];
  modes?: (OpponentMode | null)[];
  bestLines?: (BestLine | null)[];
  /** Version 8 and earlier: one entry per opponent's move, on the line being played only. */
  opponentModes?: OpponentMode[];
  resigned?: boolean;
  line?: number;
  branches?: (Omit<Branch, "scores" | "mateLines" | "modes" | "bestLines"> & {
    scores?: (number | null)[];
    mateLines?: (string[] | null)[];
    modes?: (OpponentMode | null)[];
    bestLines?: (BestLine | null)[];
  })[];
  rewinds?: number;
  /** Version 16 and earlier: absent. */
  takebacks?: number | null;
  undone?: UndoneLoss | null;
  /** Version 10 and earlier: the opening the player chose, now `openingChoice`. */
  opening?: SessionState["openingChoice"];
  /** Strategic lessons the classical check turned down, which older games counted. */
  unverified?: number;
};

/**
 * Bring a saved session up to the current version. Details are measured again from the
 * lesson's own positions, so they come out exactly as they would have been. A version 1
 * consequence's trigger can't always be rebuilt (the game may have been rewound past it),
 * so it keeps its saved text, and a lesson whose position can't be read keeps no details.
 * Version 2 and earlier recorded no evaluations or resignations.
 * Version 3 and earlier kept no lines left behind: every lesson is on the one line there is.
 * Version 4 and earlier had only feature lessons, which didn't say so. Version 5 and earlier
 * kept no evaluations for lines left behind, and version 6 and earlier no mating lines.
 * Version 7 and earlier had no lessons from rules, so the game takes the app's number of
 * lessons a rule may give. Version 8 and earlier kept how the opponent chose its moves without
 * saying which moves, so none is known. Version 9 and earlier didn't count rewinds (`rewindsOf`).
 * Version 10 and earlier kept the opening the player chose as `opening`. Version 11 and earlier
 * kept no best lines (`bestLinesOf`). Version 12 and earlier turned no pack off. Version 13 and
 * earlier said whether the player found a lesson's cause (`revealedOf`), and kept how many moves
 * to offer them. Versions 13 and 14 turned off whole packs, which become every rule they had
 * (`RULES_BY_PACK_V14`). Version 15 turned off rules alone (`disabledRules`), which stay turned
 * off as lessons, with every diagnosed concept on. Version 16 and earlier didn't count take-backs
 * or keep what undone moves lost (`undoneOf`), so neither is known.
 * The classical check's setting and count are dropped from a save of any version: nothing reads
 * them since the check was retired, so the version stays the same.
 */
export function upgradeSession(saved: SavedSessionState): SessionState {
  const line = saved.line ?? 0;
  const lessons =
    saved.version >= 14
      ? (saved.lessons as Lesson[])
      : (saved.version >= 2
          ? (saved.lessons as (LessonV13 | LessonV4)[])
          : (saved.lessons as LessonV1[]).map(upgradedLesson)
        )
          .map((l): LessonV13 => {
            const lined = { ...l, line: l.line ?? line };
            return "source" in lined ? lined : { ...lined, source: "features" };
          })
          .map(revealedOf);
  return {
    ...withoutRetired(saved),
    version: SESSION_STATE_VERSION,
    config: {
      ...configOf(saved),
      lessonsPerRule: saved.config.lessonsPerRule ?? DEFAULT_CONFIG.lessonsPerRule,
      disabledLessons:
        saved.config.disabledLessons ??
        saved.config.disabledRules ??
        rulesOfPacks(saved.config.disabledPacks ?? []),
    },
    lessons,
    // A tab running an older version may have taken moves back without their scores.
    scores: (saved.scores ?? []).slice(0, saved.moves.length),
    mateLines: (saved.mateLines ?? []).slice(0, saved.moves.length),
    // An older version that loaded a newer save kept its modes, but didn't keep them in step
    // when it took moves back or played on. Lines left behind stay right: it never changed one,
    // and made its own without any.
    modes: saved.version >= 9 ? (saved.modes ?? []).slice(0, saved.moves.length) : [],
    bestLines: bestLinesOf(saved.version, saved),
    resigned: saved.resigned ?? false,
    line,
    branches: (saved.branches ?? []).map((b) => ({
      ...b,
      scores: (b.scores ?? []).slice(0, b.moves.length),
      mateLines: (b.mateLines ?? []).slice(0, b.moves.length),
      modes: (b.modes ?? []).slice(0, b.moves.length),
      bestLines: bestLinesOf(saved.version, b),
    })),
    rewinds: rewindsOf(saved),
    ...undoneOf(saved),
    ...openingChoiceOf(saved),
  };
}

/**
 * A line's best lines, one for each of its moves, as a save of `version` kept them. Version 11
 * and earlier kept none: an older version that loaded a newer save kept its best lines, on every
 * line, but not in step with the moves it took back or played, so none is known.
 */
const bestLinesOf = (
  version: number,
  line: Pick<SavedSessionState, "moves" | "bestLines">,
): (BestLine | null)[] => line.moves.map((_, i) => (version >= 12 ? line.bestLines?.[i] : null) ?? null);

/**
 * The opening the player chose, as any version saved it. An older version that loaded a newer
 * save kept its `openingChoice` beside its own `opening`: both name the same line.
 */
const openingChoiceOf = ({
  openingChoice,
  opening,
}: SavedSessionState): Pick<SessionState, "openingChoice"> => {
  const choice = openingChoice ?? opening;
  return choice ? { openingChoice: choice } : {};
};

/**
 * How many times the player rewound, as any version saved it. Version 9 and earlier didn't
 * count, so each line left behind counts as one: a rewind leaves one, and so does undoing past
 * a lesson shown, which is rarer. An older version that loaded a newer save kept its count, but
 * didn't add its own rewinds to it.
 */
export const rewindsOf = (saved: Pick<SavedSessionState, "version" | "branches" | "rewinds">): number =>
  saved.version >= 10 && saved.rewinds !== undefined ? saved.rewinds : (saved.branches ?? []).length;

/**
 * How many times the player took a move back, and what their undone moves lost, as any version
 * saved them: unknown (null) before version 17. An older version that loaded a newer save saves
 * it as its own version, so a count it didn't keep up is never read as known.
 */
export const undoneOf = (
  saved: Pick<SavedSessionState, "version" | "takebacks" | "undone">,
): Pick<SessionState, "takebacks" | "undone"> =>
  saved.version >= 17
    ? { takebacks: saved.takebacks ?? null, undone: saved.undone ?? null }
    : { takebacks: null, undone: null };

/**
 * Version 8's modes were one per opponent's move, not per move: kept, they'd be misread. The
 * classical check's count is no longer read. Version 10's `opening` is `openingChoice` now.
 */
const withoutRetired = ({
  opponentModes: _perReply,
  unverified: _rejected,
  opening: _renamed,
  ...rest
}: SavedSessionState) => rest;

const configOf = ({
  config: {
    verifyStrategic: _check,
    causeWindow: _offered,
    disabledPacks: _whole,
    disabledRules: _rulesAlone,
    ...config
  },
}: SavedSessionState) => config;

/**
 * The rules each built-in pack had when the player turned off whole packs (session state
 * versions 13 and 14, and `user.disabled_packs` until migration 0024). Frozen: a pack's later
 * rules were never turned off.
 */
export const RULES_BY_PACK_V14: Readonly<Record<string, readonly string[]>> = {
  "chess-teacher/material": [
    "chess-teacher/material/hanging_piece",
    "chess-teacher/material/missed_free_piece",
  ],
  "chess-teacher/pieces": ["chess-teacher/pieces/bishop_pair_given_up"],
  "chess-teacher/opening": [
    "chess-teacher/opening/early_queen",
    "chess-teacher/opening/same_piece_twice",
    "chess-teacher/opening/castling_delayed",
  ],
};

const rulesOfPacks = (packs: readonly string[]): string[] =>
  packs.flatMap((pack) => RULES_BY_PACK_V14[pack] ?? []);

/**
 * A version 13 lesson, saying whether it was revealed during the game. One whose cause the player
 * was asked for was; one shown on their last move, which they weren't asked about, can't be told
 * from one never shown, and counts as never shown, as it did.
 */
function revealedOf({ foundCause, ...lesson }: LessonV13): Lesson {
  return { ...lesson, revealed: foundCause !== null };
}

function upgradedLesson(old: LessonV1): LessonV4 {
  const { triggerText, ...rest } = old;
  return {
    ...rest,
    ...upgradedDetails(old),
    trigger:
      old.status !== "triggered"
        ? null
        : old.kind === MISSED_CHANCE
          ? { kind: "chance_gone" }
          : { kind: "legacy", text: triggerText },
  };
}

function upgradedDetails(l: LessonV1): Pick<FeatureLesson, "baselineDetail" | "userDetail" | "bestDetail"> {
  if (l.feature === MATE_FEATURE) {
    return {
      baselineDetail: { kind: "none" },
      userDetail: { kind: "checkmated" },
      bestDetail: { kind: "no_mate" },
    };
  }
  const feature = FEATURES_BY_NAME[l.feature];
  // Saves come from storage: a lesson whose position or line can't be read loses its
  // details rather than failing the whole game (docs/spec/findings.md, F1).
  const measure = (moves: string[]): Detail => {
    let pos;
    try {
      pos = new Position(new Game(l.fenBefore, moves).fen);
    } catch {
      return { kind: "none" };
    }
    const [, detail]: Measurement = feature.measure(pos, l.userColour);
    return detail;
  };
  return { baselineDetail: measure([]), userDetail: measure(l.userLine), bestDetail: measure(l.bestLine) };
}
