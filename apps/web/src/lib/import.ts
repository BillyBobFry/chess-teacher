/**
 * Importing games pasted as PGN, or fetched as PGN from Lichess or Chess.com through the server:
 * each is analysed on the device (D2) with the core's `analyseGame`, one at a time, and saved as
 * soon as it's done, so cancelling keeps the games already saved.
 */

import {
  IMPORTED_PGN_MAX,
  RATING,
  type CheckImportedResponse,
  type CreateGameBody,
  type FetchCount,
  type FetchService,
  type ImportedSource,
  type LessonId,
  type PlayerName,
} from "@chess-teacher/contract";
import {
  AnalysisCancelled,
  PGN_LIMITS,
  isGameOver,
  playedAtOf,
  resultOf,
  serviceOf,
  type AnalysisProgress,
  type Colour,
  type PgnGame,
  type PgnHeaders,
  type PgnParse,
  type PgnProblem,
  type SessionState,
} from "@chess-teacher/core";
import { moveText } from "@chess-teacher/lesson-text";
import { contractState, HttpError } from "../api/client.ts";
import { errorText } from "../api/errors.ts";
import { m } from "../paraglide/messages.js";
import type { Locale } from "../paraglide/runtime.js";
import { sha256 } from "./sha256.ts";

export type ReadableGame = Extract<PgnGame, { ok: true }>;

/** A game the player chose to import, and the side they played in it. */
export interface ImportChoice {
  game: ReadableGame;
  userColour: Colour;
}

/** Where an import is: which game (from 1), and how many of its moves are analysed. */
export interface ImportProgress {
  game: number;
  games: number;
  ply: number;
  plies: number;
}

/** What became of a game the player chose to import. */
export type ImportOutcome =
  | { kind: "imported"; gameId: string }
  /** The player imported it before: `gameId` is that game. */
  | { kind: "already"; gameId: string }
  /** Analysed but not saved. */
  | { kind: "failed"; error: unknown }
  /** Its analysis on this device failed, so there was nothing to save. */
  | { kind: "unanalysed"; error: unknown }
  /** Cancelled before its analysis finished. */
  | { kind: "cancelled" };

/** A game found in the paste, numbered from 1 as the player sees it, and what they chose for it. */
export interface ImportRow {
  number: number;
  game: PgnGame;
  chosen: boolean;
  side: Colour | null;
  /** The game it was imported as, when the player imported it before: it isn't offered again. */
  already: string | null;
}

/** Games fetched from a site by the player's name there, and whether asking for more may find older ones. */
export interface Fetched {
  service: FetchService;
  username: string;
  count: FetchCount;
  more: boolean;
}

export type Stage =
  | { kind: "edit"; error: string | null }
  /**
   * `showErrors`: the player pressed Analyse with something still to choose (UX-20). `fetched`:
   * the games came from a site, not a paste. `waiting`: Analyse was pressed and waits to learn
   * whether the fetch remembered a new username; nothing can be changed meanwhile.
   */
  | { kind: "choose"; rows: ImportRow[]; showErrors: boolean; fetched: Fetched | null; waiting: boolean }
  /** `fetchedFrom`: the site the games came from; null when they were pasted. */
  | {
      kind: "analysing";
      rows: ImportRow[];
      fetchedFrom: FetchService | null;
      progress: ImportProgress | null;
      stopping: boolean;
    }
  | {
      kind: "done";
      rows: ImportRow[];
      fetchedFrom: FetchService | null;
      outcomes: Map<number, ImportOutcome>;
    };

type Choose = Extract<Stage, { kind: "choose" }>;

/** What the player changes in a game's row: whether it's chosen, and their side in it. */
export type RowChange = Partial<Pick<ImportRow, "chosen" | "side">>;

/**
 * The choose stage with one row changed and the others as they are; any other stage unchanged.
 * Applied to the latest stage, so a game marked imported before since the last render stays marked.
 */
export const applyRowChange = (stage: Stage, number: number, change: RowChange): Stage =>
  stage.kind === "choose"
    ? { ...stage, rows: stage.rows.map((row) => (row.number === number ? { ...row, ...change } : row)) }
    : stage;

