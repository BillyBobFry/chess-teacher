import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLasting } from "../src/lib/useLasting.ts";

/**
 * The web tests have no React renderer: the hook's one state is kept here, read again on each
 * "render" (each call of the hook), and its one effect runs as React's would, cleaned up and run
 * again only when a dependency changed. It does not cover unmounting, StrictMode's double run of
 * effects, or the timer causing a re-render: the tests render again themselves.
 */
const react = vi.hoisted(() => ({
  state: false,
  deps: null as unknown[] | null,
  cleanup: undefined as (() => void) | undefined,
}));
vi.mock("react", () => ({
  useState: () => [react.state, (next: boolean) => void (react.state = next)],
  useEffect: (effect: () => (() => void) | undefined, deps: unknown[]) => {
    const before = react.deps;
    if (before && deps.every((dep, i) => Object.is(dep, before[i]))) return;
    react.cleanup?.();
    react.deps = deps;
    react.cleanup = effect();
  },
}));

type Busy = "checking" | "opponent" | null;
/** What the hook says as the board renders with `busy`, as the status line asks it. */
const render = (busy: Busy) => useLasting(busy !== null, 500);

beforeEach(() => {
  vi.useFakeTimers();
  react.state = false;
  react.deps = null;
  react.cleanup = undefined;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("a busy state that has lasted 500ms", () => {
  it("has not at 499ms, and has at 500ms", () => {
    expect(render("checking")).toBe(false);
    vi.advanceTimersByTime(499);
    expect(render("checking")).toBe(false);
    vi.advanceTimersByTime(1);
    expect(render("checking")).toBe(true);
  });

  it("counts from when it began, not from a change of what is busy", () => {
    render("checking");
    vi.advanceTimersByTime(300);
    expect(render("opponent")).toBe(false);
    vi.advanceTimersByTime(199);
    expect(render("opponent")).toBe(false);
    vi.advanceTimersByTime(1);
    expect(render("opponent")).toBe(true);
  });

  it("goes on when what is busy changes after that", () => {
    render("checking");
    vi.advanceTimersByTime(500);
    expect(render("checking")).toBe(true);
    expect(render("opponent")).toBe(true);
    vi.advanceTimersByTime(5000);
    expect(render("opponent")).toBe(true);
  });

  it("ends at once, and the next is counted from its own start", () => {
    render("checking");
    vi.advanceTimersByTime(800);
    expect(render("checking")).toBe(true);
    expect(render(null)).toBe(false);
    expect(render("checking")).toBe(false);
    vi.advanceTimersByTime(499);
    expect(render("checking")).toBe(false);
    vi.advanceTimersByTime(1);
    expect(render("checking")).toBe(true);
  });

  it("never comes for one that ended sooner", () => {
    render("checking");
    vi.advanceTimersByTime(499);
    expect(render(null)).toBe(false);
    vi.advanceTimersByTime(5000);
    expect(render(null)).toBe(false);
  });

  it("doesn't count one that ended sooner towards the next", () => {
    render("checking");
    vi.advanceTimersByTime(499);
    expect(render(null)).toBe(false);
    expect(render("checking")).toBe(false);
    vi.advanceTimersByTime(499);
    expect(render("checking")).toBe(false);
    vi.advanceTimersByTime(1);
    expect(render("checking")).toBe(true);
  });
});
