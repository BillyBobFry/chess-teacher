import {
  loadOpeningBook,
  openingChoice,
  type BookExit,
  type OpeningBook,
  type OpeningId,
} from "@chess-teacher/core";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { m } from "../paraglide/messages.js";
import { getLocale } from "../paraglide/runtime.js";

/**
 * The opening book: a chunk of its own, fetched when a review first needs it rather than with
 * the app. Never stale: it's the same table until the app changes.
 */
export const openingBookQuery = queryOptions({
  queryKey: ["openingBook"],
  queryFn: loadOpeningBook,
  staleTime: Infinity,
  gcTime: Infinity,
});

/** The opening book, or null while it loads. */
export const useOpeningBook = (): OpeningBook | null => useQuery(openingBookQuery).data ?? null;

/** What the move that left the book did, and the book's moves there instead, in one line. */
export const bookExitText = ({ continuations }: BookExit): string =>
  m.moves_book_exit({
    moves: new Intl.ListFormat(getLocale(), { type: "unit", style: "short" }).format(continuations),
  });

/** What each opening a player can choose is called, and the idea behind it, in one sentence. */
const OPENING_TEXT: Record<OpeningId, { name: () => string; idea: () => string }> = {
  italian: { name: m.opening_italian, idea: m.opening_italian_idea },
  "ruy-lopez": { name: m.opening_ruy_lopez, idea: m.opening_ruy_lopez_idea },
  scotch: { name: m.opening_scotch, idea: m.opening_scotch_idea },
  "four-knights": { name: m.opening_four_knights, idea: m.opening_four_knights_idea },
  vienna: { name: m.opening_vienna, idea: m.opening_vienna_idea },
  "kings-gambit": { name: m.opening_kings_gambit, idea: m.opening_kings_gambit_idea },
  "queens-gambit": { name: m.opening_queens_gambit, idea: m.opening_queens_gambit_idea },
  london: { name: m.opening_london, idea: m.opening_london_idea },
  colle: { name: m.opening_colle, idea: m.opening_colle_idea },
  catalan: { name: m.opening_catalan, idea: m.opening_catalan_idea },
  english: { name: m.opening_english, idea: m.opening_english_idea },
  reti: { name: m.opening_reti, idea: m.opening_reti_idea },
  "open-game": { name: m.opening_open_game, idea: m.opening_open_game_idea },
  sicilian: { name: m.opening_sicilian, idea: m.opening_sicilian_idea },
  french: { name: m.opening_french, idea: m.opening_french_idea },
  "caro-kann": { name: m.opening_caro_kann, idea: m.opening_caro_kann_idea },
  scandinavian: { name: m.opening_scandinavian, idea: m.opening_scandinavian_idea },
  pirc: { name: m.opening_pirc, idea: m.opening_pirc_idea },
  "queens-gambit-declined": {
    name: m.opening_queens_gambit_declined,
    idea: m.opening_queens_gambit_declined_idea,
  },
  slav: { name: m.opening_slav, idea: m.opening_slav_idea },
  "kings-indian": { name: m.opening_kings_indian, idea: m.opening_kings_indian_idea },
  "nimzo-indian": { name: m.opening_nimzo_indian, idea: m.opening_nimzo_indian_idea },
  dutch: { name: m.opening_dutch, idea: m.opening_dutch_idea },
  grunfeld: { name: m.opening_grunfeld, idea: m.opening_grunfeld_idea },
};

/**
 * A chosen opening's name and idea, in the player's locale. Null for an id the list no longer
 * has, as a game saved by an older version may hold.
 */
export function openingText(id: string): { name: string; idea: string } | null {
  const choice = openingChoice(id);
  if (!choice) return null;
  const text = OPENING_TEXT[choice.id];
  return { name: text.name(), idea: text.idea() };
}
