import { ExternalLink } from "lucide-react";
import type { ReactNode } from "react";
import { m } from "../paraglide/messages.js";
import { Link } from "../ui/Link.tsx";

/**
 * A link that opens in a new tab, and says so before it's pressed: an icon beside it, and words
 * for screen readers (UX-36). It takes a full 44px target on a touch screen (UX-23), so it goes
 * where that can't stretch a line of text: on a line of its own, or as a flex item beside its
 * words (an opening's sources). Never inside a sentence.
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
