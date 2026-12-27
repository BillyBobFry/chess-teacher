/**
 * The API as an OpenAPI 3.1 document, generated from the contract's schemas and a hand-written
 * table of routes (D9), for clients that don't run TypeScript. `docs/spec/openapi.json` is its
 * output (`pnpm --filter @chess-teacher/contract openapi`). The table is checked against the
 * API's real routes by `apps/api/test/openapi-routes.test.ts`.
 */

import { z } from "zod";
import {
  ALLOWLIST_MAX_ENTRIES,
  ALLOWLIST_PER_REQUEST,
  AllowlistAddBody,
  AllowlistAddResponseSchema,
  AllowlistEntrySchema,
  AllowlistResponseSchema,
  ApiErrorSchema,
  CheckImportedBody,
  CoachedGamesSettingsBody,
  CheckImportedResponseSchema,
  CoachNoteSchema,
  ConfigResponseSchema,
  CreateGameBody,
  ExplanationBody,
  ExplanationPartsSchema,
  ExplanationResponseSchema,
  ExplanationStatusSchema,
  FeedbackBody,
  FetchGamesBody,
  FetchGamesResponseSchema,
  GameExplanationBody,
  GameExplanationResponseSchema,
  GameExplanationStatusSchema,
  GameDebugResponseSchema,
  GameOutcomeSchema,
  GamesQuery,
  GameRecordSchema,
  GameSummarySchema,
  InstanceSettingsResponseSchema,
  LISTED_OPENING_FAMILIES,
  LLM_DEFAULT_BASE_URLS,
  LlmModelsBody,
  LlmModelsResponseSchema,
  LlmSettingsBody,
  LlmTestResponseSchema,
  MeResponseSchema,
  OkResponseSchema,
  OpeningFamiliesResponseSchema,
  PlayerNameBody,
  PlayerNamesResponseSchema,
  PlayerSettingsBody,
  PlayerSettingsSchema,
  PracticeItemSchema,
  PracticeQuery,
  PracticeResponseSchema,
  PracticeResultBody,
  PracticeResultResponseSchema,
  PracticeSummaryResponseSchema,
  PrincipleDetailResponseSchema,
  PrincipleGameCountSchema,
  PrincipleGameSchema,
  PrincipleLessonSchema,
  PrincipleProgressSchema,
  PrincipleSourceSchema,
  PROGRESS_GAMES,
  ProgressQuery,
  ProgressResponseSchema,
  RememberPlayerNameResponseSchema,
  RevealSchema,
  SaveGameBody,
  SaveGameResponseSchema,
  SessionStateSchema,
  SignupSettingsBody,
  TrendGameSchema,
  type ApiErrorCode,
} from "./index.ts";

/** The contract package's version (its package.json): nothing versions the API apart from it yet. */
export const API_VERSION = "0.1.0";

type Schema = z.core.JSONSchema.JSONSchema;

// `.refine` checks have no JSON Schema form, so the conversion drops them: each component that
// loses one says so in its description, in words.
const RULE_LESSON =
  'A lesson whose `source` is "rule" must also carry `rule`, its rule\'s full id (lower-case `pack/id`, at most 200 ' +
  "characters), and `text`, its title (1 to 80 characters) and text (1 to 600) by locale, with en-GB " +
  "among at most 16 locales.";

/**
 * Request bodies, and the queries a route validates, by the name the contract exports them
 * under: as a client sends them.
 */
const BODIES = {
  GamesQuery,
  CreateGameBody,
  SaveGameBody,
  CheckImportedBody,
  FetchGamesBody,
  PlayerNameBody,
  PlayerSettingsBody,
  ProgressQuery,
  PracticeQuery,
  PracticeResultBody,
  ExplanationBody,
  GameExplanationBody,
  FeedbackBody,
  LlmSettingsBody,
  LlmModelsBody,
  CoachedGamesSettingsBody,
  SignupSettingsBody,
  AllowlistAddBody,
} as const;
export type BodyName = keyof typeof BODIES;

/** The OpenAI-compatible providers' default base URLs, as a body's note lists them. */
const presets = Object.entries(LLM_DEFAULT_BASE_URLS)
  .map(([provider, url]) => `"${provider}": \`${url}\``)
  .join(", ");

