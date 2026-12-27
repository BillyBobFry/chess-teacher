import { describe, expect, it } from "vitest";
import { gamesSearch, pinchStep, wheelStep, windowOf, zoomSteps } from "../src/lib/chart-zoom.ts";

describe("the games a chart's zoom leads to", () => {
  it("goes one step at a time, and stops at the ends", () => {
    expect(zoomSteps(50, 50)).toEqual({ in: 20, out: 100 });
    expect(zoomSteps(10, 10)).toEqual({ in: null, out: 20 });
    expect(zoomSteps(200, 200)).toEqual({ in: 100, out: null });
  });

  it("doesn't zoom out once fewer games came than were asked for: there are no more", () => {
    expect(zoomSteps(50, 49).out).toBeNull();
    expect(zoomSteps(50, 50).out).toBe(100);
  });

  it("passes over a step in that would show the same games", () => {
    expect(zoomSteps(50, 15)).toEqual({ in: 10, out: null });
    expect(zoomSteps(200, 70)).toEqual({ in: 50, out: null });
    expect(zoomSteps(50, 10)).toEqual({ in: null, out: null });
  });

  it("goes by the zoom alone while its games are on their way", () => {
    expect(zoomSteps(100, null)).toEqual({ in: 50, out: 200 });
  });
});

describe("a pinch", () => {
  it("steps in when the fingers are a quarter further apart, and out when as much closer", () => {
    expect(pinchStep(100, 120)).toBeNull();
    expect(pinchStep(100, 125)).toEqual({ zoom: "in", from: 125 });
    expect(pinchStep(100, 85)).toBeNull();
    expect(pinchStep(100, 80)).toEqual({ zoom: "out", from: 80 });
  });

  it("measures the next step from where this one was, so a wide pinch takes several", () => {
    const first = pinchStep(100, 160);
    expect(first).toEqual({ zoom: "in", from: 125 });
    expect(pinchStep(first?.from ?? 0, 160)).toMatchObject({ zoom: "in" });
  });

  it("does nothing from two fingers in one place", () => {
    expect(pinchStep(0, 50)).toBeNull();
  });
});

describe("a ctrl+wheel", () => {
  it("steps in on a notch up and out on a notch down", () => {
    expect(wheelStep(0, -100)).toEqual({ zoom: "in", total: 0 });
    expect(wheelStep(0, 100)).toEqual({ zoom: "out", total: 0 });
  });

  it("adds up a trackpad's small moves until they make a step", () => {
    const first = wheelStep(0, -15);
    expect(first).toEqual({ zoom: null, total: -15 });
    expect(wheelStep(first.total, -15)).toEqual({ zoom: "in", total: 0 });
  });

  it("starts again when the direction turns", () => {
    expect(wheelStep(-20, 5)).toEqual({ zoom: null, total: 5 });
  });
});

describe("the zoom in the page's URL", () => {
  it("is the usual 50 games unless it names a step", () => {
    expect(windowOf("")).toBe(50);
    expect(windowOf("?games=200")).toBe(200);
    for (const bad of ["?games=30", "?games=", "?games=ten"]) expect(windowOf(bad)).toBe(50);
  });

  it("is left out at the usual 50", () => {
    expect(gamesSearch(50)).toBe("");
    expect(gamesSearch(100)).toBe("?games=100");
    expect(windowOf(gamesSearch(10))).toBe(10);
  });
});
