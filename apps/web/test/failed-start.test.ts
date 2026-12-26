import { describe, expect, it } from "vitest";
import { failedStart } from "../src/lib/failed-start.ts";

/** What becomes of a start pressed on the form, as the player goes from page to page. */
function follow(steps: { page: "new" | "play"; failed: boolean }[]) {
  let failed = false;
  let shown = false;
  let over = false;
  return steps.map((step) => {
    failed = step.failed && !over;
    const next = failedStart({ failed, onItsPage: step.page === "new", shown });
    shown = next === "show";
    // Said elsewhere or forgotten, the failure is gone.
    if (next === "tell" || next === "forget") over = true;
    return next;
  });
}

describe("a game that didn't start", () => {
  it("is nothing while none has failed, on its page or off it", () => {
    expect(
      follow([
        { page: "new", failed: false },
        { page: "play", failed: false },
      ]),
    ).toEqual(["none", "none"]);
  });

  it("failed, left, came back: shown on its page, then forgotten", () => {
    expect(
      follow([
        { page: "new", failed: true },
        { page: "play", failed: true },
        { page: "new", failed: true },
      ]),
    ).toEqual(["show", "forget", "none"]);
  });

  it("left, then failed: said where the player is, once", () => {
    expect(
      follow([
        { page: "new", failed: false },
        { page: "play", failed: false },
        { page: "play", failed: true },
        { page: "new", failed: true },
      ]),
    ).toEqual(["none", "none", "tell", "none"]);
  });

  it("left, came back, then failed: shown on its page", () => {
    expect(
      follow([
        { page: "play", failed: false },
        { page: "new", failed: true },
      ]),
    ).toEqual(["none", "show"]);
  });
});
