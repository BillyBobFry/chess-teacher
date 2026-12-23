import { useMemo } from "react";
import { axisScale } from "../lib/trend.ts";
import { getLocale } from "../paraglide/runtime.js";
import { CHART_HEIGHT, Scrubber } from "../ui/Scrubber.tsx";
import { SkeletonBlock, SkeletonText } from "../ui/Skeleton.tsx";

/** The dates under a chart, and on its value: the year only when the games span more than one. */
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

/** The value axis's labels' column, and the dates' row under the plot. */
const CHART_GRID = "grid grid-cols-[auto_minmax(0,1fr)] gap-x-2";
const AXIS_TEXT = "text-xs text-fg-muted tabular-nums";

/**
 * One value per game, oldest on the left, on an axis from 0: a dot for each (`dots`), with a line
 * for a rolling `average` when there is one, or a bar (`bars`), a game at 0 a dot on the baseline
 * so it reads as none rather than missing. Touch has no hover (UX-23): a press anywhere on the
 * plot picks the game nearest it, the full height of the plot, and the keys step game by game,
 * each read out as `valueText` says. What the picked game was is the caller's to show, under it.
 * Every game takes the same width, whatever its date: the dates of the first and last are under
 * the ends. A game `ringed` has a ring round its dot, a shape and not a colour (UX-36), which
 * the caller says the meaning of in words beside the chart (UX-128).
 */
export function TrendChart({
  label,
  kind,
  values,
  average,
  integers,
  dates,
  ringed,
  selected,
  onSelect,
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
  /** The games' dates, as the API sends them, in the order of `values`. */
  dates: readonly string[];
  /** Whether each game, in the order of `values`, has a ring round its dot; null for none. */
  ringed: readonly boolean[] | null;
  selected: number;
  onSelect: (index: number) => void;
  valueText: string;
}) {
  const locale = getLocale();
  const n = values.length;
  const last = Math.max(n - 1, 1);
  const axis = useMemo(() => axisScale(Math.max(0, ...values), integers), [values, integers]);
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const dateFormat = chartDateFormat(dates, locale);
  const [first] = dates;
  const latest = dates.at(-1);

  // Positions in percent of the plot: across from the first game to the last, up from 0.
  const across = (i: number) => `${(i / last) * 100}%`;
  const up = (v: number) => `${(v / axis.max) * 100}%`;
  const line = useMemo(() => {
    if (!average) return "";
    const points = average.flatMap((v, i) => (v === null ? [] : [`${i} ${1 - v / axis.max}`]));
    return points.length > 1 ? `M${points.join(" L")}` : "";
  }, [average, axis.max]);

  return (
    <div className={CHART_GRID}>
      <div aria-hidden className={`relative ${CHART_HEIGHT} ${AXIS_TEXT}`}>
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
          maps to the game nearest it. */}
      <div className="relative" style={{ paddingInline: `calc(50% / ${n})` }}>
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
          onChange={onSelect}
          size="chart"
          valueText={valueText}
        >
          {/* Half a share past each end of the track, so the whole width takes a press: one
              there reaches the track's handler past its end, which picks the first or last game. */}
          <span aria-hidden className="absolute inset-y-0" style={{ insetInline: `calc(-50% / ${last})` }} />
          {/* In HTML, so a dot stays round however the plot is stretched. A transparent border
              draws each in forced colours, where backgrounds are dropped. */}
          <div aria-hidden className="absolute inset-0">
            {line && (
              <svg
                className="absolute inset-0 block size-full overflow-visible"
                viewBox={`0 0 ${last} 1`}
                preserveAspectRatio="none"
              >
                <path
                  d={line}
                  className="fill-none stroke-fg-muted"
                  strokeWidth={2}
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
            )}
            {values.map((v, i) => {
              const picked = i === selected;
              // The picked one's border is in a system colour, so it still stands out there.
              const colour = picked ? "bg-primary forced-colors:border-[Highlight]" : "bg-fg/30";
              if (kind === "bars" && v > 0)
                return (
                  <span
                    key={i}
                    className={`absolute bottom-0 -translate-x-1/2 rounded-t-sm border border-transparent ${colour} ${picked ? "forced-colors:border-2" : ""}`}
                    style={{ left: across(i), height: up(v), width: `${70 / last}%` }}
                  />
                );
              const dot = (
                <span
                  key={i}
                  className={`absolute -translate-x-1/2 translate-y-1/2 rounded-full border border-transparent ${colour} ${picked ? "size-3 forced-colors:border-6" : "size-2"}`}
                  style={{ left: across(i), bottom: up(v) }}
                />
              );
              if (!ringed?.[i]) return dot;
              // A border, not a box-shadow ring, so forced colours draw it too.
              return [
                dot,
                <span
                  key={`ring-${i}`}
                  data-mark="went-back"
                  className="absolute size-5 -translate-x-1/2 translate-y-1/2 rounded-full border-2 border-fg-muted"
                  style={{ left: across(i), bottom: up(v) }}
                />,
              ];
            })}
          </div>
        </Scrubber>
      </div>
      <span />
      <div aria-hidden className={`mt-1 flex justify-between gap-4 ${AXIS_TEXT}`}>
        <span>{first && dateFormat.format(new Date(first))}</span>
        <span>{latest && dateFormat.format(new Date(latest))}</span>
      </div>
    </div>
  );
}

/** A chart on its way (UX-27): its plot and the dates' row under it. */
export function TrendChartSkeleton() {
  return (
    <div className={CHART_GRID}>
      <SkeletonText className={`w-6 ${AXIS_TEXT}`} />
      <SkeletonBlock className={`${CHART_HEIGHT} rounded-inline`} />
      <span />
      <SkeletonText className={`mt-1 w-full ${AXIS_TEXT}`} />
    </div>
  );
}