const BODY_NOTES: Partial<Record<string, string>> = {
  CreateGameBody:
    "A game played here, or an imported one. An imported game's `playedAt` is in the year 1000 or later; " +
    "the server keeps it undated when it is more than a day ahead of the server's clock.",
  FetchGamesBody:
    "`username` is trimmed, then must be 1 to 40 characters, each a letter, a digit, `_` or `-`.",
  PlayerNameBody:
    '`name` is trimmed before its length is checked, and may not be "?" (PGN\'s unknown player).',
  PlayerSettingsBody: "`disabledLessons` names each lesson at most once.",
  ProgressQuery: `\`games\`, how many of the latest games to count, is ${PROGRESS_GAMES} when left out.`,
  PracticeQuery: "`source` and `id` come together or not at all.",
  LlmSettingsBody:
    "`model` and `apiKey` are trimmed before their length is checked. `baseUrl` is kept without a trailing " +
    `slash; it is ignored for "anthropic", and unset is the provider's preset (${presets}). "ollama" needs ` +
    'no key, nor "openai" at a `baseUrl` of its own.',
  LlmModelsBody: "As `LlmSettingsBody`, without `model`.",
  AllowlistAddBody:
    "One entry, or several separated by commas, semicolons, spaces or new lines, at most " +
    `${ALLOWLIST_PER_REQUEST}. Each is trimmed and lower-cased, and is a full address (\`friend@example.com\`) ` +
    "or a whole domain written `@club.org`, which matches that domain alone, not its subdomains.",
};

/** Responses, by the name of their component: as the server sends them. */
const RESPONSES = {
  OkResponse: OkResponseSchema,
  ConfigResponse: ConfigResponseSchema,
  MeResponse: MeResponseSchema,
  ProgressResponse: ProgressResponseSchema,
  PrincipleDetailResponse: PrincipleDetailResponseSchema,
  PlayerNamesResponse: PlayerNamesResponseSchema,
  RememberPlayerNameResponse: RememberPlayerNameResponseSchema,
  PlayerSettings: PlayerSettingsSchema,
  PracticeResponse: PracticeResponseSchema,
  PracticeResultResponse: PracticeResultResponseSchema,
  PracticeSummaryResponse: PracticeSummaryResponseSchema,
  GameSummaryList: z.array(GameSummarySchema),
  OpeningFamiliesResponse: OpeningFamiliesResponseSchema,
  GameRecord: GameRecordSchema,
  CheckImportedResponse: CheckImportedResponseSchema,
  FetchGamesResponse: FetchGamesResponseSchema,
  SaveGameResponse: SaveGameResponseSchema,
  ExplanationResponse: ExplanationResponseSchema,
  GameExplanationResponse: GameExplanationResponseSchema,
  GameDebugResponse: GameDebugResponseSchema,
  InstanceSettingsResponse: InstanceSettingsResponseSchema,
  LlmTestResponse: LlmTestResponseSchema,
  LlmModelsResponse: LlmModelsResponseSchema,
  AllowlistResponse: AllowlistResponseSchema,
  AllowlistAddResponse: AllowlistAddResponseSchema,
} as const;
export type ResponseName = keyof typeof RESPONSES;

interface Component {
  schema: z.ZodType;
  description?: string;
  /** Sent with fields the schema doesn't name: a plain object here only for TypeScript's sake. */
  open?: true;
}

/** Schemas more than one response shares, given a component of their own. */
const SHARED_OUTPUT: Record<string, Component> = {
  ApiError: { schema: ApiErrorSchema, description: "What went wrong, as a code: the client words it." },
  SessionState: { schema: SessionStateSchema, description: `A saved game session. ${RULE_LESSON}` },
  Reveal: { schema: RevealSchema },
  GameSummary: { schema: GameSummarySchema },
  GameOutcome: { schema: GameOutcomeSchema },
  ExplanationStatus: {
    schema: ExplanationStatusSchema,
    description:
      "`ready`: the explanation is in `parts` (or `text`, for one written before parts). `pending`: being " +
      "written, or not asked for yet (GET); ask again shortly. `unavailable`: none, as the server has no AI " +
      "or the lesson is a rule's, taught with its pack's own text. `quota`: the user's coached games for " +
      "the month are used up (POST). `error` or `rejected` (the writing failed, or said something not in " +
      "the facts): `canRetry` says whether asking again (POST) writes it again.",
  },
  ExplanationParts: {
    schema: ExplanationPartsSchema,
    description: "`headline`, `what_it_allowed` and `why_better` are never blank (whitespace alone).",
  },
  GameExplanationStatus: {
    schema: GameExplanationStatusSchema,
    description:
      "`ready`: `lessons` and `notes` hold what the coach wrote (both empty when the game had nothing to " +
      "explain). `pending`: being written; ask again shortly. `none`: not asked for yet (GET). `failed`: every " +
      "part failed, and nothing was charged. `quota`: the user's coached games for the month are used up, and " +
      "this game isn't coached this month. `unavailable`: the server has no AI. `canRegenerate` says whether " +
      "asking again (POST, with `regenerate` once it's ready) writes it again.",
  },
  CoachNote: {
    schema: CoachNoteSchema,
    description:
      "A coach's note: AI-written from the evaluations saved with the game, never a verified principle. " +
      "`headline` and `note` are never blank. `moveIndex` is the move's index in the game's `state.moves`.",
  },
  PrincipleSource: { schema: PrincipleSourceSchema },
  PrincipleProgress: { schema: PrincipleProgressSchema },
  PrincipleLesson: { schema: PrincipleLessonSchema },
  PrincipleGame: { schema: PrincipleGameSchema },
  PrincipleGameCount: { schema: PrincipleGameCountSchema },
  TrendGame: { schema: TrendGameSchema },
  PracticeItem: { schema: PracticeItemSchema },
  AllowlistEntry: { schema: AllowlistEntrySchema },
  Lesson: {
    schema: PracticeItemSchema.shape.lesson,
    description:
      "The core's Lesson, as the server brought it up to date. Only its id is described here; its other " +
      "fields are sent too, and the client reads it as the core's Lesson.",
    open: true,
  },
};

