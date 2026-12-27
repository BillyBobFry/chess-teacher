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

// The engine's best move before each of the player's moves, its line (at most 6 plies, from
// that move) and its score; null for the opponent's moves. Optional: saves from version 11 and
// earlier have none. Like the scores, it is the client's analysis, which the server can't verify
// (D4). Size: a best line is about 80 to 100 bytes of JSON, so a 300-ply game adds about 14KB,
// and every line left behind holds its own full copy (`branches`). The schema alone allows far
// more (1200 entries of about 105 bytes, in each of up to 400 lines): the 512KB body limit
// (apps/api/src/app.ts) is the real bound. A long game rewound many times can reach it, and its
// saves then fail with `game_too_large`.
const bestLines = z
  .array(
    z
      .object({ move: uci, line: z.array(uci).min(1).max(6), score: z.number().int() })
      .refine((b) => b.line[0] === b.move, { message: "a best line starts with its move" })
      .nullable(),
  )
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

/** The player's colour in a game. */
export const COLOURS = ["w", "b"] as const;

/**
 * How a game is played (core's `GameMode`): standard, teaching as it goes, or a test game, the
 * player on their own, which counts towards neither progress nor practice. Only a game played
 * here can be a test game.
 */
export const GAME_MODES = ["standard", "test"] as const;
export type GameMode = (typeof GAME_MODES)[number];

/** The opening a game started from: a line of at most 8 plies (`OPENING_CHOICES`). */
const openingChoice = z.object({ id: z.string().max(40), plies: z.number().int().min(1).max(8) });

/**
 * A saved game session (core's SessionState). The server checks its shape and that
 * every move is legal; lessons are kept as opaque objects with a size cap, because
 * their contents are the client's analysis, which the server can't verify anyway.
 */
export const SessionStateSchema = z.looseObject({
  version: z.number().int(),
  startFen: z.string().max(120),
  moves: z.array(uci).max(1200),
  userColour: z.enum(COLOURS),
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
  bestLines,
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
        bestLines,
      }),
    )
    .max(400)
    .optional(),
  // Optional: saves from version 9 and earlier didn't count rewinds.
  rewinds: z.number().int().min(0).max(400).optional(),
  // Optional: saves from version 16 and earlier kept neither. Null when the game came from one.
  takebacks: z.number().int().min(0).nullable().optional(),
  undone: z
    .object({ loss: z.number().min(0), judged: z.number().int().min(0) })
    .nullable()
    .optional(),
  // The opening the player chose to start from, whose moves are the game's first `plies`. Only a
  // game started from one has it. Saves from version 10 and earlier call it `opening`.
  openingChoice: openingChoice.optional(),
  opening: openingChoice.optional(),
  // Absent for a standard game, and in saves from before test games. A game keeps the mode it
  // was created with: the server refuses a save that changes it.
  mode: z.enum(GAME_MODES).optional(),
});

/**
 * The lesson a game is showing. Games saved before the reveal went straight to the lesson also
 * have the player's search for its cause (`step`, `attempts`, `wrong`), which nothing reads.
 */