/** The choose stage with its flags changed and its rows kept; any other stage unchanged. */
export const withChoose = (stage: Stage, patch: Partial<Pick<Choose, "showErrors" | "waiting">>): Stage =>
  stage.kind === "choose" ? { ...stage, ...patch } : stage;

/** A game that reads, with the player's side chosen: ready to import. */
export type Ready = ImportRow & { game: ReadableGame; side: Colour };
export const isReady = (row: ImportRow): row is Ready => row.game.ok && row.side !== null;

/**
 * What Analyse takes from the games to choose from: how many readable games are chosen, those of
 * them ready to import (`targets`, all of them or Analyse can't start), and the games imported
 * before, whose outcome is already known (`before`).
 */
export function rowsToAnalyse(rows: readonly ImportRow[]): {
  chosen: number;
  targets: Ready[];
  before: Map<number, ImportOutcome>;
} {
  const chosen = rows.filter((row) => row.chosen && row.game.ok);
  return {
    chosen: chosen.length,
    targets: chosen.filter(isReady),
    before: new Map(
      rows.flatMap((row): [number, ImportOutcome][] =>
        row.already === null ? [] : [[row.number, { kind: "already", gameId: row.already }]],
      ),
    ),
  };
}

export function problemText(problem: PgnProblem, locale: Locale): string {
  switch (problem.kind) {
    case "bad_start":
      return m.import_problem_bad_start();
    case "variant":
      return m.import_problem_variant({ variant: problem.variant });
    case "no_moves":
      return m.import_problem_no_moves();
    case "illegal_move":
      return m.import_problem_illegal_move({ move: moveText(problem, locale) });
  }
}

/** "Game 2: alice against bob". Names are shown as the PGN has them (UX-41). */
export const gameTitle = (row: ImportRow) =>
  m.import_game_title({
    number: row.number,
    white: playerName(row.game.headers, "w") ?? m.import_unknown_player(),
    black: playerName(row.game.headers, "b") ?? m.import_unknown_player(),
  });

/** Lowercase hex, as the id is stored. */
const hex = (bytes: ArrayBuffer | Uint8Array) =>
  Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");

/**
 * How an imported game is known, so importing it again is refused (`externalId`): the same
 * start and moves give the same id, whichever site exported it and whatever its headers say.
 * 128 bits of SHA-256: plenty for one player's games. Ids are stored, so they never change.
 */
export async function importIdOf(game: Pick<ReadableGame, "startFen" | "moves">): Promise<string> {
  const bytes = new TextEncoder().encode(`${game.startFen}\n${game.moves.join(" ")}`);
  // Plain http other than localhost has no crypto.subtle, whatever the DOM types say.
  const subtle: SubtleCrypto | undefined = crypto.subtle;
  const digest = subtle ? await subtle.digest("SHA-256", bytes) : sha256(bytes);
  return hex(digest).slice(0, 32);
}

/**
 * Which of `games` the player imported before, as the server says: for each, the game it was
 * imported as, or null. Asked before anything is analysed, so a game imported before isn't
 * analysed again. Best effort: when the server can't be asked, every game is taken as new, and
 * the server still refuses a second import of one (`already_imported`).
 */
export async function importedBefore(
  games: readonly Pick<ReadableGame, "startFen" | "moves">[],
  check: (externalIds: string[]) => Promise<CheckImportedResponse>,
): Promise<(string | null)[]> {
  const none = games.map(() => null);
  if (games.length === 0) return none;
  try {
    const ids = await Promise.all(games.map(importIdOf));
    const { existing } = await check([...new Set(ids)]);
    const known = new Map(existing.map((e) => [e.externalId, e.gameId]));
    return ids.map((id) => known.get(id) ?? null);
  } catch {
    return none;
  }
}

/** A header's name of a player, or null when it gives none ("?" is PGN's unknown). */
export function playerName(headers: PgnHeaders, colour: Colour): string | null {
  const name = (colour === "w" ? headers.White : headers.Black)?.trim();
  return name && name !== "?" ? name : null;
}

/**
 * The side to choose for the player before they do: the one whose name is theirs, when exactly
 * one is. Theirs are the account's name and the names `remembered` for the game's site; for a
 * game from a site with none (`serviceOf`), the names remembered for any. Otherwise none, and
 * the player chooses.
 */
