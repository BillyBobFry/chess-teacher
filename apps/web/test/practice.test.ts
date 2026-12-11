import { MATE_SCORE, type FiredRule, type RuleLesson } from "@chess-teacher/core";
import { describe, expect, it } from "vitest";
import {
  afterAttempt,
  attemptOf,
  betterMoveOf,
  missRating,
  missWording,
  practiceComparison,
  practiceHeadline,
  practiceVerdict,
  revealedBetter,
  type Attempt,
} from "../src/lib/practice.ts";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
/** The move played in the game, and the lesson's best move, in the tests below. */
const PLAYED = "e2e4";
const BEST = "g1f3";

const scores = { best: 50, move: 0, original: -200 };
const found = (move: string): Attempt => ({
  move,
  verdict: { pass: true },
  reply: null,
  fired: null,
  scores,
});
const missed = (move: string): Attempt => ({
  move,
  verdict: { pass: false, why: "worse" },
  reply: null,
  fired: null,
  scores,
});

describe("a practice position", () => {
  it("is found at the first try", () => {
    expect(afterAttempt([], found("g1f3"))).toEqual({
      kind: "reveal",
      attempts: [found("g1f3")],
      result: "first_try",
    });
  });

  it("keeps a miss on the board until the player asks to try again", () => {
    expect(afterAttempt([], missed("a2a3"))).toEqual({ kind: "retry", misses: [missed("a2a3")] });
  });

  it("is found at the second try", () => {
    expect(afterAttempt([missed("a2a3")], found("g1f3"))).toMatchObject({
      kind: "reveal",
      result: "second_try",
    });
  });

  it("shows the answer after a second miss", () => {
    expect(afterAttempt([missed("a2a3")], missed("h2h3"))).toEqual({
      kind: "reveal",
      attempts: [missed("a2a3"), missed("h2h3")],
      result: "missed",
    });
  });
});

describe("an answer, as the engine measured it", () => {
  it("is compared with the best move's score from the same evaluation", () => {
    const attempt = attemptOf(
      "b1c3",
      { pass: true },
      { best: 310, move: 20, original: -150, ruleFires: null, reply: null, fired: null },
    );
    expect(practiceComparison(START, attempt, PLAYED, BEST).rows.at(-1)).toEqual({
      label: "Best move",
      move: BEST,
      rating: "You're about 3 pawns ahead",
    });
  });
});

describe("a miss", () => {
  const fired: FiredRule = {
    rule: "chess-teacher/opening/early_queen",
    packVersion: 1,
    squares: [],
    facts: {},
    text: { "en-GB": { title: "Develop before the queen", text: "The queen came out early." } },
    engine: "ignored",
    maxPerGame: null,
    advice: null,
  };

  it("that breaks the rule again only says it makes the same kind of mistake, as the rule's words name the principle", () => {
    expect(
      missWording({ move: "d1h5", verdict: { pass: false, why: "rule" }, reply: null, fired, scores }),
    ).toBe("same_idea");
  });

  it("says how it compares with the move played", () => {
    expect(missWording(missed("a2a3"))).toBe("worse");
  });
});

describe("a miss's rating, before the answer", () => {
  const rated = (why: "worse" | "short", s: Attempt["scores"]): Attempt => ({
    ...missed("a2a3"),
    verdict: { pass: false, why },
    scores: s,
  });

  it("rates the player's move, and says only which side of the game move it is", () => {
    expect(missRating(rated("short", { best: 300, move: 100, original: -200 }), PLAYED)).toEqual({
      rating: "You're about a pawn ahead",
      versus: "Better than the game move",
    });
    expect(missRating(rated("worse", { best: 300, move: -300, original: 0 }), PLAYED)).toEqual({
      rating: "You're about 3 pawns behind",
      versus: "No better than the game move",
    });
  });

  it("never gives the game move's rating", () => {
    expect(missRating(rated("worse", { best: 300, move: -300, original: -250 }), PLAYED)).toEqual({
      rating: "You're about 3 pawns behind",
      versus: "No better than the game move",
    });
  });

  it("doesn't call a move better than the game move when their ratings read the same", () => {
    expect(missRating(rated("short", { best: 300, move: 20, original: 0 }), PLAYED)).toMatchObject({
      versus: "No worse than the game move",
    });
  });

  it("rates nothing when the answer is the move played", () => {
    const same: Attempt = {
      ...missed(PLAYED),
      verdict: { pass: false, why: "same_move" },
      scores: { best: 300, move: -200, original: -200 },
    };
    expect(missRating(same, PLAYED)).toBeNull();
  });
});