export const RevealSchema = z.object({
  lessonId: z.number().int(),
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
 * gives none. `externalId` is the client's hash of the game's start and moves (`importIdOf` in
 * the web), the same whichever source it came from, never a site's own id for the game: so the
 * same game imported again, from this source or another, is refused. A new source sends this
 * hash too. Null when a client sends none (the web always sends it): such a game is never a
 * repeat. `playedAt` is when its source says it was played, null when it doesn't;
 * `playedTimeKnown` is false when the source gives only the day, which `playedAt` then holds
 * at midnight UTC. `pgn` is the game's text as the client sends it, kept as an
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
export const CheckImportedResponseSchema = z.object({
  existing: z.array(z.object({ externalId: z.string(), gameId: z.uuid() })),
});
export type CheckImportedResponse = z.infer<typeof CheckImportedResponseSchema>;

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

export const FetchGamesResponseSchema = z.object({
  /** One PGN text per game, newest first, as the site exported it; read on the device (`parsePgn`). */
  games: z.array(z.string()),
  /** Whether asking for more games may find older ones. */
  more: z.boolean(),
});
export type FetchGamesResponse = z.infer<typeof FetchGamesResponseSchema>;

/**
 * Saving requires the version you loaded, so two devices can't overwrite each other. Only a
 * played game is saved: an imported one stays as it was played.
 */
export const SaveGameBody = z.object({ ...gameFields, expectedVersion: z.number().int().min(0) });
export type SaveGameBody = z.infer<typeof SaveGameBody>;

/** A count of things: a game's moves or lessons, a version, an allowance. */
const count = z.number().int().min(0);

/** An instant the server sends, as `Date.toISOString()` writes it. */
const instant = z.iso.datetime();

export const GameRecordSchema = z.object({
  id: z.uuid(),
  source: z.enum(GAME_SOURCES),
  /** An imported game's hash of its start and moves, the same from any source; null for a played game, or an import sent without one. */
  externalId: z.string().nullable(),
  state: SessionStateSchema,
  stateVersion: count,
  /** The app's opponent's rating for a played game, which always has one; the source's for an imported game, or null. */
  opponentRating: z.number().int().nullable(),
  reveal: RevealSchema.nullable(),
  finished: z.boolean(),
  createdAt: instant,
  updatedAt: instant,
  /** When an imported game was played, as its source says; null for a played game, or one it doesn't say. */
  playedAt: instant.nullable(),
  /** False when `playedAt` is only a day (held at midnight UTC), or there is none. */
  playedTimeKnown: z.boolean(),
  /** The opening the game played, as `GameSummary.opening` has it. */
  opening: z.string().nullable(),
});
export type GameRecord = z.infer<typeof GameRecordSchema>;

/** How a game ended for the player (core's `GameOutcome`); "ended" is an early stop not recorded as resigning. */
export const GameOutcomeSchema = z.enum(["won", "drawn", "lost", "ended"]);
export type GameOutcome = z.infer<typeof GameOutcomeSchema>;

export const GameSummarySchema = z.object({
  id: z.uuid(),
  source: z.enum(GAME_SOURCES),
  /** How it is played, as it was created: an imported game, or one saved before test games, is standard. */
  mode: z.enum(GAME_MODES),
  userColour: z.enum(COLOURS),
  moves: count,
  finished: z.boolean(),
  /** For a finished game; null while it's being played. */
  outcome: GameOutcomeSchema.nullable(),
  /** As the game's record has it: null for an imported game whose source gave none. */
  opponentRating: z.number().int().nullable(),
  /** Lessons the review shows. */
  lessons: count,
  /** Times the player rewound to before a lesson's mistake (core's `rewindsOf`). */
  rewinds: count,
  updatedAt: instant,
  /**
   * As the game's record has it. A list's games are in order of their date: `playedAt` when
   * there is one, otherwise `updatedAt`.
   */
  playedAt: instant.nullable(),
  playedTimeKnown: z.boolean(),
  /**
   * The opening the game played, as the opening table names it (in English, whatever the
   * locale): "Sicilian Defense: Najdorf Variation". Null when the table names none, for a game
   * set up from a position, and for a game saved before openings were kept.
   */
  opening: z.string().nullable(),
});
export type GameSummary = z.infer<typeof GameSummarySchema>;

/** Where a list of games may say a game came from: played here, or imported from any source. */
export const GAME_ORIGINS = ["played", "imported"] as const;

/** The longest opening family a list of games can be narrowed to: longer than any the table has. */
export const OPENING_FAMILY_MAX = 200;

/** The outcomes a list of games can be narrowed to: "ended" says too little to look for. */
export const LISTED_OUTCOMES = ["won", "lost", "drawn"] as const;

/**
 * Which games a list of games holds: its latest that match every filter given. A filter left
 * out matches every game.
 */
export const GamesQuery = z.object({
  /** Only unfinished games (active) or finished ones. */
  status: z.enum(["active", "finished"]).optional(),
  source: z.enum(GAME_ORIGINS).optional(),
  /** Only test games, or only standard ones. */
  mode: z.enum(GAME_MODES).optional(),
  /** Only finished games: an unfinished one has no outcome yet. */
  outcome: z.enum(LISTED_OUTCOMES).optional(),
  /** The colour the player had. */
  colour: z.enum(COLOURS).optional(),
  /**
   * An opening family, the part of an opening's name before any ":" ("Sicilian Defense"): its
   * games, in any of its variations. A family no game has matches none.
   */
  family: z.string().min(1).max(OPENING_FAMILY_MAX).optional(),
});
export type GamesQuery = z.infer<typeof GamesQuery>;

/** The most opening families a player is said to have played: more than a list can usefully offer. */
export const LISTED_OPENING_FAMILIES = 50;

/**
 * The opening families of the player's finished games (the part of each opening's name before
 * any ":"), each with how many of those games it has: most played first, then by name. Up to
 * `LISTED_OPENING_FAMILIES`.
 */
export const OpeningFamiliesResponseSchema = z.object({
  openings: z.array(z.object({ family: z.string(), games: count })),
});
export type OpeningFamiliesResponse = z.infer<typeof OpeningFamiliesResponseSchema>;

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

/**
 * The names the user played under on other sites, oldest first, as `PlayerNameBody` stored them.
 * Its trimming and its refusal of "?" are checks on what a client sends, so they aren't here.
 */
export const PlayerNamesResponseSchema = z.array(
  z.object({ service: z.enum(PLAYER_SERVICES), name: z.string().min(1).max(100) }),
);
export type PlayerNamesResponse = z.infer<typeof PlayerNamesResponseSchema>;

export const RememberPlayerNameResponseSchema = z.object({
  /** False when the name was already remembered for the site, is the account's own name, or the player has 100 already. */
  created: z.boolean(),
});
export type RememberPlayerNameResponse = z.infer<typeof RememberPlayerNameResponseSchema>;

/** What a request that only does something answers: the health check, forgetting a name, rating a lesson. */
export const OkResponseSchema = z.object({ ok: z.literal(true) });
export type OkResponse = z.infer<typeof OkResponseSchema>;

export const SaveGameResponseSchema = z.object({ stateVersion: count });
export type SaveGameResponse = z.infer<typeof SaveGameResponseSchema>;

export const ExplanationStatusSchema = z.enum([
  /** An AI explanation is ready in `text`. */
  "ready",
  /** Being generated; ask again shortly. */
  "pending",
  /**
   * No AI explanation: none on this server (no API key configured), or none for this lesson (a
   * rule's lesson is taught with its pack's own text).
   */
  "unavailable",
  /** The user's monthly allowance is used up. */
  "quota",
  /** Generated, but failed the guardrail (mentioned something not in the facts). */
  "rejected",
  "error",
]);
export type ExplanationStatus = z.infer<typeof ExplanationStatusSchema>;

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

export const ExplanationResponseSchema = z.object({
  status: ExplanationStatusSchema,
  /** Structured explanation (current prompt). */
  parts: ExplanationPartsSchema.optional(),
  /** Plain-text explanation (stored before structured explanations). */
  text: z.string().optional(),
  /** Coached games left this month (D13); null when the instance has no limit. */
  coachedGamesRemaining: count.nullable(),
  /**
   * On a failed explanation ("error" or "rejected"): whether asking again (POST) writes it
   * again. False once it has failed too many times; the facts then stand alone.
   */
  canRetry: z.boolean().optional(),
});
export type ExplanationResponse = z.infer<typeof ExplanationResponseSchema>;

/**
 * What the coach writes about one of the player's moves that no lesson covers (a coach's note):
 * a headline and a short paragraph. The API parses the LLM's output with it.
 */
export const CoachNotePartsSchema = z.object({ headline: explanationPart, note: explanationPart });
export type CoachNoteParts = z.infer<typeof CoachNotePartsSchema>;

/**
 * A coach's note on a move: AI-written, from the evaluations saved with the game, never a
 * verified principle. `moveIndex` is the move's index in the game's `state.moves` (its line being
 * played), and `move` the move there, so a client can tell a note from a game since changed.
 */
export const CoachNoteSchema = CoachNotePartsSchema.extend({ moveIndex: count, move: uci });
export type CoachNote = z.infer<typeof CoachNoteSchema>;

export const GameExplanationStatusSchema = z.enum([
  /** Ready: `lessons` and `notes` hold what the coach wrote (both empty when there was nothing to explain). */
  "ready",
  /** Being written; ask again shortly. */
  "pending",
  /** Not asked for yet. */
  "none",
  /** Every part failed; nothing was charged. `canRegenerate` says whether asking again writes it again. */
  "failed",
  /** The user's monthly allowance is used up, and this game isn't coached this month. */
  "quota",
  /** No AI on this server (no API key configured), or the game isn't finished yet. */
  "unavailable",
]);
export type GameExplanationStatus = z.infer<typeof GameExplanationStatusSchema>;

/** A game's explanation (D18): AI explanations for its lessons that had none, and coach's notes. */
export const GameExplanationResponseSchema = z.object({
  status: GameExplanationStatusSchema,
  /** The lessons it explained, by id: lessons with an explanation of their own aren't here. */
  lessons: z.array(z.object({ lessonId: z.number().int(), parts: ExplanationPartsSchema })),
  /** In the order of the moves. */
  notes: z.array(CoachNoteSchema),
  /** Coached games left this month (D13); null when the instance has no limit. */
  coachedGamesRemaining: count.nullable(),
  /** Whether asking again (POST with `regenerate` once it's ready) writes it again. */
  canRegenerate: z.boolean(),
});
export type GameExplanationResponse = z.infer<typeof GameExplanationResponseSchema>;

/**
 * What a call to the coach's model was for: a lesson's explanation at its reveal (a lesson from
 * features or from diagnosis), or a game's explanation: one of its lessons, or a coach's note.
 */
export const LLM_CALL_KINDS = [
  "lesson_explanation",
  "diagnosis_explanation",
  "game_explanation",
  "coach_note",
] as const;
export type LlmCallKind = (typeof LLM_CALL_KINDS)[number];

/** One call to the coach's model, as it went: kept only for an operator on `DEBUG_USER_IDS`. */
export const LlmCallSchema = z.object({
  id: z.uuid(),
  kind: z.enum(LLM_CALL_KINDS),
  /** The lesson it was about, when it was about one. */
  lessonId: z.number().int().nullable(),
  /** The ply of the move it was about: the lesson's, or the noted move's. */
  ply: z.number().int().nullable(),
  model: z.string(),
  promptVersion: z.number().int(),
  system: z.string(),
  prompt: z.string(),
  /** The model's answer as it came, before any check; null when none came. */
  reply: z.string().nullable(),
  status: z.enum(["ready", "rejected", "error"]),
  error: z.string().nullable(),
  inputTokens: count.nullable(),
  outputTokens: count.nullable(),
  durationMs: count,
  createdAt: instant,
});
export type LlmCall = z.infer<typeof LlmCallSchema>;

/**
 * One of the player's games as an operator debugging the coach sees it (`GET /games/{id}/debug`):
 * the game as saved, its lessons, the explanations stored for it, and the calls to the model it
 * made, newest first.
 */
export const GameDebugResponseSchema = z.object({
  game: z.object({
    id: z.uuid(),
    source: z.enum(GAME_SOURCES),
    mode: z.enum(GAME_MODES),
    finished: z.boolean(),
    opponentRating: z.number().int().nullable(),
    userColour: z.enum(COLOURS),
    startFen: z.string(),
    /** The line being played, in UCI and in SAN. */
    moves: z.array(z.string()),
    san: z.array(z.string()),
    /** The lesson being revealed now, if any. */
    revealLessonId: z.number().int().nullable(),
    stateVersion: count,
    createdAt: instant,
    updatedAt: instant,
  }),
  lessons: z.array(
    z.object({
      id: z.number().int(),
      ply: z.number().int(),
      line: z.number().int(),
      source: z.enum(["features", "diagnosis", "rule"]),
      kind: z.string(),
      status: z.string(),
      /** The move, in SAN. */
      move: z.string(),
      /** A diagnosed lesson's mistake and concept; null for any other. */
      mistake: z.string().nullable(),
      concept: z.string().nullable(),
      /** A features lesson's principle, or a rule lesson's rule id; null for a diagnosed one. */
      principle: z.string().nullable(),
      /** A diagnosed lesson's verified claims, in en-GB, as the model reads them. */
      claims: z.array(z.string()),
      /** A diagnosed lesson's winning chances (%) with the better move and after the move. */
      winBefore: z.number().nullable(),
      winAfter: z.number().nullable(),
    }),
  ),
  explanations: z.array(
    z.object({
      lessonId: z.number().int(),
      status: z.string(),
      model: z.string().nullable(),
      promptVersion: z.number().int(),
      locale: z.string(),
      error: z.string().nullable(),
      attempts: count,
      inputTokens: count.nullable(),
      outputTokens: count.nullable(),
      text: z.string().nullable(),
      updatedAt: instant,
    }),
  ),
  /** The game's explanation (D18), if one was asked for: its lessons and notes as JSON text. */
  gameExplanation: z
    .object({
      status: z.string(),
      model: z.string().nullable(),
      promptVersion: z.number().int(),
      notePromptVersion: z.number().int(),
      locale: z.string(),
      error: z.string().nullable(),
      attempts: count,
      inputTokens: count.nullable(),
      outputTokens: count.nullable(),
      text: z.string(),
      updatedAt: instant,
    })
    .nullable(),
  /** Newest first. */
  calls: z.array(LlmCallSchema),
});
export type GameDebugResponse = z.infer<typeof GameDebugResponseSchema>;

export const MeResponseSchema = z.object({
  user: z.object({ id: z.string(), name: z.string(), email: z.string() }),
  /**
   * The monthly allowance of coached games: games with an AI explanation (D13). `limit` and
   * `remaining` are null when the instance has no limit; `used` is counted all the same.
   */
  coachedGames: z.object({
    enabled: z.boolean(),
    used: count,
    limit: count.nullable(),
    remaining: count.nullable(),
  }),
  /** Whether the user is the instance's admin (the first to sign up, D21). */
  isAdmin: z.boolean(),
  /**
   * Whether the user is an operator on the server's `DEBUG_USER_IDS`, who may see a game's debug
   * sheet (`GET /games/{id}/debug`). Not the admin: a self-hosted instance's admin is its owner.
   */
  canDebug: z.boolean(),
  /**
   * Whether a finished game of the user's has a lesson to practise (not one the user has turned
   * off, rule or concept): the app offers practice only then.
   */
  hasLessons: z.boolean(),
});
export type MeResponse = z.infer<typeof MeResponseSchema>;

/**
 * The rules a player can turn off, by their full id (`pack/id`), in the order the app judges them:
 * the rules of the built-in packs (`apps/web/src/engine/rules.ts`), each pack's in its own order.
 */
export const LESSON_RULES = [
  "chess-teacher/material/hanging_piece",
  "chess-teacher/material/lost_in_exchanges",
  "chess-teacher/material/missed_free_piece",
  "chess-teacher/pieces/bishop_pair_given_up",
  "chess-teacher/opening/early_queen",
  "chess-teacher/opening/same_piece_twice",
  "chess-teacher/opening/castling_delayed",
] as const;
export type LessonRule = (typeof LESSON_RULES)[number];

/**
 * The concepts a diagnosed lesson can name, which a player can turn off, in core's order
 * (`CONCEPT_IDS`; a test in `apps/api` keeps the two the same). Bare ids, so none is ever a rule's.
 */
export const LESSON_CONCEPTS = [
  "hanging_piece",
  "count_attackers",
  "free_material",
  "removed_own_defender",
  "false_defender",
  "greedy_grab",
  "fork",
  "pin",
  "skewer",
  "discovered_attack",
  "opened_line",
  "trapped_piece",
  "in_between_move",
  "remove_the_guard",
  "missed_threat",
  "mate_threat",
  "missed_mate",
  "back_rank",
  "king_in_centre",
  "king_shelter",
  "escape_square",
  "perpetual_check",
  "stalemate",
  "attack_the_king",
  "tempo_attack",
  "lost_time",
  "development",
  "pawn_break",
  "passed_pawn",
  "pawn_weakness",
  "centre_control",
  "rook_activity",
  "bad_placement",
  "key_square",
  "trade_decisions",
  "endgame_knowledge",
] as const;
export type LessonConcept = (typeof LESSON_CONCEPTS)[number];

/** Every lesson a player can turn off: a diagnosed lesson's concept, or a rule's full id. */
export const LESSON_IDS = [...LESSON_CONCEPTS, ...LESSON_RULES] as const;
export type LessonId = (typeof LESSON_IDS)[number];

/**
 * The player's own settings. `disabledLessons`: the lessons (`LESSON_IDS`) that teach nothing in
 * the games they start from now on, each at most once; a game keeps the ones it started with.
 */
export const PlayerSettingsSchema = z.object({
  disabledLessons: z
    .array(z.enum(LESSON_IDS))
    .refine((lessons) => new Set(lessons).size === lessons.length, { error: "each lesson at most once" }),
});
export type PlayerSettings = z.infer<typeof PlayerSettingsSchema>;
export const PlayerSettingsBody = PlayerSettingsSchema;
export type PlayerSettingsBody = PlayerSettings;

/**
 * Who may create an account (D22): anyone, or only an email on the instance's allowlist (or its
 * first account, whoever it is). Existing accounts sign in either way.
 */
export const SIGNUP_MODES = ["open", "invite_only"] as const;
export type SignupMode = (typeof SIGNUP_MODES)[number];

export const ConfigResponseSchema = z.object({
  googleEnabled: z.boolean(),
  llmEnabled: z.boolean(),
  /** Who may create an account; the list itself is never public. */
  signupMode: z.enum(SIGNUP_MODES),
});
export type ConfigResponse = z.infer<typeof ConfigResponseSchema>;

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
  /** The coach failed to write a game's explanation again: the one it had is kept. */
  "coach_failed",
  /**
   * Signed in, but not allowed: an admin's route asked by someone else, or a game's debug sheet by
   * someone not on `DEBUG_USER_IDS`.
   */
  "forbidden",
  /**
   * The coach's provider or address changed with no API key sent: the stored key is only ever
   * sent where it was saved for, so it must be entered again (D21).
   */
  "llm_key_required",
  /**
   * The instance is invite-only and the email isn't on its allowlist (D22). Better Auth's own
   * error for sign-up by email, and the `error` query of the page a refused Google sign-up is
   * sent back to: never a response of the routes below /api apart from /api/auth.
   */
  "signup_closed",
  /**
   * Open sign-ups with no monthly limit would let anyone spend the instance's key (D22): set a
   * limit first.
   */
  "open_signups_need_a_cap",
  /** No monthly limit needs invite-only sign-ups, for the same reason (D22): switch to invite-only first. */
  "unlimited_needs_invite_only",
  /** None of the allowlist entries sent is an email address or a domain written `@club.org`. */
  "allowlist_entry_invalid",
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export const ApiErrorSchema = z.object({
  error: z.enum(API_ERROR_CODES),
  /** For "conflict": the version currently on the server. */
  stateVersion: count.optional(),
  /** For "already_imported": the game it was imported as. */
  gameId: z.uuid().optional(),
  /** For "upstream_rate_limited": how long to wait, when the site said. */
  retryAfterSeconds: count.optional(),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

/** Asking for an AI explanation: the player's locale, which it's written in (BCP 47, e.g. en-GB). */
export const ExplanationBody = z.object({ locale: z.string().max(35) });
export type ExplanationBody = z.infer<typeof ExplanationBody>;

/**
 * Asking for a game's explanation: the locale it's written in, as `ExplanationBody`, and whether
 * to write a ready one again (otherwise the stored one is returned).
 */
export const GameExplanationBody = z.object({
  locale: z.string().max(35),
  regenerate: z.boolean().optional(),
});
export type GameExplanationBody = z.infer<typeof GameExplanationBody>;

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
export const PrincipleSourceSchema = z.enum(["features", "diagnosis", "rule"]);
export type PrincipleSource = z.infer<typeof PrincipleSourceSchema>;

export const PrincipleProgressSchema = z.object({
  source: PrincipleSourceSchema,
  /**
   * A principle or concept id from the core, or a rule's full id. The client shows a
   * principle's or concept's title from its catalogue, in the player's locale.
   */
  id: z.string(),
  /**
   * A rule's title by locale (en-GB always), from its pack as the newest lesson on it was
   * taught: the client has no catalogue entry for a rule. Plain text. Only for a rule.
   */
  title: z.record(z.string(), z.string()).optional(),
  /** Lessons about this principle across the recent games. */
  lessons: count,
  /** The user fixed the weakness before it cost them. */
  fixed: count,
  /** Of the games counted, how many of the most recent 5 had a lesson on this. */
  recentGames: count,
});
export type PrincipleProgress = z.infer<typeof PrincipleProgressSchema>;

/**
 * A game on the progress page's trend: how many points of winning chances the player's moves
 * lost on average, by their verdicts (core's `gameLoss`).
 */
export const TrendGameSchema = z.object({
  id: z.uuid(),
  /** An imported game was never rewound, undone or taught in, so those figures mean nothing for it. */
  source: z.enum(GAME_SOURCES),
  /** The game's date, as its list orders it: `playedAt` when there is one, otherwise `updatedAt`. */
  date: instant,
  /** How it ended for the player, as its list shows it. */
  outcome: GameOutcomeSchema.nullable(),
  opponentRating: z.number().int().nullable(),
  /** Points of winning chances lost per move judged, 0 when every move was the engine's choice. */
  loss: z.number().min(0),
  /** Times the player rewound to before a lesson's mistake (core's `rewindsOf`). */
  rewinds: count,
  /** Times the player took a move back; null for a game saved before they were counted (version 17). */
  takebacks: count.nullable(),
  /** Lessons shown during the game, as its review lists them. */
  lessons: count,
  /** Lessons the player fixed before they cost them. */
  lessonsFixed: count,
  /**
   * `loss` with the player's moves that going back undid (core's `gameLossWithUndone`); null for
   * a game saved before those moves' losses were kept (version 17).
   */
  lossWithUndone: z.number().min(0).nullable(),
});
export type TrendGame = z.infer<typeof TrendGameSchema>;

/**
 * Games counted on the progress page and on a principle's page unless they are zoomed: the most
 * recent ones, so progress reflects how the player plays now. Practice always draws on these.
 */
export const PROGRESS_GAMES = 50;

/** How many of the most recent games those pages can be zoomed to, fewest first. */
export const PROGRESS_GAMES_STEPS = [10, 20, PROGRESS_GAMES, 100, 200] as const;
export type ProgressGames = (typeof PROGRESS_GAMES_STEPS)[number];

/** How many of the most recent games to count: one of the zoom's steps, `PROGRESS_GAMES` when left out. */
export const ProgressQuery = z.object({
  games: z
    // A query's value is text; an empty one becomes 0, which is no step.
    .preprocess((v) => (typeof v === "string" ? Number(v) : v), z.literal(PROGRESS_GAMES_STEPS))
    .default(PROGRESS_GAMES),
});
export type ProgressQuery = z.infer<typeof ProgressQuery>;

export const ProgressResponseSchema = z.object({
  /** Games counted (the most recent ones). */
  games: count,
  lessons: count,
  principles: z.array(PrincipleProgressSchema),
  /**
   * Of the games counted, the finished ones with an average loss, oldest first: only games saved
   * with best lines (version 12 on) have one, and only when a move of theirs was judged.
   */
  trend: z.object({ games: z.array(TrendGameSchema) }),
});
export type ProgressResponse = z.infer<typeof ProgressResponseSchema>;

/**
 * The core's `Lesson`, brought up to date by the server. The contract doesn't depend on the
 * core, so only its id is typed here; the client reads it as a `Lesson`, as it reads a saved
 * game's state. A plain object, not a loose one, so the core's lesson interfaces (which have no
 * index signature) can be sent as it; its other fields are still sent.
 */
const sentLesson = z.object({ id: z.number().int() });

/** One lesson on a principle's page. */
export const PrincipleLessonSchema = z.object({
  lesson: sentLesson,
  /** The moves really played from the mistake on (core's `playedLine`), for its futures. */
  played: z.array(uci),
  /** False for a lesson in an earlier try: a line the player went back from. */
  onGameLine: z.boolean(),
});
export type PrincipleLesson = z.infer<typeof PrincipleLessonSchema>;

/** A game with lessons on a principle, and those lessons in the order its review lists them. */
export const PrincipleGameSchema = z.object({
  game: GameSummarySchema,
  lessons: z.array(PrincipleLessonSchema),
  /**
   * The lessons the game had turned off (core's `TeachingConfig.disabledLessons`), as its state
   * has them: a concept among them that the coach chose isn't shown.
   */
  disabledLessons: z.array(z.string()),
});
export type PrincipleGame = z.infer<typeof PrincipleGameSchema>;

/** A game's lessons on a principle, counted as on the progress page. */
export const PrincipleGameCountSchema = z.object({
  id: z.uuid(),
  /** The game's date, as in `TrendGameSchema`. */
  date: instant,
  /** How it ended for the player, as its list shows it; null while it is being played. */
  outcome: GameOutcomeSchema.nullable(),
  count,
});
export type PrincipleGameCount = z.infer<typeof PrincipleGameCountSchema>;

/** One principle or concept across the user's recent games, for its own page. */
export const PrincipleDetailResponseSchema = z.object({
  /** Games counted (the most recent ones), as on the progress page. */
  games: count,
  /** Its counts, as on the progress page; null when none of the games counted has a lesson on it. */
  progress: PrincipleProgressSchema.nullable(),
  /** The games with a lesson on it, newest first. */
  occurrences: z.array(PrincipleGameSchema),
  /** Every game counted, oldest first, with how many lessons on it the game has (0 included). */
  perGame: z.array(PrincipleGameCountSchema),
});
export type PrincipleDetailResponse = z.infer<typeof PrincipleDetailResponseSchema>;

/**
 * One position to practise: the position before one of the user's past mistakes, where they
 * look for a better move (core's practice.ts).
 */
export const PracticeItemSchema = z.object({
  /** The practice item's id, for reporting how it went. */
  id: z.uuid(),
  gameId: z.uuid(),
  /**
   * The core's `Lesson`, as on a principle's page. The client keeps its title, the move played
   * and the better move hidden until the answer.
   */
  lesson: sentLesson,
  /**
   * The game's start and its moves up to the lesson's position (core's `PracticeHistory`), so a
   * rule can judge an answer as a move in its game. Null when the save doesn't lead there.
   */
  history: z.object({ start: z.string(), moves: z.array(uci) }).nullable(),
});
export type PracticeItem = z.infer<typeof PracticeItemSchema>;

/**
 * What a practice session is on: with a `source` and `id`, one lesson, identified as on its
 * progress page (`PrincipleSource`); with neither, all of them, mixed. One without the other is
 * refused. An id no lesson of the player's has matches no positions.
 */
export const PracticeQuery = z
  .object({
    source: PrincipleSourceSchema.optional(),
    // As long as a rule's id may be (`isRuleId`).
    id: z.string().min(1).max(200).optional(),
  })
  .refine((q) => (q.source === undefined) === (q.id === undefined), {
    message: "a lesson needs both its source and its id",
  });
export type PracticeQuery = z.infer<typeof PracticeQuery>;

export const PracticeResponseSchema = z.object({
  /** A session's positions, due now: mixed across principles, or one lesson's. Empty when none is due. */
  items: z.array(PracticeItemSchema),
  /**
   * Positions the user can practise at all: lessons from their recent finished games, or those of
   * the lesson asked for (`PracticeQuery`), as `nextDue` is.
   */
  positions: count,
  /** When the next position not in `items` is due, or null when none is waiting. */
  nextDue: instant.nullable(),
});
export type PracticeResponse = z.infer<typeof PracticeResponseSchema>;

/** What there is to practise, without starting a session. */
export const PracticeSummaryResponseSchema = z.object({
  /** Positions due now, across every lesson: those never offered yet are due. */
  due: count,
});
export type PracticeSummaryResponse = z.infer<typeof PracticeSummaryResponseSchema>;

/** How an exercise went (core's `PracticeResult`). */
export const PracticeResultBody = z.object({ result: z.enum(["first_try", "second_try", "missed"]) });
export type PracticeResultBody = z.infer<typeof PracticeResultBody>;

export const PracticeResultResponseSchema = z.object({
  /** When the position comes back. */
  dueAt: instant,
});
export type PracticeResultResponse = z.infer<typeof PracticeResultResponseSchema>;

/**
 * Who serves the coach's model: Anthropic, through its own API, or a preset of a server that
 * speaks OpenAI's chat completions. "openai" is also any such server at a base URL of its own.
 */
export const LLM_PROVIDERS = ["anthropic", "openai", "openrouter", "ollama"] as const;
export type LlmProvider = (typeof LLM_PROVIDERS)[number];
/** The providers that speak OpenAI's chat completions, at a base URL. */
export type OpenAiCompatibleProvider = Exclude<LlmProvider, "anthropic">;

/** Where each OpenAI-compatible provider's requests go when no base URL is given. */
export const LLM_DEFAULT_BASE_URLS: Record<OpenAiCompatibleProvider, string> = {
  openai: "https://api.openai.com/v1",
  openrouter: "https://openrouter.ai/api/v1",
  ollama: "http://localhost:11434/v1",
};

/**
 * Whether a provider's model needs an API key: Ollama never; "openai" only at OpenAI's own API,
 * written out or not, as a server at a base URL of its own (LM Studio, vLLM) may need none;
 * Anthropic and OpenRouter always.
 */
export function llmKeyRequired(provider: LlmProvider, baseUrl: string | null | undefined): boolean {
  if (provider === "ollama") return false;
  if (provider !== "openai") return true;
  const url = baseUrl?.trim().replace(/\/+$/, "");
  return !url || url === LLM_DEFAULT_BASE_URLS.openai;
}

/**
 * The coach's model an admin sets for the instance (D21). `baseUrl` is for the OpenAI-compatible
 * providers only (unset: the provider's default, `LLM_DEFAULT_BASE_URLS`); it is the admin's to
 * choose, so a server on the admin's own network (Ollama on localhost) is allowed. `apiKey` left
 * out keeps the key stored; given, it replaces it.
 */
export const LlmSettingsBody = z.object({
  provider: z.enum(LLM_PROVIDERS),
  model: z.string().trim().min(1).max(200),
  baseUrl: z
    .url({ protocol: /^https?$/ })
    .max(500)
    .optional(),
  apiKey: z.string().trim().min(1).max(1000).optional(),
});
export type LlmSettingsBody = z.infer<typeof LlmSettingsBody>;

/** Where to list a coach's models before saving: as `LlmSettingsBody`, with no model. */
export const LlmModelsBody = LlmSettingsBody.omit({ model: true });
export type LlmModelsBody = z.infer<typeof LlmModelsBody>;

/** The most coached games a month an admin may allow each player, short of no limit. */
export const COACHED_GAMES_MAX = 100_000;

/** The instance's monthly allowance of coached games per player: null for no limit. */
export const CoachedGamesSettingsBody = z.object({
  limit: z.number().int().min(0).max(COACHED_GAMES_MAX).nullable(),
});
export type CoachedGamesSettingsBody = z.infer<typeof CoachedGamesSettingsBody>;

/**
 * The instance's settings, as its admin sees them. The API key is never sent: only whether one
 * is set, its last four characters, and whether the server can still read it.
 */
export const InstanceSettingsResponseSchema = z.object({
  llm: z.object({
    /** Whether the admin's settings make a model ("db"), or none yet ("none"): the coach is off then. */
    source: z.enum(["db", "none"]),
    provider: z.enum(LLM_PROVIDERS).nullable(),
    model: z.string().nullable(),
    baseUrl: z.string().nullable(),
    keySet: z.boolean(),
    /** The stored key's last four characters. */
    keyHint: z.string().nullable(),
    /** False when a stored key can't be decrypted (the secret changed): it must be entered again. */
    keyReadable: z.boolean(),
    /**
     * The key is encrypted with the public development secret (no LLM_SETTINGS_SECRET and no
     * BETTER_AUTH_SECRET): anyone with the database can read it.
     */
    secretIsDefault: z.boolean(),
  }),
  coachedGames: z.object({
    /** Per player per month, as in effect; null for no limit. */
    limit: count.nullable(),
    unlimited: z.boolean(),
  }),
  signup: z.object({
    /** Who may create an account. */
    mode: z.enum(SIGNUP_MODES),
    /** Entries on the allowlist, used only while sign-ups are invite-only. */
    allowlistCount: count,
  }),
});
export type InstanceSettingsResponse = z.infer<typeof InstanceSettingsResponseSchema>;

/** Who may create an account on the instance (D22). */
export const SignupSettingsBody = z.object({ mode: z.enum(SIGNUP_MODES) });
export type SignupSettingsBody = z.infer<typeof SignupSettingsBody>;

/** The most entries an allowlist holds, and the most one request adds. */
export const ALLOWLIST_MAX_ENTRIES = 1000;
export const ALLOWLIST_PER_REQUEST = 50;

/**
 * Entries for the allowlist, as the admin typed them: one, or several separated by commas,
 * semicolons, spaces or new lines (`allowlistEntriesOf`), at most `ALLOWLIST_PER_REQUEST`.
 */
export const AllowlistAddBody = z.object({ entry: z.string().max(20_000) });
export type AllowlistAddBody = z.infer<typeof AllowlistAddBody>;

export const ALLOWLIST_KINDS = ["email", "domain"] as const;
export type AllowlistKind = (typeof ALLOWLIST_KINDS)[number];

/** An email address, or a whole domain written `@club.org`, lower-case. */
export const AllowlistEntrySchema = z.object({
  id: z.uuid(),
  entry: z.string(),
  kind: z.enum(ALLOWLIST_KINDS),
  createdAt: instant,
});
export type AllowlistEntry = z.infer<typeof AllowlistEntrySchema>;

export const AllowlistResponseSchema = z.object({ entries: z.array(AllowlistEntrySchema) });
export type AllowlistResponse = z.infer<typeof AllowlistResponseSchema>;

/** Why an entry sent wasn't added: listed already, not an address or a domain, or the list is full. */
export const ALLOWLIST_SKIP_REASONS = ["duplicate", "invalid", "list_full"] as const;
export type AllowlistSkipReason = (typeof ALLOWLIST_SKIP_REASONS)[number];

export const AllowlistAddResponseSchema = z.object({
  added: z.array(AllowlistEntrySchema),
  /** Each entry not added, as sent, and why. */
  skipped: z.array(z.object({ entry: z.string(), reason: z.enum(ALLOWLIST_SKIP_REASONS) })),
});
export type AllowlistAddResponse = z.infer<typeof AllowlistAddResponseSchema>;

/** The entries in what the admin typed: separated by commas, semicolons or white space. */
export const allowlistEntriesOf = (text: string): string[] => text.split(/[\s,;]+/).filter(Boolean);

/** A host name of two labels or more, each of letters, digits and inner hyphens. */
const DOMAIN =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
/**
 * An address's part before the @, as RFC 5322's dot-atom allows it, with no quoting, and without
 * `*` and `?`, which would read as a wildcard the list doesn't have.
 */
const LOCAL_PART = /^[a-z0-9!#$%&'+/=^_`{|}~-]+(?:\.[a-z0-9!#$%&'+/=^_`{|}~-]+)*$/;

/**
 * An allowlist entry as stored: trimmed and lower-case, a full address (`friend@example.com`)
 * or a whole domain (`@club.org`, which matches that domain alone, not its subdomains); null for
 * anything else.
 */
export function allowlistEntryOf(text: string): { entry: string; kind: AllowlistKind } | null {
  const entry = text.trim().toLowerCase();
  if (entry.length > 254) return null;
  const at = entry.lastIndexOf("@");
  const local = entry.slice(0, at);
  if (at < 0 || !DOMAIN.test(entry.slice(at + 1))) return null;
  if (at === 0) return { entry, kind: "domain" };
  return local.length <= 64 && LOCAL_PART.test(local) ? { entry, kind: "email" } : null;
}

/**
 * Why a coach's provider didn't do what it was asked: it rejected the key, it is limiting requests,
 * it answered with another HTTP status, or it gave no answer.
 */
const LlmFailureSchema = z.object({
  ok: z.literal(false),
  error: z.enum(["authentication", "rate_limited", "status", "unreachable"]),
  /** For "status": the HTTP status the provider answered with. */
  status: count.optional(),
});
export type LlmFailure = z.infer<typeof LlmFailureSchema>;

/**
 * Trying a coach's model with one small request, without saving it: the model that answered, or
 * why it failed.
 */
export const LlmTestResponseSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), model: z.string() }),
  LlmFailureSchema,
]);
export type LlmTestResponse = z.infer<typeof LlmTestResponseSchema>;

/**
 * The ids of the models a provider offers, for the admin to choose from, or why they couldn't be
 * listed, in the codes trying a model uses (`LlmFailureSchema`).
 */
export const LlmModelsResponseSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), models: z.array(z.string()) }),
  LlmFailureSchema,
]);
export type LlmModelsResponse = z.infer<typeof LlmModelsResponseSchema>;
