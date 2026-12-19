import { useId, type ReactNode, type RefObject } from "react";

/** A card's box, shared with its skeleton. */
export const CARD = "mb-6 flex flex-col gap-4 rounded-panel border border-border p-4";

/** One of the page's forms, a region named by its heading, to find and to jump to. */
export function Card({ title, children }: { title: string; children: ReactNode }) {
  const heading = useId();
  return (
    <section className={CARD} aria-labelledby={heading}>
      <h2 id={heading} className="m-0 text-xl">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** After a submit that found errors, the first field to fix takes focus (UX-20). */
export const focusFirstInvalid = (form: RefObject<HTMLFormElement | null>) =>
  requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