export function suggestedSide(
  headers: PgnHeaders,
  userName: string,
  remembered: readonly PlayerName[],
): Colour | null {
  const service = serviceOf(headers);
  const names = new Set(
    [userName, ...remembered.filter((n) => service === "other" || n.service === service).map((n) => n.name)]
      .map((name) => name.trim().toLowerCase())
      .filter((name) => name !== ""),
  );
  const isTheirs = (colour: Colour) => names.has(playerName(headers, colour)?.toLowerCase() ?? "");
  const white = isTheirs("w");
  const black = isTheirs("b");
  if (white === black) return null;
  return white ? "w" : "b";
}

/**
 * The side whose name is `username`, in a game fetched by that name from a site: told apart
 * regardless of case, as the sites do. Null when neither side is, or both, and the player chooses.
 */
export function sideOf(headers: PgnHeaders, username: string): Colour | null {
  const name = username.trim().toLowerCase();
  const white = playerName(headers, "w")?.toLowerCase() === name;
  const black = playerName(headers, "b")?.toLowerCase() === name;
  if (white === black) return null;
  return white ? "w" : "b";
}

/** The name most recently remembered for a site (`names` are oldest first), to fetch games by. */
export function latestName(names: readonly PlayerName[], service: FetchService): string | null {
  return names.filter((n) => n.service === service).at(-1)?.name ?? null;
}

/**
 * How long Analyse waits for a fetch's request to remember its username. The API client sets no
 * timeout, so a request that hangs would otherwise hold the analysis until the browser gives up.
 */
export const FETCHED_NAME_WAIT_MS = 3000;

/**
 * The username the latest fetch asked the server to remember, so Analyse can say a new one was
 * remembered, with Forget (UX-15). The request may still be under way when Analyse is pressed,
 * so `read` waits for it.
 */
export class FetchedName {
  private latest: { fetch: number; name: Promise<PlayerName | null> } | null = null;

  /** Keeps fetch number `fetch`'s request to remember `name`, which answers whether it was new. */
  remember(fetch: number, name: PlayerName, request: Promise<boolean>): void {
    // Remembering is best-effort: a request that fails remembered nothing, and stops nothing.
    this.latest = {
      fetch,
      name: request.then(
        (created) => (created ? name : null),
        () => null,
      ),
    };
  }

  /** The name fetch `fetch` remembered that wasn't before, once it's known; none if another fetch came since. */
  async read(fetch: number): Promise<PlayerName[]> {
    const latest = this.latest;
    if (latest?.fetch !== fetch) return [];
    const name = await new Promise<PlayerName | null>((resolve) => {
      const timer = setTimeout(() => resolve(null), FETCHED_NAME_WAIT_MS);
      void latest.name.then((answer) => {
        clearTimeout(timer);
        resolve(answer);
      });
    });
    return name ? [name] : [];
  }
}

const SITE_ERRORS: Record<
  FetchService,
  {
    notFound: (args: { name: string }) => string;
    wait: (args: { minutes: number }) => string;
    busy: () => string;
    unavailable: () => string;
    none: (args: { name: string }) => string;
  }
> = {
  lichess: {
    notFound: m.import_fetch_not_found_lichess,
    wait: m.import_fetch_wait_lichess,
    busy: m.import_fetch_busy_lichess,
    unavailable: m.import_fetch_unavailable_lichess,
    none: m.import_fetch_none_lichess,
  },
  chesscom: {
    notFound: m.import_fetch_not_found_chesscom,
    wait: m.import_fetch_wait_chesscom,
    busy: m.import_fetch_busy_chesscom,
    unavailable: m.import_fetch_unavailable_chesscom,
    none: m.import_fetch_none_chesscom,
  },
};

/** Why fetching `username`'s games from a site failed, and what to do (UX-14). */
export function fetchErrorText(error: unknown, service: FetchService, username: string): string {
  const text = SITE_ERRORS[service];
  if (error instanceof HttpError) {
    switch (error.body.error) {
      case "user_not_found":
        return text.notFound({ name: username });
      case "upstream_rate_limited": {
        const seconds = error.body.retryAfterSeconds;
        return seconds === undefined
          ? text.busy()
          : text.wait({ minutes: Math.max(1, Math.ceil(seconds / 60)) });
      }
      case "upstream_unavailable":
        return text.unavailable();
    }
  }
  return errorText(error);
}

