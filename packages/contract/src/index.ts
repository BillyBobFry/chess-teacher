/**
 * The API contract: request and response shapes, defined once. The server validates
 * against these schemas; clients (web now, mobile later) get their types from them.
 */

import { z } from "zod";

const uci = z.string().regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/);

// The engine's mating line after each move. Optional: saves from version 6 and earlier have none.
// The server doesn't play them out: they're the client's analysis, like the lessons.
const mateLines = z.array(z.array(uci).max(64).nullable()).max(1200).optional();

// How the opponent chose each move; null for the player's. Optional: saves from version 8 and
// earlier have none (they kept `opponentModes`, one per opponent's move, which isn't read).
const modes = z
  .array(z.enum(["normal", "levelled"]).nullable())
  .max(1200)
  .optional();

/**
 * A pack rule's full id, `pack/id` (`chess-teacher/opening/early_queen`): the principle a rule's
 * lesson teaches (docs/gardener/adr/0002-a-rule-is-its-own-principle.md).
 */
export const isRuleId = (id: string): boolean =>
  id.length <= 200 && /^[a-z0-9-]+(\/[a-z0-9-]+)*\/[a-z][a-z0-9_]*$/.test(id);

/**
 * What the server reads of a rule's lesson: the rule it teaches, and its title and text by
 * locale from the pack, which the progress pages show. Limits as a pack's (docs/spec/rules.md).
 */
const RuleLessonFields = z.looseObject({
  rule: z.string().refine(isRuleId),
  text: z
    .record(
      z.string().max(35),
      z.object({ title: z.string().min(1).max(80), text: z.string().min(1).max(600) }),
    )
    .refine((t) => "en-GB" in t && Object.keys(t).length <= 16),
});

/**
 * A saved game session (core's SessionState). The server checks its shape and that
 * every move is legal; lessons are kept as opaque objects with a size cap, because
 * their contents are the client's analysis, which the server can't verify anyway.
 */
export const SessionStateSchema = z.looseObject({
  version: z.number().int(),
  startFen: z.string().max(120),
  moves: z.array(uci).max(1200),
  userColour: z.enum(["w", "b"]),
  config: z.looseObject({}),
  // `line`: optional, as saves from version 3 and earlier have none. A rule's lesson must say
  // which rule, with its pack's text: the server shows them.
  lessons: z
    .array(
      z
        .looseObject({
          id: z.number().int(),
          line: z.number().int().optional(),
          fenBefore: z.string().max(120),
          source: z.string().optional(),
        })
        .refine((l) => l.source !== "rule" || RuleLessonFields.safeParse(l).success, {
          message: "a rule's lesson needs its rule and its text",
        }),
    )
    .max(400),
  analysis: z.looseObject({ fen: z.string() }).nullable(),
  // Optional: saves from version 2 and earlier have neither.
  scores: z.array(z.number().int().nullable()).max(1200).optional(),
  mateLines,
  modes,
  resigned: z.boolean().optional(),
  // How an imported game ended for the player, as its PGN's Result says, when the board didn't
  // decide it (on time, resigning, a draw agreed). Only an import carries one: the server
  // refuses it on a played game, and on a game over on the board, which decides for itself.
  result: z.enum(["won", "drawn", "lost"]).optional(),
  // Optional: saves from version 3 and earlier have neither. Each branch is made by going back
  // past a revealed lesson, which then stays on it, so there are never more branches than lessons.
  line: z.number().int().min(0).optional(),
  branches: z
    .array(
      z.object({
        id: z.number().int().min(0),
        moves: z.array(uci).max(1200),
        // Optional: saves from version 5 and earlier have none.
        scores: z.array(z.number().int().nullable()).max(1200).optional(),
        mateLines,
        modes,
      }),
    )
    .max(400)
    .optional(),
  // Optional: saves from version 9 and earlier didn't count rewinds.
  rewinds: z.number().int().min(0).max(400).optional(),
});

export const RevealSchema = z.object({
  lessonId: z.number().int(),
  step: z.enum(["find", "explain"]),
  attempts: z.number().int().min(0),
  wrong: z.array(z.number().int()),
});
export type RevealState = z.infer<typeof RevealSchema>;

