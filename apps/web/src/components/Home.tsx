import type { GameSummary } from "@chess-teacher/contract";
import type { Colour } from "@chess-teacher/core";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { useId, type ReactNode } from "react";
import { finishedGamesQuery, practiceSummaryQuery, principleQuery, progressQuery } from "../api/queries.ts";
import { focusOf, focusTrend, homeState, RECENT_GAMES, type HomeState } from "../lib/home.ts";
import type { GameLoad } from "../lib/play.ts";
import type { KnownPrinciple } from "../lib/principles.ts";
import { outcomeText } from "../lib/result.ts";
import { hrefOf, useFocusAfterRetry } from "../lib/router.ts";
import { m } from "../paraglide/messages.js";
import { getLocale } from "../paraglide/runtime.js";
import { ActionList, ActionListItem, ActionListSkeleton } from "../ui/ActionList.tsx";
import { Alert } from "../ui/Alert.tsx";
import { Button } from "../ui/Button.tsx";
import { Link } from "../ui/Link.tsx";
import { Skeleton, SkeletonBlock, SkeletonText } from "../ui/Skeleton.tsx";
import { ErrorAlert } from "./ErrorAlert.tsx";

/** The game in progress, as Home names it. */
export interface HomeGame {
  opponentRating: number;
  colour: Colour;
  moveNumber: number;
}

/** The line under the heading, and the buttons under that, shared with the skeleton. */
const LINE = "mt-0 mb-4 max-w-[65ch]";
const ACTIONS = "flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center";
/** A section's heading: a small label, so in the sans (UX-110). */
const HEADING = "mt-8 mb-2 font-sans text-sm font-semibold";
const FOCUS_BOX = "border-s-2 ps-4";
const FOCUS_TITLE = "m-0 font-serif text-xl leading-snug";
const FOCUS_LINE = "mt-1 mb-0";
const ROW = "flex flex-wrap justify-between gap-x-4";
/** On its own line, a text link takes a full 44px target (UX-23). */
const TARGET = "min-h-11";

/**
 * The app's first page (UX-132): the one thing to do next, then the player's focus and their
 * latest games once they have some. The first waits only for what chooses it; the rest comes
 * together, under it, so nothing moves as it arrives (UX-27).
 */
export function Home({
  load,
  onRetryLoad,
  game,
  error,
  onDismissError,
  starting,
  onResume,
  onNewGame,
  onStart,
}: {
  /** Whether the game in progress has been looked for: until it is `loaded`, `game` says nothing. */
  load: GameLoad;
  /** Looks for the game in progress again, after it failed to load. */
  onRetryLoad: () => void;
  /** The game in progress; null when there is none. */
  game: HomeGame | null;
  /** Why the game in progress went wrong, or a new one didn't start. */
  error: string | null;
  onDismissError: () => void;
  /** A new game is being started. */
  starting: boolean;
  onResume: () => void;
  /** Goes to the new game form, asking first if a game is in progress. */
  onNewGame: () => void;
  /** Starts a game with the choices made last time. */
  onStart: () => void;
}) {
  const summary = useQuery(practiceSummaryQuery);
  const games = useQuery(finishedGamesQuery({}));
  const progress = useQuery(progressQuery);
  const failed = [summary, games, progress].filter(hasFailed);
  const retrying = failed.some((q) => q.isFetching);
  const retry = () => failed.forEach((q) => void q.refetch());
  useFocusAfterRetry(retrying);

  if (load === "loading" || (load === "loaded" && !game && !settled(summary)))
    return (
      <Skeleton label={m.loading()}>
        <SkeletonText className="my-[0.67em] w-2/3 text-[2em]" />
        <SkeletonText className={`${LINE} w-4/5`} />
        <div className={ACTIONS}>
          <SkeletonBlock className="h-11 rounded-control sm:w-44" />
          <SkeletonBlock className="h-11 rounded-control sm:w-28" />
        </div>
        <SectionsSkeleton />
      </Skeleton>
    );

  const focus = progress.data ? focusOf(progress.data, getLocale()) : null;
  const recent = games.data?.slice(0, RECENT_GAMES) ?? [];
  return (
    <section>
      <Next
        state={homeState({
          game: load !== "loaded" ? "unknown" : game ? "inProgress" : "none",
          due: summary.data?.due ?? 0,
        })}
        game={game}
        starting={starting}
        onResume={onResume}
        onNewGame={onNewGame}
        onStart={onStart}
      />
      {load !== "loaded" && (
        <GameLoadError
          retrying={load === "retrying"}
          onRetry={() => {
            onRetryLoad();
            // One Try again for whatever failed.
            retry();
          }}
        />
      )}
      {error && <ErrorAlert className="mt-4" error={error} onDismiss={onDismissError} />}
      {load === "loaded" && failed.length > 0 && (
        <Alert className="mt-4">
          {m.home_error()}{" "}
          <Button variant="link" isPending={retrying} onPress={retry}>
            {m.games_retry()}
          </Button>
        </Alert>
      )}
      {settled(games) && settled(progress) ? (
        <>
          {focus && <Focus focus={focus} />}
          {recent.length > 0 && <RecentGames games={recent} />}
        </>
      ) : (
        <Skeleton label={m.loading()}>
          <SectionsSkeleton />
        </Skeleton>
      )}
    </section>
  );
}