/**
 * A fetch that found no games: none of the kind each site is asked for. Chess.com is read only
 * a few months back, so with older months left (`more`) that's all it can say.
 */
export const noGamesText = (service: FetchService, username: string, more: boolean): string =>
  service === "chesscom" && more
    ? m.import_fetch_none_recent_chesscom({ name: username })
    : SITE_ERRORS[service].none({ name: username });

/** Why games pasted or fetched can't be read at all, as the paste is told (UX-14). */
export function unreadText(parsed: Exclude<PgnParse, { kind: "games" }>): string {
  switch (parsed.kind) {
    case "empty":
      return m.import_error_empty();
    case "too_long":
      return m.import_error_too_long({ max: PGN_LIMITS.games });
    case "too_many":
      return m.import_error_too_many({ count: parsed.count, max: PGN_LIMITS.games });
  }
}

/** The name the player played under in a game, for its site; null when the PGN gives none. */
function nameToRemember({ game, userColour }: ImportChoice): PlayerName | null {
  const name = playerName(game.headers, userColour);
  return name === null ? null : { service: serviceOf(game.headers), name };
}

/** The other side's Elo, when it's a whole number the server takes as a rating; else unknown. */
export function opponentRatingOf(headers: PgnHeaders, userColour: Colour): number | null {
  const elo = (userColour === "w" ? headers.BlackElo : headers.WhiteElo)?.trim() ?? "";
  if (!/^\d+$/.test(elo)) return null;
  const rating = Number(elo);
  return rating >= RATING.min && rating <= RATING.max ? rating : null;
}

/**
 * Where an imported game came from: the site it was fetched from; for a pasted game, the site
 * its PGN says it was played on (`serviceOf`), or PGN when it names none we know.
 */
export function importSourceOf(headers: PgnHeaders, fetchedFrom: FetchService | null): ImportedSource {
  if (fetchedFrom !== null) return fetchedFrom;
  const service = serviceOf(headers);
  return service === "other" ? "pgn" : service;
}

/**
 * What the server is sent for an analysed game (`analyseGame`'s state), with how it ended for
 * the player as its PGN's `Result` says, unless the board decided that itself. The PGN says
 * who won, not that anyone resigned: `resigned` stays a live game's.
 */
async function bodyOf(
  choice: ImportChoice,
  analysed: SessionState,
  fetchedFrom: FetchService | null,
): Promise<CreateGameBody> {
  const { headers, pgn } = choice.game;
  const played = playedAtOf(headers, Date.now());
  const result = isGameOver(analysed) ? null : resultOf(headers, choice.userColour);
  return {
    source: importSourceOf(headers, fetchedFrom),
    state: contractState(result === null ? analysed : { ...analysed, result }),
    opponentRating: opponentRatingOf(headers, choice.userColour),
    externalId: await importIdOf(choice.game),
    playedAt: played?.at ?? null,
    playedTimeKnown: played?.timeKnown ?? false,
    // Kept only: a game too long to keep still imports, without it.
    ...(pgn.length <= IMPORTED_PGN_MAX ? { pgn } : {}),
  };
}

/**
 * Analyses a game: the core's `analyseGame` with the device's engines, the lessons the player has
 * turned off teaching nothing in it.
 */
export type Analyse = (
  played: { startFen: string; moves: readonly string[]; userColour: Colour },
  disabledLessons: LessonId[],
  onProgress: NonNullable<AnalysisProgress["onProgress"]>,
  signal: AbortSignal,
) => Promise<SessionState>;

/**
 * Imports the chosen games in order, each analysed and then saved before the next starts.
 * Once `signal` is aborted, the game being analysed and the rest are left; a game whose
 * analysis had finished is still saved. Once a game is saved (or found imported before), the
 * name the player played under in it is handed to `remember`, each name once: remembering is
 * the caller's to do in the background, and its failing never stops an import. Each game is
 * saved as from the site the games were fetched from (`fetchedFrom`), or, when they were
 * pasted, as from wherever its own PGN says (`importSourceOf`). Each is analysed with the lessons
 * the player has turned off (`disabledLessons`), and keeps them, as a game played here keeps those
 * it started with.
 */
