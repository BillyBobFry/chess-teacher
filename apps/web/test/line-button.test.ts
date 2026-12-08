import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LineButton } from "../src/components/MoveButton.tsx";
import { playableMoves, spokenNumberedMove } from "../src/lib/moves.ts";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

// "The engine expects 1. e4 e5 2. Nf3.", as a claim writes it.
function sentence() {
  const [first, ...rest] = playableMoves(START, ["e2e4", "e7e5", "g1f3"]);
  if (!first) throw new Error("the line should be playable");
  const moves: [typeof first, ...typeof rest] = [first, ...rest];
  const html = renderToStaticMarkup(
    createElement(
      "p",
      null,
      "The engine expects ",
      createElement(LineButton, { moves, orientation: "white", children: "1. e4 e5 2. Nf3" }),
      ".",
    ),
  );
  return { html, moves };
}

/** Text as a screen reader reads it: moves in letters, not the figurines shown. */
const textOf = (html: string) =>
  html
    .replace(/<span aria-hidden="true">[^<]*<\/span>/g, "")
    .replace(/<[^>]*>/g, "")
    .replaceAll("&#x27;", "'");

describe("a line of moves inside a sentence", () => {
  const { html, moves } = sentence();
  const [, tag = "", attributes = "", content = ""] =
    /^<p>The engine expects <(\w+)([^>]*)>(.*)<\/\1>\.<\/p>$/.exec(html) ?? [];

  it("is one button, in the tab order, that says whether its popover is open", () => {
    expect(html.match(/role="button"/g)).toHaveLength(1);
    expect(attributes).toContain('role="button"');
    expect(attributes).toContain('tabindex="0"');
    expect(attributes).toContain('aria-expanded="false"');
    expect(attributes).not.toContain("aria-disabled");
  });

  it("is inline text, so a long line wraps with the sentence rather than leaving it", () => {
    expect(tag).toBe("span");
    // Nothing else pressable around or inside it.
    expect(html).not.toMatch(/<(button|a|input)\b/);
  });

  it("is named by the line as written, then the line spoken", () => {
    expect(textOf(content)).toBe(`1. e4 e5 2. Nf3 ${moves.map(spokenNumberedMove).join(" ")}`);
  });

  it("leaves the sentence reading in order", () => {
    expect(textOf(html)).toMatch(/^The engine expects 1\. e4 e5 2\. Nf3 .*\.$/);
  });
});
