/** Typed calls to the Hono API (same origin: /api). Types come from @chess-teacher/contract. */

import type {
  AllowlistAddBody,
  AllowlistAddResponse,
  AllowlistResponse,
  ApiError,
  CheckImportedBody,
  CheckImportedResponse,
  CoachedGamesSettingsBody,
  ConfigResponse,
  CreateGameBody,
  ExplanationBody,
  ExplanationResponse,
  FeedbackBody,
  FetchGamesBody,
  FetchGamesResponse,
  GameDebugResponse,
  GameExplanationBody,
  GameExplanationResponse,
  GameRecord,
  GameSummary,
  InstanceSettingsResponse,
  LlmModelsBody,
  LlmModelsResponse,
  LlmSettingsBody,
  LlmTestResponse,
  MeResponse,
  OkResponse,
  OpeningFamiliesResponse,
  PlayerName,
  PlayerNamesResponse,
  PlayerSettings,
  PlayerSettingsBody,
  PracticeResponse,
  PracticeResultBody,
  PracticeResultResponse,
  PracticeSummaryResponse,
  PrincipleDetailResponse,
  PrincipleSource,
  ProgressGames,
  ProgressResponse,
  RememberPlayerNameResponse,
  SaveGameBody,
  SaveGameResponse,
  SignupSettingsBody,
} from "@chess-teacher/contract";
import { openReveal, upgradeSession, type SavedSessionState, type SessionState } from "@chess-teacher/core";
import { searchOf, type GameFilters } from "../lib/filters.ts";
import { gamesSearch } from "../lib/chart-zoom.ts";
import type { LessonScope } from "../lib/router.ts";
import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient({ basePath: "/api/auth" });

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiError,
  ) {
    super(body.error || `HTTP ${status}`);
  }
}

/**
 * The core's session state as the contract types it, to send in a game's body. The one cast:
 * the core's state is built from interfaces (`TeachingConfig`, each lesson type), which have no
 * index signature, and the contract's `z.looseObject` wants one; the fields it checks match.
 */
export function contractState(state: SessionState): CreateGameBody["state"] {
  return state as unknown as CreateGameBody["state"];
}

/**
 * A game's state as the core reads it, from the contract's, brought up to date: a game saved by
 * an older version is upgraded here, once, on load. `contractState`'s inverse, with its one cast.
 * A game saved while the player was asked to find a lesson's cause (version 13 and earlier) opens
 * on that lesson, revealed.
 */
export function sessionState(game: GameRecord): SessionState {
  const state = upgradeSession(game.state as unknown as SavedSessionState);
  return game.reveal ? openReveal(state, game.reveal.lessonId).state : state;
}

async function request<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    credentials: "same-origin",
    headers: init.json !== undefined ? { "content-type": "application/json" } : undefined,
    body: init.json !== undefined ? JSON.stringify(init.json) : undefined,
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({ error: res.statusText }))) as ApiError;
    throw new HttpError(res.status, body);
  }
  return (await res.json()) as T;
}

