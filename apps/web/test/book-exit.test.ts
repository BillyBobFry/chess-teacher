import { STANDARD_START, loadOpeningBook } from "@chess-teacher/core";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { BookExitNote } from "../src/components/ReplayBoard.tsx";
import { namedBookExit } from "../src/lib/openings.ts";
import { hrefOf } from "../src/lib/router.ts";
import { withRegistry } from "./opening-registry.ts";

/** The text of some markup as a screen reader reads it: figurines give way to their letters. */
const text = (html: string) =>
  html
    .replace(/<span aria-hidden="true">[^<]*<\/span>/g, "")
    .replace(/<[^>]+>/g, "")
    .trim();

const note = (opening: string | null) =>
  withRegistry(
    createElement(BookExitNote, { exit: { ply: 4, continuations: ["Bb5", "Bc4", "d4"], opening } }),
  );

describe("BookExitNote", () => {
  it("says so under the move that left the book, beside the move list's mark for it", async () => {
    const html = await note(null);
    expect(text(html)).toBe("Left the opening book here. Book moves: Bb5, Bc4, d4.");
    expect(html).toMatch(/<svg[^>]*data-mark="book-exit"/);
    expect(html).not.toContain("<button");
  });

  it("names the opening the game had reached, linked to its page when there is one", async () => {
    const html = await note("Italian Game: Giuoco Piano");
    expect(text(html)).toBe("Left the Italian Game: Giuoco Piano here. Book moves: Bb5, Bc4, d4.");
    expect(html).toMatch(
      new RegExp(
        `<a [^>]*href="${hrefOf({ page: "opening", id: "italian" })}"[^>]*>Italian Game: Giuoco Piano</a>`,
      ),
    );
  });

  it("names an opening without a page in plain text", async () => {
    const html = await note("Bishop's Opening");
    expect(text(html)).toBe("Left the Bishop&#x27;s Opening here. Book moves: Bb5, Bc4, d4.");
    expect(html).not.toContain("<a");
  });
});

const book = await loadOpeningBook();

describe("where a game left the book", () => {
  it("names the deepest named opening before the move that left it", () => {
    // 1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. Kf1
    const moves = ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "f8c5", "e1f1"];
    expect(namedBookExit(book, STANDARD_START, moves)).toMatchObject({
      ply: 6,
      opening: expect.stringMatching(/^Italian Game/),
    });
  });
});