/**
 * The strengths the new-game slider offers the app's opponent: the ratings (as on Lichess, whose
 * games Maia learned from) it plays its normal moves at.
 */
export const OPPONENT_RATING = { min: 600, max: 1800, step: 100, default: 1000 } as const;

/**
 * A played game's opponent rating: the one Maia played it at (D16), so one the slider offers.
 * Any other is no strength the app's opponent plays at, and would misstate the game.
 */
const opponentRating = z
  .number()
  .int()
  .min(OPPONENT_RATING.min)
  .max(OPPONENT_RATING.max)
  .multipleOf(OPPONENT_RATING.step);

/**
 * The opponent ratings the server accepts for an imported game: wide enough for any player's
 * rating on a site a game is imported from.
 */
export const RATING = { min: 0, max: 4000 } as const;
const rating = z.number().int().min(RATING.min).max(RATING.max);

/**
 * Where an imported game came from: a pasted PGN, or a site the server fetched it from by the
 * player's name there (`FetchGamesBody`).
 */
export const IMPORTED_SOURCES = ["pgn", "lichess", "chesscom"] as const;
export type ImportedSource = (typeof IMPORTED_SOURCES)[number];

/** Where a game came from: played here against the app's opponent, or imported. */
export const GAME_SOURCES = ["played", ...IMPORTED_SOURCES] as const;
export type GameSource = (typeof GAME_SOURCES)[number];

/**
 * Whether a game was imported, from wherever: every imported source behaves alike (finished as
 * played, never saved over, its rating its source's, its `result` its PGN's, its review worded
 * for a real opponent). Only where it came from is told apart, for the player to read.
 */
export const isImportedSource = (source: GameSource): source is ImportedSource => source !== "played";

/** `isImportedSource`, narrowing a game or a body that carries its source. */
export const isImportedGame = <T extends { source: GameSource }>(
  game: T,
): game is Extract<T, { source: ImportedSource }> => isImportedSource(game.source);

const gameFields = {
  state: SessionStateSchema,
  opponentRating,
  reveal: RevealSchema.nullable(),
  finished: z.boolean(),
};

/**
 * The earliest year a game's date may be in: a PGN's date before it is garbage, not a game
 * (and year 0 is no date Postgres has).
 */
export const PLAYED_FROM_YEAR = 1000;

/**
 * When an imported game was played, as an ISO instant in UTC. The server drops one more than a
 * day ahead of its clock, as the player's clock may be wrong.
 */
const playedAt = z.iso
  .datetime()
  .refine((at) => new Date(at).getUTCFullYear() >= PLAYED_FROM_YEAR)
  .nullable()
  // A tab open since before imports said when a game was played sends neither field.
  .default(null);

/**
 * The longest PGN of one imported game the server keeps, in UTF-16 code units (a string's
 * length): a game with every move's clock and a long comment or two is a few thousand, so this
 * is room for an annotated one. The server's limit on a request's body, in bytes, applies too.
 */
export const IMPORTED_PGN_MAX = 100_000;

/**
 * An imported game is the core's `analyseGame` of it, finished: the server keeps it so, with no
 * reveal open. Its opponent's rating is the one its source gives (a PGN's Elo), null when it
 * gives none. `externalId` is how its source knows the game, so importing it again is refused;
 * null when nothing does. `playedAt` is when its source says it was played, null when it
 * doesn't; `playedTimeKnown` is false when the source gives only the day, which `playedAt`
 * then holds at midnight UTC. `pgn` is the game's text as the client sends it, kept as an
 * archive and never sent back. The server does not check it against `state`: it is untrusted
 * text, to be parsed again by whatever reads it. None when it is longer than
 * `IMPORTED_PGN_MAX`, or from a tab open since before imports sent it.
 */
const ImportedGameBody = z.object({
  source: z.enum(IMPORTED_SOURCES),
  state: SessionStateSchema,
  opponentRating: rating.nullable(),
  externalId: z.string().min(1).max(200).nullable(),
  playedAt,
  playedTimeKnown: z.boolean().default(false),
  pgn: z.string().min(1).max(IMPORTED_PGN_MAX).optional(),
});

