import {
  isImportedGame,
  PROGRESS_GAMES,
  type PrincipleProgress,
  type TrendGame,
} from "@chess-teacher/contract";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useId, useMemo, useState } from "react";
import { meQuery, progressQuery } from "../api/queries.ts";
import { gamesSearch } from "../lib/chart-zoom.ts";
import { knownPrinciples } from "../lib/principles.ts";
import { chartResult, chartResultText } from "../lib/result.ts";
import { hrefOf } from "../lib/router.ts";
import {
  lossHeadline,
  pickedIndex,
  rollingAverage,
  TREND_MIN_GAMES,
  TREND_WINDOW,
  type LossHeadline,
} from "../lib/trend.ts";
import { gamesZoom, useGamesWindow, useKept, type GamesZoom } from "../lib/useGamesZoom.ts";
import { m } from "../paraglide/messages.js";
import { getLocale } from "../paraglide/runtime.js";
import { ActionList, ActionListItem, ActionListSkeleton } from "../ui/ActionList.tsx";
import { Alert } from "../ui/Alert.tsx";
import { Button } from "../ui/Button.tsx";
import { ChartZoom, ChartZoomSkeleton } from "../ui/ChartZoom.tsx";
import { Link } from "../ui/Link.tsx";
import { Popover, PopoverTrigger } from "../ui/Popover.tsx";
import { Skeleton, SkeletonBlock, SkeletonText } from "../ui/Skeleton.tsx";
import {
  CHART_VALUE_BOX,
  chartDateFormat,
  ResultMark,
  TrendChart,
  TrendChartSkeleton,
} from "./TrendChart.tsx";

/** The focus card's box, shared with its skeleton; the real one adds its rule's colour. */
const FOCUS_BOX = "mt-4 mb-6 border-s-2 ps-4";

/** A principle row's bar of how often it came up. */
const COUNT_BAR = "my-1.5 block h-1.5";

/**
 * How the player's moves are changing, which principles keep coming up, and how they're doing
 * with them, across as many of their latest games as its chart is zoomed to (UX-133). Each
 * principle opens its lessons. `onNewGame` is the way to play the games the page
 * counts, offered when it has too few.
 */
