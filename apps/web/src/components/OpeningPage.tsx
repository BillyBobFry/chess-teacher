import { STANDARD_START, isPrincipleId } from "@chess-teacher/core";
import { principleTitle } from "@chess-teacher/lesson-text";
import type {
  OpeningPage as Entry,
  OpeningRegistry,
  OpeningSection,
  OpeningSegment,
  OpeningText,
} from "@chess-teacher/pack";
import { useQuery } from "@tanstack/react-query";
import { Fragment, useCallback, useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { useStepKeys } from "../game/useStepKeys.ts";
import { moveTitle, lineMoves } from "../lib/moves.ts";
import { openingPageText, openingRegistryQuery } from "../lib/opening-pages.ts";
import { hrefOf, navigate } from "../lib/router.ts";
import { m } from "../paraglide/messages.js";
import { getLocale } from "../paraglide/runtime.js";
import { Alert } from "../ui/Alert.tsx";
import { Button } from "../ui/Button.tsx";
import { Link } from "../ui/Link.tsx";
import { Skeleton, SkeletonBlock, SkeletonText } from "../ui/Skeleton.tsx";
import { Board } from "./Board.tsx";
import { LineSpan } from "./MoveButton.tsx";
import { MoveList, plainReplay } from "./MoveList.tsx";
import { NewTabLink } from "./NewTabLink.tsx";
import { StepKeysHint } from "./ReplayBoard.tsx";
import { Stepper } from "./Stepper.tsx";

/** The text's sections in the order the page shows them, each under its heading. */
const SECTIONS: readonly [Exclude<keyof OpeningText, "title" | "idea">, () => string][] = [
  ["what", m.opening_section_what],
  ["when", m.opening_section_when],
  ["strong", m.opening_section_strong],
  ["weak", m.opening_section_weak],
  ["sets_up", m.opening_section_sets_up],
  ["mistakes", m.opening_section_mistakes],
  ["against", m.opening_section_against],
];

/** Running text: serif, and no wider than reads well (UX-50, UX-110). */
const READ = "max-w-[65ch] font-serif text-read";

/** The board's column: the size it needs, never wider than the page (UX-50). */
const LINE = "my-6 grid w-full max-w-md gap-2";

/**
 * An opening's page from the registry (docs/spec/openings.md): what it is, its line on a board to
 * step through, and how to play it and against it. Public, like the licences: it needs no
 * account, though a principle's page does, so its principles are links only when signed in.
 */
export function OpeningPage({ id, signedIn, onBack }: { id: string; signedIn: boolean; onBack: () => void }) {
  const { data: registry, isError, isFetching, refetch } = useQuery(openingRegistryQuery);
  // A retry in flight shows as loading, not as the error it is retrying.
  const error = isError && !isFetching;
  const page = registry?.byId(id);
  // The router sends here only an id with a file, and the pack's tests check each file's entry
  // has its name as its id, so a loaded registry has it. Should one not, there is no page to
  // show: go to the game instead, replacing the URL so Back doesn't land on it again.
  const missing = !!registry && !page;
  useEffect(() => {
    if (missing) navigate({ page: "play" }, { replace: true });
  }, [missing]);

  return (
    <section>
      <Button variant="link" className="mb-3" onPress={onBack}>
        {m.back()}
      </Button>
      {registry && page ? (
        <OpeningContent registry={registry} page={page} signedIn={signedIn} />
      ) : error ? (
        <>
          <h1>{m.opening_page_title()}</h1>
          <Alert>
            {m.opening_page_error()}{" "}
            <Button variant="link" onPress={() => void refetch()}>
              {m.games_retry()}
            </Button>
          </Alert>
        </>
      ) : (
        <OpeningPageSkeleton />
      )}
    </section>
  );
}

/** The page on its way (UX-27): its heading, its idea and the board. */
function OpeningPageSkeleton() {
  return (
    <Skeleton label={m.loading()}>
      <SkeletonText className="my-[0.67em] w-1/2 text-[2em]" />
      <SkeletonText className={`${READ} w-4/5`} />
      <div className={LINE}>
        <SkeletonBlock className="aspect-square w-full" />
      </div>
    </Skeleton>
  );
}

function OpeningContent({
  registry,
  page,
  signedIn,
}: {
  registry: OpeningRegistry;
  page: Entry;
  signedIn: boolean;
}) {
  const locale = getLocale();
  const { shown, text, segments, why } = openingPageText(page, locale);
  const related = page.related.flatMap((r) => registry.byId(r) ?? []);
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });
  return (
    <>
      <h1>{text.title}</h1>
      <p className={READ}>
        <Segments segments={segments.idea} page={page} />
      </p>
      <OpeningLine page={page} />
      {SECTIONS.map(([key, heading]) => (
        <TextSection key={key} heading={heading()}>
          <Body section={segments[key]} page={page} />
        </TextSection>
      ))}
      {page.principles.length > 0 && (
        <TextSection heading={m.opening_principles()}>
          <ul className={READ}>
            {page.principles.flatMap((p) => {
              // The loader refuses a principle the core doesn't have.
              const { principle } = p;
              if (!isPrincipleId(principle)) return [];
              const title = principleTitle(principle, shown);
              return [
                <li key={principle}>
                  <span className="font-semibold">
                    {signedIn ? (
                      <Link
                        variant="link"
                        href={hrefOf({ page: "principle", source: "features", id: principle })}
                      >
                        {title}
                      </Link>
                    ) : (
                      title
                    )}
                  </span>
                  <br />
                  {why(p)}
                </li>,
              ];
            })}
          </ul>
        </TextSection>
      )}
      {related.length > 0 && (
        <TextSection heading={m.opening_related()}>
          <ul>
            {related.map((r) => (
              <li key={r.id}>
                <Link variant="link" href={hrefOf({ page: "opening", id: r.id })}>
                  {
                    // In the page's locale, so the page reads as one; en-GB where the related
                    // entry lacks it, as every entry has en-GB.
                    openingPageText(r, shown).text.title
                  }
                </Link>
              </li>
            ))}
          </ul>
        </TextSection>
      )}
      <TextSection heading={m.opening_sources()}>
        <ul>
          {page.sources.map((s) => {
            const read = date.format(new Date(s.accessed));
            return (
              // Side by side, wrapping whole: the link's 44px target on a touch screen centres
              // the words beside it rather than stretching their line (UX-23).
              <li key={s.url} className="flex flex-wrap items-center gap-x-1">
                <NewTabLink href={s.url}>{s.title}</NewTabLink>{" "}
                <span className="text-sm text-fg-muted">
                  {s.author
                    ? m.opening_source_by({ author: s.author, date: read })
                    : m.opening_source({ date: read })}
                </span>
              </li>
            );
          })}
        </ul>
      </TextSection>
    </>
  );
}

