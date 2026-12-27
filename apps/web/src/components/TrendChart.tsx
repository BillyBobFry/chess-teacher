import { useMemo } from "react";
import { chartResultText, type ChartResult } from "../lib/result.ts";
import type { Zoom } from "../lib/chart-zoom.ts";
import { axisScale, pickedIndex } from "../lib/trend.ts";
import { useChartZoom } from "../lib/useChartZoom.ts";
import { m } from "../paraglide/messages.js";
import { getLocale } from "../paraglide/runtime.js";
import { CHART_HEIGHT, Scrubber } from "../ui/Scrubber.tsx";
import { SkeletonBlock, SkeletonText } from "../ui/Skeleton.tsx";

/**
 * How a chart's picked game is dated, given all its games' `dates`: with the year only when they
 * span more than one.
 */
export function chartDateFormat(dates: readonly string[], locale: string): Intl.DateTimeFormat {
  const years = new Set(dates.map((d) => new Date(d).getFullYear()));
  return new Intl.DateTimeFormat(
    locale,
    years.size > 1 ? { day: "numeric", month: "short", year: "numeric" } : { day: "numeric", month: "short" },
  );
}

/** The box under a chart that says what the picked game was. */
export const CHART_VALUE_BOX =
  "mt-3 grid justify-items-start gap-0.5 rounded-control border border-border px-3 py-2";

/** The value axis's labels' column, and the row under the plot that names its ends. */
const CHART_GRID = "grid grid-cols-[auto_minmax(0,1fr)] gap-x-2";
const AXIS_TEXT = "text-xs text-fg-muted tabular-nums";

/**
 * A mark's fill for how its game ended (UX-131). The border is the fill's colour, except on a
 * game with no result, which is hollow: a draw is the grey one.
 */
const RESULT_FILL: Record<ChartResult, string> = {
  won: "border-result-won bg-result-won",
  lost: "border-result-lost bg-result-lost",
  drawn: "border-result-drawn bg-result-drawn",
  none: "border-fg-muted bg-canvas",
};

/** A result as the chart marks it, beside the word for it (UX-36): in the key, and for the picked game. */
export function ResultMark({ result }: { result: ChartResult }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm">
      <span aria-hidden className={`size-2.5 shrink-0 rounded-full border ${RESULT_FILL[result]}`} />
      {chartResultText(result)}
    </span>
  );
}

/** The key's row, under the axis, shared with the skeleton. */
const CHART_KEY = "mt-2 mb-0";

/** What the marks' colours mean, in words. No result is in it only when a game has none. */
function ResultKey({ results }: { results: readonly ChartResult[] }) {
  const shown: ChartResult[] = ["won", "lost", "drawn"];
  if (results.includes("none")) shown.push("none");
  return (
    <ul
      aria-label={m.chart_results()}
      className={`${CHART_KEY} flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-sm text-fg-muted`}
    >
      {shown.map((result) => (
        <li key={result}>
          <ResultMark result={result} />
        </li>
      ))}
    </ul>
  );
}

/**
 * A dot's size among `n`: 8px, and smaller where that many wouldn't fit side by side, down to 4px,
 * where a game with no result still looks hollow. In `cqi`, a share of the plot's width, which
 * only the browser knows.
 */
const dotSize = (n: number) => `clamp(0.25rem, ${130 / n}cqi, 0.5rem)`;

/**
 * One value per game, oldest on the left, on an axis from 0: a dot for each (`dots`), with a line
 * for a rolling `average` when there is one, or a bar (`bars`), a game at 0 a dot on the baseline
 * so it reads as none rather than missing. Touch has no hover (UX-23): a press anywhere on the
 * plot picks the game nearest it, the full height of the plot, and the keys step game by game,
 * each read out as `valueText` says. What the picked game was is the caller's to show, under it.
 * The axis is games, not days: every game takes the same width, whatever its date, and the ends
 * say oldest and latest game, as dates there read as a day-by-day axis (UX-124). A game `ringed`
 * has a ring round its dot, a shape and not a colour (UX-36), which the caller says the meaning
 * of in words beside the chart (UX-128). Each mark's fill is its game's result, which the key
 * under the chart puts into words (UX-131); the picked one is larger, with an ink outline. The
 * average's line is under dots but over bars, which would hide it, and under the picked mark.
 * Pinching the plot, or ctrl+wheel over it, asks for another zoom (UX-133): the buttons for it are
 * the caller's, beside the chart.
 */
