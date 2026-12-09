import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BookExitNote } from "../src/components/ReplayBoard.tsx";

/** The text of some markup as a screen reader reads it: figurines give way to their letters. */
const text = (html: string) =>
  html
    .replace(/<span aria-hidden="true">[^<]*<\/span>/g, "")
    .replace(/<[^>]+>/g, "")
    .trim();

describe("BookExitNote", () => {
  it("says so under the move that left the book, beside the move list's mark for it", () => {
    const html = renderToStaticMarkup(
      createElement(BookExitNote, { exit: { ply: 4, continuations: ["Bb5", "Bc4", "d4"] } }),
    );
    expect(text(html)).toBe("Left the opening book here. Book moves: Bb5, Bc4, d4.");
    expect(html).toMatch(/<svg[^>]*data-mark="book-exit"/);
    expect(html).not.toContain("<button");
  });
});
