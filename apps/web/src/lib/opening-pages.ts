import { PRINCIPLE_IDS } from "@chess-teacher/core";
import { baseLocale, type Locale } from "@chess-teacher/lesson-text";
import type { OpeningPage, OpeningRegistry, OpeningText } from "@chess-teacher/pack";
import { queryOptions, useQuery } from "@tanstack/react-query";

/**
 * The opening registry's files (docs/spec/openings.md), each named after its entry's id (the
 * pack's tests check that). Not loaded with the app: only their names are, so a page's URL is
 * known to be one before the registry arrives.
 */
const FILES = import.meta.glob<string>("../../../../openings/*.yaml", { query: "?raw", import: "default" });

const IDS: ReadonlySet<string> = new Set(
  Object.keys(FILES).map((path) => path.slice(path.lastIndexOf("/") + 1, -".yaml".length)),
);

/** Whether an opening has a page: the registry has an entry with this id. */
export const isOpeningPageId = (id: string): boolean => IDS.has(id);

/**
 * The registry: its files (a small chunk each) and the loader, fetched together when it's first
 * needed. Only the files' names are in the app itself.
 */
export async function loadOpeningPages(): Promise<OpeningRegistry> {
  const [{ loadOpeningRegistry }, sources] = await Promise.all([
    import("@chess-teacher/pack"),
    Promise.all(Object.values(FILES).map((load) => load())),
  ]);
  return loadOpeningRegistry(sources, { principles: PRINCIPLE_IDS });
}

/**
 * The opening registry: fetched when a name that might have a page, or a page, is first shown.
 * Never stale: it's the same until the app changes.
 */
export const openingRegistryQuery = queryOptions({
  queryKey: ["openingRegistry"],
  queryFn: loadOpeningPages,
  staleTime: Infinity,
  gcTime: Infinity,
});

/** The opening registry, or null while it loads or if it didn't. */
export const useOpeningRegistry = (): OpeningRegistry | null => useQuery(openingRegistryQuery).data ?? null;

/**
 * The page for a name of the opening table's ("Sicilian Defense: Najdorf Variation" has the
 * Sicilian's), or undefined: none has one until the registry has loaded.
 */
export const openingPageFor = (
  registry: OpeningRegistry | null,
  tableName: string,
): OpeningPage | undefined => registry?.findOpeningPage(tableName);

/**
 * A page's text in the player's locale where the entry has it, otherwise in en-GB: the whole
 * page at once, principles' lines included, so a page never mixes two locales. `shown` is the
 * locale it is in, for the rest of the page's words that come from elsewhere.
 */
export function openingPageText(
  page: OpeningPage,
  locale: Locale,
): {
  shown: Locale;
  text: OpeningText;
  why: (principle: OpeningPage["principles"][number]) => string;
} {
  const shown = page.text[locale] ? locale : baseLocale;
  const text = page.text[shown];
  // The loader refuses an entry without en-GB.
  if (!text) throw new Error(`opening ${page.id} has no ${baseLocale} text`);
  return { shown, text, why: (principle) => principle.why[shown] ?? "" };
}
