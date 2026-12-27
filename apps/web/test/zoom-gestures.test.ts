import type * as React from "react";
import { isValidElement, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TrendChart } from "../src/components/TrendChart.tsx";
import type { Zoom, ZoomSteps } from "../src/lib/chart-zoom.ts";
import { useChartZoom } from "../src/lib/useChartZoom.ts";
import { ChartZoom } from "../src/ui/ChartZoom.tsx";
import { Scrubber } from "../src/ui/Scrubber.tsx";

// Tests have no DOM, so the hooks run on stand-ins that keep React's rules between renders: refs
// last, an effect runs again only when what it depends on changes, and an effect event sees the
// latest render. The test runs the effects, once it has given the refs their elements.
interface Effect {
  run: () => unknown;
  deps: readonly unknown[] | undefined;
  due: boolean;
}
const react = vi.hoisted(() => ({
  refs: [] as { current: unknown }[],
  effects: [] as Effect[],
  events: [] as ((...args: unknown[]) => unknown)[],
  next: { ref: 0, effect: 0, event: 0 },
}));
vi.mock("react", async () => {
  const actual = await vi.importActual<typeof React>("react");
  const effect = (run: () => unknown, deps?: readonly unknown[]) => {
    const i = react.next.effect++;
    const last = react.effects[i];
    const same = last?.deps && deps?.every((dep, d) => Object.is(dep, last.deps?.[d]));
    if (!same) react.effects[i] = { run, deps, due: true };
  };
  return {
    ...actual,
    useRef: (initial?: unknown) => (react.refs[react.next.ref++] ??= { current: initial }),
    useMemo: (make: () => unknown) => make(),
    useEffect: effect,
    useLayoutEffect: effect,
    useEffectEvent: (fn: (...args: unknown[]) => unknown) => {
      const i = react.next.event++;
      react.events[i] = fn;
      return (...args: unknown[]) => react.events[i]?.(...args);
    },
  };
});

/** Runs a component or hook once more, keeping its refs and effects. */
function rendered<T>(run: () => T): T {
  react.next = { ref: 0, effect: 0, event: 0 };
  return run();
}
function runEffects() {
  for (const effect of react.effects) {
    if (effect.due) effect.run();
    effect.due = false;
  }
}

/** The props of the first element that `matches`, wherever it is in what was rendered. */
function propsIn<P extends { children?: ReactNode }>(
  node: ReactNode,
  matches: (element: ReactElement<P>) => boolean,
): P | undefined {
  if (Array.isArray(node)) return node.map((n: ReactNode) => propsIn(n, matches)).find((props) => props);
  if (!isValidElement<P>(node)) return undefined;
  return matches(node) ? node.props : propsIn(node.props.children, matches);
}

beforeEach(() => {
  react.refs.length = 0;
  react.effects.length = 0;
  react.events.length = 0;
});

