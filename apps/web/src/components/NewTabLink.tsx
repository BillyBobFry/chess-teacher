import { ExternalLink } from "lucide-react";
import type { ReactNode } from "react";
import { m } from "../paraglide/messages.js";
import { Link } from "../ui/Link.tsx";

/**
 * A link that opens in a new tab, and says so before it's pressed: an icon beside it, and words
 * for screen readers (UX-36). On its own, not in a sentence, so it takes a full 44px target on a
 * touch screen (UX-23).
 */
export function NewTabLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link variant="link" href={href} target="_blank" rel="noopener" className="gap-1 pointer-coarse:min-h-11">
      {children}
      <ExternalLink aria-hidden className="size-4 shrink-0" />
      <span className="sr-only">{m.link_new_tab()}</span>
    </Link>
  );
}
