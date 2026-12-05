import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useToasts } from "../src/game/useToasts.ts";
import type { ToastMessage } from "../src/ui/Toast.tsx";

/**
 * The web tests have no React renderer: `useState` here is the hook's one state, read again on
 * each "render" (each call of the hook), and `useCallback` hands back the function.
 */
const cell = vi.hoisted(() => {
  const state: { toasts?: ToastMessage[] } = {};
  return state;
});
vi.mock("react", () => ({
  useState: (initial: ToastMessage[]) => {
    cell.toasts ??= initial;
    const setToasts = (update: (previous: ToastMessage[]) => ToastMessage[]) => {
      cell.toasts = update(cell.toasts ?? []);
    };
    return [cell.toasts, setToasts];
  },
  useCallback: <F>(fn: F) => fn,
}));

beforeEach(() => {
  delete cell.toasts;
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

const shown = () => useToasts().toasts.map(({ text, tone }) => ({ text, tone }));

describe("toasts", () => {
  it("start with none", () => {
    expect(useToasts().toasts).toEqual([]);
  });

  it("show in the order asked, as information unless said otherwise", () => {
    const { toast } = useToasts();
    toast("Your opponent has spotted something…");
    toast("Nice!", "success");
    expect(shown()).toEqual([
      { text: "Your opponent has spotted something…", tone: "info" },
      { text: "Nice!", tone: "success" },
    ]);
  });

  it("each have their own id, later ones higher", () => {
    const { toast } = useToasts();
    toast("one");
    toast("two");
    const [first, second] = useToasts().toasts.map((t) => t.id);
    expect(second).toBeGreaterThan(first ?? Infinity);
  });

  it("each go 6 seconds after they were shown, and the others stay", () => {
    const { toast } = useToasts();
    toast("first");
    vi.advanceTimersByTime(2000);
    toast("second");
    vi.advanceTimersByTime(3999);
    expect(shown().map((t) => t.text)).toEqual(["first", "second"]);
    vi.advanceTimersByTime(1);
    expect(shown().map((t) => t.text)).toEqual(["second"]);
    vi.advanceTimersByTime(1999);
    expect(shown().map((t) => t.text)).toEqual(["second"]);
    vi.advanceTimersByTime(1);
    expect(shown()).toEqual([]);
  });

  it("two with the same text go separately", () => {
    const { toast } = useToasts();
    toast("same");
    vi.advanceTimersByTime(1000);
    toast("same");
    vi.advanceTimersByTime(5000);
    expect(shown().map((t) => t.text)).toEqual(["same"]);
    vi.advanceTimersByTime(1000);
    expect(shown()).toEqual([]);
  });
});