describe("the move the answer presents as better", () => {
  const lesson = (engine: RuleLesson["engine"], bestMove: string): RuleLesson => ({
    source: "rule",
    rule: "chess-teacher/opening/early_queen",
    packVersion: 1,
    squares: [],
    facts: {},
    text: { "en-GB": { title: "Develop before the queen", text: "The queen came out early." } },
    engine,
    id: 1,
    line: 0,
    ply: 0,
    userColour: "w",
    fenBefore: START,
    userMove: PLAYED,
    bestMove,
    bestScore: 0,
    userScore: 0,
    kind: "consequence",
    userLine: [PLAYED],
    bestLine: [bestMove],
    status: "triggered",
    resolvedPly: null,
    trigger: null,
    deferred: false,
    foundCause: null,
    chanceMove: null,
  });

  it("is the engine's best move when the lesson shows a better line", () => {
    expect(betterMoveOf(lesson("required", BEST))).toBe(BEST);
  });

  it("is none when the best move is the move played", () => {
    expect(betterMoveOf(lesson("required", PLAYED))).toBeNull();
  });

  it("is none for a rule that ignores the engine, whose best move may break the rule", () => {
    expect(betterMoveOf(lesson("ignored", BEST))).toBeNull();
  });

  it("is none at an answer where either try was the best move graded a miss", () => {
    // The answer and the best move come from separate searches, so the best can be graded a miss.
    expect(revealedBetter(START, [missed(BEST), missed("a2a3")], BEST)).toBeNull();
    expect(revealedBetter(START, [missed("a2a3"), missed(BEST)], BEST)).toBeNull();
    expect(revealedBetter(START, [missed("a2a3"), found(BEST)], BEST)).toBe(BEST);
  });
});

describe("the headline at the answer", () => {
  const reveal = (attempts: Attempt[], result: "first_try" | "second_try" | "missed") => ({
    kind: "reveal" as const,
    attempts,
    result,
  });

  it("says the player chose the best move when it is the engine's", () => {
    expect(practiceHeadline(START, reveal([found("g1f3")], "first_try"), "g1f3")).toBe(
      "You chose the best move, 1. Nf3.",
    );
  });

  it("otherwise says the found move is a good one", () => {
    expect(practiceHeadline(START, reveal([found("b1c3")], "first_try"), "g1f3")).toBe(
      "Your move, 1. Nc3, is a good one.",
    );
  });

  it("is the engine's best move when castling, as the board and the engine both write it", () => {
    const fen = "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1";
    expect(practiceHeadline(fen, reveal([found("e1g1")], "first_try"), "e1g1")).toBe(
      "You chose the best move, 1. O-O.",
    );
  });

  it("is the engine's best move when promoting, however the promotion is written", () => {
    const fen = "8/4P3/8/8/8/8/k7/4K3 w - - 0 1";
    expect(practiceHeadline(fen, reveal([found("e7e8q")], "first_try"), "e7e8Q")).toBe(
      "You chose the best move, 1. e8=Q.",
    );
    expect(practiceHeadline(fen, reveal([found("e7e8q")], "first_try"), "e7e8n")).toBe(
      "Your move, 1. e8=Q, is a good one.",
    );
  });

  it("gives the answer after a second miss", () => {
    expect(practiceHeadline(START, reveal([missed("a2a3"), missed("h2h3")], "missed"), BEST)).toBe(
      "The answer is 1. Nf3.",
    );
  });

  it("never calls a found move the best when there is no better move to present", () => {
    expect(practiceHeadline(START, reveal([found("b1c3")], "first_try"), null)).toBe(
      "Your move, 1. Nc3, is a good one.",
    );
  });

  it("names no answer after a second miss when there is no better move to present", () => {
    expect(practiceHeadline(START, reveal([missed("a2a3"), missed(PLAYED)], "missed"), null)).toBe(
      "Not this time. Here is what this position teaches.",
    );
  });

  it("never gives a missed move as the answer, though it is the engine's best", () => {
    // The answer and the best move come from separate searches, so the best can be graded a miss.
    for (const attempts of [
      [missed("a2a3"), missed(BEST)],
      [missed(BEST), missed("a2a3")],
    ]) {
      const better = revealedBetter(START, attempts, BEST);
      expect(practiceHeadline(START, reveal(attempts, "missed"), better)).toBe(
        "Not this time. Here is what this position teaches.",
      );
    }
  });
});

