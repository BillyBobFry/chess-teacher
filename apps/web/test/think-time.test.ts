import {
  MATE_SCORE,
  gameOf,
  loadOpeningBook,
  newSession,
  openingChoice,
  type Lesson,
  type LessonStatus,
  type RuleLesson,
  type SessionState,
} from "@chess-teacher/core";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { NewGame, newGameStart } from "../src/components/NewGame.tsx";
import { DEFAULT_NEW_GAME_SETTINGS } from "../src/game/new-game-settings.ts";
import {
  REENABLE_CP,
  SKIP_OFFER_CP,
  hasOnlyMove,
  hasUserMoved,
  nextWaitSkip,
  offersSkip,
  playsAt,
  secondsLeft,
  turnAnalysis,
  type ThinkTime,
} from "../src/game/think-time.ts";
import { shownLesson } from "./lesson-fixture.ts";
import { withRegistry } from "./opening-registry.ts";

const after = (moves: string[], userColour: "w" | "b" = "w"): SessionState => ({
  ...newSession({ userColour }),
  moves,
});

const book = await loadOpeningBook();

/** Out of the book since Black's first move: 1. e4 b5 is not on any line of the opening table. */
const OFF_BOOK = ["e2e4", "b7b5"];

describe("think time", () => {
  it("lets a move play at once when it is off", () => {
    expect(playsAt(after(OFF_BOOK), "d2d4", 0, 1_000, book)).toBeNull();
  });

  it("holds a move until the time after the turn started", () => {
    expect(playsAt(after(OFF_BOOK), "d2d4", 10, 1_000, book)).toBe(11_000);
  });

  it("never holds the player's first move, as White or as Black", () => {
    // Without the book, which would let these moves play at once anyway.
    expect(playsAt(after([]), "e2e4", 30, 0, null)).toBeNull();
    // As Black, the reply to White's first move is the player's first.
    expect(playsAt(after(["e2e4"], "b"), "e7e5", 30, 0, null)).toBeNull();
    expect(playsAt(after(["e2e4", "e7e5", "g1f3"], "b"), "b8c6", 30, 0, null)).toBe(30_000);
  });

  it("never holds the player's first move in a game set up from another position", () => {
    const s = newSession({ userColour: "b", startFen: gameOf(after(["e2e4"])).fen });
    expect(playsAt(s, "c7c5", 30, 0, book)).toBeNull();
    expect(playsAt({ ...s, moves: ["c7c5", "g1f3"] }, "d7d6", 30, 0, book)).toBe(30_000);
  });

  it("counts none of an opening's moves as the player's", () => {
    const choice = openingChoice("italian");
    if (!choice) throw new Error("expected the Italian");
    const s = newSession({ userColour: choice.colour, openingChoice: choice });
    expect(hasUserMoved(s)).toBe(false);
    expect(playsAt(s, "d2d4", 10, 0, null)).toBeNull();
  });

  describe("while the game is in the opening book", () => {
    const ITALIAN = ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "f8c5"];

    it("plays a move at once from a position on a line of the opening table", () => {
      expect(playsAt(after(ITALIAN), "c2c3", 10, 1_000, book)).toBeNull();
      // As Black too.
      expect(playsAt(after(ITALIAN.slice(0, 5), "b"), "f8c5", 10, 1_000, book)).toBeNull();
    });

    it("plays the move that leaves the book at once, and holds the next", () => {
      expect(playsAt(after(ITALIAN), "h2h4", 10, 1_000, book)).toBeNull();
      expect(playsAt(after([...ITALIAN, "h2h4", "h7h6"]), "c2c3", 10, 1_000, book)).toBe(11_000);
    });

    it("holds a move once the game has left the book, though it came back to a book position", () => {
      // 2. Ng1 left the book; 2... Ng8 is back at the start, a book position.
      const back = ["g1f3", "g8f6", "f3g1", "f6g8"];
      expect(playsAt(after(back), "e2e4", 10, 1_000, book)).toBe(11_000);
    });

    it("holds a move once the game left the book after its first 20 moves, though it came back", () => {
      // The Breyer, 22 moves in the book, then 12. Nh4 Nh5 13. Nhf3 Nhf6: back where it was.
      const breyer = [
        ...["e2e4", "e7e5", "g1f3", "b8c6", "f1b5", "a7a6", "b5a4", "g8f6", "e1g1", "f8e7", "f1e1"],
        ...["b7b5", "a4b3", "d7d6", "c2c3", "e8g8", "h2h3", "c6b8", "d2d4", "b8d7", "b1d2", "c8b7"],
      ];
      expect(playsAt(after(breyer), "a2a4", 10, 1_000, book)).toBeNull();
      const back = [...breyer, "f3h4", "f6h5", "h4f3", "h5f6"];
      expect(playsAt(after(back), "a2a4", 10, 1_000, book)).toBe(11_000);
    });

    it("holds a move once the game left the book where a named line ends, though it came back", () => {
      // 1. a3 e5 2. e4, where no named line goes on, then 2... Nf6 3. Nf3 Ng8 4. Ng1: back there.
      const back = ["a2a3", "e7e5", "e2e4", "g8f6", "g1f3", "f6g8", "f3g1"];
      expect(playsAt(after(back.slice(0, 3), "b"), "g8f6", 10, 1_000, book)).toBeNull();
      expect(playsAt(after(back, "b"), "g8f6", 10, 1_000, book)).toBe(11_000);
    });

    it("plays a move at once after an opening's moves, which are on its line", () => {
      const choice = openingChoice("italian");
      if (!choice) throw new Error("expected the Italian");
      const s = newSession({ userColour: choice.colour, openingChoice: choice });
      const moves = [...s.moves, "c2c3", "g8f6"];
      expect(playsAt({ ...s, moves }, "d2d4", 10, 1_000, book)).toBeNull();
    });

    it("holds a move while the book has not loaded, or failed to", () => {
      expect(playsAt(after(ITALIAN), "c2c3", 10, 1_000, null)).toBe(11_000);
    });

    it("holds a move in a book position when the game was set up from another position", () => {
      const s = newSession({ userColour: "w", startFen: gameOf(after(["e2e4", "e7e5"])).fen });
      expect(playsAt({ ...s, moves: ["g1f3", "b8c6"] }, "f1c4", 10, 1_000, book)).toBe(11_000);
    });
  });

  describe("when the player has only one legal move", () => {
    // Out of the book after 2. a3 or 2. d4. 1. f3 e5 2. a3 Qh4+: only 3. g3 gets out of check; after 2. d4 Qh4+, 3. Kd2 does too.
    const ONE_REPLY = ["f2f3", "e7e5", "a2a3", "d8h4"];
    const TWO_REPLIES = ["f2f3", "e7e5", "d2d4", "d8h4"];
    // 1. e4 b5 2. Qh5 b4 3. Qxf7+: only 3... Kxf7; after 2... Nh6 3. Qxf7+, 3... Nxf7 too.
    const ONE_CAPTURE = [...OFF_BOOK, "d1h5", "b5b4", "h5f7"];
    const TWO_CAPTURES = [...OFF_BOOK, "d1h5", "g8h6", "h5f7"];

    it("finds the position on the board leaves the player one legal move, and no more", () => {
      expect(hasOnlyMove(after(ONE_REPLY))).toBe(true);
      expect(hasOnlyMove(after(ONE_CAPTURE, "b"))).toBe(true);
      expect(hasOnlyMove(after(TWO_REPLIES))).toBe(false);
      expect(hasOnlyMove(after(TWO_CAPTURES, "b"))).toBe(false);
      expect(hasOnlyMove(after(OFF_BOOK))).toBe(false);
    });

    it("plays the only legal move at once, out of check or taking back, as White or as Black", () => {
      expect(playsAt(after(ONE_REPLY), "g2g3", 10, 1_000, book)).toBeNull();
      expect(playsAt(after(ONE_CAPTURE, "b"), "e8f7", 10, 1_000, book)).toBeNull();
    });

    it("holds a move where there are two", () => {
      expect(playsAt(after(TWO_REPLIES), "g2g3", 10, 1_000, book)).toBe(11_000);
      expect(playsAt(after(TWO_CAPTURES, "b"), "e8f7", 10, 1_000, book)).toBe(11_000);
    });
  });

  describe("after going back to before a lesson's mistake", () => {
    const BEFORE = [...OFF_BOOK, "g1f3", "b8c6"];
    const fenBefore = gameOf(after(BEFORE)).fen;
    const lesson = (bestMove: string, status: LessonStatus = "triggered"): Lesson => ({
      ...shownLesson(fenBefore, "d2d4", bestMove),
      status,
    });
    const at = (lessons: Lesson[], moves = BEFORE): SessionState => ({ ...after(moves), lessons });

    it("plays the move a lesson showed as better at once, where the lesson's mistake was made", () => {
      expect(playsAt(at([lesson("f1b5")]), "f1b5", 10, 1_000, book)).toBeNull();
    });

    it("holds any other move there", () => {
      expect(playsAt(at([lesson("f1b5")]), "f1c4", 10, 1_000, book)).toBe(11_000);
      expect(playsAt(at([lesson("f1b5")]), "d2d4", 10, 1_000, book)).toBe(11_000);
    });

    it("holds the same move in another position", () => {
      const elsewhere = [...OFF_BOOK, "g1f3", "g8f6"];
      expect(playsAt(at([lesson("f1b5")], elsewhere), "f1b5", 10, 1_000, book)).toBe(11_000);
    });

    it("holds it when the lesson was never shown", () => {
      for (const status of ["pending", "fixed", "expired", "superseded", "rewound"] as const) {
        expect(playsAt(at([lesson("f1b5", status)]), "f1b5", 10, 1_000, book)).toBe(11_000);
      }
    });

    it("holds it when the lesson showed no better move", () => {
      const rule = (engine: RuleLesson["engine"], bestMove: string): RuleLesson => ({
        ...lesson(bestMove),
        source: "rule",
        rule: "chess-teacher/opening/early_queen",
        packVersion: 1,
        squares: [],
        facts: {},
        text: { "en-GB": { title: "Develop before the queen", text: "The queen came out early." } },
        engine,
      });
      // A rule that ignores the engine shows no line; one whose best move was the move played has none better.
      expect(playsAt(at([rule("ignored", "f1b5")]), "f1b5", 10, 1_000, book)).toBe(11_000);
      expect(playsAt(at([rule("required", "d2d4")]), "d2d4", 10, 1_000, book)).toBe(11_000);
      expect(playsAt(at([rule("required", "f1b5")]), "f1b5", 10, 1_000, book)).toBeNull();
    });

    it("plays the better move of any lesson made in that position at once", () => {
      const both = at([lesson("f1b5"), { ...lesson("f1c4"), id: 2 }]);
      expect(playsAt(both, "f1b5", 10, 1_000, book)).toBeNull();
      expect(playsAt(both, "f1c4", 10, 1_000, book)).toBeNull();
    });

    it("holds it when the lesson waited for the review, never shown during play", () => {
      expect(playsAt(at([{ ...lesson("f1b5"), deferred: true }]), "f1b5", 10, 1_000, book)).toBe(11_000);
    });

    it("plays only the shown lesson's better move at once when another there waited for the review", () => {
      const both = at([
        { ...lesson("f1b5"), deferred: true },
        { ...lesson("f1c4"), id: 2 },
      ]);
      expect(playsAt(both, "f1b5", 10, 1_000, book)).toBe(11_000);
      expect(playsAt(both, "f1c4", 10, 1_000, book)).toBeNull();
    });
  });

  it("counts the seconds left up, and none once the time has come", () => {
    expect(secondsLeft(10_000, 0)).toBe(10);
    expect(secondsLeft(10_000, 2_001)).toBe(8);
    expect(secondsLeft(10_000, 9_999)).toBe(1);
    expect(secondsLeft(10_000, 10_000)).toBe(0);
    expect(secondsLeft(10_000, 60_000)).toBe(0);
  });
});

