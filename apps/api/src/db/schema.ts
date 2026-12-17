/**
 * Database schema. The first four tables are Better Auth's (names and columns as it
 * expects); the rest are the app's.
 */

import type {
  CoachNote,
  GameExplanationResponse,
  GameMode,
  GameOutcome,
  GameSource,
  AllowlistKind,
  LlmCallKind,
  LlmProvider,
  PlayerService,
  SignupMode,
} from "@chess-teacher/contract";
import { sql, type SQL } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  doublePrecision,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

// ---------------------------------------------------------------- Better Auth

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  /**
   * The app's, not Better Auth's: the lessons (`LESSON_IDS`: concepts and rules' full ids) that
   * teach the player nothing in the games they start (`/me/settings`). The lessons turned off, so
   * one added later is on. An id the app no longer has may be kept; reading it leaves it out.
   */
  disabledLessons: text("disabled_lessons")
    .array()
    .$type<string[]>()
    .notNull()
    .default(sql`'{}'::text[]`),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at").notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index("session_user_idx").on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at"),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("account_user_idx").on(t.userId)],
);

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// ---------------------------------------------------------------- app

/**
 * One row per game; `state` is the core's SessionState as JSON (architecture D10). A game is
 * played here or imported (`source`); an import is made once per player and `externalId`,
 * from whichever source. `externalId` is the client's hash of the game's start and moves, the
 * same from any source (never a site's own game id), so a second import of the game from
 * another site is refused; null for a game played here, or an import sent without one.
 * Games are listed, and counted in progress, by their date (`gameDate`).
 */
export const games = pgTable(
  "games",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    source: text("source").$type<GameSource>().notNull().default("played"),
    /**
     * How the game is played, as its state's `mode` says when it is created; it never changes.
     * A test game counts towards neither progress nor practice. Kept so the server reads its own
     * record of it, not what a request says, and so a list can be narrowed to it.
     */
    mode: text("mode").$type<GameMode>().notNull().default("standard"),
    externalId: text("external_id"),
    state: jsonb("state").notNull(),
    stateVersion: integer("state_version").notNull().default(1),
    /** Null only for an imported game whose source gave no rating. */
    opponentRating: integer("opponent_rating"),
    reveal: jsonb("reveal"),
    finished: boolean("finished").notNull().default(false),
    /**
     * How a finished game ended (core's `gameOutcome`), kept so a list can be narrowed to it.
     * Null while the game is unfinished, and for a game finished before it was kept, until a
     * list narrowed by outcome is first read (`fillOutcomes` in app.ts).
     */
    outcome: text("outcome").$type<GameOutcome>(),
    /**
     * The opening the game played, as the opening table names it (core's `identifyOpening`),
     * worked out from the moves on every save. Null for a game the table names no opening for,
     * one set up from a position, or one saved before it was kept: those are left alone.
     */
    opening: text("opening"),
    /**
     * The opening's family, the part of its name before any ":" ("Sicilian Defense" for
     * "Sicilian Defense: Najdorf Variation"), so a list narrowed to a family holds its variations.
     */
    openingFamily: text("opening_family").generatedAlwaysAs(
      (): SQL => sql`split_part(${games.opening}, ':', 1)`,
    ),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
    /** When an imported game was played, as its source says; null for a game played here. */
    playedAt: timestamp("played_at", { withTimezone: true }),
    /** False when `playedAt` is only a day, held at midnight UTC. */
    playedTimeKnown: boolean("played_time_known").notNull().default(false),
    /**
     * An imported game's PGN as the client sent it, kept as an archive and never sent back.
     * Unverified: it may not match `state`, so whatever reads it parses it again as untrusted
     * text. Null for a game played here, and for an import from before it was kept or too long
     * to keep.
     */
    pgn: text("pgn"),
  },
  (t) => [
    index("games_user_date_idx").on(t.userId, gameDateOf(t)),
    // One import per player and game, whichever source it came from (a paste, or a site).
    uniqueIndex("games_user_external_idx")
      .on(t.userId, t.externalId)
      .where(sql`${t.externalId} is not null`),
  ],
);

/**
 * A game's date: when it was played for an import whose source says, otherwise when it was last
 * played here. `updated_at` holds UTC without a zone; read as UTC, the expression is the same in
 * every session, as an index's must be.
 */
function gameDateOf(t: { playedAt: AnyPgColumn; updatedAt: AnyPgColumn }): SQL {
  return sql`coalesce(${t.playedAt}, ${t.updatedAt} at time zone 'UTC')`;
}

export const gameDate = gameDateOf(games);

/**
 * A game as the app reads it: every column but its PGN, which is kept only as an archive, and its
 * opening's family, which only narrows lists.
 */
export type GameRow = Omit<typeof games.$inferSelect, "pgn" | "openingFamily">;

