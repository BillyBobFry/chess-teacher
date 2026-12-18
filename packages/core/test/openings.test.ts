import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  BOOK_EXIT_PLIES,
  STANDARD_START,
  bookExit,
  identifyOpening,
  leftBook,
  loadOpeningBook,
} from "../src/index.ts";
import { OPENINGS_DATA, openingsSource } from "../scripts/openings-source.ts";

const book = await loadOpeningBook();

// 1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6, then 6. a3 e5, which no line names.
const NAJDORF = ["e2e4", "c7c5", "g1f3", "d7d6", "d2d4", "c5d4", "f3d4", "g8f6", "b1c3", "a7a6"];
// 1. e4 e5 2. Nf3 Nc6
const KNIGHTS = ["e2e4", "e7e5", "g1f3", "b8c6"];
// 1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3 Nb8
// 10. d4 Nbd7 11. Nbd2 Bb7: the Breyer, in the book for its first 22 moves.
const BREYER = [
  ...KNIGHTS,
  ...["f1b5", "a7a6", "b5a4", "g8f6", "e1g1", "f8e7", "f1e1", "b7b5", "a4b3", "d7d6", "c2c3"],
  ...["e8g8", "h2h3", "c6b8", "d2d4", "b8d7", "b1d2", "c8b7"],
];
const AFTER_E4 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";

describe("loadOpeningBook", () => {
  it("loads the book on a later call when an earlier load failed", async () => {
    vi.resetModules();
    let offline = true;
    vi.doMock("../src/openings-data.ts", async (load) => {
      if (offline) throw new Error("offline");
      return load();
    });
    try {
      const { loadOpeningBook: load } = await import("../src/openings.ts");
      await expect(load()).rejects.toThrow();
      offline = false;
      expect((await load()).maxPlies).toBe(book.maxPlies);
    } finally {
      vi.doUnmock("../src/openings-data.ts");
    }
  });
});

describe("identifyOpening", () => {
  it("names the opening by its ECO code and name", () => {
    expect(identifyOpening(book, STANDARD_START, NAJDORF)).toEqual({
      eco: "B90",
      name: "Sicilian Defense: Najdorf Variation",
      plies: 10,
    });
  });

  it("names the deepest named position the game reached, not an earlier one", () => {
    expect(identifyOpening(book, STANDARD_START, [...NAJDORF, "a2a3", "e7e5", "f1e2"])).toEqual({
      eco: "B90",
      name: "Sicilian Defense: Najdorf Variation",
      plies: 10,
    });
    expect(identifyOpening(book, STANDARD_START, NAJDORF.slice(0, 2))?.name).toBe("Sicilian Defense");
  });

  it("finds a named position reached by another move order", () => {
    // 1. d4 Nf6 2. c4 e6 3. Nc3 Bb4 and 1. c4 e6 2. d4 Nf6 3. Nc3 Bb4.
    const nimzo = { eco: "E20", name: "Nimzo-Indian Defense", plies: 6 };
    expect(identifyOpening(book, STANDARD_START, ["d2d4", "g8f6", "c2c4", "e7e6", "b1c3", "f8b4"])).toEqual(
      nimzo,
    );
    expect(identifyOpening(book, STANDARD_START, ["c2c4", "e7e6", "d2d4", "g8f6", "b1c3", "f8b4"])).toEqual(
      nimzo,
    );
  });

  it("names every first move from the start", () => {
    // So a review can hold the name's line while the book loads: a game from the start has one.
    for (const uci of ["a2a3", "e2e4", "g2g4", "b1a3", "g1h3"]) {
      expect(identifyOpening(book, STANDARD_START, [uci])).not.toBeNull();
    }
  });

  it("names nothing for a game from another start, or before a named position", () => {
    expect(identifyOpening(book, AFTER_E4, ["c7c5"])).toBeNull();
    expect(identifyOpening(book, STANDARD_START, [])).toBeNull();
  });
});

describe("bookExit", () => {
  it("finds the move that left the book, and the book's moves there, most named lines first", () => {
    // 3. Qe2, where the book has 3. Bb5, 3. Bc4 and 3. d4.
    expect(bookExit(book, STANDARD_START, [...KNIGHTS, "d1e2", "g8f6"])).toEqual({
      ply: 4,
      continuations: ["Bb5", "Bc4", "d4"],
    });
  });

  it("finds a move by Black that left the book", () => {
    // 3. Bc4 Na5, where the book has 3... Bc5, 3... Nf6 and 3... Be7.
    expect(bookExit(book, STANDARD_START, [...KNIGHTS, "f1c4", "c6a5", "c4f7"])).toEqual({
      ply: 5,
      continuations: ["Bc5", "Nf6", "Be7"],
    });
  });

  it("finds nothing while the game is still in the book", () => {
    expect(bookExit(book, STANDARD_START, KNIGHTS)).toBeNull();
    expect(bookExit(book, STANDARD_START, [])).toBeNull();
  });

  it(`finds nothing when the game left the book after its first ${BOOK_EXIT_PLIES} moves`, () => {
    expect(BREYER.length).toBeGreaterThan(BOOK_EXIT_PLIES);
    expect(bookExit(book, STANDARD_START, [...BREYER, "a2a4", "h7h6"])).toBeNull();
  });

  it("finds nothing when the game played on past the end of the book's lines", () => {
    // 1. a3 a5 2. b4, the Polish Gambit, where no named line goes on: then 2... axb4.
    expect(bookExit(book, STANDARD_START, ["a2a3", "a7a5", "b2b4", "a5b4"])).toBeNull();
  });

  it("finds nothing for a game from another start", () => {
    expect(bookExit(book, AFTER_E4, ["h7h5", "d1h5"])).toBeNull();
  });
});

describe("leftBook", () => {
  it("finds the game still in the book while every position it reached is on a line", () => {
    expect(leftBook(book, STANDARD_START, [])).toBe(false);
    expect(leftBook(book, STANDARD_START, BREYER)).toBe(false);
  });

  it("finds the game left the book once a move reached a position on no line", () => {
    expect(leftBook(book, STANDARD_START, [...KNIGHTS, "d1e2"])).toBe(true);
  });

  it("finds it left the book though a later move came back to a position on a line", () => {
    // 1. Nf3 Nf6 2. Ng1 Ng8: back at the start.
    expect(leftBook(book, STANDARD_START, ["g1f3", "g8f6", "f3g1", "f6g8"])).toBe(true);
  });

  it(`finds it left the book after its first ${BOOK_EXIT_PLIES} moves, and came back`, () => {
    // 12. Nh4 Nh5 13. Nhf3 Nhf6: back where the Breyer was.
    expect(leftBook(book, STANDARD_START, [...BREYER, "f3h4", "f6h5", "h4f3", "h5f6"])).toBe(true);
  });

  it("finds it left the book from where a named line ends, and came back", () => {
    // 1. a3 e5 2. e4, where no named line goes on: then 2... Nf6 3. Nf3 Ng8 4. Ng1.
    const moves = ["a2a3", "e7e5", "e2e4", "g8f6", "g1f3", "f6g8", "f3g1"];
    expect(leftBook(book, STANDARD_START, moves)).toBe(true);
  });

  it("finds a game from another start never in the book", () => {
    expect(leftBook(book, AFTER_E4, [])).toBe(true);
  });
});

describe("openings-data.ts", () => {
  it("is recorded from the opening table as it is now", () => {
    // If this fails, run `pnpm exec tsx packages/core/scripts/record-openings.ts`.
    expect(readFileSync(OPENINGS_DATA, "utf8")).toBe(openingsSource());
  });
});