describe("stopping the wait for the rest of a game", () => {
  it("offers it once the player is clearly winning, and not before", () => {
    expect(nextWaitSkip("waiting", SKIP_OFFER_CP)).toBe("offered");
    expect(nextWaitSkip("waiting", 900)).toBe("offered");
    expect(nextWaitSkip("waiting", SKIP_OFFER_CP - 1)).toBe("waiting");
    expect(nextWaitSkip("waiting", -900)).toBe("waiting");
  });

  it("takes the offer back when the player is no longer clearly winning", () => {
    expect(nextWaitSkip("offered", SKIP_OFFER_CP)).toBe("offered");
    expect(nextWaitSkip("offered", SKIP_OFFER_CP - 1)).toBe("waiting");
  });

  it("counts a mate for the player as winning, and one against them as losing", () => {
    expect(nextWaitSkip("waiting", MATE_SCORE - 5)).toBe("offered");
    expect(nextWaitSkip("skipped", MATE_SCORE - 5)).toBe("skipped");
    expect(nextWaitSkip("waiting", -(MATE_SCORE - 5))).toBe("waiting");
    expect(nextWaitSkip("skipped", -(MATE_SCORE - 5))).toBe("waiting");
  });

  it("stays stopped while the player is still well ahead, between the two thresholds too", () => {
    expect(nextWaitSkip("skipped", SKIP_OFFER_CP)).toBe("skipped");
    expect(nextWaitSkip("skipped", SKIP_OFFER_CP - 1)).toBe("skipped");
    expect(nextWaitSkip("skipped", REENABLE_CP)).toBe("skipped");
  });

  it("brings the wait back once the lead falls away, and offers it again when it returns", () => {
    const back = nextWaitSkip("skipped", REENABLE_CP - 1);
    expect(back).toBe("waiting");
    expect(nextWaitSkip(back, SKIP_OFFER_CP - 1)).toBe("waiting");
    expect(nextWaitSkip(back, SKIP_OFFER_CP)).toBe("offered");
  });

  it("neither offers it nor brings the wait back without a score", () => {
    expect(nextWaitSkip("waiting", null)).toBe("waiting");
    expect(nextWaitSkip("offered", null)).toBe("waiting");
    expect(nextWaitSkip("skipped", null)).toBe("skipped");
  });

  it("offers it only with a think time, and not before the player's first move, which never waits", () => {
    expect(offersSkip(after(OFF_BOOK), 10, "offered", book)).toBe(true);
    expect(offersSkip(after(OFF_BOOK), 0, "offered", book)).toBe(false);
    expect(offersSkip(after(OFF_BOOK), 10, "waiting", book)).toBe(false);
    expect(offersSkip(after(OFF_BOOK), 10, "skipped", book)).toBe(false);
    expect(offersSkip(after([]), 10, "offered", null)).toBe(false);
    expect(offersSkip(after(["e2e4"], "b"), 10, "offered", null)).toBe(false);
  });

  it("is not offered in the opening book, where no move waits", () => {
    const ITALIAN = ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "f8c5"];
    expect(offersSkip(after(ITALIAN), 10, "offered", book)).toBe(false);
    expect(offersSkip(after(ITALIAN), 10, "offered", null)).toBe(true);
  });

  it("is not offered when the player has only one legal move, which doesn't wait", () => {
    expect(offersSkip(after(["f2f3", "e7e5", "a2a3", "d8h4"]), 10, "offered", book)).toBe(false);
    expect(offersSkip(after(["f2f3", "e7e5", "d2d4", "d8h4"]), 10, "offered", book)).toBe(true);
  });

  it("reads the player's score only from the analysis of the position on the board, on their turn", () => {
    const s = after(["e2e4", "e7e5"]);
    const candidates = [{ move: "g1f3", score: 600, pv: ["g1f3"] }];
    expect(turnAnalysis({ ...s, analysis: { fen: gameOf(s).fen, candidates } })).toEqual(candidates);
    expect(turnAnalysis({ ...s, analysis: null })).toBeNull();
    expect(turnAnalysis({ ...s, analysis: { fen: gameOf(after(["e2e4"])).fen, candidates } })).toBeNull();
    const theirs = after(["e2e4"]);
    expect(turnAnalysis({ ...theirs, analysis: { fen: gameOf(theirs).fen, candidates } })).toBeNull();
  });
});

