import {
  bookExit,
  identifyOpening,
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
 * The opening book: a chunk of its own, fetched when a game or a review first needs it rather
 * than with the app. Never stale: it's the same table until the app changes.
 */
export const openingBookQuery = queryOptions({
  queryKey: ["openingBook"],
  queryFn: loadOpeningBook,
  staleTime: Infinity,
  gcTime: Infinity,
});

/** The opening book, or null while it loads. */
export const useOpeningBook = (): OpeningBook | null => useQuery(openingBookQuery).data ?? null;

/** Where a line first left the opening book, and what the book called the opening it had reached. */
export interface NamedBookExit extends BookExit {
  /** The table's name for the deepest named position before the move that left it, if any. */
  opening: string | null;
}

/** Where a line first left the opening book (`bookExit`), with the opening it had reached by then. */
export function namedBookExit(
  book: OpeningBook,
  startFen: string,
  moves: readonly string[],
): NamedBookExit | null {
  const exit = bookExit(book, startFen, moves);
  return (
    exit && { ...exit, opening: identifyOpening(book, startFen, moves.slice(0, exit.ply))?.name ?? null }
  );
}

/** The book's moves where a line left it, as a list in the player's locale ("Bb5, Bc4, d4"). */
export const bookMovesText = ({ continuations }: BookExit): string =>
  new Intl.ListFormat(getLocale(), { type: "unit", style: "short" }).format(continuations);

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

/** Gambits Black offers, accepted or not. */
const BLACK_GAMBIT = /\b(Benko|Budapest|Englund|Elephant|Latvian)\b|Countergambit/;
/** Black's defences and the systems Black sets up, whatever White plays. */
const BLACK_SYSTEM =
  /Defen[sc]e|\b(Sicilian|French|Caro-Kann|Pirc|Modern|Scandinavian|Alekhine|Nimzo-Indian|King's Indian|Queen's Indian|Gr[uü]nfeld|Benoni|Dutch|Slav)\b/;
/** White's attacks and gambits. The Queen's Gambit is both sides' game, as its names say. */
const WHITE_LINE = /\b(Attack|Gambit)\b/;
/** A gambit that has been answered is both sides' line from then on. */
const ANSWERED = /\b(Accepted|Declined)\b/;

/**
 * Whose opening a name of the opening table's is, when it is one side's: a defence or system is
 * Black's, an attack or gambit White's (a Black gambit's, Black's). Null for an opening both
 * sides play into (the Italian Game, the Queen's Gambit), or a gambit that has been answered. The
 * family ("Sicilian Defense" of "Sicilian Defense: Smith-Morra Gambit") decides; a line inside a
 * family that is neither side's counts only as a gambit or an attack ("Italian Game: Evans
 * Gambit"), as nearly every line of the Ruy Lopez is some "Defense".
 */
export function openingSide(name: string): "white" | "black" | null {
  const [family = "", line = ""] = name.split(": ");
  if (BLACK_GAMBIT.test(family)) return "black";
  if (WHITE_LINE.test(family) && !ANSWERED.test(family) && !family.startsWith("Queen's Gambit"))
    return "white";
  if (BLACK_SYSTEM.test(family)) return "black";
  if (BLACK_GAMBIT.test(line)) return "black";
  if (ANSWERED.test(name)) return null;
  return WHITE_LINE.test(line) ? "white" : null;
}