/**
 * Said wherever a game would be started or shown, in its place: offering a new game would be as if
 * there were none in progress, and resign it unasked (UX-15).
 */
function GameLoadError({ retrying, onRetry }: { retrying: boolean; onRetry: () => void }) {
  return (
    <Alert>
      {m.game_active_load_error()}{" "}
      <Button variant="link" isPending={retrying} onPress={onRetry}>
        {m.games_retry()}
      </Button>
    </Alert>
  );
}

/** The board's page and the new game form when the game in progress didn't load. */
export function GameLoadFailed({
  title,
  retrying,
  onRetry,
}: {
  title: string;
  retrying: boolean;
  onRetry: () => void;
}) {
  return (
    <section>
      <h1>{title}</h1>
      <GameLoadError retrying={retrying} onRetry={onRetry} />
    </section>
  );
}

/** What Home reads of a query. */
type Request = Pick<UseQueryResult, "data" | "isError" | "errorUpdateCount">;

/**
 * Failed, and not answered since. Asked for again it still counts, so the page keeps what it shows,
 * and the Try again pressed, until the answer comes: the query itself is then back to loading.
 */
const hasFailed = (q: Request) => q.isError || (q.data === undefined && q.errorUpdateCount > 0);
/** Answered, or not going to be. */
const settled = (q: Request) => q.data !== undefined || hasFailed(q);

/** The heading, a line about it, and what to do next: one primary action (UX-12). */
function Next({
  state,
  game,
  starting,
  onResume,
  onNewGame,
  onStart,
}: {
  state: HomeState;
  game: HomeGame | null;
  starting: boolean;
  onResume: () => void;
  onNewGame: () => void;
  onStart: () => void;
}) {
  const newGame = <Button onPress={onNewGame}>{m.nav_new_game()}</Button>;
  switch (state.kind) {
    case "unknown":
      // The alert under it says why, and its Try again is the one thing to do.
      return <h1>{m.app_name()}</h1>;
    case "resume":
      return (
        <Lead
          title={m.home_resume_title()}
          line={
            game &&
            {
              w: m.home_game_white,
              b: m.home_game_black,
            }[game.colour]({ rating: game.opponentRating, moveNumber: game.moveNumber })
          }
        >
          <Button variant="primary" onPress={onResume}>
            {m.home_resume()}
          </Button>
          {newGame}
        </Lead>
      );
    case "practice":
      return (
        // Never which lessons they teach: that would give the answers away (UX-129).
        <Lead title={m.home_practice_title()} line={m.home_practice_ready({ count: state.due })}>
          <Link variant="primary" href={hrefOf({ page: "practice" })}>
            {m.home_practice_start()}
          </Link>
          {newGame}
        </Lead>
      );
    case "new":
      return (
        <Lead title={m.home_new_title()} line={m.home_new_intro()}>
          <Button variant="primary" isPending={starting} onPress={onStart}>
            {m.home_new_start()}
          </Button>
          <Link variant="link" className={TARGET} href={hrefOf({ page: "new" })}>
            {m.home_new_options()}
          </Link>
        </Lead>
      );
  }
}