describe("Zooming a chart by gesture", () => {
  let el: EventTarget;
  let page: EventTarget;
  let now: number;
  let picks: (string | null)[];
  let zooms: Zoom[];

  function chart(picked: string | null) {
    const { pick } = rendered(() =>
      useChartZoom({ picked, onPick: (id) => picks.push(id), onZoom: (zoom) => zooms.push(zoom) }),
    );
    const [area] = react.refs;
    if (area) area.current = el;
    runEffects();
    return pick;
  }

  /** Sends an event, and says whether the browser was kept from its own answer to it. */
  function send(target: EventTarget, type: string, fields: object): boolean {
    const event = new Event(type, { cancelable: true });
    now += 300;
    // An event's own time is read-only, so it is shadowed.
    Object.defineProperty(event, "timeStamp", { value: now });
    target.dispatchEvent(Object.assign(event, fields));
    return event.defaultPrevented;
  }
  const finger = (pointerId: number, clientX: number) => ({
    pointerId,
    clientX,
    clientY: 0,
    pointerType: "touch",
  });

  beforeEach(() => {
    el = new EventTarget();
    page = new EventTarget();
    now = 0;
    picks = [];
    zooms = [];
    vi.stubGlobal("window", page);
    vi.stubGlobal("WheelEvent", { DOM_DELTA_PIXEL: 0, DOM_DELTA_LINE: 1, DOM_DELTA_PAGE: 2 });
    return () => vi.unstubAllGlobals();
  });

  it("steps on ctrl+wheel, and keeps the browser from zooming the page", () => {
    chart(null);
    expect(send(el, "wheel", { ctrlKey: true, deltaY: -100, deltaMode: 0 })).toBe(true);
    expect(send(el, "wheel", { ctrlKey: true, deltaY: 100, deltaMode: 0 })).toBe(true);
    expect(zooms).toEqual(["in", "out"]);
  });

  it("leaves a plain wheel to scroll the page", () => {
    chart(null);
    expect(send(el, "wheel", { ctrlKey: false, deltaY: 100, deltaMode: 0 })).toBe(false);
    expect(zooms).toEqual([]);
  });

  it("steps on a pinch, picking nothing until every finger is up", () => {
    const pick = chart("game-7");
    send(el, "pointerdown", finger(1, 100));
    pick("game-2");
    send(el, "pointerdown", finger(2, 200));
    // What the first finger picked is put back.
    expect(picks).toEqual(["game-2", "game-7"]);

    send(page, "pointermove", finger(2, 230));
    pick("game-3");
    send(page, "pointerup", finger(2, 230));
    pick("game-4");
    expect(zooms).toEqual(["in"]);
    expect(picks).toEqual(["game-2", "game-7"]);

    send(page, "pointerup", finger(1, 100));
    pick("game-5");
    expect(picks.at(-1)).toBe("game-5");
  });

  it("goes on following the latest game after a pinch, if none was picked before it", () => {
    const pick = chart(null);
    send(el, "pointerdown", finger(1, 100));
    pick("game-2");
    send(el, "pointerdown", finger(2, 200));
    expect(picks).toEqual(["game-2", null]);
  });

  describe("on the chart itself", () => {
    const ids = ["game-0", "game-1", "game-2"];

    /** The chart on a page that keeps the picked game, and draws it again with each pick. */
    function drawnChart() {
      let picked: string | null = null;
      let slider: ComponentProps<typeof Scrubber> | undefined;
      const draw = () => {
        const node = rendered(() =>
          TrendChart({
            label: "Points lost",
            kind: "dots",
            values: [1, 2, 3],
            average: null,
            integers: false,
            results: ["won", "lost", "won"],
            ringed: null,
            ids,
            picked,
            onPick: (id) => {
              picked = id;
              draw();
            },
            onZoom: (zoom) => zooms.push(zoom),
            valueText: "",
          }),
        );
        const [area] = react.refs;
        if (area) area.current = el;
        runEffects();
        slider = propsIn<ComponentProps<typeof Scrubber>>(node, ({ type }) => type === Scrubber);
      };
      draw();
      return {
        /** What the slider does as a finger lands on it, or moves over it, at a game. */
        slideTo: (index: number) => {
          if (!slider) throw new Error("The chart has no slider");
          slider.onChange(index);
        },
        picked: () => picked,
      };
    }

    it("picks a game with one finger, and none with a pinch", () => {
      const chart = drawnChart();
      send(el, "pointerdown", finger(1, 100));
      chart.slideTo(0);
      expect(chart.picked()).toBe("game-0");
      send(el, "pointerdown", finger(2, 200));
      expect(chart.picked()).toBeNull();
      chart.slideTo(1);
      send(page, "pointermove", finger(2, 230));
      chart.slideTo(1);
      expect(zooms).toEqual(["in"]);
      expect(chart.picked()).toBeNull();
    });

    it("puts back the game picked last, not the one the chart was first drawn with", () => {
      const chart = drawnChart();
      send(el, "pointerdown", finger(1, 100));
      chart.slideTo(1);
      send(page, "pointerup", finger(1, 100));
      expect(chart.picked()).toBe("game-1");

      send(el, "pointerdown", finger(2, 0));
      chart.slideTo(0);
      expect(chart.picked()).toBe("game-0");
      send(el, "pointerdown", finger(3, 200));
      expect(chart.picked()).toBe("game-1");
    });
  });
});

describe("Focus on a chart's zoom buttons", () => {
  interface ButtonProps {
    "data-zoom"?: Zoom;
    children?: ReactNode;
    onFocus?: () => void;
    onBlur?: (e: { target: { matches: (selector: string) => boolean } }) => void;
  }
  const buttonIn = (node: ReactNode, zoom: Zoom) =>
    propsIn<ButtonProps>(node, ({ props }) => props["data-zoom"] === zoom);

  let focused: string[];
  function buttons(steps: ZoomSteps) {
    const node = rendered(() => ChartZoom({ games: 20, steps, onZoom: () => {} }));
    const [group] = react.refs;
    if (group)
      group.current = { querySelector: (selector: string) => ({ focus: () => focused.push(selector) }) };
    runEffects();
    return node;
  }
  beforeEach(() => {
    focused = [];
  });

  it("moves to the other button when the one that has it is disabled", () => {
    const button = buttonIn(buttons({ in: 10, out: 50 }), "in");
    button?.onFocus?.();
    // The browser drops the focus of a button as it is disabled.
    button?.onBlur?.({ target: { matches: (selector) => selector === ":disabled" } });
    expect(focused).toEqual([]);
    buttons({ in: null, out: 20 });
    expect(focused).toEqual(['[data-zoom="out"]']);
  });

  it("isn't taken from elsewhere on the page", () => {
    const button = buttonIn(buttons({ in: 10, out: 50 }), "in");
    button?.onFocus?.();
    button?.onBlur?.({ target: { matches: () => false } });
    buttons({ in: null, out: 20 });
    expect(focused).toEqual([]);
  });

  it("stays put when neither button can be pressed", () => {
    buttonIn(buttons({ in: 10, out: 50 }), "in")?.onFocus?.();
    buttons({ in: null, out: null });
    expect(focused).toEqual([]);
  });
});