export const CreateGameBody = z.discriminatedUnion("source", [
  z.object({ source: z.literal("played"), ...gameFields }),
  ImportedGameBody,
]);
export type CreateGameBody = z.infer<typeof CreateGameBody>;

/** The most games one check asks about: a paste's worth (the core's `PGN_LIMITS.games`). */
export const IMPORTED_CHECK_LIMIT = 50;

/**
 * Which of a paste's or a fetch's games the player imported before, from any source, asked
 * before they're analysed, so a game already imported isn't analysed again: their
 * `externalId`s, as an import sends them.
 */
export const CheckImportedBody = z.object({
  externalIds: z.array(z.string().min(1).max(200)).min(1).max(IMPORTED_CHECK_LIMIT),
});
export type CheckImportedBody = z.infer<typeof CheckImportedBody>;

/** The games asked about that the player imported before, from wherever, each with its game. */
export interface CheckImportedResponse {
  existing: { externalId: string; gameId: string }[];
}

/** The sites the server fetches a player's recent games from, by their name there. */
export const FETCH_SERVICES = ["lichess", "chesscom"] as const satisfies readonly (ImportedSource &
  PlayerService)[];
export type FetchService = (typeof FETCH_SERVICES)[number];

/** How many of their most recent games a player may fetch at once. At most a check's worth. */
export const FETCH_COUNTS = [10, 25, 50] as const;
export type FetchCount = (typeof FETCH_COUNTS)[number];

/**
 * A name on Lichess or Chess.com, as both sites allow them: letters, digits, `_` and `-`. It
 * goes into the path of the server's request to the site, so nothing else is let through.
 */
export const USERNAME = { min: 1, max: 40, pattern: /^[A-Za-z0-9_-]+$/ } as const;
export const isUsername = (name: string): boolean =>
  name.length >= USERNAME.min && name.length <= USERNAME.max && USERNAME.pattern.test(name);

/**
 * Fetching a player's most recent rated games from a site, through the server: rapid and
 * classical on Lichess; rapid on Chess.com, which has no classical. Newest first.
 */
export const FetchGamesBody = z.object({
  service: z.enum(FETCH_SERVICES),
  username: z.string().trim().refine(isUsername),
  count: z.literal([...FETCH_COUNTS]),
});
export type FetchGamesBody = z.infer<typeof FetchGamesBody>;

export interface FetchGamesResponse {
  /** One PGN text per game, newest first, as the site exported it; read on the device (`parsePgn`). */
  games: string[];
  /** Whether asking for more games may find older ones. */
  more: boolean;
}

/**
 * Saving requires the version you loaded, so two devices can't overwrite each other. Only a
 * played game is saved: an imported one stays as it was played.
 */
export const SaveGameBody = z.object({ ...gameFields, expectedVersion: z.number().int().min(0) });
export type SaveGameBody = z.infer<typeof SaveGameBody>;

export interface GameRecord {
  id: string;
  source: GameSource;
  /** How an imported game's source knows it; null for a played game, or one nothing knows. */
  externalId: string | null;
  state: z.infer<typeof SessionStateSchema>;
  stateVersion: number;
  /** The app's opponent's rating for a played game, which always has one; the source's for an imported game, or null. */
  opponentRating: number | null;
  reveal: RevealState | null;
  finished: boolean;
  createdAt: string;
  updatedAt: string;
  /** When an imported game was played, as its source says; null for a played game, or one it doesn't say. */
  playedAt: string | null;
  /** False when `playedAt` is only a day (held at midnight UTC), or there is none. */
  playedTimeKnown: boolean;
}

/** How a game ended for the player (core's `GameOutcome`); "ended" is an early stop not recorded as resigning. */
export type GameOutcome = "won" | "drawn" | "lost" | "ended";

export interface GameSummary {
  id: string;
  source: GameSource;
  userColour: "w" | "b";
  moves: number;
  finished: boolean;
  /** For a finished game; null while it's being played. */
  outcome: GameOutcome | null;
  /** As the game's record has it: null for an imported game whose source gave none. */
  opponentRating: number | null;
  /** Lessons the review shows. */
  lessons: number;
  /** Times the player rewound to before a lesson's mistake (core's `rewindsOf`). */
  rewinds: number;
  updatedAt: string;
  /**
   * As the game's record has it. A list's games are in order of their date: `playedAt` when
   * there is one, otherwise `updatedAt`.
   */
  playedAt: string | null;
  playedTimeKnown: boolean;
}

