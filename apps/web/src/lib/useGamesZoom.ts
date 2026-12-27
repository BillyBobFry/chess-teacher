import type { ProgressGames } from "@chess-teacher/contract";
import { useState } from "react";
import { gamesSearch, windowOf, zoomSteps, type Zoom, type ZoomSteps } from "./chart-zoom.ts";
import { replaceSearch, useSearch } from "./router.ts";

/**
 * How many of the latest games a page of charts asks for. In the URL, so a reload, and Back from
 * a game or a lesson, keep it.
 */
export const useGamesWindow = (): ProgressGames => windowOf(useSearch());

/** A page's zoom, for its chart's buttons and gestures. */
export interface GamesZoom {
  /** Games loaded and shown now; those asked for may still be on their way. */
  games: number;
  steps: ZoomSteps;
  /** Goes a step, or stays where there is none that way. */
  onZoom: (zoom: Zoom) => void;
}

/** The zoom of a page that asked for its latest `asked` games and shows `shown` of them. */
export function gamesZoom(asked: ProgressGames, shown: number, isSettled: boolean): GamesZoom {
  const steps = zoomSteps(asked, isSettled ? shown : null);
  return {
    games: shown,
    steps,
    onZoom: (zoom) => {
      const games = steps[zoom];
      if (games !== null) replaceSearch(new URLSearchParams(gamesSearch(games)));
    },
  };
}

/**
 * A query's data, or the last it had once a request for another zoom has failed: the page stays,
 * with the way back to the zoom that worked, under the error.
 */
export function useKept<T>(data: T | undefined): T | undefined {
  const [kept, setKept] = useState(data);
  if (data !== undefined && data !== kept) setKept(data);
  return data ?? kept;
}