describe("the comparison at the answer", () => {
  const answer = (move: string, verdict: Attempt["verdict"], s: Attempt["scores"]): Attempt => ({
    ...found(move),
    verdict,
    scores: s,
  });
  const compare = (a: Attempt) => practiceComparison(START, a, PLAYED, BEST);

  it("says the player's move is the best in the sentence, not again in its row, when they found it", () => {
    expect(compare(answer(BEST, { pass: true }, { best: 60, move: 40, original: -180 }))).toEqual({
      rows: [
        { label: "Your move", move: BEST, rating: "About even" },
        { label: "In the game", move: PLAYED, rating: "You're about 2 pawns behind" },
      ],
      sentence: "Your move is the best move: about 2 pawns better than the game move.",
    });
  });

  it("shows the player's move, then the game's, then the best, when they found another good move", () => {
    expect(compare(answer("b1c3", { pass: true }, { best: 120, move: 90, original: -180 }))).toEqual({
      rows: [
        { label: "Your move", move: "b1c3", rating: "You're about a pawn ahead" },
        { label: "In the game", move: PLAYED, rating: "You're about 2 pawns behind" },
        { label: "Best move", move: BEST, rating: "You're about a pawn ahead" },
      ],
      sentence: "Your move is about 3 pawns better than the game move, and about as good as the best move.",
    });
  });

  it("says how far a missed move is from the game move and from the best", () => {
    expect(
      compare(answer("a2a3", { pass: false, why: "short" }, { best: 310, move: 90, original: -180 })),
    ).toEqual({
      rows: [
        { label: "Your move", move: "a2a3", rating: "You're about a pawn ahead" },
        { label: "In the game", move: PLAYED, rating: "You're about 2 pawns behind" },
        { label: "Best move", move: BEST, rating: "You're about 3 pawns ahead" },
      ],
      sentence:
        "Your move is about 3 pawns better than the game move, and about 2 pawns short of the best move.",
    });
    expect(
      compare(answer("a2a3", { pass: false, why: "worse" }, { best: 310, move: -400, original: -180 }))
        .sentence,
    ).toBe("Your move is about 2 pawns worse than the game move, and about 7 pawns short of the best move.");
  });

  it("shows the game move once, as the player's, when they played it again", () => {
    expect(
      compare(answer(PLAYED, { pass: false, why: "same_move" }, { best: 110, move: -180, original: -180 })),
    ).toEqual({
      rows: [
        { label: "Your move", move: PLAYED, rating: "You're about 2 pawns behind" },
        { label: "Best move", move: BEST, rating: "You're about a pawn ahead" },
      ],
      sentence: "Your move is the one you played in the game, about 3 pawns short of the best move.",
    });
  });

  it("shows only the player's move and the game's when there is no better move to present", () => {
    expect(
      practiceComparison(
        START,
        answer("b1c3", { pass: true }, { best: 310, move: 90, original: -180 }),
        PLAYED,
        null,
      ),
    ).toEqual({
      rows: [
        { label: "Your move", move: "b1c3", rating: "You're about a pawn ahead" },
        { label: "In the game", move: PLAYED, rating: "You're about 2 pawns behind" },
      ],
      sentence: "Your move is about 3 pawns better than the game move.",
    });
  });

  it("shows the game move once, as the player's, when they played it again and there is no better move", () => {
    expect(
      practiceComparison(
        START,
        answer(PLAYED, { pass: false, why: "same_move" }, { best: -180, move: -180, original: -180 }),
        PLAYED,
        null,
      ),
    ).toEqual({
      rows: [{ label: "Your move", move: PLAYED, rating: "You're about 2 pawns behind" }],
      sentence: "Your move is the one you played in the game.",
    });
  });

  it("never calls a missed move the best move", () => {
    // The answer and the best move come from separate searches, so the best can be graded a miss.
    const a = answer(BEST, { pass: false, why: "short" }, { best: 310, move: 90, original: -180 });
    expect(practiceComparison(START, a, PLAYED, revealedBetter(START, [a], BEST))).toEqual({
      rows: [
        { label: "Your move", move: BEST, rating: "You're about a pawn ahead" },
        { label: "In the game", move: PLAYED, rating: "You're about 2 pawns behind" },
      ],
      sentence: "Your move is about 3 pawns better than the game move.",
    });
  });

  it("never calls a found move worse than the game move", () => {
    // A rule's lesson passes within a margin below the move played.
    const c = compare(answer("b1c3", { pass: true }, { best: 120, move: -150, original: -100 }));
    expect(c.sentence).not.toMatch(/worse/);
    expect(c.sentence).toBe("Your move is about 3 pawns short of the best move.");
  });

  it("calls two moves whose ratings read the same about as good as each other", () => {
    expect(
      compare(answer("b1c3", { pass: false, why: "short" }, { best: 260, move: 20, original: 0 })).sentence,
    ).toBe("Your move is about as good as the game move, and about 3 pawns short of the best move.");
  });

  it("counts in the pawns the ratings show, so the sentence agrees with them", () => {
    // 1.4 pawns reads as about a pawn, 2.6 as about 3: two pawns apart, not 1.2.
    expect(
      compare(answer("b1c3", { pass: false, why: "short" }, { best: 260, move: 140, original: 20 })).sentence,
    ).toBe("Your move is about a pawn better than the game move, and about 2 pawns short of the best move.");
  });

  it("doesn't count pawns against a forced checkmate", () => {
    const c = compare(
      answer("b1c3", { pass: false, why: "short" }, { best: MATE_SCORE - 5, move: 90, original: -180 }),
    );
    expect(c.rows.at(-1)).toEqual({
      label: "Best move",
      move: BEST,
      rating: "You can force checkmate in 3 moves",
    });
    expect(c.sentence).toBe("Your move is about 3 pawns better than the game move.");
  });
});

