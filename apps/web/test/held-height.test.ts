import { describe, expect, it } from "vitest";
import { heldHeight } from "../src/lib/held-height.ts";

/** A view 600px high on a review 2000px long, scrolled to `scrollTop`. */
const view = (scrollTop: number) => ({ scrollHeight: 2000, scrollTop, clientHeight: 600 });

describe("heldHeight", () => {
  it("keeps the whole height at the very end of the scroll, where shrinking would pull the view", () => {
    expect(heldHeight(30, 450, view(1400))).toBe(450);
  });

  it("keeps a fraction of a pixel's scroll left as the very end", () => {
    expect(heldHeight(30, 450, view(1399.5))).toBe(450);
  });

  it("keeps only what the room left below the view doesn't cover, scrolled part way", () => {
    expect(heldHeight(30, 450, view(1300))).toBe(350);
  });

  it("keeps nothing beyond the content with the view at the top", () => {
    expect(heldHeight(30, 450, view(0))).toBe(30);
  });

  it("is the content's height when that is taller than what was held", () => {
    expect(heldHeight(500, 450, view(1400))).toBe(500);
  });

  it("gives the held height up as the review scrolls away from its end, never clamping its scroll", () => {
    let scrollHeight = 2000;
    let held = 450;
    for (let scrollTop = 1400; scrollTop >= 800; scrollTop -= 100) {
      const kept = heldHeight(30, held, { scrollHeight, scrollTop, clientHeight: 600 });
      scrollHeight -= held - kept;
      held = kept;
      expect(scrollHeight - 600).toBeGreaterThanOrEqual(scrollTop);
    }
    expect(held).toBe(30);
  });

  it("is the content's height when nothing was held", () => {
    expect(heldHeight(30, 0, view(1400))).toBe(30);
  });

  it("is the content's height when nothing scrolls", () => {
    expect(heldHeight(30, 450, null)).toBe(30);
  });
});