export const api = {
  config: () => request<ConfigResponse>("/config"),
  me: () => request<MeResponse>("/me"),
  progress: (games: ProgressGames) => request<ProgressResponse>(`/me/progress${gamesSearch(games)}`),
  playerSettings: () => request<PlayerSettings>("/me/settings"),
  savePlayerSettings: (body: PlayerSettingsBody) =>
    request<PlayerSettings>("/me/settings", { method: "PUT", json: body }),
  playerNames: () => request<PlayerNamesResponse>("/me/player-names"),
  rememberPlayerName: (body: PlayerName) =>
    request<RememberPlayerNameResponse>("/me/player-names", { method: "POST", json: body }),
  forgetPlayerName: (body: PlayerName) =>
    request<OkResponse>(`/me/player-names?${new URLSearchParams(body)}`, { method: "DELETE" }),
  principle: (source: PrincipleSource, id: string, games: ProgressGames) =>
    request<PrincipleDetailResponse>(`/me/progress/${source}/${encodeURIComponent(id)}${gamesSearch(games)}`),
  practice: (lesson: LessonScope | null) =>
    request<PracticeResponse>(
      `/me/practice/next${lesson ? `?${new URLSearchParams({ source: lesson.source, id: lesson.id })}` : ""}`,
    ),
  practiceSummary: () => request<PracticeSummaryResponse>("/me/practice/summary"),
  practiceResult: (id: string, body: PracticeResultBody) =>
    request<PracticeResultResponse>(`/me/practice/${encodeURIComponent(id)}/result`, {
      method: "POST",
      json: body,
    }),
  activeGames: () => request<GameSummary[]>("/games?status=active"),
  finishedGames: (filters: GameFilters) =>
    request<GameSummary[]>(`/games?${searchOf({ status: "finished", ...filters })}`),
  openingFamilies: () => request<OpeningFamiliesResponse>("/games/openings"),
  game: (id: string) => request<GameRecord>(`/games/${id}`),
  createGame: (body: CreateGameBody) => request<GameRecord>("/games", { method: "POST", json: body }),
  fetchGames: (body: FetchGamesBody, signal: AbortSignal) =>
    request<FetchGamesResponse>("/import/fetch", { method: "POST", json: body, signal }),
  checkImported: (body: CheckImportedBody) =>
    request<CheckImportedResponse>("/games/imported/check", { method: "POST", json: body }),
  saveGame: (id: string, body: SaveGameBody) =>
    request<SaveGameResponse>(`/games/${id}`, { method: "PUT", json: body }),
  deleteGame: (id: string) => request<OkResponse>(`/games/${id}`, { method: "DELETE" }),
  explanation: (gameId: string, lessonId: number) =>
    request<ExplanationResponse>(`/games/${gameId}/lessons/${lessonId}/explanation`),
  feedback: (gameId: string, lessonId: number, body: FeedbackBody) =>
    request<OkResponse>(`/games/${gameId}/lessons/${lessonId}/feedback`, { method: "PUT", json: body }),
  gameDebug: (gameId: string) => request<GameDebugResponse>(`/games/${gameId}/debug`),
  gameExplanation: (gameId: string) => request<GameExplanationResponse>(`/games/${gameId}/explanation`),
  explainGame: (gameId: string, body: GameExplanationBody) =>
    request<GameExplanationResponse>(`/games/${gameId}/explanation`, { method: "POST", json: body }),
  requestExplanation: (gameId: string, lessonId: number, body: ExplanationBody) =>
    request<ExplanationResponse>(`/games/${gameId}/lessons/${lessonId}/explanation`, {
      method: "POST",
      json: body,
    }),
  instanceSettings: () => request<InstanceSettingsResponse>("/admin/instance"),
  saveInstanceLlm: (body: LlmSettingsBody) =>
    request<InstanceSettingsResponse>("/admin/instance/llm", { method: "PUT", json: body }),
  deleteInstanceLlmKey: () =>
    request<InstanceSettingsResponse>("/admin/instance/llm/key", { method: "DELETE" }),
  testInstanceLlm: (body: LlmSettingsBody) =>
    request<LlmTestResponse>("/admin/instance/llm/test", { method: "POST", json: body }),
  instanceLlmModels: (body: LlmModelsBody) =>
    request<LlmModelsResponse>("/admin/instance/llm/models", { method: "POST", json: body }),
  saveInstanceCoachedGames: (body: CoachedGamesSettingsBody) =>
    request<InstanceSettingsResponse>("/admin/instance/coached-games", { method: "PUT", json: body }),
  saveInstanceSignup: (body: SignupSettingsBody) =>
    request<InstanceSettingsResponse>("/admin/instance/signup", { method: "PUT", json: body }),
  allowlist: () => request<AllowlistResponse>("/admin/instance/allowlist"),
  addToAllowlist: (body: AllowlistAddBody) =>
    request<AllowlistAddResponse>("/admin/instance/allowlist", { method: "POST", json: body }),
  removeFromAllowlist: (id: string) =>
    request<OkResponse>(`/admin/instance/allowlist/${encodeURIComponent(id)}`, { method: "DELETE" }),
};
