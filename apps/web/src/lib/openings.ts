import { loadOpeningBook, type OpeningBook } from "@chess-teacher/core";
import { queryOptions, useQuery } from "@tanstack/react-query";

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

