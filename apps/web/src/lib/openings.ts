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

type Side = "white" | "black";

/** Black's lines the table names as it names White's attacks, wherever they are played. */
const BLACK_LINE = /Counter(gambit|attack)\b|\bSchliemann Defense\b|^Ruy Lopez: Marshall Attack\b/;
/** Black's defences and the systems Black sets up, whatever White plays. */
const BLACK_SYSTEM =
  /Defen[sc]e|\b(Sicilian|French|Caro-Kann|Pirc|Modern|Scandinavian|Alekhine|Nimzo-Indian|King's Indian|Queen's Indian|Gr[uü]nfeld|Benoni|Dutch|Slav)\b/;
/** White's attacks, and either side's gambits. The Queen's Gambit is both sides' game, as its names say. */
const ONE_SIDED = /\b(Attack|Gambit)\b/;
/** A gambit that has been answered, and the rest of its name. */
const ANSWERED = / (Accepted|Declined)\b.*/;

const movers = new WeakMap<OpeningBook, ReadonlyMap<string, Side>>();

/** Which side played the last move of each named line in the book. */
function moverOf(book: OpeningBook): ReadonlyMap<string, Side> {
  let found = movers.get(book);
  if (!found) {
    const byName = new Map<string, Side>();
    for (const [key, { named }] of book.positions) {
      // The key's second field is the side to move, so the other side moved last.
      if (named && !byName.has(named.name))
        byName.set(named.name, key.split(" ")[1] === "w" ? "black" : "white");
    }
    found = byName;
    movers.set(book, found);
  }
  return found;
}

/**
 * Whose opening a name of the opening table's is, when it is one side's. The line decides when
 * it is a gambit or an attack ("Sicilian Defense: Smith-Morra Gambit", "Italian Game: Evans
 * Gambit"), and the family when it isn't: a defence or system is Black's. In Black's defences only
 * the line's first part counts, so Black's opening stays Black's when White's attack comes later
 * ("Sicilian Defense: Najdorf Variation, English Attack"). An attack is White's, unless the table
 * names Black's lines that way too (a counterattack, the Marshall Attack). A gambit is the side's
 * that offered it, which the table shows: its named line ends on the gambit's move ("Bird Opening:
 * From's Gambit" is Black's, after 1. f4 e5). Once answered, Black's gambit is still Black's and
 * White's is both sides' line. Null for an opening both sides play into (the Italian Game, the
 * Queen's Gambit).
 */
export function openingSide(book: OpeningBook, name: string): Side | null {
  if (BLACK_LINE.test(name)) return "black";
  const [family = "", line = ""] = name.split(": ");
  const parts = line ? line.split(", ") : [];
  const blackFamily = BLACK_SYSTEM.test(family) && !ONE_SIDED.test(family);
  // The one-sided part that decides, and the name up to it, which the table names on its own.
  const candidates = [
    { part: family, upTo: family },
    ...parts.map((part, i) => ({ part, upTo: `${family}: ${parts.slice(0, i + 1).join(", ")}` })),
  ].filter((_, i) => !family.startsWith("Queen's Gambit") || i > 0);
  const decides = (blackFamily ? candidates.slice(1, 2) : candidates).find(({ part }) =>
    ONE_SIDED.test(part),
  );
  if (!decides) return blackFamily ? "black" : null;
  const { part, upTo } = decides;
  const answered = ANSWERED.test(part);
  const offered = upTo.slice(0, upTo.length - part.length) + part.replace(ANSWERED, "");
  const side: Side = /\bGambit\b/.test(part) ? (moverOf(book).get(offered) ?? "white") : "white";
  return side === "white" && answered ? null : side;
}
