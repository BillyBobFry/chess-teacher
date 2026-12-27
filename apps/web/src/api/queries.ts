/**
 * Every request to the API goes through TanStack Query: the queries and mutations here, read
 * with `useQuery` and `useMutation` in components, or through `queryClient` in the game loop.
 */

import {
  PROGRESS_GAMES,
  type AllowlistResponse,
  type CreateGameBody,
  type ExplanationResponse,
  type FeedbackBody,
  type GameExplanationResponse,
  type GameSummary,
  type InstanceSettingsResponse,
  type LlmModelsBody,
  type LlmSettingsBody,
  type PlayerName,
  type PlayerSettings,
  type PlayerSettingsBody,
  type PracticeResultBody,
  type PrincipleDetailResponse,
  type PrincipleProgress,
  type PrincipleSource,
  type ProgressGames,
  type SaveGameBody,
  type SignupMode,
} from "@chess-teacher/contract";
import {
  MutationObserver,
  QueryClient,
  queryOptions,
  type MutationObserverOptions,
} from "@tanstack/react-query";
import type { LoadedGame, NewGame, SavedGame } from "../game/storage.ts";
import type { GameFilters } from "../lib/filters.ts";
import type { LessonScope } from "../lib/router.ts";
import { getLocale } from "../paraglide/runtime.js";
import { api, contractState, HttpError, sessionState } from "./client.ts";

/** A failed request is tried twice more, after 1s and then 2s (TanStack's backoff doubles). */
const MAX_RETRIES = 2;

/**
 * Retry what might work a second time: the network, the server failing, the coach failing.
 * A 4xx is the request's own fault and fails the same way again.
 */
function shouldRetry(failureCount: number, error: unknown): boolean {
  if (failureCount >= MAX_RETRIES) return false;
  if (error instanceof HttpError) return error.status >= 500 || error.status === 429;
  return true;
}

export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: shouldRetry } },
});

/** Runs a mutation outside React (the game loop's saves), through the same client. */
export function runMutation<TData, TVariables, TContext = unknown>(
  options: MutationObserverOptions<TData, Error, TVariables, TContext>,
  variables: TVariables,
): Promise<TData> {
  return new MutationObserver(queryClient, options).mutate(variables);
}

export const configQuery = queryOptions({
  queryKey: ["config"],
  queryFn: api.config,
  // Set when the server starts.
  staleTime: Infinity,
});

export const meQuery = queryOptions({ queryKey: ["me"], queryFn: api.me });

/** The instance's settings, for its admin (D21). Never holds the coach's key: the server never sends it. */
export const instanceSettingsQuery = queryOptions({
  queryKey: ["admin", "instance"],
  queryFn: api.instanceSettings,
});

/**
 * The settings an admin's change left: shown at once, and what depends on them read again. The
 * coach being on (`/config`, otherwise read once per session) and the allowance (`/me`) apply
 * from the next request, with no reload.
 */
function settingsSaved(settings: InstanceSettingsResponse) {
  queryClient.setQueryData(instanceSettingsQuery.queryKey, settings);
  for (const queryKey of [configQuery.queryKey, meQuery.queryKey])
    void queryClient.invalidateQueries({ queryKey });
}

/**
 * Saving the coach's model. The body, with the key the admin typed, is read when the request is
 * sent rather than passed as the mutation's variables, which would show it in the cache; and the
 * mutation, whose function still reaches the form it was made with, leaves the cache as soon as
 * it settles and nothing shows it (`gcTime: 0`), not minutes later.
 */
export const saveLlmMutation = (body: () => LlmSettingsBody) => ({
  mutationFn: () => api.saveInstanceLlm(body()),
  onSuccess: settingsSaved,
  gcTime: 0,
});

/** Trying the coach's model as the form has it, without saving; the key as in `saveLlmMutation`. */
export const testLlmMutation = (body: () => LlmSettingsBody) => ({
  mutationFn: () => api.testInstanceLlm(body()),
  gcTime: 0,
});

/**
 * The models the provider offers, for the form as it is, without saving; the key as in
 * `saveLlmMutation`. A mutation, not a query: asked for when the admin is done typing a key, never
 * kept, and with no key in a query key.
 */