export function TrendChart({
  label,
  kind,
  values,
  average,
  integers,
  results,
  ringed,
  ids,
  picked: pickedId,
  onPick,
  onZoom,
  valueText,
}: {
  label: string;
  kind: "dots" | "bars";
  /** At least two. */
  values: readonly number[];
  /** A point for each value, or null where there is none yet; null for no line. */
  average: readonly (number | null)[] | null;
  /** Whole numbers only on the axis (a count). */
  integers: boolean;
  /** How each game ended, in the order of `values`. */
  results: readonly ChartResult[];
  /** Whether each game, in the order of `values`, has a ring round its dot; null for none. */
  ringed: readonly boolean[] | null;
  /** Each game's id, in the order of `values`. */
  ids: readonly string[];
  /** The picked game's id; null until the player picks one, which shows the latest. */
  picked: string | null;
  /** Null puts back that none was picked, as a pinch may. */
  onPick: (id: string | null) => void;
  onZoom: (zoom: Zoom) => void;
  valueText: string;
}) {
  const locale = getLocale();
  const { area, pick } = useChartZoom({ picked: pickedId, onPick, onZoom });
  const selected = pickedIndex(ids, pickedId);
  const n = values.length;
  const size = dotSize(n);
  const last = Math.max(n - 1, 1);
  const axis = useMemo(() => axisScale(Math.max(0, ...values), integers), [values, integers]);
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });

  // Positions in percent of the plot: across from the first game to the last, up from 0.
  const across = (i: number) => `${(i / last) * 100}%`;
  const up = (v: number) => `${(v / axis.max) * 100}%`;
  const line = useMemo(() => {
    if (!average) return "";
    const points = average.flatMap((v, i) => (v === null ? [] : [`${i} ${1 - v / axis.max}`]));
    return points.length > 1 ? `M${points.join(" L")}` : "";
  }, [average, axis.max]);
  const stroke = {
    d: line,
    strokeLinejoin: "round",
    vectorEffect: "non-scaling-stroke",
  } as const;
  // No z-index, so the picked mark, which has one, is over it wherever it comes.
  const averageLine = line && (
    <svg
      aria-hidden
      className="pointer-events-none absolute inset-0 block size-full overflow-visible"
      viewBox={`0 0 ${last} 1`}
      preserveAspectRatio="none"
    >
      {/* A halo of the chart's background, so the line stands apart from the bars it crosses. */}
      {kind === "bars" && <path {...stroke} className="fill-none stroke-canvas" strokeWidth={5} />}
      <path {...stroke} className="fill-none stroke-fg-muted" strokeWidth={2} />
    </svg>
  );

  return (
    // Isolated, so the picked mark is raised over the slider's line and nothing outside the chart.
    <div ref={area} className={`${CHART_GRID} isolate`}>
      {/* A pinch may start here too: like the plot, it mustn't zoom the browser's page. */}
      <div aria-hidden className={`relative touch-none ${CHART_HEIGHT} ${AXIS_TEXT}`}>
        {/* Holds the column's width: the widest label is the top one. */}
        <span className="invisible">{number.format(axis.max)}</span>
        {axis.ticks.map((t) => (
          <span key={t} className="absolute end-0 translate-y-1/2" style={{ bottom: up(t) }}>
            {number.format(t)}
          </span>
        ))}
      </div>
      {/* Each game's share of the width is centred on it, so the plot, and the slider's track,
          run from the middle of the first share to the middle of the last: a press on the track
          maps to the game nearest it. The container the marks are sized by: any nearer to them
          would keep the picked one under the slider's line. */}
      <div className="@container relative" style={{ paddingInline: `calc(50% / ${n})` }}>
        <svg
          aria-hidden
          className="absolute inset-0 block size-full"
          viewBox="0 0 1 1"
          preserveAspectRatio="none"
        >
          {axis.ticks.map((t) => (
            <line
              key={t}
              x1={0}
              x2={1}
              y1={1 - t / axis.max}
              y2={1 - t / axis.max}
              className={t === 0 ? "stroke-fg-muted/50" : "stroke-border"}
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
        <Scrubber
          label={label}
          value={selected}
          maxValue={last}
          onChange={(i) => pick(ids[i] ?? null)}
          size="chart"
          valueText={valueText}
        >
          {/* Half a share past each end of the track, so the whole width takes a press: one
              there reaches the track's handler past its end, which picks the first or last game. */}
          <span aria-hidden className="absolute inset-y-0" style={{ insetInline: `calc(-50% / ${last})` }} />
          {/* In HTML, so a dot stays round however the plot is stretched. */}
          <div aria-hidden className="absolute inset-0">
            {kind === "dots" && averageLine}
            {values.map((v, i) => {
              const picked = i === selected;
              const result = results[i] ?? "none";
              // Over the slider's line, which would cover a narrow bar's colour. The outline is
              // outside the fill, with a gap, so the colour keeps its width and a dark one stays apart.
              const look = `${RESULT_FILL[result]} ${picked ? "z-10 outline-2 outline-offset-1 outline-fg outline-solid forced-colors:outline-[Highlight]" : ""}`;
              const mark = { "data-result": result, "data-picked": picked || undefined };
              if (kind === "bars" && v > 0)
                return (
                  <span
                    key={i}
                    data-mark="bar"
                    {...mark}
                    className={`absolute bottom-0 -translate-x-1/2 rounded-t-sm border ${look} ${picked ? "min-w-1.5" : "min-w-0.5"}`}
                    style={{ left: across(i), height: up(v), width: `${70 / last}%` }}
                  />
                );
              const dot = (
                <span
                  key={i}
                  {...mark}
                  className={`absolute -translate-x-1/2 translate-y-1/2 rounded-full border ${look} ${picked ? "size-3" : ""}`}
                  style={{ left: across(i), bottom: up(v), ...(picked ? {} : { width: size, height: size }) }}
                />
              );
              if (!ringed?.[i]) return dot;
              // A border, not a box-shadow ring, so forced colours draw it too.
              return [
                dot,
                <span
                  key={`ring-${i}`}
                  data-mark="went-back"
                  className={`absolute -translate-x-1/2 translate-y-1/2 rounded-full border-2 border-fg-muted ${picked ? "size-6.5" : ""}`}
                  style={{
                    left: across(i),
                    bottom: up(v),
                    ...(picked ? {} : { width: `calc(2.5 * ${size})`, height: `calc(2.5 * ${size})` }),
                  }}
                />,
              ];
            })}
            {kind === "bars" && averageLine}
          </div>
        </Scrubber>
      </div>
      <span />
      <div aria-hidden className={`mt-1 flex justify-between gap-4 ${AXIS_TEXT}`}>
        <span>{m.chart_oldest_game()}</span>
        <span className="text-end">{m.chart_latest_game()}</span>
      </div>
      <span />
      <ResultKey results={results} />
    </div>
  );
}

/** A chart on its way (UX-27): its plot, the row under it and its key. */
export function TrendChartSkeleton() {
  return (
    <div className={CHART_GRID}>
      <SkeletonText className={`w-6 ${AXIS_TEXT}`} />
      <SkeletonBlock className={`${CHART_HEIGHT} rounded-inline`} />
      <span />
      <SkeletonText className={`mt-1 w-full ${AXIS_TEXT}`} />
      <span />
      <SkeletonText className={`${CHART_KEY} w-3/5 text-sm`} />
    </div>
  );
}
