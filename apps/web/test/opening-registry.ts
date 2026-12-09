import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { OpeningRegistry } from "@chess-teacher/pack";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { queryClient } from "../src/api/queries.ts";
import { loadOpeningPages, openingRegistryQuery } from "../src/lib/opening-pages.ts";

/** The registry the app ships. */
export const registry = await loadOpeningPages();

export type Registry = "loaded" | "loading" | "failed";

/**
 * The registry the app ships without the entry `id`: every opening the app offers has a page, so
 * this is how a test shows one that doesn't. The pack can't load the files without it, as other
 * entries name it as related.
 */
function registryWithout(id: string): OpeningRegistry {
  const left = registry.byId(id);
  if (!left) throw new Error(`no entry ${id}`);
  const entries = registry.entries.filter((e) => e !== left);
  // Then a name of the left-out entry's would fall to no other entry, as the wrapper says.
  for (const e of entries)
    for (const prefix of e.match)
      if (left.match.some((name) => name.startsWith(prefix)))
        throw new Error(`${e.id} would match a name of ${id}'s without it`);
  return {
    entries,
    byId: (other) => (other === id ? undefined : registry.byId(other)),
    findOpeningPage(tableName) {
      const page = registry.findOpeningPage(tableName);
      return page === left ? undefined : page;
    },
  };
}

/**
 * Renders inside a query client with the registry loaded, on its way or failed to load; loaded
 * `without` an entry, the registry is the app's but for it.
 */
export async function withRegistry(
  element: ReturnType<typeof createElement>,
  state: Registry = "loaded",
  { without }: { without?: string } = {},
): Promise<string> {
  const client = new QueryClient({ defaultOptions: queryClient.getDefaultOptions() });
  if (state === "loaded")
    client.setQueryData(openingRegistryQuery.queryKey, without ? registryWithout(without) : registry);
  // Failed while shown: mounting again would try again, which shows as loading.
  if (state === "failed") client.setQueryDefaults(openingRegistryQuery.queryKey, { retryOnMount: false });
  if (state === "failed")
    await client.prefetchQuery({
      ...openingRegistryQuery,
      queryFn: () => Promise.reject(new Error("offline")),
      retry: false,
    });
  return renderToStaticMarkup(createElement(QueryClientProvider, { client }, element));
}
