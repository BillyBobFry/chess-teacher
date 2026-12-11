import type { PrincipleProgress } from "@chess-teacher/contract";
import { useQuery } from "@tanstack/react-query";
import { meQuery, progressQuery } from "../api/queries.ts";
import { principleCopy } from "../lib/principles.ts";
import { hrefOf } from "../lib/router.ts";
import { m } from "../paraglide/messages.js";
import { getLocale } from "../paraglide/runtime.js";
import { ActionList, ActionListItem, ActionListSkeleton } from "../ui/ActionList.tsx";
import { Alert } from "../ui/Alert.tsx";
import { Button } from "../ui/Button.tsx";
import { Link } from "../ui/Link.tsx";
import { Skeleton, SkeletonBlock, SkeletonText } from "../ui/Skeleton.tsx";

/** The focus card's box, shared with its skeleton; the real one adds its rule's colour. */
const FOCUS_BOX = "mt-4 mb-6 border-s-2 ps-4";

/** A principle row's bar of how often it came up. */
const COUNT_BAR = "my-1.5 block h-1.5";

/** Which principles keep coming up, and how you're doing with them. Each opens its lessons. */
export function Progress({ onBack }: { onBack: () => void }) {
  const { data, isError, isFetching, refetch } = useQuery(progressQuery);
  // A retry in flight shows as loading, not as the error it is retrying.
  const error = isError && !isFetching;
  // Practice draws on finished games only, so it's offered once one has a lesson.
  const canPractise = useQuery(meQuery).data?.hasLessons ?? false;
  const locale = getLocale();
  const list = new Intl.ListFormat(locale, { style: "narrow", type: "unit" });
  // Ids from the server that this version of the core doesn't know are left out.
  const principles = (data?.principles ?? []).flatMap((p) => {
    const copy = principleCopy(p, locale);
    return copy ? [{ progress: p, ...copy, key: `${p.source}:${p.id}` }] : [];
  });
  const focus = principles[0];

  const retry = () => void refetch();

  return (
    <section className="progress">
      <h1>{m.progress_title()}</h1>
      {error && (
        <Alert className="mb-4">
          {m.progress_error()}{" "}
          <Button variant="link" onPress={retry}>
            {m.games_retry()}
          </Button>
        </Alert>
      )}
      {!data && !error && <ProgressSkeleton canPractise={canPractise} />}
      {data && data.lessons === 0 && <p className="muted">{m.progress_empty()}</p>}
      {data && data.lessons > 0 && (
        <>
          <p className="muted">{m.progress_summary({ lessons: data.lessons, games: data.games })}</p>
          {focus && (
            <div className={`${FOCUS_BOX} border-primary`}>
              <div className="text-sm font-semibold text-fg-muted">{m.progress_focus()}</div>
              <div className="font-serif text-xl leading-snug font-semibold">{focus.title}</div>
              {focus.text && <p className="mt-1 mb-0 font-serif text-read">{focus.text}</p>}
              {canPractise && (
                <>
                  {/* The general session, mixed across principles: one on this alone would give the answer away. */}
                  <p className="mt-3">{m.progress_practice()}</p>
                  <Link variant="secondary" className="mt-2" href={hrefOf({ page: "practice" })}>
                    {m.progress_practice_start()}
                  </Link>
                </>
              )}
            </div>
          )}
          <ActionList label={m.progress_list()} className="mb-6">
            {principles.map((p) => {
              const count = m.progress_lessons({ count: p.progress.lessons });
              return (
                <ActionListItem
                  key={p.key}
                  id={p.key}
                  href={hrefOf({ page: "principle", source: p.progress.source, id: p.progress.id })}
                  textValue={list.format([p.title, count])}
                  actions={null}
                >
                  <span className="flex justify-between gap-4">
                    <span className="font-semibold">{p.title}</span>
                    <span className="whitespace-nowrap text-fg-muted">{count}</span>
                  </span>
                  <span
                    className={`${COUNT_BAR} rounded-full bg-primary opacity-70`}
                    style={{
                      width: `${(100 * p.progress.lessons) / (focus?.progress.lessons ?? p.progress.lessons)}%`,
                    }}
                    aria-hidden
                  />
                  <PrincipleStats progress={p.progress} games={data.games} />
                </ActionListItem>
              );
            })}
          </ActionList>
        </>
      )}
      <Button onPress={onBack}>{m.back()}</Button>
    </section>
  );
}

/**
 * The progress on its way (UX-27): the summary, the focus card (with the way to practice when
 * there is one) and the principles' rows, each a title and count, its bar and a line of stats.
 */
function ProgressSkeleton({ canPractise }: { canPractise: boolean }) {
  return (
    <Skeleton label={m.loading()}>
      <SkeletonText className="my-4 w-3/5" />
      <div className={`${FOCUS_BOX} border-fg/10`}>
        <SkeletonText className="w-24 text-sm" />
        <SkeletonText className="w-3/4 font-serif text-xl leading-snug" />
        <SkeletonText className="mt-1 w-full font-serif text-read" />
        <SkeletonText className="w-1/2 font-serif text-read" />
        {canPractise && (
          <>
            {/* The paragraph keeps the browser's 1em bottom margin, and the link is inline, so
                its top margin adds to it rather than collapsing into it. */}
            <SkeletonText className="mt-3 mb-[1em] w-4/5" />
            <SkeletonBlock className="mt-2 inline-block h-11 w-40 rounded-control align-top" />
          </>
        )}
      </div>
      <ActionListSkeleton
        rows={4}
        className="mb-6"
        row={
          <>
            <div className="flex justify-between gap-4">
              <SkeletonText className="w-1/2" />
              <SkeletonText className="w-20" />
            </div>
            <SkeletonBlock className={`${COUNT_BAR} w-3/4 rounded-full`} />
            <SkeletonText className="w-2/3 text-sm" />
          </>
        }
      />
    </Skeleton>
  );
}

/** How the player is doing with one principle, as facts in a row. `games` is how many were counted. */
export function PrincipleStats({ progress: p, games }: { progress: PrincipleProgress; games: number }) {
  return (
    <span className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-fg-muted">
      {p.revealed > 0 && <span>{m.progress_found({ found: p.foundYourself, revealed: p.revealed })}</span>}
      {p.fixed > 0 && <span>{m.progress_fixed({ count: p.fixed })}</span>}
      {p.recentGames > 0 && (
        <span>{m.progress_recent({ count: p.recentGames, games: Math.min(5, games) })}</span>
      )}
    </span>
  );
}
