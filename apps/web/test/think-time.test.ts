import {
  MATE_SCORE,
  gameOf,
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

describe("think time", () => {
  it("lets a move play at once when it is off", () => {
    expect(playsAt(after(["e2e4", "e7e5"]), "d2d4", 0, 1_000)).toBeNull();
  });

  it("holds a move until the time after the turn started", () => {
    expect(playsAt(after(["e2e4", "e7e5"]), "d2d4", 10, 1_000)).toBe(11_000);
  });

  it("never holds the player's first move, as White or as Black", () => {
    expect(playsAt(after([]), "e2e4", 30, 0)).toBeNull();
    // As Black, the reply to White's first move is the player's first.
    expect(playsAt(after(["e2e4"], "b"), "e7e5", 30, 0)).toBeNull();
    expect(playsAt(after(["e2e4", "e7e5", "g1f3"], "b"), "b8c6", 30, 0)).toBe(30_000);
  });

  it("counts none of an opening's moves as the player's", () => {
    const choice = openingChoice("italian");
    if (!choice) throw new Error("expected the Italian");
    const s = newSession({ userColour: choice.colour, openingChoice: choice });
    expect(hasUserMoved(s)).toBe(false);
    expect(playsAt(s, "d2d4", 10, 0)).toBeNull();
  });

  describe("after going back to before a lesson's mistake", () => {
    const BEFORE = ["e2e4", "e7e5", "g1f3", "b8c6"];
    const fenBefore = gameOf(after(BEFORE)).fen;
    const lesson = (bestMove: string, status: LessonStatus = "triggered"): Lesson => ({
      ...shownLesson(fenBefore, "d2d4", bestMove),
      status,
    });
    const at = (lessons: Lesson[], moves = BEFORE): SessionState => ({ ...after(moves), lessons });

    it("plays the move a lesson showed as better at once, where the lesson's mistake was made", () => {
      expect(playsAt(at([lesson("f1b5")]), "f1b5", 10, 1_000)).toBeNull();
    });

    it("holds any other move there", () => {
      expect(playsAt(at([lesson("f1b5")]), "f1c4", 10, 1_000)).toBe(11_000);
      expect(playsAt(at([lesson("f1b5")]), "d2d4", 10, 1_000)).toBe(11_000);
    });

    it("holds the same move in another position", () => {
      const elsewhere = ["e2e4", "e7e5", "g1f3", "g8f6"];
      expect(playsAt(at([lesson("f1b5")], elsewhere), "f1b5", 10, 1_000)).toBe(11_000);
    });

    it("holds it when the lesson was never shown", () => {
      for (const status of ["pending", "fixed", "expired", "superseded", "rewound"] as const) {
        expect(playsAt(at([lesson("f1b5", status)]), "f1b5", 10, 1_000)).toBe(11_000);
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
      expect(playsAt(at([rule("ignored", "f1b5")]), "f1b5", 10, 1_000)).toBe(11_000);
      expect(playsAt(at([rule("required", "d2d4")]), "d2d4", 10, 1_000)).toBe(11_000);
      expect(playsAt(at([rule("required", "f1b5")]), "f1b5", 10, 1_000)).toBeNull();
    });

    it("plays the better move of any lesson made in that position at once", () => {
      const both = at([lesson("f1b5"), { ...lesson("f1c4"), id: 2 }]);
      expect(playsAt(both, "f1b5", 10, 1_000)).toBeNull();
      expect(playsAt(both, "f1c4", 10, 1_000)).toBeNull();
    });

    it("holds it when the lesson waited for the review, never shown during play", () => {
      expect(playsAt(at([{ ...lesson("f1b5"), deferred: true }]), "f1b5", 10, 1_000)).toBe(11_000);
    });

    it("plays only the shown lesson's better move at once when another there waited for the review", () => {
      const both = at([
        { ...lesson("f1b5"), deferred: true },
        { ...lesson("f1c4"), id: 2 },
      ]);
      expect(playsAt(both, "f1b5", 10, 1_000)).toBe(11_000);
      expect(playsAt(both, "f1c4", 10, 1_000)).toBeNull();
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
    expect(offersSkip(after(["e2e4", "e7e5"]), 10, "offered")).toBe(true);
    expect(offersSkip(after(["e2e4", "e7e5"]), 0, "offered")).toBe(false);
    expect(offersSkip(after(["e2e4", "e7e5"]), 10, "waiting")).toBe(false);
    expect(offersSkip(after(["e2e4", "e7e5"]), 10, "skipped")).toBe(false);
    expect(offersSkip(after([]), 10, "offered")).toBe(false);
    expect(offersSkip(after(["e2e4"], "b"), 10, "offered")).toBe(false);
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

  it("says the first move, and a lesson's better move where the lesson was, are not held", async () => {
    const { group } = await form(0);
    expect(group).toContain("Your first move plays at once.");
    expect(group).toContain("So does a better move a lesson showed you, where the lesson was.");
  });

  it("starts the game with the think time chosen, and remembers it", () => {
    const start = newGameStart({ ...DEFAULT_NEW_GAME_SETTINGS, thinkTime: 5, punish: true });
    expect(start.game.thinkTime).toBe(5);
    expect(start.remembered.thinkTime).toBe(5);
  });
});
