import type * as React from "react";
import { isValidElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Zoom, ZoomSteps } from "../src/lib/chart-zoom.ts";
import { useChartZoom } from "../src/lib/useChartZoom.ts";
import { ChartZoom } from "../src/ui/ChartZoom.tsx";

// Tests have no DOM, so the hooks run on stand-ins: refs that last between renders, and effects
// run by the test once it has given the refs their elements.
const react = vi.hoisted(() => {
  const refs: { current: unknown }[] = [];
  const effects: (() => unknown)[] = [];
  return { refs, effects, next: 0 };
});
vi.mock("react", async () => {
  const actual = await vi.importActual<typeof React>("react");
  const effect = (run: () => unknown) => void react.effects.push(run);
  return {
    ...actual,
    useRef: (initial?: unknown) => (react.refs[react.next++] ??= { current: initial }),
    useEffect: effect,
    useLayoutEffect: effect,
    useEffectEvent: <F>(fn: F) => fn,
  };
});

/** Runs a component or hook once more, keeping its refs. */
function rendered<T>(run: () => T): T {
  react.next = 0;
  react.effects.length = 0;
  return run();
}
const runEffects = () => react.effects.map((run) => run());

beforeEach(() => {
  react.refs.length = 0;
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
});

describe("Focus on a chart's zoom buttons", () => {
  interface ButtonProps {
    "data-zoom"?: Zoom;
    children?: ReactNode;
    onFocus?: () => void;
    onBlur?: (e: { target: { matches: (selector: string) => boolean } }) => void;
  }
  /** The props of the button for a zoom, wherever it is in what was rendered. */
  function buttonIn(node: ReactNode, zoom: Zoom): ButtonProps | undefined {
    if (Array.isArray(node)) return node.map((n: ReactNode) => buttonIn(n, zoom)).find((b) => b);
    if (!isValidElement<ButtonProps>(node)) return undefined;
    return node.props["data-zoom"] === zoom ? node.props : buttonIn(node.props.children, zoom);
  }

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
