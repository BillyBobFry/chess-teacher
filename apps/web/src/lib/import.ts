/**
 * Importing games pasted as PGN: each is analysed on the device (D2) with the core's
 * `analyseGame`, one at a time, and saved as soon as it's done, so cancelling keeps the games
 * already saved.
 */

import { RATING, type CreateGameBody } from "@chess-teacher/contract";
import {
  AnalysisCancelled,
  gameOf,
  type AnalysisProgress,
  type Colour,
  type PgnGame,
  type PgnHeaders,
  type SessionState,
} from "@chess-teacher/core";
import { HttpError } from "../api/client.ts";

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
  /** Analysed, or not, but not saved. */
  | { kind: "failed"; error: unknown }
  /** Cancelled before its analysis finished. */
  | { kind: "cancelled" };

/** Lowercase hex, as the id is stored. */
const hex = (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");

/**
 * How an imported game is known, so importing it again is refused (`externalId`): the same
 * start and moves give the same id, whichever site exported it and whatever its headers say.
 * 128 bits of SHA-256: plenty for one player's games.
 */
export async function importIdOf(game: Pick<ReadableGame, "startFen" | "moves">): Promise<string> {
  const text = `${game.startFen}\n${game.moves.join(" ")}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return hex(digest).slice(0, 32);
}

/** A header's name of a player, or null when it gives none ("?" is PGN's unknown). */
export function playerName(headers: PgnHeaders, colour: Colour): string | null {
  const name = (colour === "w" ? headers.White : headers.Black)?.trim();
  return name && name !== "?" ? name : null;
}

const sameName = (a: string | null, b: string) => a !== null && a.toLowerCase() === b.toLowerCase();

/**
 * The side to choose for the player before they do: the one whose name is the account's, when
 * exactly one is. Otherwise none, and the player chooses.
 */
export function suggestedSide(headers: PgnHeaders, userName: string): Colour | null {
  const name = userName.trim();
  if (name === "") return null;
  const white = sameName(playerName(headers, "w"), name);
  const black = sameName(playerName(headers, "b"), name);
  if (white === black) return null;
  return white ? "w" : "b";
}

/** The other side's Elo, when it's a whole number the server takes as a rating; else unknown. */
export function opponentRatingOf(headers: PgnHeaders, userColour: Colour): number | null {
  const elo = (userColour === "w" ? headers.BlackElo : headers.WhiteElo)?.trim() ?? "";
  if (!/^\d+$/.test(elo)) return null;
  const rating = Number(elo);
  return rating >= RATING.min && rating <= RATING.max ? rating : null;
}

/**
 * Whether the PGN says the player lost by resigning: they lost (`Result`), the game didn't end
 * on the board, and `Termination` says resignation. Lichess writes "Normal" for that ("Time
 * forfeit" for a loss on time, "Abandoned" for a game left), Chess.com "... won by resignation".
 * Without a Termination nothing says the player resigned rather than ran out of time.
 */
function resigned(headers: PgnHeaders, state: SessionState): boolean {
  const lost = headers.Result === (state.userColour === "w" ? "0-1" : "1-0");
  const termination = headers.Termination?.trim() ?? "";
  return (
    lost && !gameOf(state).isGameOver() && (/resign/i.test(termination) || /^normal$/i.test(termination))
  );
}

/** What the server is sent for an analysed game (`analyseGame`'s state). */
async function bodyOf(choice: ImportChoice, analysed: SessionState): Promise<CreateGameBody> {
  const { headers } = choice.game;
  return {
    source: "pgn",
    // The contract types the state loosely; this is the core's, as for a played game.
    state: { ...analysed, resigned: resigned(headers, analysed) } as never,
    opponentRating: opponentRatingOf(headers, choice.userColour),
    externalId: await importIdOf(choice.game),
  };
}

/** Analyses a game: the core's `analyseGame` with the device's engines. */
export type Analyse = (
  played: { startFen: string; moves: readonly string[]; userColour: Colour },
  onProgress: NonNullable<AnalysisProgress["onProgress"]>,
  signal: AbortSignal,
) => Promise<SessionState>;

/**
 * Imports the chosen games in order, each analysed and then saved before the next starts.
 * Once `signal` is aborted, the game being analysed and the rest are left; a game whose
 * analysis had finished is still saved.
 */
export async function importGames(
  choices: readonly ImportChoice[],
  deps: {
    analyse: Analyse;
    create: (body: CreateGameBody) => Promise<{ id: string }>;
    signal: AbortSignal;
    onProgress: (progress: ImportProgress) => void;
  },
): Promise<ImportOutcome[]> {
  const outcomes: ImportOutcome[] = [];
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
        progress,
        deps.signal,
      );
    } catch (error) {
      outcomes.push(error instanceof AnalysisCancelled ? { kind: "cancelled" } : { kind: "failed", error });
      continue;
    }
    outcomes.push(await save(await bodyOf(choice, analysed), deps.create));
  }
  return outcomes;
}

async function save(
  body: CreateGameBody,
  create: (body: CreateGameBody) => Promise<{ id: string }>,
): Promise<ImportOutcome> {
  try {
    return { kind: "imported", gameId: (await create(body)).id };
  } catch (error) {
    if (error instanceof HttpError && error.body.error === "already_imported" && error.body.gameId)
      return { kind: "already", gameId: error.body.gameId };
    return { kind: "failed", error };
  }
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