function Lead({ title, line, children }: { title: string; line: string | null; children: ReactNode }) {
  return (
    <>
      <h1>{title}</h1>
      <p className={`${LINE} text-fg-muted`}>{line}</p>
      <div className={ACTIONS}>{children}</div>
    </>
  );
}

/** The principle that comes up most, and which way it is going, in words (UX-124). */
function Focus({ focus }: { focus: KnownPrinciple }) {
  const headingId = useId();
  const { source, id } = focus.progress;
  const { data, isPending } = useQuery(principleQuery(source, id));
  const trend = data ? focusTrend(data.perGame) : null;
  return (
    <section aria-labelledby={headingId}>
      <h2 id={headingId} className={`${HEADING} text-fg-muted`}>
        {m.progress_focus()}
      </h2>
      <div className={`${FOCUS_BOX} border-primary`}>
        <p className={`${FOCUS_TITLE} font-semibold`}>{focus.title}</p>
        {isPending ? (
          // The line's place is kept while it isn't known (UX-27).
          <div aria-hidden>
            <SkeletonText className={`${FOCUS_LINE} w-3/4`} />
          </div>
        ) : (
          <p className={FOCUS_LINE}>{trendText(trend)}</p>
        )}
        <Link variant="link" className={TARGET} href={hrefOf({ page: "principle", source, id })}>
          {m.home_focus_progress()}
        </Link>
      </div>
    </section>
  );
}

/** With no direction to claim, only what is known: it is the one that comes up most. */
function trendText(trend: ReturnType<typeof focusTrend>): string {
  switch (trend) {
    case "less":
      return m.home_focus_less();
    case "more":
      return m.home_focus_more();
    case "same":
      return m.home_focus_same();
    case null:
      return m.home_focus_most();
  }
}

function RecentGames({ games }: { games: GameSummary[] }) {
  const headingId = useId();
  const list = new Intl.ListFormat(getLocale(), { style: "narrow", type: "unit" });
  return (
    <section aria-labelledby={headingId}>
      <h2 id={headingId} className={`${HEADING} text-fg-muted`}>
        {m.home_recent()}
      </h2>
      <ActionList label={m.home_recent()}>
        {games.map((g) => {
          const facts = [
            // An imported game's source may not say how its opponent was rated.
            ...(g.opponentRating === null ? [] : [m.home_opponent({ rating: g.opponentRating })]),
            ...(g.outcome ? [outcomeText(g.outcome)] : []),
          ];
          const lessons = m.games_lessons({ count: g.lessons });
          return (
            <ActionListItem
              key={g.id}
              id={g.id}
              href={hrefOf({ page: "pastGame", id: g.id })}
              textValue={list.format([...facts, lessons])}
              actions={null}
            >
              <span className={ROW}>
                <span>{facts.join(" · ")}</span>
                <span className="text-fg-muted">{lessons}</span>
              </span>
            </ActionListItem>
          );
        })}
      </ActionList>
      <Link variant="link" className={`${TARGET} mt-2`} href={hrefOf({ page: "games" })}>
        {m.home_all_games()}
      </Link>
    </section>
  );
}

/** The focus and the latest games on their way: what a player who has played sees. */
function SectionsSkeleton() {
  return (
    <>
      <SkeletonText className={`${HEADING} w-24`} />
      <div className={`${FOCUS_BOX} border-fg/10`}>
        <SkeletonText className={`${FOCUS_TITLE} w-3/4`} />
        <SkeletonText className={`${FOCUS_LINE} w-3/4`} />
        <div className={`flex items-center ${TARGET}`}>
          <SkeletonText className="w-40" />
        </div>
      </div>
      <SkeletonText className={`${HEADING} w-28`} />
      <ActionListSkeleton
        rows={RECENT_GAMES}
        row={
          <div className={ROW}>
            <SkeletonText className="w-32" />
            <SkeletonText className="w-20" />
          </div>
        }
      />
    </>
  );
}