/**
 * The columns a read of games selects, so none loads a PGN of up to `IMPORTED_PGN_MAX`
 * characters that nothing reads. A column added to `games` fails here until it is listed, or
 * left out of `GameRow` as the PGN is.
 */
export const gameColumns = {
  id: games.id,
  userId: games.userId,
  source: games.source,
  mode: games.mode,
  externalId: games.externalId,
  state: games.state,
  stateVersion: games.stateVersion,
  opponentRating: games.opponentRating,
  reveal: games.reveal,
  finished: games.finished,
  outcome: games.outcome,
  opening: games.opening,
  createdAt: games.createdAt,
  updatedAt: games.updatedAt,
  playedAt: games.playedAt,
  playedTimeKnown: games.playedTimeKnown,
} satisfies Record<keyof GameRow, AnyPgColumn>;

/**
 * Names the player played under on another site (a game's White or Black), remembered from the
 * games they import so their side in the next is chosen for them. Told apart regardless of case.
 */
export const playerNames = pgTable(
  "player_names",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    service: text("service").$type<PlayerService>().notNull(),
    name: text("name").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("player_names_user_service_name_idx").on(t.userId, t.service, sql`lower(${t.name})`)],
);

/** LLM explanations, one per lesson. Also the record of what each explanation cost. */
export const explanations = pgTable(
  "explanations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    gameId: uuid("game_id")
      .notNull()
      .references(() => games.id, { onDelete: "cascade" }),
    lessonId: integer("lesson_id").notNull(),
    status: text("status").notNull(), // pending | ready | rejected | error
    model: text("model"),
    promptVersion: integer("prompt_version").notNull(),
    /** The locale the explanation is written in (BCP 47). */
    locale: text("locale").notNull().default("en-GB"),
    text: text("text"),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    costUsd: doublePrecision("cost_usd"),
    error: text("error"),
    /** How many times it has been generated: a failed one is tried again, up to a limit. */
    attempts: integer("attempts").notNull().default(1),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("explanations_game_lesson_idx").on(t.gameId, t.lessonId)],
);

/**
 * A game's explanation (D18), one per game: the AI explanations it wrote for the game's lessons
 * that had none, and its coach's notes, with what they cost all told. Written in the locale first
 * asked for; regenerating writes it again, up to a limit (`attempts`).
 */
export const gameExplanations = pgTable(
  "game_explanations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    gameId: uuid("game_id")
      .notNull()
      .references(() => games.id, { onDelete: "cascade" }),
    status: text("status").$type<"pending" | "ready" | "failed">().notNull(),
    /** The lesson prompts' version (explain.ts), and the notes' (game-explanation.ts). */
    promptVersion: integer("prompt_version").notNull(),
    notePromptVersion: integer("note_prompt_version").notNull(),
    locale: text("locale").notNull(),
    lessons: jsonb("lessons").$type<GameExplanationResponse["lessons"]>().notNull().default([]),
    notes: jsonb("notes").$type<CoachNote[]>().notNull().default([]),
    model: text("model"),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    costUsd: doublePrecision("cost_usd"),
    /** Why the calls that failed did, one per line. */
    error: text("error"),
    /** How many times it has been written: the first, retries of a failed one, and regenerations. */
    attempts: integer("attempts").notNull().default(1),
    /**
     * While it's being written: when the writing took the game's place in the user's allowance,
     * which is given back if nothing gets written. Null when the place was the game's already.
     * Kept on the row, not by the request, as a request that takes over a stalled one inherits it.
     */
    reservedAt: timestamp("reserved_at"),
    /**
     * While it's being written: whether it was ready before, so it is kept as ready if the writing
     * is given up on. Its content can't say: a ready one can have nothing in it.
     */
    wasReady: boolean("was_ready").notNull().default(false),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("game_explanations_game_idx").on(t.gameId)],
);

/**
 * Every call to the coach's model for an operator on DEBUG_USER_IDS, as it went: what it was
 * asked and what it answered, kept for the game's debug sheet (`GET /games/:id/debug`). Nothing
 * is kept for anyone else. A row older than `LLM_CALL_DAYS` is never shown, and is deleted when
 * calls are next kept or a debug sheet is opened.
 */
export const llmCalls = pgTable(
  "llm_calls",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    gameId: uuid("game_id")
      .notNull()
      .references(() => games.id, { onDelete: "cascade" }),
    kind: text("kind").$type<LlmCallKind>().notNull(),
    lessonId: integer("lesson_id"),
    ply: integer("ply"),
    model: text("model").notNull(),
    promptVersion: integer("prompt_version").notNull(),
    system: text("system").notNull(),
    prompt: text("prompt").notNull(),
    /** The model's answer as it came, before any check; null when none came. */
    reply: text("reply"),
    status: text("status").$type<"ready" | "rejected" | "error">().notNull(),
    error: text("error"),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    durationMs: integer("duration_ms").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("llm_calls_game_created_idx").on(t.gameId, t.createdAt),
    index("llm_calls_created_idx").on(t.createdAt),
  ],
);

