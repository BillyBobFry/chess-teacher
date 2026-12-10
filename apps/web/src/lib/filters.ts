import {
  COLOURS,
  GAME_MODES,
  GAME_ORIGINS,
  LISTED_OUTCOMES,
  OPENING_FAMILY_MAX,
  type GamesQuery,
} from "@chess-teacher/contract";

/** What the list of finished games is narrowed to: each filter left out matches every game. */
export type GameFilters = Omit<GamesQuery, "status">;

const oneOf = <T extends string>(options: readonly T[], value: string | null): T | undefined =>
  options.find((o) => o === value);

/**
 * The filters a page's query string names, the API's own words (`?source=imported&outcome=lost`).
 * A value it doesn't know, from a hand-edited URL, is left out rather than refused.
 */
export function filtersOf(search: string): GameFilters {
  const params = new URLSearchParams(search);
  const source = oneOf(GAME_ORIGINS, params.get("source"));
  const mode = oneOf(GAME_MODES, params.get("mode"));
  const outcome = oneOf(LISTED_OUTCOMES, params.get("outcome"));
  const colour = oneOf(COLOURS, params.get("colour"));
  // Any family the API takes: one the player has no games of lists none, as the API says.
  const family = params.get("opening");
  const opening = family && family.length <= OPENING_FAMILY_MAX ? family : undefined;
  return {
    ...(source && { source }),
    ...(mode && { mode }),
    ...(outcome && { outcome }),
    ...(colour && { colour }),
    ...(opening && { opening }),
  };
}

/** Always in this order, so the same filters make the same URL whichever was set first. */
const FIELDS = [
  "status",
  "source",
  "mode",
  "outcome",
  "colour",
  "opening",
] as const satisfies readonly (keyof GamesQuery)[];

/** A query string of these filters, and the status if given, leaving out those not set. */
export function searchOf(query: GamesQuery): URLSearchParams {
  const params = new URLSearchParams();
  for (const name of FIELDS) {
    const value = query[name];
    if (value !== undefined) params.set(name, value);
  }
  return params;
}

/** How many filters are on. */
export const filterCount = (filters: GameFilters): number =>
  Object.values(filters).filter((v) => v !== undefined).length;
