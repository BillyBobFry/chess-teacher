import {
  PROGRESS_GAMES,
  type PrincipleGame,
  type PrincipleGameCount,
  type PrincipleSource,
} from "@chess-teacher/contract";
import { isPractisable, type Lesson } from "@chess-teacher/core";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useMemo, useState, type ReactNode } from "react";
import { playerSettingsQuery, principleQuery, titleRead } from "../api/queries.ts";
import { lessonAbout, principleCopy } from "../lib/principles.ts";
import { chartResult, chartResultText, gameDate, gameFacts } from "../lib/result.ts";
import { goBackTo, hrefOf, navigate, type LessonScope } from "../lib/router.ts";
import { lessonsChange, pickedIndex, rollingAverage, TREND_WINDOW } from "../lib/trend.ts";
import { gamesZoom, useGamesWindow, useKept, type GamesZoom } from "../lib/useGamesZoom.ts";
import { m } from "../paraglide/messages.js";
import { getLocale } from "../paraglide/runtime.js";
import { Alert } from "../ui/Alert.tsx";
import { Button } from "../ui/Button.tsx";
import { ChartZoom, ChartZoomSkeleton } from "../ui/ChartZoom.tsx";
import { DisclosureGroup, type Key } from "../ui/Disclosure.tsx";
import { Link } from "../ui/Link.tsx";
import { Skeleton, SkeletonBlock, SkeletonText } from "../ui/Skeleton.tsx";
import { LessonRow, LessonRowSkeleton } from "./LessonRow.tsx";
import { PrincipleStats } from "./Progress.tsx";
import {
  CHART_VALUE_BOX,
  chartDateFormat,
  ResultMark,
  TrendChart,
  TrendChartSkeleton,
} from "./TrendChart.tsx";

/** A lesson's key in the page's one disclosure group: lesson ids are only unique within a game. */
const keyOf = (gameId: string, lessonId: number) => `${gameId}:${lessonId}`;

/**
 * One principle from the progress page: what it is and why it matters (UX-130), how the player
 * is doing with it, and every lesson on it across as many of their latest games as its chart is
 * zoomed to (UX-133), newest game first, each opening in place as in a review, so they can be read side by side.
 */
export function Principle({ source, id }: { source: PrincipleSource; id: string }) {
  const locale = getLocale();
  const client = useQueryClient();
  const window = useGamesWindow();
  const {
    data: read,
    isError,
    isFetching,
    isPlaceholderData,
    refetch,
  } = useQuery({
    ...principleQuery(source, id, window),
    // The page stays while another zoom loads, rather than giving way to its skeleton (UX-27).
    placeholderData: keepPreviousData,
  });
  const data = useKept(read);
  // Practice draws on the usual games whatever the zoom, so whether it is offered goes by them.
  // Unzoomed, this is the query above, not another request.
  const usual = useQuery(principleQuery(source, id));
  // A rule's title comes with its counts, which the games zoomed in to may not have.
  const title = data?.progress?.title ?? titleRead(client, source, id);
  const copy = principleCopy({ source, id, title }, locale);
  const about = lessonAbout({ source, id }, locale);
  // A retry in flight shows as loading, not as the error it is retrying.
  const error = isError && !isFetching;
  const [open, setOpen] = useState<Key | null>(null);
  const retry = () => void refetch();

  let practice: ReactNode = null;
  if (usual.data) {
    if (usual.data.occurrences.some(hasPositions)) practice = <PractiseLesson source={source} id={id} />;
  } else if (usual.isPending || usual.isFetching) {
    // Its place is held, so the zoom's buttons under it don't move as it arrives (UX-27).
    practice = <SkeletonBlock className={PRACTISE_BUTTON} />;
  } else if (window !== PROGRESS_GAMES) {
    // Unzoomed, it is the page's own request, whose error is under the chart.
    practice = (
      <Alert>
        {m.principle_practice_error()}{" "}
        <Button variant="link" onPress={() => void usual.refetch()}>
          {m.games_retry()}
        </Button>
      </Alert>
    );
  }

  return (
    <section>
      <Button variant="link" className="mb-3" onPress={() => goBackTo({ page: "progress" })}>
        {m.progress_back()}
      </Button>
      {/* A rule's title comes with its data: until then a bar holds the heading's line (UX-27). */}
      {copy ? (
        <h1>{copy.title}</h1>
      ) : (
        !data &&
        !error && (
          <div aria-hidden>
            <SkeletonText className="my-[0.67em] w-1/2 text-[2em]" />
          </div>
        )
      )}
      {about && (
        <p className="max-w-[65ch] font-serif text-read">
          {about.what} {about.why}
        </p>
      )}
      {/* Its line is kept when zooming leaves nothing to say, so the zoom's buttons hold still (UX-27). */}
      {data && (
        <p className="mb-4 min-h-lh text-sm">
          {data.progress && <PrincipleStats progress={data.progress} games={data.games} />}
        </p>
      )}
      {data && practice}
      {data && data.games > 0 && (
        <LessonsPerGame
          perGame={data.perGame}
          zoom={gamesZoom(window, data.games, read !== undefined && !isPlaceholderData)}
        />
      )}
      {error && (
        <Alert className="mb-4">
          {m.principle_error()}{" "}
          <Button variant="link" onPress={retry}>
            {m.games_retry()}
          </Button>
        </Alert>
      )}
      {!data && !error && <PrincipleSkeleton />}
      {data?.occurrences.length === 0 && <p className="max-w-[65ch] text-fg-muted">{m.principle_empty()}</p>}
      {data && data.occurrences.length > 0 && (
        <DisclosureGroup expanded={open} onExpandedChange={setOpen}>
          {data.occurrences.map((g) => (
            <GameLessons key={g.game.id} occurrence={g} open={open} />
          ))}
        </DisclosureGroup>
      )}
    </section>
  );
}

