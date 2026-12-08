import { loadOpeningBook, type BookExit, type OpeningBook } from "@chess-teacher/core";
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
