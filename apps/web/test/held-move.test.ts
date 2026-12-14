import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HeldMove } from "../src/components/HeldMove.tsx";

describe("a held move's countdown", () => {
  it("shows the time left, then Cancel move beside it", () => {
    const html = renderToStaticMarkup(
      createElement(HeldMove, {
        playsAt: performance.now() + 7_000,
        brief: false,
        onCancel: () => {},
        focusAfter: () => {},
      }),
    );
    expect(html).toMatch(/<span aria-hidden="true"[^>]*>Move plays in 7s<\/span>/);
    expect(html).toMatch(/<button[^>]*>Cancel move<\/button>/);
    // One line: the count, then the button.
    expect(html.indexOf("Move plays in")).toBeLessThan(html.indexOf("Cancel move"));
  });

  it("shows the time alone when brief, so the line has room for Stop waiting too", () => {
    const html = renderToStaticMarkup(
      createElement(HeldMove, {
        playsAt: performance.now() + 7_000,
        brief: true,
        onCancel: () => {},
        focusAfter: () => {},
      }),
    );
    expect(html).toMatch(/<span aria-hidden="true"[^>]*>7s<\/span>/);
    expect(html).toMatch(/<button[^>]*>Cancel move<\/button>/);
  });
});