function TextSection({ heading, children }: { heading: string; children: ReactNode }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId}>
      <h2 id={headingId}>{heading}</h2>
      {children}
    </section>
  );
}

/** A section of an entry's text: a short paragraph, or a list of short items (shown as one). */
function Body({ section, page }: { section: OpeningSection; page: Entry }) {
  if (section.kind === "paragraph")
    return (
      <p className={READ}>
        <Segments segments={section.segments} page={page} />
      </p>
    );
  return (
    <ul className={READ}>
      {section.items.map((item, i) => (
        // The items are the entry's, fixed while the page is shown.
        <li key={i}>
          <Segments segments={item} page={page} />
        </li>
      ))}
    </ul>
  );
}

/**
 * Text from the entry: plain text, and the words its author bound to a line of moves, each a
 * button to see that line's board. Only the author binds words, so the rest stays plain text.
 */
function Segments({ segments, page }: { segments: OpeningSegment[]; page: Entry }) {
  return segments.map((segment, i) =>
    "span" in segment ? (
      <BoundWords key={i} span={segment} page={page} />
    ) : (
      <Fragment key={i}>{segment.text}</Fragment>
    ),
  );
}

function BoundWords({ span, page }: { span: Extract<OpeningSegment, { span: string }>; page: Entry }) {
  const uci = page.lines[span.line]?.uci;
  const moves = useMemo(
    () => (uci ? lineMoves(STANDARD_START, uci.slice(0, span.ply)) : []),
    [uci, span.ply],
  );
  const [first, ...rest] = moves;
  // The loader refuses a span on a line the entry hasn't, or past its end.
  if (!first) return span.span;
  return (
    <LineSpan moves={[first, ...rest]} orientation={page.colour}>
      {span.span}
    </LineSpan>
  );
}

/**
 * The opening's line on a board, from the standard start and from the side the page is written
 * for, stepped through as a review's replay is: buttons, the keys and its moves. It starts at
 * the end, on the position the opening is.
 */
function OpeningLine({ page }: { page: Entry }) {
  const moves = useMemo(() => lineMoves(STANDARD_START, page.uci), [page.uci]);
  const total = moves.length;
  const [view, setView] = useState({ step: total, stepped: false });
  const go = useCallback(
    (to: number) =>
      setView((v) => {
        const step = Math.max(0, Math.min(to, total));
        return { step, stepped: Math.abs(step - v.step) <= 1 };
      }),
    [total],
  );
  useStepKeys(view.step, total, go);
  const last = moves[view.step - 1] ?? null;
  return (
    <div className={LINE}>
      <Board
        id="opening"
        label={m.opening_page_board()}
        fen={last?.after ?? STANDARD_START}
        orientation={page.colour}
        // A line to look at, not a board to play on: not a tab stop (keys step it instead).
        focusable={false}
        lastMove={last}
        animate={view.stepped}
      />
      <Stepper
        label={m.opening_page_stepper()}
        step={view.step}
        total={total}
        position={last ? moveTitle(last) : m.replay_start()}
        onStep={go}
        shortcuts
      />
      <MoveList
        startFen={STANDARD_START}
        moves={page.uci}
        orientation={page.colour}
        replay={plainReplay(view.step, go)}
      />
      <StepKeysHint />
    </div>
  );
}
