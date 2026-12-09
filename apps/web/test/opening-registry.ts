import type { OpeningRegistry } from "@chess-teacher/pack";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { queryClient } from "../src/api/queries.ts";
import { loadOpeningPages, openingRegistryQuery } from "../src/lib/opening-pages.ts";

/** The registry the app ships. */
export const registry = await loadOpeningPages();

export type Registry = "loaded" | "loading" | "failed";

/** Renders inside a query client with the registry loaded, on its way or failed to load. */
export async function withRegistry(
  element: ReturnType<typeof createElement>,
  state: Registry = "loaded",
  loaded: OpeningRegistry = registry,
): Promise<string> {
  const client = new QueryClient({ defaultOptions: queryClient.getDefaultOptions() });
  if (state === "loaded") client.setQueryData(openingRegistryQuery.queryKey, loaded);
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
