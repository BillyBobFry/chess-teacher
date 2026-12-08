import type { PrincipleProgress } from "@chess-teacher/contract";
import { useQuery } from "@tanstack/react-query";
import { meQuery, progressQuery } from "../api/queries.ts";
import { principleCopy } from "../lib/principles.ts";
import { hrefOf } from "../lib/router.ts";
import { m } from "../paraglide/messages.js";
import { getLocale } from "../paraglide/runtime.js";
import { ActionList, ActionListItem } from "../ui/ActionList.tsx";
import { Alert } from "../ui/Alert.tsx";
import { Button } from "../ui/Button.tsx";
import { Link } from "../ui/Link.tsx";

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
      {!data && !error && <p className="muted">{m.loading()}</p>}
      {data && data.lessons === 0 && <p className="muted">{m.progress_empty()}</p>}
      {data && data.lessons > 0 && (
        <>
          <p className="muted">{m.progress_summary({ lessons: data.lessons, games: data.games })}</p>
          {focus && (
            <div className="mt-4 mb-6 border-s-2 border-primary ps-4">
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
                >
                  <span className="flex justify-between gap-4">
                    <span className="font-semibold">{p.title}</span>
                    <span className="whitespace-nowrap text-fg-muted">{count}</span>
                  </span>
                  <span
                    className="my-1.5 block h-1.5 rounded-full bg-primary opacity-70"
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
