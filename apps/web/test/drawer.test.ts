import { describe, expect, it } from "vitest";
import { nextDrawer, type DrawerState, type Panel } from "../src/game/useDrawer.ts";

const state = (panel: Panel, canMove: boolean, expanded: boolean): DrawerState => ({
  panel,
  canMove,
  expanded,
});

describe("the phone drawer", () => {
  it("opens for a lesson or a review, whatever it was", () => {
    for (const panel of ["lesson", "review"] as const) {
      for (const canMove of [true, false]) {
        expect(nextDrawer(state("moves", true, false), panel, canMove).expanded).toBe(true);
        expect(nextDrawer(state("moves", false, true), panel, canMove).expanded).toBe(true);
      }
    }
  });

  it("closes when the moves come back after a lesson", () => {
    expect(nextDrawer(state("lesson", false, true), "moves", false).expanded).toBe(false);
    expect(nextDrawer(state("lesson", false, true), "moves", true).expanded).toBe(false);
  });

  it("closes when it becomes the player's move", () => {
    expect(nextDrawer(state("moves", false, true), "moves", true).expanded).toBe(false);
  });

  it("stays as the player left it while they wait for the opponent", () => {
    expect(nextDrawer(state("moves", true, true), "moves", false).expanded).toBe(true);
    expect(nextDrawer(state("moves", true, false), "moves", false).expanded).toBe(false);
  });

  it("remembers the panel and the turn it was set for", () => {
    expect(nextDrawer(state("moves", true, false), "lesson", false)).toEqual(state("lesson", false, true));
  });

  it("is left alone when neither the panel nor the turn changed", () => {
    for (const drawer of [
      state("moves", true, true),
      state("lesson", false, false),
      state("review", false, false),
    ]) {
      expect(nextDrawer(drawer, drawer.panel, drawer.canMove)).toBe(drawer);
    }
  });
});
