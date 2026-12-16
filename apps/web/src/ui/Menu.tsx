import { Check } from "lucide-react";
import type { ReactNode } from "react";
import {
  Header,
  Menu as AriaMenu,
  MenuItem as AriaMenuItem,
  MenuSection as AriaMenuSection,
  MenuTrigger as AriaMenuTrigger,
  Popover,
  Separator,
  type MenuItemProps,
  type MenuTriggerProps,
} from "react-aria-components";
import { floatingPanel } from "./Popover.tsx";

/** Pairs a trigger (a `Button`) with its `Menu`: `<MenuTrigger><Button>…</Button><Menu>…</Menu></MenuTrigger>`. */
export function MenuTrigger(props: MenuTriggerProps) {
  return <AriaMenuTrigger {...props} />;
}

/** A list of actions. Arrow keys move between items; choosing an action closes the menu. */
export function Menu({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Popover placement="bottom end" offset={6} className={`${floatingPanel} w-60 p-1.5`}>
      <AriaMenu aria-label={label} className="outline-none">
        {children}
      </AriaMenu>
    </Popover>
  );
}

// No rule under a heading: its own style sets it apart from its items, and `MenuSeparator`
// goes between sections.
const sectionHeader = "px-2.5 pt-1.5 pb-1";

/** An item's box and states; its text colour is its tone's. */
const itemBox = [
  // A link item (`href`) is an `<a>`, but an item like the rest: not underlined.
  "flex min-h-11 cursor-pointer items-center rounded-control px-2.5 no-underline outline-none",
  // UX-8 and UX-46: a neutral step on hover or arrow-key focus, one more when pressed.
  "data-focused:bg-surface-muted data-hovered:bg-surface-muted data-pressed:bg-border",
].join(" ");
const item = `${itemBox} text-fg`;

/** A group of items under a heading that screen readers read as the group's name. */
export function MenuSection({ header, children }: { header: ReactNode; children: ReactNode }) {
  return (
    <AriaMenuSection>
      <Header className={sectionHeader}>{header}</Header>
      {children}
    </AriaMenuSection>
  );
}

/**
 * A section's name, as a section header: small, uppercase and quieter than the items, so it reads
 * as a label. `verbatim` keeps the case, for text that is someone's own, such as their name.
 */
export function MenuSectionTitle({ children, verbatim }: { children: ReactNode; verbatim?: boolean }) {
  return (
    <span
      className={`block text-xs font-semibold text-fg-muted ${verbatim ? "" : "tracking-wide uppercase"}`}
    >
      {children}
    </span>
  );
}

/** A line under a section's title, such as an allowance: as quiet as the title, in its own case. */
export function MenuSectionNote({ children }: { children: ReactNode }) {
  return <span className="block text-xs text-fg-muted">{children}</span>;
}

/** `critical`: an action that can't be undone (deleting), confirmed first (UX-15), last and set apart. */
export function MenuItem({
  tone = "normal",
  ...props
}: Omit<MenuItemProps, "className"> & { tone?: "normal" | "critical" }) {
  return <AriaMenuItem {...props} className={tone === "critical" ? `${itemBox} text-critical` : item} />;
}

/** A rule between groups of items: between a menu's sections, or before an item that can't be undone. */
export function MenuSeparator() {
  return <Separator className="mx-1 my-1.5 border-t border-border" />;
}

/**
 * A group of options of which exactly one is chosen, read as radio items. The chosen one has a
 * check beside its label (UX-36). Choosing applies at once and leaves the menu open, so the
 * player sees the change and can choose again (UX-9).
 */
export function MenuRadioSection<T extends string>({
  header,
  value,
  onChange,
  options,
}: {
  header: ReactNode;
  value: T;
  onChange: (value: T) => void;
  options: readonly { value: T; label: string }[];
}) {
  return (
    <AriaMenuSection
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={[value]}
      onSelectionChange={(keys) => {
        if (keys === "all") return;
        const picked = options.find((o) => keys.has(o.value));
        if (picked) onChange(picked.value);
      }}
    >
      <Header className={sectionHeader}>{header}</Header>
      {options.map((o) => (
        <AriaMenuItem
          key={o.value}
          id={o.value}
          textValue={o.label}
          shouldCloseOnSelect={false}
          className={item}
        >
          {({ isSelected }) => (
            <>
              <Check aria-hidden className={`me-2 size-5 shrink-0 ${isSelected ? "" : "invisible"}`} />
              {o.label}
            </>
          )}
        </AriaMenuItem>
      ))}
    </AriaMenuSection>
  );
}
