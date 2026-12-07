import { Game } from "@chess-teacher/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MoveButton } from "../src/components/MoveButton.tsx";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

// "Your move was e5.", as a lesson writes it.
function sentence() {
  const game = new Game(START);
  game.push("e2e4");
  const e5 = game.push("e7e5");
  if (!e5) throw new Error("the move should be playable");
  return renderToStaticMarkup(
    createElement(
      "p",
      null,
      "Your move was ",
      createElement(MoveButton, { move: e5, orientation: "white", children: "e5" }),
      ".",
    ),
  );
}

describe("a move inside a sentence", () => {
  const html = sentence();
  const [, tag = "", attributes = "", content = ""] =
    /^<p>Your move was <(\w+)([^>]*)>(.*)<\/\1>\.<\/p>$/.exec(html) ?? [];

  it("is one button, in the tab order, that says whether its popover is open", () => {
    expect(html.match(/role="button"/g)).toHaveLength(1);
    expect(attributes).toContain('role="button"');
    expect(attributes).toContain('tabindex="0"');
    expect(attributes).toContain('aria-expanded="false"');
  });

  it("is inline text, so the full stop after it stays on its line", () => {
    expect(tag).toBe("span");
    expect(html).not.toMatch(/<(button|a|input)\b/);
  });

  it("is named by the move as written, then spoken, which copying the sentence leaves out", () => {
    // Copying the sentence leaving the spoken text out is checked in a browser (the ledger); here:
    // the spoken text comes last, and its leading space is inside it: outside, it would be a place
    // to break before the full stop.
    const spoken = /<span class="[^"]*">([^<]*)<\/span>$/.exec(content);
    expect(spoken?.[1]?.replaceAll("&#x27;", "'")).toBe(" (Black's move 1: pawn to e5)");
  });
});