describe("the verdict at the answer", () => {
  it("is the comparison's sentence, over its rows", () => {
    const step = { kind: "reveal" as const, attempts: [found(BEST)], result: "first_try" as const };
    expect(practiceVerdict(START, step, PLAYED, BEST)).toEqual({
      verdict: "Your move is the best move: about 2 pawns better than the game move.",
      rows: [
        { label: "Your move", move: BEST, rating: "About even" },
        { label: "In the game", move: PLAYED, rating: "You're about 2 pawns behind" },
      ],
    });
  });

  it("is none when no comparison reads true, as the headline above the board already says how it went", () => {
    // A rule's lesson passes a little below the move played, and with no best move to compare
    // with, no sentence about the ratings is true.
    const attempt: Attempt = { ...found("b1c3"), scores: { best: 120, move: -150, original: -100 } };
    const step = { kind: "reveal" as const, attempts: [attempt], result: "first_try" as const };
    // The status already says how it went, so no verdict repeats it.
    expect(practiceVerdict(START, step, PLAYED, null)?.verdict).toBeNull();
  });

  it("is of the second try after a miss", () => {
    const second: Attempt = { ...found("b1c3"), scores: { best: 120, move: 90, original: -180 } };
    const step = {
      kind: "reveal" as const,
      attempts: [missed("a2a3"), second],
      result: "second_try" as const,
    };
    expect(practiceVerdict(START, step, PLAYED, BEST)?.verdict).toBe(
      "Your move is about 3 pawns better than the game move, and about as good as the best move.",
    );
  });

  it("is of the last try after two misses", () => {
    const last: Attempt = {
      ...missed("b1c3"),
      verdict: { pass: false, why: "short" },
      scores: { best: 310, move: 90, original: -180 },
    };
    const step = { kind: "reveal" as const, attempts: [missed("a2a3"), last], result: "missed" as const };
    expect(practiceVerdict(START, step, PLAYED, BEST)).toEqual({
      verdict:
        "Your move is about 3 pawns better than the game move, and about 2 pawns short of the best move.",
      rows: [
        { label: "Your move", move: "b1c3", rating: "You're about a pawn ahead" },
        { label: "In the game", move: PLAYED, rating: "You're about 2 pawns behind" },
        { label: "Best move", move: BEST, rating: "You're about 3 pawns ahead" },
      ],
    });
  });

  it("says a found best move is the best, though it is no better than the game move", () => {
    const attempt: Attempt = { ...found(BEST), scores: { best: 40, move: 40, original: 20 } };
    const step = { kind: "reveal" as const, attempts: [attempt], result: "first_try" as const };
    expect(practiceVerdict(START, step, PLAYED, BEST)?.verdict).toBe("Your move is the best move.");
  });
});