/**
 * The sites a player's names are remembered for, so their side in an imported game can be
 * chosen for them: Lichess, Chess.com, and any other source of a PGN.
 */
export const PLAYER_SERVICES = ["lichess", "chesscom", "other"] as const;
export type PlayerService = (typeof PLAYER_SERVICES)[number];

/**
 * A name the player played under on a site, as a game's PGN gives it. Trimmed; never "?",
 * PGN's unknown player. Names are told apart regardless of case.
 */
export const PlayerNameBody = z.object({
  service: z.enum(PLAYER_SERVICES),
  name: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .refine((name) => name !== "?"),
});
export type PlayerName = z.infer<typeof PlayerNameBody>;

export interface RememberPlayerNameResponse {
  /** False when the name was already remembered for the site, is the account's own name, or the player has 100 already. */
  created: boolean;
}

export interface SaveGameResponse {
  stateVersion: number;
}

export type ExplanationStatus =
  /** An AI explanation is ready in `text`. */
  | "ready"
  /** Being generated; ask again shortly. */
  | "pending"
  /**
   * No AI explanation: none on this server (no API key configured), or none for this lesson (a
   * rule's lesson is taught with its pack's own text).
   */
  | "unavailable"
  /** The user's monthly allowance is used up. */
  | "quota"
  /** Generated, but failed the guardrail (mentioned something not in the facts). */
  | "rejected"
  | "error";

/** Each part is shown as written, so whitespace alone doesn't count as one. */
const explanationPart = z.string().refine((s) => s.trim() !== "");

/**
 * A coach explanation in three parts (shown as a headline and two short paragraphs). The API
 * parses the LLM's output with it, and what it stored.
 */
export const ExplanationPartsSchema = z.object({
  headline: explanationPart,
  what_it_allowed: explanationPart,
  why_better: explanationPart,
  /** The concept the coach chose for a diagnosed lesson (a core `ConceptId`). */
  concept: z.string().optional(),
});
export type ExplanationParts = z.infer<typeof ExplanationPartsSchema>;

export interface ExplanationResponse {
  status: ExplanationStatus;
  /** Structured explanation (current prompt). */
  parts?: ExplanationParts;
  /** Plain-text explanation (stored before structured explanations). */
  text?: string;
  /** Coached games left this month (D13). */
  coachedGamesRemaining: number;
  /**
   * On a failed explanation ("error" or "rejected"): whether asking again (POST) writes it
   * again. False once it has failed too many times; the facts then stand alone.
   */
  canRetry?: boolean;
}

export interface MeResponse {
  user: { id: string; name: string; email: string };
  /** The monthly allowance of coached games: games with an AI explanation (D13). */
  coachedGames: { enabled: boolean; used: number; limit: number; remaining: number };
  /**
   * Whether a finished game of the user's has a lesson, so there is something to practise: the
   * app offers practice only then.
   */
  hasLessons: boolean;
}

export interface ConfigResponse {
  googleEnabled: boolean;
  llmEnabled: boolean;
}

/** Shortest password Better Auth accepts (the client says so when one is too short). */
export const PASSWORD_MIN_LENGTH = 8;

