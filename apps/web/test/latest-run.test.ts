import { describe, expect, it } from "vitest";
import { LatestRun } from "../src/lib/run.ts";

describe("the latest run of something", () => {
  it("is current until it ends, and ends once", () => {
    const runs = new LatestRun();
    const signal = runs.start();
    expect(runs.finish(signal)).toBe(true);
    expect(runs.finish(signal)).toBe(false);
    expect(signal.aborted).toBe(false);
  });

  it("is stopped by a new run, whose answer alone counts", () => {
    const runs = new LatestRun();
    const first = runs.start();
    const second = runs.start();
    expect(first.aborted).toBe(true);
    expect(runs.finish(first)).toBe(false);
    expect(runs.finish(second)).toBe(true);
  });

  it("stopped, aborts, and its late answer doesn't count", () => {
    const runs = new LatestRun();
    const signal = runs.start();
    runs.stop();
    expect(signal.aborted).toBe(true);
    expect(runs.finish(signal)).toBe(false);
    expect(() => runs.stop()).not.toThrow();
  });
});