export function Progress({ onBack, onNewGame }: { onBack: () => void; onNewGame: () => void }) {
  const window = useGamesWindow();
  const {
    data: read,
    isError,
    isFetching,
    isPlaceholderData,
    refetch,
  } = useQuery({
    ...progressQuery(window),
    // The page stays while another zoom loads, rather than giving way to its skeleton (UX-27).
    placeholderData: keepPreviousData,
  });
  const data = useKept(read);
  // Not while the page shows another zoom's games.
  const settled = read !== undefined && !isPlaceholderData;
  // A retry in flight shows as loading, not as the error it is retrying.
  const error = isError && !isFetching;
  // Practice draws on finished games only, so it's offered once one has a lesson.
  const canPractise = useQuery(meQuery).data?.hasLessons ?? false;
  const locale = getLocale();
  const list = new Intl.ListFormat(locale, { style: "narrow", type: "unit" });
  const principles = knownPrinciples(data?.principles ?? [], locale);
  const focus = principles[0];

  // Fewer games than were asked for are all of them. Otherwise there may be more before those,
  // with the lessons or the move marks that these lack.
  const allShown = settled && read.games < window;
  const nothingYet = allShown && read.lessons === 0;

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
      {data && (
        <>
          {data.lessons > 0 ? (
            <p className="muted">{m.progress_summary({ lessons: data.lessons, games: data.games })}</p>
          ) : (
            <p className="muted">
              {nothingYet ? m.progress_empty() : m.progress_none_shown({ count: data.games })}
            </p>
          )}
          {/* The trend's own empty state offers New game when it has too few games: once is enough (UX-12). */}
          {nothingYet && data.trend.games.length >= TREND_MIN_GAMES && (
            <Button variant="primary" onPress={onNewGame}>
              {m.nav_new_game()}
            </Button>
          )}
          {/* In one place whatever the page shows, so zooming never takes its buttons away. */}
          <LossTrend
            games={data.trend.games}
            zoom={gamesZoom(window, data.games, settled)}
            allShown={allShown}
            onNewGame={onNewGame}
          />
        </>
      )}
      {data && data.lessons > 0 && (
        <>
          {focus && (
            <div className={`${FOCUS_BOX} border-primary`}>
              <div className="text-sm font-semibold text-fg-muted">{m.progress_focus()}</div>
              <div className="font-serif text-xl leading-snug font-semibold">{focus.title}</div>
              {focus.text && <p className="mt-1 mb-0 font-serif text-read">{focus.text}</p>}
              {canPractise && (
                <>
                  {/* The general session, mixed across principles and unlabelled, so nothing gives the answer
                      away. Practice of one lesson starts on that lesson's page, by the player's choice. */}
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
              const key = `${p.progress.source}:${p.progress.id}`;
              return (
                <ActionListItem
                  key={key}
                  id={key}
                  // Its page opens at this zoom, so its figures are the row's.
                  href={`${hrefOf({ page: "principle", source: p.progress.source, id: p.progress.id })}${gamesSearch(window)}`}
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
      <div className={TREND_HEADING_ROW}>
        <SkeletonText className={`${TREND_HEADING} w-1/2`} />
        <ChartZoomSkeleton />
      </div>
      <SkeletonText className={`${TREND_HEADLINE} w-full`} />
      <SkeletonText className={`${TREND_HEADLINE} w-1/2`} />
      <SkeletonText className={`${TREND_CAPTION} w-28`} />
      <TrendChartSkeleton />
      <SkeletonText className={`${TREND_NOTE} w-3/4`} />
      <div className={CHART_VALUE_BOX}>
        <SkeletonText className="w-1/3 text-sm" />
        <SkeletonText className="w-16 text-sm" />
        <SkeletonText className="w-1/2" />
        <div className={`${FACTS} w-full`}>
          {["w-1/4", "w-1/3", "w-2/5"].map((w) => (
            <SkeletonText key={w} className={w} />
          ))}
          <div>
            <SkeletonText className="w-3/4" />
            <SkeletonText className="w-1/6" />
          </div>
        </div>
        <SkeletonText className={`w-32 ${TARGET}`} />
      </div>
      <SkeletonText className={`${TREND_NOTE} w-4/5 ${TARGET}`} />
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

/** The trend's heading, headline, caption and note, shared with the skeleton. */
const TREND_HEADING_ROW = "mt-6 mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1";
const TREND_HEADING = "m-0 text-xl leading-snug";
const TREND_HEADLINE = "mt-0 mb-2";
const TREND_CAPTION = "mt-0 mb-2 text-sm";
const TREND_NOTE = "mt-2 mb-0 text-sm";
/** On its own line, a text link takes a full 44px target on touch (UX-23). */
const TARGET = "pointer-coarse:min-h-11";

/** What the headline says, in words, so the direction is never the chart's alone (UX-36). */
function headlineText(headline: Exclude<LossHeadline, { kind: "empty" }>): string {
  if (headline.kind === "average") return m.progress_trend_average(headline);
  const message = {
    better: m.progress_trend_better,
    worse: m.progress_trend_worse,
    same: m.progress_trend_same,
  };
  return message[headline.change](headline);
}

/**
 * How many points of winning chances the player's moves lost in each of their games with move
 * marks: a sentence comparing the newer half with the older, a dot per game with a rolling
 * average, and the picked game (the latest to start with) under it, with the way to its review.
 * The zoom is there with or without a chart, so there is always a way back to more games.
 */
function LossTrend({
  games,
  zoom,
  allShown,
  onNewGame,
}: {
  games: TrendGame[];
  zoom: GamesZoom;
  /** The player has no games but those loaded, so there are none to zoom out to. */
  allShown: boolean;
  onNewGame: () => void;
}) {
  const locale = getLocale();
  const headingId = useId();
  const losses = useMemo(() => games.map((g) => g.loss), [games]);
  // The rolling average's first point is the 10th game, and a line needs two: it shows from 11.
  const average = useMemo(
    () => (losses.length >= TREND_WINDOW ? rollingAverage(losses, TREND_WINDOW) : null),
    [losses],
  );
  const dates = useMemo(() => games.map((g) => g.date), [games]);
  const ids = useMemo(() => games.map((g) => g.id), [games]);
  const results = useMemo(() => games.map((g) => chartResult(g.outcome)), [games]);
  const ringed = useMemo(() => games.map(wentBack), [games]);
  // Null until the player picks one, so a game played since shows as the latest.
  const [picked, setPicked] = useState<string | null>(null);
  const headline = lossHeadline(losses);
  const selected = pickedIndex(ids, picked);
  const game = games[selected];

  const heading = (
    <div className={TREND_HEADING_ROW}>
      <h2 id={headingId} className={TREND_HEADING}>
        {m.progress_trend_title()}
      </h2>
      <ChartZoom {...zoom} />
    </div>
  );

  // The skeleton has the chart's shape, the usual one: this empty state keeps the heading and
  // only the chart's area changes as it arrives (UX-27).
  if (headline.kind === "empty" || !game) {
    // New games always have move marks. Zooming out from the usual zoom or beyond may find none, as
    // older games are the likeliest to lack them; from closer in, it is the first thing to try.
    const offersNewGame = allShown || zoom.games >= PROGRESS_GAMES;
    return (
      <section aria-labelledby={headingId}>
        {heading}
        {allShown ? (
          <p className={TREND_HEADLINE}>
            {(games.length > 0 ? m.progress_trend_more : m.progress_trend_empty)({
              count: TREND_MIN_GAMES - games.length,
            })}
          </p>
        ) : (
          <p className={TREND_HEADLINE}>
            {m.progress_trend_too_few()} {zoom.steps.out !== null && m.progress_trend_zoom_out()}
          </p>
        )}
        {offersNewGame && (
          <Button variant="primary" onPress={onNewGame}>
            {m.nav_new_game()}
          </Button>
        )}
      </section>
    );
  }

  const date = chartDateFormat(dates, locale).format(new Date(game.date));
  const place = { position: selected + 1, total: games.length, date };
  const rating = game.opponentRating;
  const result = chartResult(game.outcome);
  const value =
    rating === null
      ? m.progress_trend_game_unrated({ ...place, loss: game.loss })
      : m.progress_trend_game({ ...place, rating, loss: game.loss });
  return (
    <section aria-labelledby={headingId}>
      {heading}
      <figure className="m-0">
        <figcaption className={TREND_HEADLINE}>{headlineText(headline)}</figcaption>
        <p className={`${TREND_CAPTION} text-fg-muted`}>{m.progress_trend_lower()}</p>
        <TrendChart
          label={m.progress_trend_scrubber()}
          kind="dots"
          values={losses}
          average={average}
          integers={false}
          results={results}
          ringed={ringed}
          ids={ids}
          picked={picked}
          onPick={setPicked}
          onZoom={zoom.onZoom}
          valueText={m.chart_game_result({
            game: wentBack(game) ? m.progress_trend_went_back({ game: value }) : value,
            result: chartResultText(result),
          })}
        />
        {/* The ring's meaning in words, as the ring is a shape alone (UX-128). Its line is kept
            when no game has one, so what is under it is where the skeleton had it (UX-27). */}
        <div className={`${TREND_NOTE} min-h-lh text-fg-muted`}>
          {ringed.includes(true) && <p className="m-0">{m.progress_trend_rings()}</p>}
        </div>
      </figure>
      {/* Its own lines, so a longer date or no rating never moves what is under it (UX-27). */}
      <div className={CHART_VALUE_BOX}>
        <span className="text-sm text-fg-muted tabular-nums">
          {rating === null
            ? m.progress_trend_when_unrated(place)
            : m.progress_trend_when({ ...place, rating })}
        </span>
        <ResultMark result={result} />
        <span className="font-semibold tabular-nums">{m.progress_trend_loss({ loss: game.loss })}</span>
        {!isImportedGame(game) ? (
          <GameFacts game={game} />
        ) : (
          // Their height is kept while another game has them, so picking never moves the page (UX-27).
          !games.every(isImportedGame) && <div className={FACTS} />
        )}
        <Link variant="link" className={TARGET} href={hrefOf({ page: "pastGame", id: game.id })}>
          {m.progress_trend_review()}
        </Link>
      </div>
      <p className={`${TREND_NOTE} text-fg-muted`}>
        {m.progress_trend_excluded()}{" "}
        {/* Press to open, not a hover tooltip, so touch can read it too (UX-107). */}
        <PopoverTrigger>
          <Button variant="link" className={TARGET}>
            {m.progress_trend_excluded_about()}
          </Button>
          <Popover label={m.progress_trend_excluded_about()}>
            <p className="m-0 text-sm">{m.progress_trend_excluded_note()}</p>
          </Popover>
        </PopoverTrigger>
      </p>
    </section>
  );
}

/** Whether the player went back in a game: rewound, or took a move back. */
const wentBack = (g: TrendGame): boolean => g.rewinds > 0 || (g.takebacks ?? 0) > 0;

/** The picked game's facts, shared with the skeleton: five lines of text and the gaps between four rows. */
const FACTS = "my-1 grid min-h-[calc(5lh+0.375rem)] gap-0.5 text-sm";

/**
 * How the picked game went beyond its loss: how the player went back in it, the lessons it
 * showed, and the loss counting the moves they undid, so a low loss reached by undoing reads as
 * that. A game saved before take-backs were counted says so rather than showing 0. Not for an
 * imported game: nothing was undone or taught while it was played.
 */
function GameFacts({ game }: { game: TrendGame }) {
  const notRecorded = m.progress_trend_not_recorded();
  const facts: [string, string][] = [
    [m.progress_trend_rewinds(), m.progress_trend_count({ count: game.rewinds })],
    [
      m.progress_trend_takebacks(),
      game.takebacks === null ? notRecorded : m.progress_trend_count({ count: game.takebacks }),
    ],
    [
      m.progress_trend_lessons(),
      m.progress_trend_lessons_count({ shown: game.lessons, fixed: game.lessonsFixed }),
    ],
  ];
  return (
    <dl className={FACTS}>
      {facts.map(([term, value]) => (
        <div key={term} className="flex flex-wrap gap-x-2">
          <dt className="text-fg-muted">{term}</dt>
          <dd className="m-0 tabular-nums">{value}</dd>
        </div>
      ))}
      {/* Its value on its own line: beside so long a label, "Not recorded" would wrap on a phone
          and a number wouldn't, moving what is under it from game to game (UX-27). */}
      <div>
        <dt className="text-fg-muted">{m.progress_trend_with_undone()}</dt>
        <dd className="m-0 tabular-nums">
          {game.lossWithUndone === null
            ? notRecorded
            : m.progress_trend_points({ loss: game.lossWithUndone })}
        </dd>
      </div>
    </dl>
  );
}

/** How the player is doing with one principle, as facts in a row. `games` is how many were counted. */
export function PrincipleStats({ progress: p, games }: { progress: PrincipleProgress; games: number }) {
  return (
    <span className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-fg-muted">
      {p.fixed > 0 && <span>{m.progress_fixed({ count: p.fixed })}</span>}
      {p.recentGames > 0 && (
        <span>{m.progress_recent({ count: p.recentGames, games: Math.min(5, games) })}</span>
      )}
    </span>
  );
}
