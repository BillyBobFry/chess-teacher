import type { ReactNode } from "react";
import { openingPageFor, useOpeningRegistry } from "../lib/opening-pages.ts";
import { hrefOf } from "../lib/router.ts";
import { Link } from "../ui/Link.tsx";

/**
 * An opening's name, linked to its page when the registry has one for `name` (a name of the
 * opening table's, or how it starts). Plain text otherwise, and until the registry has loaded:
 * then it becomes a link in place, in the same words.
 */
export function OpeningPageLink({ name, children }: { name: string; children: ReactNode }) {
  const page = openingPageFor(useOpeningRegistry(), name);
  if (!page) return <>{children}</>;
  return (
    <Link variant="text" href={hrefOf({ page: "opening", id: page.id })}>
      {children}
    </Link>
  );
}