/** The same, as a client sends them: a request's objects may carry fields the server drops. */
const SHARED_INPUT: Record<string, Component> = {
  SessionStateInput: {
    schema: SessionStateSchema,
    description: `A game session, as a client saves it. ${RULE_LESSON}`,
  },
  RevealInput: { schema: RevealSchema },
};

type Method = "get" | "post" | "put" | "delete";
type ErrorStatus = 400 | 403 | 404 | 409 | 413 | 429 | 502 | 504;

interface Parameter {
  name: string;
  in: "path" | "query";
  required: boolean;
  description?: string;
  schema: Schema;
}

/** One route of the API, as `apps/api/src/app.ts` handles it. */
export interface ApiRoute {
  method: Method;
  /** Under `/api`, with `{name}` for a path parameter. */
  path: string;
  operationId: string;
  summary: string;
  description?: string;
  /** Behind `requireUser`: answers 401 `not_signed_in` without a session. */
  signedIn: boolean;
  /** Path parameters first, in the path's order, then query parameters. */
  parameters?: readonly Parameter[];
  /** The query parameters a schema validates (`zValidator("query", ...)`): each of its fields. */
  queryFrom?: BodyName;
  /** The JSON body a schema validates (`zValidator("json", ...)`). */
  body?: BodyName;
  success: { status: 200 | 201; description: string; schema: ResponseName };
  /** What the handler can fail with, by status, beyond 401 and a 500's `internal`. */
  errors: Partial<Record<ErrorStatus, readonly ApiErrorCode[]>>;
}

const gameId: Parameter = {
  name: "id",
  in: "path",
  required: true,
  description: "The game's id. One that isn't a UUID, or isn't one of the player's games, is not found.",
  schema: { type: "string" },
};
const lessonId: Parameter = {
  name: "lessonId",
  in: "path",
  required: true,
  description: "The lesson's id in the game's saved state. One the game has no lesson for is not found.",
  schema: { type: "integer" },
};

