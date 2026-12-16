import type { ReactNode } from "react";
import {
  Button,
  Disclosure as AriaDisclosure,
  DisclosureGroup as AriaDisclosureGroup,
  DisclosurePanel,
  type Key,
} from "react-aria-components";
import { pressable } from "./Button.tsx";

export type { Key };

/** A row's rule, and its summary's box: shared with the skeleton, so it comes at the same size. */
const ROW = "border-b border-border";
const SUMMARY = "px-1 py-2.5";

/** A list of `Disclosure`s where opening one closes the others. */
export function DisclosureGroup({
  expanded,
  onExpandedChange,
  children,
  className,
}: {
  /** Controlled, so a panel's heavy content (boards) is only built while it is open. */
  expanded: Key | null;
  onExpandedChange: (expanded: Key | null) => void;
  children: ReactNode;
  /** Placement only. */
  className?: string;
}) {
  return (
    <AriaDisclosureGroup
      expandedKeys={expanded === null ? [] : [expanded]}
      onExpandedChange={(keys) => onExpandedChange([...keys][0] ?? null)}
      className={className}
    >
      {children}
    </AriaDisclosureGroup>
  );
}

/** A row that shows more below it when pressed. `summary` is the row's content. */
export function Disclosure({ id, summary, children }: { id: Key; summary: ReactNode; children: ReactNode }) {
  return (
    <AriaDisclosure id={id} className={ROW}>
      <Button
        slot="trigger"
        className={[
          SUMMARY,
          "block w-full border-0 bg-transparent text-start text-fg",
          ...pressable,
          // UX-8: a neutral step on hover; UX-46: one more when pressed.
          "data-hovered:bg-surface-muted data-pressed:bg-border data-focus-visible:-outline-offset-2",
        ].join(" ")}
      >
        {summary}
      </Button>
      {/* Closed, the panel stays in the layout (hidden="until-found"), so its spacing is inside it:
          a closed row is its summary and its rule, as tall as its skeleton. */}
      <DisclosurePanel>
        <div className="px-1 pb-4">{children}</div>
      </DisclosurePanel>
    </AriaDisclosure>
  );
}

/** A `Disclosure` row on its way, inside a `Skeleton`: `summary` is the bars in its summary's shape. */
export function DisclosureSkeleton({ summary }: { summary: ReactNode }) {
  return (
    <div className={ROW}>
      <div className={SUMMARY}>{summary}</div>
    </div>
  );
}