export async function importGames(
  choices: readonly ImportChoice[],
  deps: {
    analyse: Analyse;
    create: (body: CreateGameBody) => Promise<{ id: string }>;
    remember: (name: PlayerName) => void;
    signal: AbortSignal;
    onProgress: (progress: ImportProgress) => void;
    fetchedFrom: FetchService | null;
    disabledLessons: LessonId[];
  },
): Promise<ImportOutcome[]> {
  const outcomes: ImportOutcome[] = [];
  const handed = new Set<string>();
  const remember = (choice: ImportChoice) => {
    const name = nameToRemember(choice);
    if (!name) return;
    const key = `${name.service}:${name.name.toLowerCase()}`;
    if (handed.has(key)) return;
    handed.add(key);
    try {
      deps.remember(name);
    } catch {
      // A name not remembered is only a side not chosen next time.
    }
  };
  for (const [i, choice] of choices.entries()) {
    if (deps.signal.aborted) {
      outcomes.push({ kind: "cancelled" });
      continue;
    }
    const { startFen, moves } = choice.game;
    const progress = (ply: number) =>
      deps.onProgress({ game: i + 1, games: choices.length, ply, plies: moves.length });
    progress(0);
    let analysed: SessionState;
    try {
      analysed = await deps.analyse(
        { startFen, moves, userColour: choice.userColour },
        deps.disabledLessons,
        progress,
        deps.signal,
      );
    } catch (error) {
      outcomes.push(
        error instanceof AnalysisCancelled ? { kind: "cancelled" } : { kind: "unanalysed", error },
      );
      continue;
    }
    const outcome = await save(choice, analysed, deps.fetchedFrom, deps.create);
    outcomes.push(outcome);
    if (outcome.kind === "imported" || outcome.kind === "already") remember(choice);
  }
  return outcomes;
}

async function save(
  choice: ImportChoice,
  analysed: SessionState,
  fetchedFrom: FetchService | null,
  create: (body: CreateGameBody) => Promise<{ id: string }>,
): Promise<ImportOutcome> {
  try {
    return { kind: "imported", gameId: (await create(await bodyOf(choice, analysed, fetchedFrom))).id };
  } catch (error) {
    if (error instanceof HttpError && error.body.error === "already_imported" && error.body.gameId)
      return { kind: "already", gameId: error.body.gameId };
    return { kind: "failed", error };
  }
}

/** What became of a game, under its title in the results. */
export function outcomeText(outcome: ImportOutcome): string {
  switch (outcome.kind) {
    case "imported":
      return m.import_outcome_imported();
    case "already":
      return m.import_outcome_already();
    case "failed":
      return m.import_outcome_failed({ reason: errorText(outcome.error) });
    case "unanalysed":
      return m.import_outcome_unanalysed();
    case "cancelled":
      return m.import_outcome_cancelled();
  }
}

/** The results in a sentence for each outcome there was, with `unreadable` games that didn't read. */
export function importSummary(outcomes: Iterable<ImportOutcome>, unreadable: number): string[] {
  const all = [...outcomes];
  const count = (kind: ImportOutcome["kind"]) => all.filter((outcome) => outcome.kind === kind).length;
  const lines: [number, (count: { count: number }) => string][] = [
    [count("imported"), m.import_summary_imported],
    [count("already"), m.import_summary_already],
    [unreadable, m.import_summary_unreadable],
    [count("unanalysed"), m.import_summary_unanalysed],
    [count("failed"), m.import_summary_failed],
    [count("cancelled"), m.import_summary_cancelled],
  ];
  return lines.filter(([n]) => n > 0).map(([n, line]) => line({ count: n }));
}

/** A PGN's date ("2026.11.02"), formatted for the locale; null when any part is unknown ("??"). */
export function pgnDate(headers: PgnHeaders, locale: string): string | null {
  const match = /^(\d{4})\.(\d{2})\.(\d{2})$/.exec(headers.Date?.trim() ?? "");
  if (!match) return null;
  const [, year, month, day] = match.map(Number);
  if (year === undefined || month === undefined || day === undefined) return null;
  // A calendar date with no time zone: formatted in UTC, so it's never a day out.
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(
    new Date(Date.UTC(year, month - 1, day)),
  );
}