/** Every route of the API but Better Auth's, in the order `app.ts` declares them. */
export const API_ROUTES: readonly ApiRoute[] = [
  {
    method: "get",
    path: "/health",
    operationId: "getHealth",
    summary: "Whether the API is up",
    signedIn: false,
    success: { status: 200, description: "Up.", schema: "OkResponse" },
    errors: {},
  },
  {
    method: "get",
    path: "/config",
    operationId: "getConfig",
    summary: "Which optional features this server has (Google sign-in, AI explanations) and who may sign up",
    signedIn: false,
    success: { status: 200, description: "The server's features.", schema: "ConfigResponse" },
    errors: {},
  },
  {
    method: "get",
    path: "/me",
    operationId: "getMe",
    summary: "The signed-in user, their monthly allowance of coached games, and whether they have lessons",
    signedIn: true,
    success: { status: 200, description: "The user.", schema: "MeResponse" },
    errors: {},
  },
  {
    method: "get",
    path: "/me/progress",
    operationId: "getProgress",
    summary: "Lessons by principle or concept across the user's recent games, most common first",
    description:
      "`games` in the answer is how many were counted: fewer than asked for when the user has no more.",
    signedIn: true,
    queryFrom: "ProgressQuery",
    success: { status: 200, description: "The user's progress.", schema: "ProgressResponse" },
    errors: { 400: ["invalid_request"] },
  },
  {
    method: "get",
    path: "/me/progress/{source}/{id}",
    operationId: "getPrincipleDetail",
    summary: "One principle, concept or rule: its counts and the lessons behind them",
    signedIn: true,
    queryFrom: "ProgressQuery",
    parameters: [
      {
        name: "source",
        in: "path",
        required: true,
        schema: { $ref: "#/components/schemas/PrincipleSource" },
      },
      {
        name: "id",
        in: "path",
        required: true,
        description:
          "A principle id (features) or concept id (diagnosis) the core knows, or a rule's full id (rule). " +
          "A rule's id contains `/`, so it must be percent-encoded (`%2F`). Any other is not found.",
        schema: { type: "string" },
      },
    ],
    success: { status: 200, description: "The principle's page.", schema: "PrincipleDetailResponse" },
    errors: { 400: ["invalid_request"], 404: ["not_found"] },
  },
  {
    method: "get",
    path: "/me/player-names",
    operationId: "listPlayerNames",
    summary: "The names the user played under on other sites, oldest first",
    signedIn: true,
    success: { status: 200, description: "The names.", schema: "PlayerNamesResponse" },
    errors: {},
  },
  {
    method: "post",
    path: "/me/player-names",
    operationId: "rememberPlayerName",
    summary: "Remember a name the user played under on a site; asking again is no error",
    description:
      "The account's own name is not stored (it chooses the user's side already), nor is a name past the first 100.",
    signedIn: true,
    body: "PlayerNameBody",
    success: {
      status: 200,
      description: "Whether the name was stored.",
      schema: "RememberPlayerNameResponse",
    },
    errors: { 400: ["invalid_request"] },
  },
  {
    method: "delete",
    path: "/me/player-names",
    operationId: "forgetPlayerName",
    summary: "Forget a name the user played under on a site; forgetting it again is no error",
    description: "Names are told apart regardless of case.",
    signedIn: true,
    queryFrom: "PlayerNameBody",
    success: { status: 200, description: "Forgotten.", schema: "OkResponse" },
    errors: { 400: ["invalid_request"] },
  },
  {
    method: "get",
    path: "/me/settings",
    operationId: "getPlayerSettings",
    summary: "The player's own settings: the lessons they turned off",
    description:
      "A player who never changed them has every rule on. A rule the app no longer has is left out.",
    signedIn: true,
    success: { status: 200, description: "The settings.", schema: "PlayerSettings" },
    errors: {},
  },
  {
    method: "put",
    path: "/me/settings",
    operationId: "savePlayerSettings",
    summary: "Replace the player's own settings",
    description:
      "Applies to the games the player starts from now on: a new game keeps the lessons turned off when it " +
      "is created (`state.config.disabledLessons`), and practice leaves out the lessons turned off.",
    signedIn: true,
    body: "PlayerSettingsBody",
    success: { status: 200, description: "The settings as saved.", schema: "PlayerSettings" },
    errors: { 400: ["invalid_request"] },
  },
  {
    method: "get",
    path: "/me/practice/next",
    operationId: "nextPractice",
    summary:
      "A practice session: positions from past lessons that are due, mixed across principles or of one lesson",
    description:
      "Lessons the player has turned off (`/me/settings`), a rule's or a concept's, are left out while it is off. " +
      "With `source` and `id`, only the positions of that lesson, identified as in `/me/progress/{source}/{id}`; " +
      "a lesson the player hasn't had has none.",
    signedIn: true,
    queryFrom: "PracticeQuery",
    success: { status: 200, description: "The session's positions.", schema: "PracticeResponse" },
    errors: { 400: ["invalid_request"] },
  },
  {
    method: "get",
    path: "/me/practice/summary",
    operationId: "practiceSummary",
    summary: "How many positions are due to practise now",
    description:
      "Changes nothing: it counts what `/me/practice/next` would offer, session after session, including " +
      "lessons it hasn't offered yet, which are due at once.",
    signedIn: true,
    success: { status: 200, description: "The positions due.", schema: "PracticeSummaryResponse" },
    errors: {},
  },
  {
    method: "post",
    path: "/me/practice/{id}/result",
    operationId: "reportPracticeResult",
    summary: "How a practice position went, which says when it comes back",
    signedIn: true,
    parameters: [
      {
        name: "id",
        in: "path",
        required: true,
        description: "The practice item's id. One that isn't a UUID, or isn't the user's, is not found.",
        schema: { type: "string" },
      },
    ],
    body: "PracticeResultBody",
    success: { status: 200, description: "When the position comes back.", schema: "PracticeResultResponse" },
    errors: { 400: ["invalid_request"], 404: ["not_found"] },
  },
  {
    method: "get",
    path: "/games",
    operationId: "listGames",
    summary: "The user's latest 20 games that match every filter given, newest first by their date",
    description:
      "`status` active lists unfinished games, finished the finished ones. `mode` test lists test games only, " +
      "standard the others. `source` imported matches a game " +
      "from any imported source. `outcome` matches finished games only. `colour` is the colour the user had. " +
      "`family` is an opening family: it matches the family's games in any of its variations, and a family " +
      "no game has matches none.",
    signedIn: true,
    queryFrom: "GamesQuery",
    success: { status: 200, description: "The games' summaries.", schema: "GameSummaryList" },
    errors: { 400: ["invalid_request"] },
  },
  {
    method: "get",
    path: "/games/openings",
    operationId: "listOpeningFamilies",
    summary: "The opening families of the user's finished games, most played first, then by name",
    description:
      "A family is the part of an opening's name before any `:`, as the opening table names it. Games " +
      `with no opening kept are not counted. At most ${LISTED_OPENING_FAMILIES}.`,
    signedIn: true,
    success: {
      status: 200,
      description: "The families, with their games.",
      schema: "OpeningFamiliesResponse",
    },
    errors: {},
  },
  {
    method: "post",
    path: "/games",
    operationId: "createGame",
    summary: "Start a game played here, or keep an imported one",
    description:
      "The server also checks that every move is legal on every line (`illegal_move`), and refuses " +
      "(`invalid_request`) lines and lessons whose line ids don't agree, a lesson or analysis position no " +
      "game can reach, and a `result` on a played game or on one the board decided.",
    signedIn: true,
    body: "CreateGameBody",
    success: { status: 201, description: "The game, as kept.", schema: "GameRecord" },
    errors: {
      400: ["invalid_request", "illegal_move"],
      409: ["already_imported"],
      413: ["game_too_large"],
    },
  },
  {
    method: "post",
    path: "/games/imported/check",
    operationId: "checkImported",
    summary: "Which of the games asked about the user imported before, from any source",
    signedIn: true,
    body: "CheckImportedBody",
    success: { status: 200, description: "The games imported before.", schema: "CheckImportedResponse" },
    errors: { 400: ["invalid_request"], 413: ["game_too_large"] },
  },
  {
    method: "post",
    path: "/import/fetch",
    operationId: "fetchGames",
    summary: "The user's most recent rated games on Lichess or Chess.com, by their name there, as PGN",
    description: "A site's failure is answered with its own code; nothing the site said is passed on.",
    signedIn: true,
    body: "FetchGamesBody",
    success: { status: 200, description: "The games' PGN, newest first.", schema: "FetchGamesResponse" },
    errors: {
      400: ["invalid_request"],
      404: ["user_not_found"],
      413: ["game_too_large"],
      429: ["upstream_rate_limited"],
      502: ["upstream_unavailable"],
      504: ["upstream_unavailable"],
    },
  },
  {
    method: "get",
    path: "/games/{id}",
    operationId: "getGame",
    summary: "One of the user's games",
    signedIn: true,
    parameters: [gameId],
    success: { status: 200, description: "The game.", schema: "GameRecord" },
    errors: { 404: ["not_found"] },
  },
  {
    method: "put",
    path: "/games/{id}",
    operationId: "saveGame",
    summary: "Save a game played here, from the version loaded",
    description:
      "Only a save from the version on the server succeeds, so two devices can't overwrite each other " +
      "(`conflict`, with the server's `stateVersion`). An imported game is never saved over " +
      "(`invalid_request`). The game's state is checked as on creating one.",
    signedIn: true,
    parameters: [gameId],
    body: "SaveGameBody",
    success: { status: 200, description: "The game's new version.", schema: "SaveGameResponse" },
    errors: {
      400: ["invalid_request", "illegal_move"],
      404: ["not_found"],
      409: ["conflict"],
      413: ["game_too_large"],
    },
  },
  {
    method: "delete",
    path: "/games/{id}",
    operationId: "deleteGame",
    summary: "Delete one of the user's games, finished or not, played here or imported",
    description:
      "Its lessons' explanations, its explanation, its practice items and its lesson ratings go with it. " +
      "A month it was coached in stays counted against the allowance.",
    signedIn: true,
    parameters: [gameId],
    success: { status: 200, description: "Deleted.", schema: "OkResponse" },
    errors: { 404: ["not_found"] },
  },
  {
    method: "get",
    path: "/games/{id}/lessons/{lessonId}/explanation",
    operationId: "getExplanation",
    summary: "A lesson's AI explanation, as far as it has got",
    signedIn: true,
    parameters: [gameId, lessonId],
    success: {
      status: 200,
      description: "The explanation, or why there is none.",
      schema: "ExplanationResponse",
    },
    errors: { 404: ["not_found"] },
  },
  {
    method: "put",
    path: "/games/{id}/lessons/{lessonId}/feedback",
    operationId: "rateLesson",
    summary: "Whether a lesson made sense; rating again replaces the earlier rating",
    signedIn: true,
    parameters: [gameId, lessonId],
    body: "FeedbackBody",
    success: { status: 200, description: "Kept.", schema: "OkResponse" },
    errors: { 400: ["invalid_request"], 404: ["not_found"] },
  },
  {
    method: "post",
    path: "/games/{id}/lessons/{lessonId}/explanation",
    operationId: "explainLesson",
    summary: "Write a lesson's AI explanation, once, from the saved game",
    description:
      "The facts come from the saved game, not the request. A locale the app doesn't have is written in " +
      "en-GB. A rule's lesson, or a server with no AI, answers `unavailable`; a user whose coached games " +
      "for the month are used up, `quota`. One that failed is written again only while `canRetry` was true.",
    signedIn: true,
    parameters: [gameId, lessonId],
    body: "ExplanationBody",
    success: {
      status: 200,
      description: "The explanation, or why there is none.",
      schema: "ExplanationResponse",
    },
    errors: { 400: ["invalid_request", "malformed_lesson"], 404: ["not_found"] },
  },
  {
    method: "get",
    path: "/games/{id}/explanation",
    operationId: "getGameExplanation",
    summary: "A game's explanation, as far as it has got",
    signedIn: true,
    parameters: [gameId],
    success: {
      status: 200,
      description: "The explanation, or why there is none.",
      schema: "GameExplanationResponse",
    },
    errors: { 404: ["not_found"] },
  },
  {
    method: "post",
    path: "/games/{id}/explanation",
    operationId: "explainGame",
    summary: "Explain a finished game: its lessons with no explanation, and coach's notes",
    description:
      "Written once, from the saved game: asking again returns the stored one, unless `regenerate` asks for " +
      "a ready one to be written again (while `canRegenerate` is true). A failed one is written again while " +
      "`canRegenerate` is true. The game counts against the month's coached games once anything in it is " +
      "written, unless it is coached this month already. A game still being played is `invalid_request`; a " +
      "server with no AI answers `unavailable`, a user whose coached games are used up `quota`. A ready one written again where every call to the " +
      "model fails is kept, and the request answers `coach_failed`.",
    signedIn: true,
    parameters: [gameId],
    body: "GameExplanationBody",
    success: {
      status: 200,
      description: "The explanation, or why there is none.",
      schema: "GameExplanationResponse",
    },
    errors: { 400: ["invalid_request"], 404: ["not_found"], 502: ["coach_failed"] },
  },
  {
    method: "get",
    path: "/games/{id}/debug",
    operationId: "getGameDebug",
    summary:
      "A game as an operator debugging the coach sees it: its lessons, explanations and calls to the model",
    description:
      "Only for a user on the server's `DEBUG_USER_IDS` (`canDebug` in `/me`): anyone else is `forbidden`, " +
      "whatever the game. Works on a game still being played: the game is saved after every move. The calls " +
      "to the model, newest first, are kept only for those users, and for 30 days: an older one isn't shown.",
    signedIn: true,
    parameters: [gameId],
    success: { status: 200, description: "The game's debug sheet.", schema: "GameDebugResponse" },
    errors: { 403: ["forbidden"], 404: ["not_found"] },
  },
  {
    method: "get",
    path: "/admin/instance",
    operationId: "getInstanceSettings",
    summary:
      "The instance's settings, for its admin: the coach's model, the coached games allowance and who may sign up",
    description: "The API key is never sent, only whether one is set and its last four characters.",
    signedIn: true,
    success: { status: 200, description: "The settings.", schema: "InstanceSettingsResponse" },
    errors: { 403: ["forbidden"] },
  },
  {
    method: "put",
    path: "/admin/instance/llm",
    operationId: "setInstanceLlm",
    summary: "Set the instance's coach's model; without `apiKey`, the stored key is kept",
    description:
      "The stored key is kept only for the same provider and base URL: changing either needs `apiKey` " +
      "(`llm_key_required`), and the new key replaces the stored one.",
    signedIn: true,
    body: "LlmSettingsBody",
    success: { status: 200, description: "The settings, as saved.", schema: "InstanceSettingsResponse" },
    errors: { 400: ["invalid_request", "llm_key_required"], 403: ["forbidden"] },
  },
  {
    method: "delete",
    path: "/admin/instance/llm/key",
    operationId: "deleteInstanceLlmKey",
    summary: "Forget the instance's stored API key",
    description: "The coach is off until a key is entered again, unless its provider needs none.",
    signedIn: true,
    success: { status: 200, description: "The settings, as saved.", schema: "InstanceSettingsResponse" },
    errors: { 403: ["forbidden"] },
  },
  {
    method: "post",
    path: "/admin/instance/llm/test",
    operationId: "testInstanceLlm",
    summary: "Try a coach's model with one small request, without saving it",
    description:
      "Without `apiKey`, the stored key is used, but only with the provider and base URL it was saved " +
      "for (`llm_key_required` otherwise).",
    signedIn: true,
    body: "LlmSettingsBody",
    success: { status: 200, description: "Whether the model answered.", schema: "LlmTestResponse" },
    errors: { 400: ["invalid_request", "llm_key_required"], 403: ["forbidden"] },
  },
  {
    method: "post",
    path: "/admin/instance/llm/models",
    operationId: "listInstanceLlmModels",
    summary: "List the models a provider offers, without saving anything",
    description:
      "The key is used as in `testInstanceLlm`. The ids come from the provider's own list, in its order " +
      "for Anthropic (the newest first) and in alphabetical order otherwise, at most 1,000; from OpenAI's " +
      "own API, without the ones that are clearly not chat models (embeddings, speech, images...). " +
      "A failure is said as `testInstanceLlm` says it.",
    signedIn: true,
    body: "LlmModelsBody",
    success: {
      status: 200,
      description: "The models, or why they couldn't be listed.",
      schema: "LlmModelsResponse",
    },
    errors: { 400: ["invalid_request", "llm_key_required"], 403: ["forbidden"] },
  },
  {
    method: "put",
    path: "/admin/instance/coached-games",
    operationId: "setInstanceCoachedGames",
    summary: "Set the instance's monthly allowance of coached games per player; null for no limit",
    description:
      "No limit needs invite-only sign-ups (`unlimited_needs_invite_only`): switch to invite-only first.",
    signedIn: true,
    body: "CoachedGamesSettingsBody",
    success: { status: 200, description: "The settings, as saved.", schema: "InstanceSettingsResponse" },
    errors: {
      400: ["invalid_request"],
      403: ["forbidden"],
      409: ["unlimited_needs_invite_only"],
    },
  },
  {
    method: "put",
    path: "/admin/instance/signup",
    operationId: "setInstanceSignup",
    summary: "Set who may create an account: anyone, or only the allowlist (and the first account)",
    description:
      "Open sign-ups need a monthly limit (`open_signups_need_a_cap`): set a limit first. Existing " +
      "accounts sign in either way.",
    signedIn: true,
    body: "SignupSettingsBody",
    success: { status: 200, description: "The settings, as saved.", schema: "InstanceSettingsResponse" },
    errors: { 400: ["invalid_request"], 403: ["forbidden"], 409: ["open_signups_need_a_cap"] },
  },
  {
    method: "get",
    path: "/admin/instance/allowlist",
    operationId: "getInstanceAllowlist",
    summary: "The emails and domains that may create an account while sign-ups are invite-only",
    description: "Newest first.",
    signedIn: true,
    success: { status: 200, description: "The allowlist.", schema: "AllowlistResponse" },
    errors: { 403: ["forbidden"] },
  },
  {
    method: "post",
    path: "/admin/instance/allowlist",
    operationId: "addInstanceAllowlist",
    summary: "Add emails or domains to the allowlist",
    description:
      `An entry listed already, not an address or a domain, or past the list's ${ALLOWLIST_MAX_ENTRIES} ` +
      "entries is skipped, with why. `allowlist_entry_invalid` when no entry sent is an address or a " +
      `domain; \`invalid_request\` for none at all, or more than ${ALLOWLIST_PER_REQUEST}.`,
    signedIn: true,
    body: "AllowlistAddBody",
    success: { status: 200, description: "What was added, and what wasn't.", schema: "AllowlistAddResponse" },
    errors: { 400: ["invalid_request", "allowlist_entry_invalid"], 403: ["forbidden"] },
  },
  {
    method: "delete",
    path: "/admin/instance/allowlist/{id}",
    operationId: "deleteInstanceAllowlistEntry",
    summary: "Take an entry off the allowlist; accounts it let in stay",
    signedIn: true,
    parameters: [
      {
        name: "id",
        in: "path",
        required: true,
        description: "The entry's id. One that isn't a UUID, or isn't on the list, is not found.",
        schema: { type: "string" },
      },
    ],
    success: { status: 200, description: "Taken off.", schema: "OkResponse" },
    errors: { 403: ["forbidden"], 404: ["not_found"] },
  },
];