/**
 * Whether a game gives positions to practise the lesson with, as the server draws them
 * (apps/api/src/practice.ts): a finished one, with a mistake there is something better than.
 */
const hasPositions = ({ game, lessons }: PrincipleGame): boolean =>
  // The server sends the core's Lesson, brought up to date (see the contract).
  game.finished && lessons.some(({ lesson }) => isPractisable(lesson as Lesson));

/**
 * The way to practise the lesson, or, while the player has it turned off and practice leaves it
 * out, to the setting that turns it on (UX-17). If the settings can't be read it is offered:
 * practice itself says when there is nothing to practise.
 */
function PractiseLesson({ source, id }: LessonScope) {
  const { data, isPending } = useQuery(playerSettingsQuery);
  if (isPending) return <SkeletonBlock className={PRACTISE_BUTTON} />;
  // A lesson from before diagnosis (`features`) has no setting, so it is never off.
  if (source !== "features" && data?.disabledLessons.some((off) => off === id))
    return (
      <div className="flex min-h-11 flex-wrap items-center gap-x-4">
        <p className="m-0">{m.principle_turned_off()}</p>
        <Link variant="link" className="min-h-11" href={hrefOf({ page: "settings", area: "lessons" })}>
          {m.principle_turn_on()}
        </Link>
      </div>
    );
  return (
    <Button variant="primary" onPress={() => navigate({ page: "practice", lesson: { source, id } })}>
      {m.principle_practice()}
    </Button>
  );
}

/** The practise button's size, while it isn't known yet. */
const PRACTISE_BUTTON = "h-11 w-44 rounded-control";

/** The section's top margin and heading row, shared with the skeleton. */
const GAME_SECTION = "mt-6";
const GAME_HEADING = "flex flex-wrap items-baseline justify-between gap-x-4";
/** The line of a game's facts under its heading, and its list's top rule. */
const GAME_FACTS = "mt-0 mb-2 text-sm";
const GAME_LIST = "m-0 list-none border-t border-border p-0";

/**
 * The principle's stats and lessons on their way (UX-27): the line of stats, the way to practise
 * it, the chart, then two games, each its date and link, its facts and a lesson's row or two.
 */
function PrincipleSkeleton() {
  return (
    <Skeleton label={m.loading()}>
      {/* The stats' paragraph: its margins, and a line of small text. */}
      <SkeletonText className="mt-4 mb-4 w-1/2 text-sm" />
      <SkeletonBlock className={PRACTISE_BUTTON} />
      {/* The chart, as most principles have: one game's sentence, or no chart at all, is the
          other kind of content that changes the layout as it arrives (UX-27). */}
      <div className={CHART_HEADING_ROW}>
        <SkeletonText className={`${CHART_HEADING} w-1/2`} />
        <ChartZoomSkeleton />
      </div>
      <SkeletonText className={`${CHART_WORDS} w-2/5`} />
      <TrendChartSkeleton />
      <div className={CHART_VALUE}>
        <SkeletonText className="w-1/3" />
        <SkeletonText className="w-16 text-sm" />
      </div>
      {[2, 1].map((lessons) => (
        <div key={lessons} className={GAME_SECTION}>
          <div className={GAME_HEADING}>
            <SkeletonText className="w-40" />
            <SkeletonText className="w-24" />
          </div>
          <SkeletonText className={`${GAME_FACTS} w-3/5`} />
          <div className={GAME_LIST}>
            {Array.from({ length: lessons }, (_, i) => (
              <LessonRowSkeleton key={i} />
            ))}
          </div>
        </div>
      ))}
    </Skeleton>
  );
}

/** The lessons per game chart's heading, sentence and picked game, shared with the skeleton. */
const CHART_HEADING_ROW = "mt-6 mb-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-1";
const CHART_HEADING = "m-0 text-base font-semibold";
const CHART_WORDS = "mt-0 mb-3";
const CHART_VALUE = `${CHART_VALUE_BOX} mb-0 tabular-nums`;

