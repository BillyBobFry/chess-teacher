import type { ReactNode } from "react";
import { hrefOf } from "../lib/router.ts";
import { m } from "../paraglide/messages.js";
import { Link } from "../ui/Link.tsx";
import { Toasts, type ToastMessage } from "../ui/Toast.tsx";

export function Shell({
  nav,
  layout,
  toasts,
  children,
}: {
  nav?: ReactNode;
  /**
   * `page` scrolls, with the footer at the end. `game` fills the screen exactly, with nothing
   * to scroll past: its panel scrolls instead, and Licences is in the account menu.
   */
  layout: "page" | "game";
  /**
   * Shown on every page, so news outlasts the page that gave it ("Game deleted." on the page the
   * player goes back to). Null signed out, where there is none.
   */
  toasts: readonly ToastMessage[] | null;
  children: ReactNode;
}) {
  return (
    <div className={`flex flex-col ${layout === "game" ? "h-dvh" : "min-h-dvh"}`}>
      {/* Wraps rather than scrolls: on a narrow phone the nav takes a second line (UX-40). */}
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border bg-surface px-4 py-3 max-sm:px-3 max-sm:py-2">
        {/* Through the router, not a page load: the way home from a game keeps the engine ready
            and a save on its way. */}
        <Link variant="heading" href={hrefOf({ page: "home" })}>
          <span className="text-lg font-bold whitespace-nowrap">
            <span className="me-1 text-2xl" aria-hidden>
              ♞
            </span>{" "}
            {m.app_name()}
          </span>
        </Link>
        <nav className="ms-auto flex items-center gap-2">{nav}</nav>
      </header>
      {children}
      {layout === "page" && (
        <footer className="mt-auto px-4 py-4 text-sm">
          <Link variant="link" href={hrefOf({ page: "licences" })}>
            {m.footer_licences()}
          </Link>
        </footer>
      )}
      {toasts && <Toasts toasts={toasts} />}
    </div>
  );
}