export const llmModelsMutation = (body: () => LlmModelsBody) => ({
  mutationFn: () => api.instanceLlmModels(body()),
  gcTime: 0,
});

export const deleteLlmKeyMutation = {
  mutationFn: () => api.deleteInstanceLlmKey(),
  onSuccess: settingsSaved,
};

export const saveCoachedGamesMutation = {
  mutationFn: (limit: number | null) => api.saveInstanceCoachedGames({ limit }),
  onSuccess: settingsSaved,
};

/** Who may sign up (D22): `/config` says so on the sign-up screen, so it is read again too. */
export const saveSignupMutation = {
  mutationFn: (mode: SignupMode) => api.saveInstanceSignup({ mode }),
  onSuccess: settingsSaved,
};

/** The emails and domains that may sign up while sign-ups are invite-only (D22). */
export const allowlistQuery = queryOptions({
  queryKey: ["admin", "instance", "allowlist"],
  queryFn: api.allowlist,
});

/** The list, and its count in the settings, read again: the settings' key starts the list's. */
function allowlistChanged() {
  void queryClient.invalidateQueries({ queryKey: instanceSettingsQuery.queryKey });
}

export const addToAllowlistMutation = {
  mutationFn: (entry: string) => api.addToAllowlist({ entry }),
  onSuccess: allowlistChanged,
};

/** Taken off at once, as the server took it off; the list and its count are read again. */
export const removeFromAllowlistMutation = {
  mutationFn: (id: string) => api.removeFromAllowlist(id),
  onSuccess: (_: unknown, id: string) => {
    queryClient.setQueryData<AllowlistResponse>(
      allowlistQuery.queryKey,
      (list) => list && { entries: list.entries.filter((e) => e.id !== id) },
    );
    allowlistChanged();
  },
};

/** Every progress query's prefix, whatever its zoom: what changes the player's games invalidates it. */
const PROGRESS_KEY = ["progress"] as const;

/** Progress across the latest `games` games: the usual ones, unless its page is zoomed. */
export const progressQuery = (games: ProgressGames = PROGRESS_GAMES) =>
  queryOptions({ queryKey: [...PROGRESS_KEY, { games }], queryFn: () => api.progress(games) });

/** The player's own settings: the lessons their new games leave out. */
export const playerSettingsQuery = queryOptions({
  queryKey: ["playerSettings"],
  queryFn: api.playerSettings,
});

/**
 * Saving the player's settings, whole. Shown at once (UX-10) and put back as they were if the
 * save fails; read again either way, so two changes in quick succession end as the server has
 * them. Practice leaves out a lesson turned off, so it and whether there is any are read again too.
 */
export const savePlayerSettingsMutation = {
  mutationFn: (settings: PlayerSettingsBody) => api.savePlayerSettings(settings),
  onMutate: async (settings: PlayerSettingsBody) => {
    await queryClient.cancelQueries({ queryKey: playerSettingsQuery.queryKey });
    const previous = queryClient.getQueryData(playerSettingsQuery.queryKey);
    queryClient.setQueryData(playerSettingsQuery.queryKey, settings);
    return { previous };
  },
  onError: (_error: Error, _settings: PlayerSettingsBody, context?: { previous?: PlayerSettings }) => {
    queryClient.setQueryData(playerSettingsQuery.queryKey, context?.previous);
  },
  onSettled: () => {
    for (const queryKey of [playerSettingsQuery.queryKey, practiceQuery(null).queryKey, meQuery.queryKey])
      void queryClient.invalidateQueries({ queryKey });
  },
};

/** The names the player played under on other sites, which choose their side in an import. */
export const playerNamesQuery = queryOptions({ queryKey: ["playerNames"], queryFn: api.playerNames });

const sameName = (a: PlayerName, b: PlayerName) =>
  a.service === b.service && a.name.toLowerCase() === b.name.toLowerCase();

/**
 * Remembers a name the player played under; resolves to whether it is new. Known at once to the
 * next paste, not after a refetch.
 */