interface Response {
  description: string;
  headers?: Record<string, { description: string; schema: Schema }>;
  content?: { "application/json": { schema: Schema } };
}

interface Operation {
  operationId: string;
  summary: string;
  description?: string;
  security?: Record<string, string[]>[];
  parameters?: Parameter[];
  requestBody?: { required: true; content: { "application/json": { schema: Schema } } };
  responses: Record<string, Response | { $ref: string }>;
}

export interface OpenApiDocument {
  openapi: "3.1.0";
  info: { title: string; version: string; description: string };
  servers: { url: string }[];
  paths: Record<string, Partial<Record<Method, Operation>>>;
  components: {
    schemas: Record<string, Schema>;
    responses: Record<string, Response>;
    securitySchemes: Record<string, { type: "apiKey"; in: "cookie"; name: string; description: string }>;
  };
}

const ref = (name: string): Schema => ({ $ref: `#/components/schemas/${name}` });
const json = (schema: Schema) => ({ "application/json": { schema } });

/**
 * Converts named schemas to components, each in its own registry so `$ref`s between them
 * resolve, in the direction (`io`) they travel: a request's defaults are optional, a
 * response's plain objects have no other fields.
 */
function components(named: Record<string, Component>, io: "input" | "output"): Record<string, Schema> {
  const registry = z.registry<{ id: string }>();
  for (const [id, { schema }] of Object.entries(named)) registry.add(schema, { id });
  const { schemas } = z.toJSONSchema(registry, {
    io,
    target: "draft-2020-12",
    uri: (id) => `#/components/schemas/${id}`,
  });
  const out: Record<string, Schema> = {};
  for (const [id, schema] of Object.entries(schemas)) {
    // OpenAPI 3.1's dialect is draft 2020-12 already, and a fragment is no `$id` a schema may have.
    const component = { ...schema };
    delete component.$id;
    delete component.$schema;
    if (named[id]?.open) component.additionalProperties = {};
    // Zod reads a description from its global registry only, which the contract leaves alone.
    const description = named[id]?.description;
    out[id] = description === undefined ? component : { description, ...component };
  }
  return out;
}

