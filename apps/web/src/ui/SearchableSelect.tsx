import { Check, ChevronDown } from "lucide-react";
import { useRef } from "react";
import {
  Button,
  ComboBox,
  FieldError,
  Group,
  Input,
  Label,
  ListBox,
  ListBoxItem,
  ListLayout,
  Popover,
  Text,
  useFilter,
  Virtualizer,
} from "react-aria-components";
import { pressable } from "./Button.tsx";
import { floatingPanel } from "./Popover.tsx";

/** Every entry's height, fixed so a list of hundreds only renders the ones in view (UX-23: 44px). */
const ROW_HEIGHT = 44;

const item = [
  "flex h-11 cursor-pointer items-center gap-2 rounded-control px-2.5 text-fg outline-none",
  // UX-8 and UX-46: a neutral step on hover or arrow-key focus, one more when pressed.
  "data-focused:bg-surface-muted data-hovered:bg-surface-muted data-pressed:bg-border",
].join(" ");

/**
 * Each entry's key. A name's is prefixed, so the last entry's can't be any name. Keys must stay
 * plain text: React Aria finds the focused row (to scroll it into view, as the up arrow lands on
 * "Other…" from the field) by its key in a CSS selector, which can't match a control character.
 */
const OTHER = "other";
const keyOf = (name: string) => `name:${name}`;
const NAME_KEY = /^name:/;

/**
 * One choice from a long list of names, such as a provider's models (UX-56): typing filters the
 * list, the arrow keys move through it, and what is typed is never the value itself. A value not
 * in the list (saved before the list was read) is kept, first in the list, rather than blanked.
 * Its last entry, `otherLabel`, is for a name not in the list: it calls `onOther`, for the caller
 * to offer a text field instead, and shows whatever is typed.
 */
export function SearchableSelect({
  label,
  value,
  onChange,
  options,
  otherLabel,
  onOther,
  description,
  errorMessage,
  className,
}: {
  /** Shown above the field (UX-57); also names the list's button. */
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly string[];
  otherLabel: string;
  onOther: () => void;
  /** A hint between the label and the field, which an error replaces (UX-20). */
  description: string;
  /** Shown, and the field marked invalid, after a submit found it so (UX-20). */
  errorMessage?: string;
  /** Placement only (margin, width). */
  className?: string;
}) {
  const { contains } = useFilter({ sensitivity: "base" });
  const names = value && !options.includes(value) ? [value, ...options] : options;
  const items = [...names.map((name) => ({ id: keyOf(name), name })), { id: OTHER, name: otherLabel }];
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // The row the list opens on (the one chosen, or "Other…" for the up arrow) is in view, though
  // far down a long list: React Aria scrolls to the rows the arrow keys move to, but not to the
  // first, as the list isn't laid out yet when it looks.
  const showOpeningRow = () =>
    requestAnimationFrame(() => {
      const id = inputRef.current?.getAttribute("aria-activedescendant");
      const row = id ? document.getElementById(id) : null;
      const list = listRef.current;
      if (!row || !list) return;
      const r = row.getBoundingClientRect();
      const l = list.getBoundingClientRect();
      if (r.top < l.top) list.scrollTop += r.top - l.top;
      else if (r.bottom > l.bottom) list.scrollTop += r.bottom - l.bottom;
    });
  return (
    <ComboBox
      onOpenChange={(open) => {
        if (open) showOpeningRow();
      }}
      selectedKey={value ? keyOf(value) : null}
      // The field shows the value from the start: React Aria fills it from the list, which is
      // empty on the first render, and only once the field is left, so one taking focus as it
      // appears would show nothing (each name is its own text, so this is the same). Read once:
      // a `value` changed from outside while the provider stays the same isn't followed here, which
      // nothing does today.
      defaultInputValue={value}
      onSelectionChange={(key) => {
        if (key === OTHER) onOther();
        else if (typeof key === "string") onChange(key.replace(NAME_KEY, ""));
      }}
      // "Other" stays offered whatever is typed: it is the way out when nothing matches.
      defaultFilter={(text, typed) => text === otherLabel || contains(text, typed)}
      {...(errorMessage !== undefined ? { isInvalid: true } : {})}
      className={["group flex flex-col gap-1", className].filter(Boolean).join(" ")}
    >
      <Label className="text-sm font-semibold">{label}</Label>
      {errorMessage === undefined && (
        <Text slot="description" className="text-sm text-fg-muted">
          {description}
        </Text>
      )}
      {/* UX-20: the error sits between the label and the field. */}
      <FieldError className="text-sm text-warning">{errorMessage}</FieldError>
      <Group
        className={[
          "flex min-h-11 w-full items-stretch rounded-control border border-border bg-surface text-fg",
          // The box round the field and its button reads the field's invalid state, as SecretField's does.
          "group-data-invalid:border-warning",
          // UX-22: a ring for keyboard focus only, round the field and its button together.
          "data-focus-visible:outline-2 data-focus-visible:outline-offset-1 data-focus-visible:outline-solid data-focus-visible:outline-primary",
        ].join(" ")}
      >
        <Input
          ref={inputRef}
          autoComplete="off"
          spellCheck="false"
          // The box round it has the border; without one here, the browser's default border shows.
          className="min-w-0 flex-1 rounded-s-control border-0 bg-transparent px-3 py-2 text-fg outline-none [font:inherit]"
        />
        <Button
          className={[
            ...pressable,
            // A 44px target (UX-23) in a box as tall as a text field's: it reaches over the box's
            // top and bottom border, with its fill kept inside them.
            "-my-px flex min-h-11 min-w-11 items-center justify-center rounded-e-control border-x-0 border-y border-transparent bg-transparent bg-clip-padding text-fg",
            "data-hovered:bg-surface-muted data-pressed:bg-border",
          ].join(" ")}
        >
          <ChevronDown aria-hidden className="size-5 shrink-0" />
        </Button>
      </Group>
      <Popover
        placement="bottom start"
        offset={4}
        className={`${floatingPanel} flex w-(--trigger-width) flex-col p-1.5`}
      >
        {/* Only the rows in view are rendered, the arrow keys and typing moving through all of them. */}
        <Virtualizer layout={ListLayout} layoutOptions={{ rowHeight: ROW_HEIGHT }}>
          <ListBox
            ref={listRef}
            items={items}
            className="max-h-80 min-h-0 shrink overflow-y-auto outline-none"
          >
            {(entry) =>
              entry.id === OTHER ? (
                <ListBoxItem id={OTHER} textValue={otherLabel} className={`${item} border-t border-border`}>
                  <span aria-hidden className="size-5 shrink-0" />
                  <span>{otherLabel}</span>
                </ListBoxItem>
              ) : (
                <ListBoxItem id={entry.id} textValue={entry.name} className={item}>
                  {({ isSelected }) => (
                    <>
                      <Check aria-hidden className={`size-5 shrink-0 ${isSelected ? "" : "invisible"}`} />
                      {/* One line, as every row is as tall: a long name ends in "…", whole in the field. */}
                      <span className={`min-w-0 truncate ${isSelected ? "font-semibold" : ""}`}>
                        {entry.name}
                      </span>
                    </>
                  )}
                </ListBoxItem>
              )
            }
          </ListBox>
        </Virtualizer>
      </Popover>
    </ComboBox>
  );
}
