/**
 * Saving games to the server. Saves are queued and coalesced: the latest snapshot is what
 * gets saved, one request at a time, each based on the version the previous save returned.
 */

import type { CreateGameBody, GameRecord, GameSource, RevealState } from "@chess-teacher/contract";
import type { SessionState } from "@chess-teacher/core";
import { HttpError, api, contractState } from "../api/client.ts";
import {
  activeGamesQuery,
  createGameMutation,
  importGameMutation,
  queryClient,
  runMutation,
  saveGame,
  savedGameQuery,
} from "../api/queries.ts";
import { m } from "../paraglide/messages.js";

export interface SavedGame {
  version: 1;
  /** Server id (assigned when the game is created). */
  id: string;
  /** The server's version of this game, for conflict detection. */
  stateVersion: number;
  state: SessionState;
  opponentRating: number;
  reveal: RevealState | null;
  finished: boolean;
}

/**
 * A game from the player's account, played here or imported. An imported game's opponent
 * rating may be unknown. With when it was played and its opening, for its date and its PGN.
 */
export type LoadedGame = Omit<SavedGame, "opponentRating"> &
  Pick<GameRecord, "opening" | "updatedAt" | "playedAt" | "playedTimeKnown"> & {
    source: GameSource;
    opponentRating: number | null;
  };

/** The game in progress, as the server has it now. */
export async function loadActiveGame(): Promise<SavedGame | null> {
  const [latest] = await queryClient.fetchQuery({ ...activeGamesQuery, staleTime: 0 });
  if (!latest) return null;
  const g = await queryClient.fetchQuery({ ...savedGameQuery(latest.id), staleTime: 0 });
  // A game in progress is played here, so it has its opponent's rating: an imported one is finished.
  return g.opponentRating === null ? null : { ...g, opponentRating: g.opponentRating };
}

export type NewGame = Omit<SavedGame, "id" | "stateVersion" | "version">;

export const createGame = (game: NewGame) => runMutation(createGameMutation, game);

export const importGame = (body: CreateGameBody) => runMutation(importGameMutation, body);

/** Which of these imports (`externalId`s) the player made before (`importedBefore`). */
export const checkImported = (externalIds: string[]) => api.checkImported({ externalIds });

export class ConflictError extends Error {}

/** Serialises saves for one game and reports conflicts. */
export class Saver {
  private latest: SavedGame | null = null;
  private running: Promise<void> | null = null;

  constructor(
    private version: number,
    /** Called after each successful save with the snapshot that was saved. */
    private readonly onSaved: (saved: SavedGame) => void,
    private readonly onError: (err: Error) => void,
  ) {}

  save(game: SavedGame): void {
    this.latest = game;
    this.running ??= this.drain().finally(() => (this.running = null));
  }

  /** Resolves once everything queued so far has been saved. */
  async flush(): Promise<void> {
    while (this.running) await this.running;
  }

  private async drain(): Promise<void> {
    while (this.latest) {
      const g = this.latest;
      this.latest = null;
      try {
        const r = await runMutation(saveGame, {
          id: g.id,
          body: {
            state: contractState(g.state),
            opponentRating: g.opponentRating,
            reveal: g.reveal,
            finished: g.finished,
            expectedVersion: this.version,
          },
        });
        this.version = r.stateVersion;
        this.onSaved({ ...g, stateVersion: r.stateVersion });
      } catch (err) {
        this.latest = null;
        this.onError(
          err instanceof HttpError && err.status === 409
            ? new ConflictError(m.error_conflict())
            : err instanceof Error
              ? err
              : new Error(String(err)),
        );
        return;
      }
    }
  }
}
