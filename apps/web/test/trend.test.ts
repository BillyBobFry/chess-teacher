import { describe, expect, it } from "vitest";
import { axisScale, lessonsChange, lossHeadline, pickedIndex, rollingAverage } from "../src/lib/trend.ts";

describe("the progress page's headline on points lost per move", () => {
  it("compares the older half of the games with the newer half, from 8 games on", () => {
    const losses = [...Array<number>(4).fill(5), ...Array<number>(4).fill(3)];
    expect(lossHeadline(losses)).toEqual({
      kind: "compare",
      half: 4,
      recent: 3,
      before: 5,
      change: "better",
      by: 2,
    });
    // The halves grow with the games shown.
    const many = [...Array<number>(100).fill(5), ...Array<number>(100).fill(3)];
    expect(lossHeadline(many)).toMatchObject({ half: 100, recent: 3, before: 5 });
  });

  it("leaves the middle game out of an odd number, so the halves are the same size", () => {
    expect(lossHeadline([1, 1, 1, 1, 90, 2, 2, 2, 2])).toMatchObject({ half: 4, recent: 2, before: 1 });
  });

  it("says worse when the newer half lost more, and about the same under 0.1 apart", () => {
    const before = Array<number>(10).fill(2);
    expect(lossHeadline([...before, ...Array<number>(10).fill(2.44)])).toMatchObject({
      change: "worse",
      by: 0.4,
    });
    expect(lossHeadline([...before, ...Array<number>(10).fill(2.04)])).toMatchObject({
      change: "same",
      recent: 2,
      before: 2,
    });
  });

  it("gives the average over all the games, with no comparison, from 3 to 7 games", () => {
    expect(lossHeadline([1, 2, 4.5])).toEqual({ kind: "average", average: 2.5, games: 3 });
    expect(lossHeadline(Array<number>(7).fill(1.25))).toEqual({ kind: "average", average: 1.3, games: 7 });
  });

  it("says how many more games a trend needs, under 3", () => {
    expect(lossHeadline([])).toEqual({ kind: "empty", needed: 3, games: 0 });
    expect(lossHeadline([4, 2])).toEqual({ kind: "empty", needed: 1, games: 2 });
  });
});

describe("the rolling average", () => {
  it("starts at the 10th game, at the mean of the first 10, and trails 10 games after", () => {
    const values = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 21];
    const line = rollingAverage(values, 10);
    expect(line.slice(0, 9)).toEqual(Array<null>(9).fill(null));
    expect(line[9]).toBe(5.5);
    expect(line[10]).toBe(7.5);
  });

  it("has no point at all with fewer games than the window", () => {
    expect(rollingAverage([3, 4, 5], 10)).toEqual([null, null, null]);
  });
});

describe("the chart's value axis", () => {
  it("starts at 0 and ends on the round tick above the highest value", () => {
    expect(axisScale(7.3, false)).toEqual({ max: 8, ticks: [0, 2, 4, 6, 8] });
    expect(axisScale(1.2, false)).toEqual({ max: 1.5, ticks: [0, 0.5, 1, 1.5] });
    // On a tick, it still goes one above, so the highest value doesn't touch the top.
    expect(axisScale(4, false)).toEqual({ max: 5, ticks: [0, 1, 2, 3, 4, 5] });
    expect(axisScale(36, false)).toEqual({ max: 40, ticks: [0, 10, 20, 30, 40] });
  });

  it("has whole numbers only for counts", () => {
    expect(axisScale(0, true)).toEqual({ max: 1, ticks: [0, 1] });
    expect(axisScale(3, true)).toEqual({ max: 4, ticks: [0, 1, 2, 3, 4] });
    expect(axisScale(5, true)).toEqual({ max: 6, ticks: [0, 2, 4, 6] });
  });

  it("has a few ticks, never more than 6", () => {
    for (const max of [0, 0.3, 2.9, 9.99, 17, 55, 99, 140])
      for (const integers of [true, false])
        expect(axisScale(max, integers).ticks.length).toBeLessThanOrEqual(6);
  });
});

describe("how a principle's lessons per game changed", () => {
  it("compares the older half of the games with the newer half, from 8 games on", () => {
    expect(lessonsChange([2, 1, 2, 1, 0, 1, 0, 0])).toEqual({ kind: "change", before: 1.5, now: 0.3 });
    // An odd count leaves the middle game out, so the halves are the same size.
    expect(lessonsChange([1, 1, 1, 1, 9, 0, 0, 0, 0])).toEqual({ kind: "change", before: 1, now: 0 });
  });

  it("counts the lessons and games under 8 games", () => {
    expect(lessonsChange([0, 2, 1])).toEqual({ kind: "total", lessons: 3, games: 3 });
  });
});

describe("the game picked on a chart", () => {
  it("is the latest until one is picked", () => {
    expect(pickedIndex(["a", "b", "c"], null)).toBe(2);
  });

  it("stays the same game when a refetch drops the oldest and adds a newer one", () => {
    expect(pickedIndex(["a", "b", "c"], "b")).toBe(1);
    expect(pickedIndex(["b", "c", "d"], "b")).toBe(0);
  });

  it("falls back to the latest once the picked game is no longer shown", () => {
    expect(pickedIndex(["c", "d", "e"], "b")).toBe(2);
  });
});