describe("choosing a think time for a new game", () => {
  /** The think time choice as the form shows it: its options, the one chosen, and its hint. */
  const form = async (thinkTime: ThinkTime) => {
    const html = await withRegistry(
      createElement(NewGame, {
        onStart: () => {},
        busy: false,
        initial: { ...DEFAULT_NEW_GAME_SETTINGS, thinkTime },
      }),
      "loaded",
    );
    const group = html.split('role="radiogroup"').find((g) => g.includes(">Think time before a move plays<"));
    if (!group) throw new Error("no think time choice");
    // Each option is a label holding its radio, then its text: the text is all a screen reader names.
    const options = [...group.matchAll(/<label[^>]*>.*?<\/label>/g)]
      .map(([option]) => option)
      .filter((option) => option.includes('type="radio"'))
      .map((option) => ({
        text: option.replace(/<[^>]*>/g, ""),
        checked: /<input[^>]* checked=""/.test(option),
      }));
    return { options, chosen: options.find((o) => o.checked)?.text, group };
  };

  it("offers no think time or a few seconds, starting from the last game's", async () => {
    const { options, chosen } = await form(0);
    // Shown short to fit in a row, and named as shown (WCAG 2.5.3).
    expect(options.map((o) => o.text)).toEqual(["Off", "5s", "10s", "20s", "30s"]);
    expect(chosen).toBe("Off");
    expect((await form(20)).chosen).toBe("20s");
  });

  it("says the first move, moves in the opening book, the only legal move, and a lesson's better move where the lesson was, are not held", async () => {
    const { group } = await form(0);
    expect(group).toContain(
      "Your first move, moves in the opening book and your only legal move play at once.",
    );
    expect(group).toContain("So does a better move a lesson showed you, where the lesson was.");
  });

  it("starts the game with the think time chosen, and remembers it", () => {
    const start = newGameStart({ ...DEFAULT_NEW_GAME_SETTINGS, thinkTime: 5, punish: true });
    expect(start.game.thinkTime).toBe(5);
    expect(start.remembered.thinkTime).toBe(5);
  });
});