/** The API's limit on a request body (`bodyLimit` in apps/api/src/app.ts), which a 413 answers. */
const BODY_LIMIT_BYTES = 512 * 1024;

const describeErrors = (codes: readonly ApiErrorCode[]) =>
  `Fails with ${codes.map((code) => `\`${code}\``).join(" or ")}.`;

function errorResponse(status: number, codes: readonly ApiErrorCode[]): Response {
  const response: Response = {
    description:
      status === 413
        ? `The request body is over 512 KB (${BODY_LIMIT_BYTES} bytes). ${describeErrors(codes)}`
        : describeErrors(codes),
    content: json({
      $ref: "#/components/schemas/ApiError",
      properties: { error: { enum: [...codes] } },
    }),
  };
  if (status === 429)
    response.headers = {
      "Retry-After": {
        description:
          "Seconds to wait before asking again (as `retryAfterSeconds`): what the site said, or 60 when " +
          "Lichess said nothing.",
        schema: { type: "integer", minimum: 0 },
      },
    };
  return response;
}

function parametersOf(route: ApiRoute, inputs: Record<string, Schema>): Parameter[] {
  const parameters = [...(route.parameters ?? [])];
  if (route.queryFrom) {
    const { properties = {}, required = [] } = inputs[route.queryFrom] ?? {};
    for (const [name, schema] of Object.entries(properties))
      parameters.push({
        name,
        in: "query",
        required: required.includes(name),
        schema: typeof schema === "boolean" ? {} : schema,
      });
  }
  return parameters;
}

function operationOf(route: ApiRoute, inputs: Record<string, Schema>): Operation {
  const responses: Operation["responses"] = {
    [route.success.status]: {
      description: route.success.description,
      content: json(ref(route.success.schema)),
    },
  };
  const errors: [number, readonly ApiErrorCode[]][] = Object.entries(route.errors).map(([s, c]) => [
    Number(s),
    c ?? [],
  ]);
  if (route.signedIn) errors.push([401, ["not_signed_in"]]);
  for (const [status, codes] of errors.sort(([a], [b]) => a - b))
    responses[status] = errorResponse(status, codes);
  responses.default = { $ref: "#/components/responses/Error" };
  const parameters = parametersOf(route, inputs);
  // A query a schema validates loses its `.refine`s as a body does: say them where they apply.
  const description = [route.description, route.queryFrom && BODY_NOTES[route.queryFrom]]
    .filter((text) => !!text)
    .join(" ");
  return {
    operationId: route.operationId,
    summary: route.summary,
    ...(description ? { description } : {}),
    ...(route.signedIn ? { security: [{ session: [] }] } : {}),
    ...(parameters.length > 0 ? { parameters } : {}),
    ...(route.body ? { requestBody: { required: true, content: json(ref(route.body)) } } : {}),
    responses,
  };
}

const sorted = <T>(record: Record<string, T>): Record<string, T> =>
  Object.fromEntries(Object.entries(record).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

/** The API's OpenAPI document. The same every call: its keys are in a fixed order. */
export function buildOpenApi(): OpenApiDocument {
  const inputs = components(
    {
      ...SHARED_INPUT,
      ...Object.fromEntries(
        Object.entries(BODIES).map(([id, schema]) => [
          id,
          { schema, ...(BODY_NOTES[id] === undefined ? {} : { description: BODY_NOTES[id] }) },
        ]),
      ),
    },
    "input",
  );
  const outputs = components(
    {
      ...SHARED_OUTPUT,
      ...Object.fromEntries(Object.entries(RESPONSES).map(([id, schema]) => [id, { schema }])),
    },
    "output",
  );

  const paths: OpenApiDocument["paths"] = {};
  for (const route of API_ROUTES) (paths[route.path] ??= {})[route.method] = operationOf(route, inputs);

  return {
    openapi: "3.1.0",
    info: {
      title: "Chess Teacher API",
      version: API_VERSION,
      description:
        "Generated from the contract's Zod schemas (packages/contract) and its table of routes. Sign-in, " +
        "under /api/auth/*, is Better Auth's own and not described here. Checks a JSON Schema can't " +
        "express are stated in the descriptions of the schemas they belong to.",
    },
    servers: [{ url: "/api" }],
    paths,
    components: {
      schemas: sorted({ ...inputs, ...outputs }),
      responses: {
        Error: {
          description: "Any other failure, such as `internal` (500): a code the client words.",
          content: json(ref("ApiError")),
        },
      },
      securitySchemes: {
        session: {
          type: "apiKey",
          in: "cookie",
          name: "__Secure-better-auth.session_token",
          description:
            "The session cookie Better Auth sets on signing in under /api/auth. It has the `__Secure-` " +
            "prefix when the auth base URL is https (or, with no base URL, in production); otherwise it is " +
            "named `better-auth.session_token`.",
        },
      },
    },
  };
}