/** What went wrong, as a code: the client words it in the player's language. */
export const API_ERROR_CODES = [
  "internal",
  "not_signed_in",
  "invalid_request",
  "game_too_large",
  "illegal_move",
  "not_found",
  "conflict",
  "already_imported",
  "malformed_lesson",
  /** The site has no player of the name asked about. */
  "user_not_found",
  /** The site asked us to wait before asking again (`retryAfterSeconds`, when it said how long). */
  "upstream_rate_limited",
  /** The site didn't answer in time, or answered with an error. */
  "upstream_unavailable",
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export interface ApiError {
  error: ApiErrorCode;
  /** For "conflict": the version currently on the server. */
  stateVersion?: number;
  /** For "already_imported": the game it was imported as. */
  gameId?: string;
  /** For "upstream_rate_limited": how long to wait, when the site said. */
  retryAfterSeconds?: number;
}

/** Asking for an AI explanation: the player's locale, which it's written in (BCP 47, e.g. en-GB). */
export const ExplanationBody = z.object({ locale: z.string().max(35) });
export type ExplanationBody = z.infer<typeof ExplanationBody>;

export const FeedbackBody = z.object({
  rating: z.union([z.literal(1), z.literal(-1)]),
  comment: z.string().max(1000).optional(),
});
export type FeedbackBody = z.infer<typeof FeedbackBody>;

/**
 * Where a principle's id comes from, as `Lesson.source` says: a feature lesson's principle
 * (core `PrincipleId`), a diagnosed lesson's concept (core `ConceptId`), or a pack's rule (its
 * full id, `isRuleId`).
 */
export type PrincipleSource = "features" | "diagnosis" | "rule";

export interface PrincipleProgress {
  source: PrincipleSource;
  /**
   * A principle or concept id from the core, or a rule's full id. The client shows a
   * principle's or concept's title from its catalogue, in the player's locale.
   */
  id: string;
  /**
   * A rule's title by locale (en-GB always), from its pack as the newest lesson on it was
   * taught: the client has no catalogue entry for a rule. Plain text. Only for a rule.
   */
  title?: Record<string, string>;
  /** Lessons about this principle across the recent games. */
  lessons: number;
  /** Revealed during a game and the user found the cause themselves. */
  foundYourself: number;
  /** Revealed during a game (found or not). */
  revealed: number;
  /** The user fixed the weakness before it cost them. */
  fixed: number;
  /** Of the games counted, how many of the most recent 5 had a lesson on this. */
  recentGames: number;
}

export interface ProgressResponse {
  /** Games counted (the most recent ones). */
  games: number;
  lessons: number;
  principles: PrincipleProgress[];
}

/** One lesson on a principle's page. */
export interface PrincipleLesson {
  /**
   * The core's `Lesson`, brought up to date by the server. The contract doesn't depend on the
   * core, so only its id is typed here; the client reads it as a `Lesson`, as it reads a
   * saved game's state.
   */
  lesson: { id: number };
  /** The moves really played from the mistake on (core's `playedLine`), for its futures. */
  played: string[];
  /** False for a lesson in an earlier try: a line the player went back from. */
  onGameLine: boolean;
}

/** A game with lessons on a principle, and those lessons in the order its review lists them. */
export interface PrincipleGame {
  game: GameSummary;
  lessons: PrincipleLesson[];
}

/** One principle or concept across the user's recent games, for its own page. */
export interface PrincipleDetailResponse {
  /** Games counted (the most recent ones), as on the progress page. */
  games: number;
  /** Its counts, as on the progress page; null when none of the games counted has a lesson on it. */
  progress: PrincipleProgress | null;
  /** The games with a lesson on it, newest first. */
  occurrences: PrincipleGame[];
}

/**
 * One position to practise: the position before one of the user's past mistakes, where they
 * look for a better move (core's practice.ts).
 */
export interface PracticeItem {
  /** The practice item's id, for reporting how it went. */
  id: string;
  gameId: string;
  /**
   * The core's `Lesson`, brought up to date by the server, as on a principle's page. The client
   * keeps its title, the move played and the better move hidden until the answer.
   */
  lesson: { id: number };
  /**
   * The game's start and its moves up to the lesson's position (core's `PracticeHistory`), so a
   * rule can judge an answer as a move in its game. Null when the save doesn't lead there.
   */
  history: { start: string; moves: string[] } | null;
}

export interface PracticeResponse {
  /** A session's positions, due now, mixed across principles. Empty when none is due. */
  items: PracticeItem[];
  /** Positions the user can practise at all: lessons from their recent finished games. */
  positions: number;
  /** When the next position not in `items` is due, or null when none is waiting. */
  nextDue: string | null;
}

/** How an exercise went (core's `PracticeResult`). */
export const PracticeResultBody = z.object({ result: z.enum(["first_try", "second_try", "missed"]) });
export type PracticeResultBody = z.infer<typeof PracticeResultBody>;

export interface PracticeResultResponse {
  /** When the position comes back. */
  dueAt: string;
}