/**
 * Coached games, the unit of the monthly allowance (D13): a game is coached in a month when
 * its first AI explanation of that month is written. The game id has no foreign key, so
 * deleting a game doesn't give its allowance back.
 */
export const coachedGames = pgTable(
  "coached_games",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    period: text("period").notNull(), // "2026-11"
    gameId: uuid("game_id").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.period, t.gameId] })],
);

/** "Did this lesson make sense?" ratings, for measuring and improving lesson quality. */
export const lessonFeedback = pgTable(
  "lesson_feedback",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    gameId: uuid("game_id")
      .notNull()
      .references(() => games.id, { onDelete: "cascade" }),
    lessonId: integer("lesson_id").notNull(),
    /** 1 = made sense, -1 = didn't. */
    rating: integer("rating").notNull(),
    comment: text("comment"),
    /** Copied from the lesson, so ratings can be analysed by feature without unpacking games. */
    feature: text("feature").notNull(),
    /** Null for a diagnosed lesson with no concept: it teaches no principle. */
    principle: text("principle"),
    kind: text("kind").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("lesson_feedback_game_lesson_idx").on(t.gameId, t.lessonId)],
);

/**
 * Practice (docs/lesson-core-design.md §4.6): one row per lesson the user has been offered to
 * practise, made when it is first offered, with when it comes back (core's `schedulePractice`).
 * The lesson itself stays in its game's state; deleting the game deletes the row.
 */
export const practiceItems = pgTable(
  "practice_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    gameId: uuid("game_id")
      .notNull()
      .references(() => games.id, { onDelete: "cascade" }),
    lessonId: integer("lesson_id").notNull(),
    /** Days it waited last time: 0 when new or just missed. */
    intervalDays: integer("interval_days").notNull().default(0),
    dueAt: timestamp("due_at").notNull(),
    /** How often it has been practised, and how often solved at the first try. */
    attempts: integer("attempts").notNull().default(0),
    firstTry: integer("first_try").notNull().default(0),
    lastResult: text("last_result"), // first_try | second_try | missed
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("practice_items_game_lesson_idx").on(t.gameId, t.lessonId),
    index("practice_items_user_due_idx").on(t.userId, t.dueAt),
  ],
);

/**
 * The instance's own settings (D21): one row, `id` "instance". Who its admin is (the first user to
 * sign up), and the coach's model and the coached games allowance the admin sets, the only place
 * either is set (D23). The API key is stored encrypted (`secret-box.ts`).
 */
export const instanceSettings = pgTable(
  "instance_settings",
  {
    id: text("id").primaryKey().default("instance"),
    adminUserId: text("admin_user_id").references(() => user.id, { onDelete: "set null" }),
    llmProvider: text("llm_provider").$type<LlmProvider>(),
    llmModel: text("llm_model"),
    llmBaseUrl: text("llm_base_url"),
    llmApiKeyEnc: text("llm_api_key_enc"),
    coachedGamesPerMonth: integer("coached_games_per_month"),
    coachedGamesUnlimited: boolean("coached_games_unlimited").notNull().default(false),
    /**
     * Who may create an account (D22). The migration that added it made it "open" on an instance
     * that had users, and "invite_only", with no limit on coached games, on one that had none.
     */
    signupMode: text("signup_mode").$type<SignupMode>().notNull().default("invite_only"),
    /**
     * When a sign-up last claimed the first account of an invite-only instance that has none: a
     * second one at the same moment finds it claimed (`claimFirstAccount`).
     */
    firstAccountClaimedAt: timestamp("first_account_claimed_at"),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check("instance_settings_singleton", sql`${t.id} = 'instance'`),
    // The rule (D22): open sign-ups never go with no limit. The writers keep it in their updates
    // (`saveSignupMode`, `saveCoachedGamesLimit`); this refuses any other write that would break it.
    check(
      "instance_settings_open_signups_have_a_cap",
      sql`not (${t.signupMode} = 'open' and ${t.coachedGamesUnlimited})`,
    ),
  ],
);

/** Who may create an account while sign-ups are invite-only (D22): an email, or a whole domain. */
export const signupAllowlist = pgTable("signup_allowlist", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Lower-case: `friend@example.com`, or `@club.org` for every address at that domain. */
  entry: text("entry").notNull().unique(),
  kind: text("kind").$type<AllowlistKind>().notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  addedBy: text("added_by").references(() => user.id, { onDelete: "set null" }),
});
