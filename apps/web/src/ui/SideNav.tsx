import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Link as AriaLink } from "react-aria-components";

/**
 * The pages of one area of the app (the settings' areas): a column of links beside the page
 * from 48rem up, a row above it on a phone, wrapping rather than scrolling sideways. Links stay
 * in the Tab order, with no menu roles or arrow keys: it is navigation, not a menu.
 */
export function SideNav({ label, children }: { label: string; children: ReactNode }) {
  return (
    <nav aria-label={label}>
      <ul className="m-0 flex list-none flex-wrap gap-2 border-b border-border p-0 md:flex-col md:flex-nowrap md:gap-1 md:border-b-0">
        {children}
      </ul>
    </nav>
  );
}

/**
 * One page in a `SideNav`. The page shown is `aria-current="page"`, and says so by a rule and a
 * heavier weight as well as its colour (UX-36): under it on a phone, at its start beside the page.
 */
export function SideNavLink({
  href,
  isCurrent,
  icon: Icon,
  children,
}: {
  href: string;
  isCurrent: boolean;
  icon: LucideIcon;
  children: ReactNode;
}) {
  return (
    <li className="flex">
      <AriaLink
        href={href}
        aria-current={isCurrent ? "page" : undefined}
        className={[
          "-mb-px flex min-h-11 grow items-center gap-2 px-3 text-fg no-underline outline-none",
          "border-b-2 border-transparent md:mb-0 md:rounded-e-control md:border-b-0 md:border-s-2",
          // UX-8 and UX-46: a neutral step on hover, one more when pressed.
          "transition-[background-color] duration-150 ease-settle motion-reduce:transition-none",
          "data-hovered:bg-surface-muted data-pressed:bg-border",
          "data-focus-visible:outline-2 data-focus-visible:-outline-offset-2 data-focus-visible:outline-solid data-focus-visible:outline-primary",
          "aria-[current=page]:border-primary aria-[current=page]:font-semibold",
        ].join(" ")}
      >
        <Icon aria-hidden className="size-5 shrink-0" />
        {children}
      </AriaLink>
    </li>
  );
}