export const rememberNameMutation = {
  mutationFn: async (name: PlayerName) => (await api.rememberPlayerName(name)).created,
  onSuccess: (created: boolean, name: PlayerName) => {
    if (created)
      queryClient.setQueryData(playerNamesQuery.queryKey, (names) =>
        names && !names.some((n) => sameName(n, name)) ? [...names, name] : names,
      );
    void queryClient.invalidateQueries({ queryKey: playerNamesQuery.queryKey });
  },
};

export const forgetNameMutation = {
  mutationFn: (name: PlayerName) => api.forgetPlayerName(name),
  onSuccess: (_: unknown, name: PlayerName) => {
    queryClient.setQueryData(playerNamesQuery.queryKey, (names) => names?.filter((n) => !sameName(n, name)));
    void queryClient.invalidateQueries({ queryKey: playerNamesQuery.queryKey });
  },
};

/**
 * A practice session's positions, on one lesson or (null) mixed. Fetched afresh for each session,
 * and never again while it runs: a session that changed under the player would lose their place.
 * The mixed session's key is every session's prefix, so invalidating it invalidates them all.
 */
export const practiceQuery = (lesson: LessonScope | null) =>
  queryOptions({
    queryKey: ["practice", ...(lesson ? [lesson.source, lesson.id] : [])],
    queryFn: () => api.practice(lesson),
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

/**
 * How many positions are due, for the home page. Under the sessions' key, so what changes them
 * reads it again; asked for afresh on each visit, as it chooses what the page offers first.
 */
export const practiceSummaryQuery = queryOptions({
  queryKey: ["practice", "summary"],
  queryFn: api.practiceSummary,
  gcTime: 0,
});

/**
 * Saves how a position was answered, which schedules it again: one fewer is due. Only that count is
 * read again: the sessions, whose key it is under, are fetched afresh as each one starts.
 */
export const practiceResultMutation = (id: string) => ({
  mutationFn: (result: PracticeResultBody["result"]) => api.practiceResult(id, { result }),
  onSuccess: () => {
    void queryClient.invalidateQueries({ queryKey: practiceSummaryQuery.queryKey });
  },
});

/** Starts the lesson's next session: its positions are forgotten, and asked for again. */
export const nextPractice = (lesson: LessonScope) =>
  queryClient.resetQueries({ queryKey: practiceQuery(lesson).queryKey, exact: true });

/** One principle and its lessons across the latest `games` games, as in `progressQuery`. */
export const principleQuery = (source: PrincipleSource, id: string, games: ProgressGames = PROGRESS_GAMES) =>
  queryOptions({
    queryKey: [...PROGRESS_KEY, source, id, { games }],
    queryFn: () => api.principle(source, id, games),
  });

/**
 * A rule's title from whichever zoom of its page has been read and has it: it comes with the
 * rule's lessons, which the latest few games may have none of.
 */
export const titleRead = (
  client: QueryClient,
  source: PrincipleSource,
  id: string,
): PrincipleProgress["title"] =>
  client
    .getQueriesData<PrincipleDetailResponse>({ queryKey: [...PROGRESS_KEY, source, id] })
    .map(([, data]) => data?.progress?.title)
    .find((title) => title !== undefined);

/**
 * The latest finished games that match the filters. With none, its key is every such list's
 * prefix, so invalidating it invalidates the filtered lists too.
 */
export const finishedGamesQuery = (filters: GameFilters) =>
  queryOptions({
    queryKey: ["games", { status: "finished", ...filters }],
    queryFn: () => api.finishedGames(filters),
  });

/**
 * The opening families of the player's finished games, to narrow the list to one. Under the
 * games' key, as a new game can change them.
 */
export const openingFamiliesQuery = queryOptions({
  queryKey: ["games", "openings"],
  queryFn: api.openingFamilies,
});

export const activeGamesQuery = queryOptions({
  queryKey: ["games", { status: "active" }],
  queryFn: api.activeGames,
});

/** A game from the player's account, brought up to date. */
export const savedGameQuery = (id: string) =>
  queryOptions({
    queryKey: ["games", id],
    queryFn: async (): Promise<LoadedGame> => {
      const g = await api.game(id);
      return {
        version: 1,
        id: g.id,
        source: g.source,
        stateVersion: g.stateVersion,
        state: sessionState(g),
        opponentRating: g.opponentRating,
        reveal: g.reveal,
        finished: g.finished,
        opening: g.opening,
        updatedAt: g.updatedAt,
        playedAt: g.playedAt,
        playedTimeKnown: g.playedTimeKnown,
      };
    },
  });

/**
 * Creates a game played here. It is played as the server keeps it: the server puts the lessons the
 * player has turned off into its config, so the game keeps them whatever is changed later.
 */
export const createGameMutation = {
  mutationFn: async (game: NewGame): Promise<SavedGame> => {
    const g = await api.createGame({ ...game, source: "played", state: contractState(game.state) });
    return { ...game, version: 1, id: g.id, stateVersion: g.stateVersion, state: sessionState(g) };
  },
};

/**
 * Saves an imported game, finished. Refused with 409 `already_imported` for a game the
 * player imported before. A new finished game changes the lists of games, the openings played,
 * the progress page and whether there is anything to practise.
 */
export const importGameMutation = {
  mutationFn: (body: CreateGameBody) => api.createGame(body),
  onSuccess: () => {
    for (const queryKey of [
      finishedGamesQuery({}).queryKey,
      openingFamiliesQuery.queryKey,
      PROGRESS_KEY,
      meQuery.queryKey,
    ])
      void queryClient.invalidateQueries({ queryKey });
  },
};

export const saveGame = {
  mutationFn: ({ id, body }: { id: string; body: SaveGameBody }) => api.saveGame(id, body),
  // A finished game's lessons can be practised, and the game is one more in the lists and in
  // progress: the account menu and the home page, opened before the save was done, say so.
  onSuccess: (_: unknown, { body }: { body: SaveGameBody }) => {
    if (!body.finished) return;
    for (const queryKey of [
      meQuery.queryKey,
      finishedGamesQuery({}).queryKey,
      openingFamiliesQuery.queryKey,
      PROGRESS_KEY,
      practiceSummaryQuery.queryKey,
    ])
      void queryClient.invalidateQueries({ queryKey });
  },
};

/**
 * Deletes one of the player's games. Its row leaves the lists of games at once, and everything
 * it counted towards is read again: the lists and the openings played, progress, practice and
 * whether there is anything to practise. The game's own queries go once nothing shows them, so
 * its page isn't asked for it again; its own page shows it until it has left (`forgetGame`).
 */
export const deleteGameMutation = {
  mutationFn: (id: string) => api.deleteGame(id),
  onSuccess: (_: unknown, id: string) => {
    queryClient.setQueriesData<GameSummary[]>({ queryKey: finishedGamesQuery({}).queryKey }, (games) =>
      games?.filter((g) => g.id !== id),
    );
    for (const queryKey of [
      finishedGamesQuery({}).queryKey,
      activeGamesQuery.queryKey,
      openingFamiliesQuery.queryKey,
      PROGRESS_KEY,
      practiceQuery(null).queryKey,
      meQuery.queryKey,
    ])
      void queryClient.invalidateQueries({ queryKey });
    queryClient.removeQueries({ queryKey: savedGameQuery(id).queryKey, type: "inactive" });
  },
};

/**
 * Forgets a deleted game its page showed, once the page has been left: a request for it under
 * way is cancelled, so nothing asks for it again.
 */
export function forgetGame(id: string): void {
  const { queryKey } = savedGameQuery(id);
  void queryClient.cancelQueries({ queryKey }).then(() => queryClient.removeQueries({ queryKey }));
}

export const feedbackMutation = (gameId: string, lessonId: number) => ({
  mutationFn: (body: FeedbackBody) => api.feedback(gameId, lessonId, body),
});

/** The coach didn't manage it this time, and the server will try again if asked. */
export class ExplanationFailed extends Error {
  constructor(readonly response: ExplanationResponse) {
    super(`explanation ${response.status}`);
  }
}

const POLL_MS = 1500;
/** How long to wait on an explanation another request is writing before trying again. */
const POLLS = 12;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const retryable = (r: ExplanationResponse) =>
  (r.status === "error" || r.status === "rejected") && !!r.canRetry;

/** An answer to show, or a failure to retry: still being written, or failed with tries left. */
function settle(r: ExplanationResponse): ExplanationResponse {
  if (r.status === "pending" || retryable(r)) throw new ExplanationFailed(r);
  return r;
}

/** Asks the coach to write it (or to try again): spends the allowance if it succeeds. */
async function request(gameId: string, lessonId: number): Promise<ExplanationResponse> {
  try {
    // Written in the player's language (UX-41).
    return await api.requestExplanation(gameId, lessonId, { locale: getLocale() });
  } finally {
    void queryClient.invalidateQueries({ queryKey: meQuery.queryKey });
  }
}

/**
 * The reveal and the review share a lesson's explanation, so one written at the reveal is
 * already there in the review. Null: the lesson has none and never will (never revealed).
 */
const explanationKey = (gameId: string, lessonId: number) =>
  ["games", gameId, "lessons", lessonId, "explanation"] as const;

/**
 * At the reveal: the coach's explanation, written now from the saved game (D5), or the one
 * already written. `beforeRequest` waits for the moves since the mistake to be saved.
 */
export function revealExplanationQuery(gameId: string, lessonId: number, beforeRequest: () => Promise<void>) {
  return queryOptions({
    queryKey: explanationKey(gameId, lessonId),
    queryFn: async (): Promise<ExplanationResponse | null> => {
      await beforeRequest();
      let r = await request(gameId, lessonId);
      // Another request is writing it (another tab, or the one made at the reveal).
      for (let i = 0; r.status === "pending" && i < POLLS; i++) {
        await sleep(POLL_MS);
        r = await api.explanation(gameId, lessonId);
      }
      return settle(r);
    },
    // An explanation, once written, doesn't change.
    staleTime: Infinity,
  });
}

/**
 * In the review: only an explanation asked for at the reveal. A lesson that was never revealed
 * gets none, so the review doesn't spend the allowance on lessons the player wasn't shown; one
 * that failed is written again.
 */
export function reviewExplanationQuery(gameId: string, lessonId: number) {
  return queryOptions({
    queryKey: explanationKey(gameId, lessonId),
    queryFn: async (): Promise<ExplanationResponse | null> => {
      const r = await api.explanation(gameId, lessonId);
      // The game is over, so nothing is still writing it: "pending" means never asked for.
      if (r.status === "pending") return null;
      return settle(retryable(r) ? await request(gameId, lessonId) : r);
    },
    staleTime: Infinity,
  });
}

export type ExplanationQuery = ReturnType<typeof revealExplanationQuery>;

/**
 * A game's debug sheet, for an operator on DEBUG_USER_IDS: read again each time it is opened, as
 * the game and its calls to the model move on while it is played.
 */
export function gameDebugQuery(gameId: string) {
  return queryOptions({
    queryKey: ["games", gameId, "debug"] as const,
    queryFn: () => api.gameDebug(gameId),
    staleTime: 0,
    gcTime: 0,
  });
}

const gameExplanationKey = (gameId: string) => ["games", gameId, "explanation"] as const;

/** A finished game's explanation (D18), as stored: asked for only when the player presses for it. */
export function gameExplanationQuery(gameId: string) {
  return queryOptions({
    queryKey: gameExplanationKey(gameId),
    queryFn: () => api.gameExplanation(gameId),
    // It changes only when this page asks for it, which puts the answer here.
    staleTime: Infinity,
  });
}

/**
 * Asks the coach to explain a game (`regenerate`: again), waiting for one another tab is
 * writing. Spends the allowance when it succeeds, so the account's count is read again.
 */
export const gameExplanationMutation = (gameId: string) => ({
  mutationFn: async (regenerate: boolean): Promise<GameExplanationResponse> => {
    try {
      // Written in the player's language (UX-41).
      let r = await api.explainGame(gameId, { locale: getLocale(), regenerate });
      for (let i = 0; r.status === "pending" && i < POLLS; i++) {
        await sleep(POLL_MS);
        r = await api.gameExplanation(gameId);
      }
      if (r.status === "pending") throw new Error("game explanation still pending");
      return r;
    } finally {
      void queryClient.invalidateQueries({ queryKey: meQuery.queryKey });
    }
  },
  onSuccess: (r: GameExplanationResponse) => queryClient.setQueryData(gameExplanationKey(gameId), r),
});