/**
 * How many lessons on the principle each recent game had, oldest first, as bars, with a line for
 * their rolling average: whether it comes up less often than it did, in words (UX-36), and the
 * picked game (the latest to start with) under it, with how it ended. When none of them had
 * one there is no chart, as the page says so already, but the zoom stays: more games may have one.
 */
function LessonsPerGame({ perGame, zoom }: { perGame: PrincipleGameCount[]; zoom: GamesZoom }) {
  const locale = getLocale();
  const headingId = useId();
  const counts = useMemo(() => perGame.map((g) => g.count), [perGame]);
  // The rolling average's first point is the 10th game, and a line needs two: it shows from 11.
  const average = useMemo(
    () => (counts.length >= TREND_WINDOW ? rollingAverage(counts, TREND_WINDOW) : null),
    [counts],
  );
  const dates = useMemo(() => perGame.map((g) => g.date), [perGame]);
  const ids = useMemo(() => perGame.map((g) => g.id), [perGame]);
  const results = useMemo(() => perGame.map((g) => chartResult(g.outcome)), [perGame]);
  // Null until the player picks one, so a game played since shows as the latest.
  const [picked, setPicked] = useState<string | null>(null);
  const selected = pickedIndex(ids, picked);
  const game = perGame[selected];
  const heading = (
    <div className={CHART_HEADING_ROW}>
      <h2 id={headingId} className={CHART_HEADING}>
        {m.principle_chart_title({ count: perGame.length })}
      </h2>
      <ChartZoom {...zoom} />
    </div>
  );
  if (!game || counts.every((c) => c === 0)) return <section aria-labelledby={headingId}>{heading}</section>;

  const result = chartResult(game.outcome);
  const change = lessonsChange(counts);
  const value = m.principle_chart_game({
    position: selected + 1,
    total: perGame.length,
    date: chartDateFormat(dates, locale).format(new Date(game.date)),
    count: game.count,
  });
  return (
    <section aria-labelledby={headingId}>
      {heading}
      <p className={CHART_WORDS}>
        {change.kind === "total"
          ? m.principle_chart_total(change)
          : change.before === change.now
            ? m.principle_chart_same(change)
            : m.principle_chart_change(change)}
      </p>
      {/* One game is a count, not a chart. */}
      {perGame.length > 1 && (
        <>
          <TrendChart
            label={m.principle_chart_scrubber()}
            kind="bars"
            values={counts}
            average={average}
            integers
            results={results}
            ringed={null}
            ids={ids}
            picked={picked}
            onPick={setPicked}
            onZoom={zoom.onZoom}
            valueText={m.chart_game_result({ game: value, result: chartResultText(result) })}
          />
          <div className={CHART_VALUE}>
            <span className="font-semibold">{value}</span>
            <ResultMark result={result} />
          </div>
        </>
      )}
    </section>
  );
}

/** One game's lessons on the principle, under what the player will remember it by. */
function GameLessons({
  occurrence: { game, lessons, disabledLessons },
  open,
}: {
  occurrence: PrincipleGame;
  open: Key | null;
}) {
  const locale = getLocale();
  const headingId = useId();
  // The game's review opens on the lesson open here, or else on its first lesson on this.
  const target = lessons.find((l) => open === keyOf(game.id, l.lesson.id)) ?? lessons[0];
  return (
    <section className={GAME_SECTION}>
      <div className={GAME_HEADING}>
        <h2 id={headingId} className="m-0 text-base font-semibold">
          {game.finished ? gameDate(game, locale) : m.principle_current_game()}
        </h2>
        {/* Only one game is ever unfinished: the one being played, which has no review yet. */}
        <Link
          variant="link"
          aria-describedby={headingId}
          href={
            game.finished
              ? hrefOf({ page: "pastGame", id: game.id, lesson: target?.lesson.id })
              : hrefOf({ page: "play" })
          }
        >
          {game.finished ? m.principle_whole_game() : m.principle_go_to_game()}
        </Link>
      </div>
      <p className={`${GAME_FACTS} text-fg-muted`}>{gameFacts(game).join(" · ")}</p>
      <ol className={GAME_LIST}>
        {lessons.map(({ lesson, played, onGameLine }) => {
          const key = keyOf(game.id, lesson.id);
          return (
            <li key={key}>
              <LessonRow
                id={key}
                // The server sends the core's Lesson, brought up to date (see the contract).
                lesson={lesson as Lesson}
                source={game.source}
                mode={game.mode}
                played={played}
                gameId={game.id}
                disabledLessons={disabledLessons}
                open={open === key}
                note={onGameLine ? null : m.principle_earlier_try()}
                // The server sends the lesson, not how the opponent chose its moves: the game's
                // review says that.
                fullStrength={null}
              />
            </li>
          );
        })}
      </ol>
    </section>
  );
}
