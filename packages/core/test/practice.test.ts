/** Practice (docs/lesson-core-design.md §4.6): judging an answer, and when a position comes back. */

import { describe, expect, it } from "vitest";
import {
  DEFAULT_CONFIG,
  Game,
  MATE_SCORE,
  PRACTICE_INTERVAL,
  PRACTICE_MARGIN,
  STANDARD_START,
  detectMistake,
  evaluatePractice,
  gradePractice,
  isPractisable,
  newSession,
  opponentMove,
  practiceBatch,
  practiceHistory,
  schedulePractice,
  userMove,
  type Candidate,
  type Engine,
  type FeatureLesson,
  type FiredRule,
  type Lesson,
  type RuleJudge,
  type RuleLesson,
  type RuleQuestion,
  type SessionState,
} from "../src/index.ts";

/** 1. e4 e5 2. Ba6, which the knight takes; the better move was 2. Nf3. */
function featureLesson(): FeatureLesson {
  const l = detectMistake(
    1,
    0,
    new Game(STANDARD_START, ["e2e4", "e7e5"]).fen,
    "f1a6",
    new Game(STANDARD_START, ["e2e4", "e7e5", "f1a6"]),
    [{ move: "g1f3", score: 40, pv: ["g1f3", "b8c6", "f1c4"] }],
    [{ move: "b8a6", score: 320, pv: ["b8a6", "g1f3", "d7d6"] }],
    DEFAULT_CONFIG,
  );
  if (!l) throw new Error("expected a lesson for 2. Ba6");
  return l;
}

const EARLY_QUEEN = "p/early_queen";
const fired = (engine: FiredRule["engine"]): FiredRule => ({
  rule: EARLY_QUEEN,
  packVersion: 1,
  squares: ["h5"],
  facts: {},
  text: { "en-GB": { title: "Develop first", text: "{move} brings the queen out." } },
  engine,
  maxPerGame: null,
  advice: null,
});

/** A judge that fires the early-queen rule on any queen move, and remembers what it was asked. */
function queenJudge(engine: FiredRule["engine"]): RuleJudge & { asked: RuleQuestion[] } {
  const asked: RuleQuestion[] = [];
  return {
    asked,
    judge: (q) => {
      asked.push(q);
      return q.moves.at(-1)?.startsWith("d1") ? [fired(engine)] : [];
    },
  };
}

/** 1. e4 e5 2. Qh5, taught by a rule after 2... Nc6: the game, and the rule's lesson. */
async function ruleGame(engine: FiredRule["engine"]): Promise<{ state: SessionState; lesson: RuleLesson }> {
  const level: Engine = { analyse: () => Promise.resolve([]), play: () => Promise.resolve("b8c6") };
  const engines = { analyst: level, opponent: level, rules: queenJudge(engine) };
  const s = { ...newSession({ userColour: "w" }), moves: ["e2e4", "e7e5"] };
  const state = (await opponentMove((await userMove(s, "d1h5", engines)).state, engines)).state;
  const lesson = state.lessons[0];
  if (lesson?.source !== "rule") throw new Error("expected a rule's lesson");
  return { state, lesson };
}

const scores = (best: number, move: number, original: number) => ({ best, move, original, ruleFires: null });

describe("an answer judged by the engine", () => {
  const lesson = featureLesson();

  it("passes a move close to the better move that beats the one played", () => {
    expect(gradePractice(lesson, "b1c3", scores(40, 40 - PRACTICE_MARGIN, -280))).toEqual({ pass: true });
  });

  it("fails the move played in the game", () => {
    expect(gradePractice(lesson, "f1a6", scores(40, -280, -280))).toEqual({ pass: false, why: "same_move" });
  });

  it("fails a move no better than the one played", () => {
    expect(gradePractice(lesson, "f1b5", scores(40, -300, -280))).toEqual({ pass: false, why: "worse" });
  });

  it("fails a move that beats the one played but falls short of the better move", () => {
    expect(gradePractice(lesson, "a2a3", scores(40, 39 - PRACTICE_MARGIN, -280))).toEqual({
      pass: false,
      why: "short",
    });
  });

  it("judges a rule that asks the engine by the engine", async () => {
    const { lesson: rule } = await ruleGame("required");
    expect(gradePractice(rule, "g1f3", { ...scores(30, 30, 10), ruleFires: true })).toEqual({ pass: true });
  });
});

describe("an answer to a rule that ignores the engine", () => {
  it("passes once the rule no longer fires", async () => {
    const { lesson } = await ruleGame("ignored");
    expect(gradePractice(lesson, "g1f3", { ...scores(30, 25, 10), ruleFires: false })).toEqual({
      pass: true,
    });
  });

  it("fails while the rule still fires", async () => {
    const { lesson } = await ruleGame("ignored");
    expect(gradePractice(lesson, "d1f3", { ...scores(30, 20, 10), ruleFires: true })).toEqual({
      pass: false,
      why: "rule",
    });
  });

  it("fails a move that keeps the rule but costs clearly more than the move played", async () => {
    const { lesson } = await ruleGame("ignored");
    expect(
      gradePractice(lesson, "f1a6", { ...scores(30, 9 - PRACTICE_MARGIN, 10), ruleFires: false }),
    ).toEqual({ pass: false, why: "worse" });
  });

  it("falls back to the engine without the rule's verdict", async () => {
    const { lesson } = await ruleGame("ignored");
    expect(gradePractice(lesson, "a2a3", scores(20 + PRACTICE_MARGIN + 1, 20, 10))).toEqual({
      pass: false,
      why: "short",
    });
  });
});

describe("measuring an answer", () => {
  /** An analyst that knows these positions; anything else is level. */
  const analyst = (lines: Record<string, Candidate>): Engine & { asked: string[] } => {
    const asked: string[] = [];
    return {
      asked,
      analyse: (fen) => {
        asked.push(fen);
        const line = lines[fen];
        return Promise.resolve(line ? [line] : []);
      },
      play: () => Promise.reject(new Error("the analyst doesn't play")),
    };
  };

  it("scores the better move, the answer and the move played, from the player's side", async () => {
    const lesson = featureLesson();
    const after = (move: string) => new Game(lesson.fenBefore, [move]).fen;
    const engine = analyst({
      [lesson.fenBefore]: { move: "g1f3", score: 40, pv: ["g1f3"] },
      [after("b1c3")]: { move: "g8f6", score: -25, pv: ["g8f6", "g1f3"] },
      [after("f1a6")]: { move: "b8a6", score: 300, pv: ["b8a6"] },
    });
    const measured = await evaluatePractice(lesson, null, "b1c3", { engine, depth: 12, rules: null });
    expect(measured).toEqual({
      best: 40,
      move: 25,
      original: -300,
      ruleFires: null,
      reply: "g8f6",
      fired: null,
    });
  });

  it("scores a mate on the board without asking the engine", async () => {
    // 1. f3 e5 2. g4: the lesson is 2. g4, and Black's answer Qh4 is mate.
    const fen = new Game(STANDARD_START, ["f2f3", "e7e5", "g2g4"]).fen;
    const lesson: Lesson = { ...featureLesson(), fenBefore: fen, userColour: "b", userMove: "b8c6" };
    const engine = analyst({});
    const measured = await evaluatePractice(lesson, null, "d8h4", { engine, depth: 12, rules: null });
    expect(measured.move).toBe(MATE_SCORE);
    expect(engine.asked).not.toContain(new Game(fen, ["d8h4"]).fen);
  });

  it("asks the rule about the answer, as a move in its game", async () => {
    const { state, lesson } = await ruleGame("ignored");
    const rules = queenJudge("ignored");
    const history = practiceHistory(state, lesson);
    const engine = analyst({ [lesson.fenBefore]: { move: "g1f3", score: 30, pv: ["g1f3"] } });
    const measured = await evaluatePractice(lesson, history, "d1f3", { engine, depth: 12, rules });
    expect(measured.ruleFires).toBe(true);
    expect(measured.fired?.rule).toBe(EARLY_QUEEN);
    expect(rules.asked.at(-1)).toMatchObject({ start: STANDARD_START, moves: ["e2e4", "e7e5", "d1f3"] });
  });
});

describe("which lessons make an exercise", () => {
  it("those with a better move to find, or a rule to stop breaking, and not taken back", async () => {
    const lesson = featureLesson();
    const { lesson: rule } = await ruleGame("ignored");
    expect(isPractisable(lesson)).toBe(true);
    expect(isPractisable({ ...lesson, bestMove: lesson.userMove })).toBe(false);
    expect(isPractisable({ ...rule, bestMove: rule.userMove })).toBe(true);
    expect(isPractisable({ ...lesson, status: "rewound" })).toBe(false);
  });
});

describe("the moves before a lesson", () => {
  it("are its line's, from the start", async () => {
    const { state, lesson } = await ruleGame("ignored");
    expect(practiceHistory(state, lesson)).toEqual({ start: STANDARD_START, moves: ["e2e4", "e7e5"] });
  });

  it("come from a line the game left behind", async () => {
    const { state, lesson } = await ruleGame("ignored");
    const branched: SessionState = {
      ...state,
      moves: ["d2d4"],
      line: 1,
      branches: [{ id: 0, moves: state.moves, scores: [], mateLines: [], modes: [], bestLines: [] }],
    };
    expect(practiceHistory(branched, lesson)?.moves).toEqual(["e2e4", "e7e5"]);
  });

  it("are unknown when they don't lead to its position", async () => {
    const { state, lesson } = await ruleGame("ignored");
    expect(practiceHistory({ ...state, moves: ["d2d4", "d7d5", "c2c4"] }, lesson)).toBeNull();
  });
});

describe("when a position comes back", () => {
  const DAY = 24 * 60 * 60 * 1000;
  const now = Date.UTC(2026, 11, 2);

  it("later each time it is solved at the first try", () => {
    let interval = 0;
    const seen: number[] = [];
    for (let i = 0; i < 4; i++) {
      const next = schedulePractice(interval, "first_try", now);
      expect(next.dueAt).toBe(now + next.intervalDays * DAY);
      seen.push(next.intervalDays);
      interval = next.intervalDays;
    }
    expect(seen[0]).toBe(PRACTICE_INTERVAL.firstDays);
    for (let i = 1; i < seen.length; i++) expect(seen[i]).toBeGreaterThan(seen[i - 1]!);
  });

  it("never later than the longest interval", () => {
    expect(schedulePractice(PRACTICE_INTERVAL.maxDays, "first_try", now).intervalDays).toBe(
      PRACTICE_INTERVAL.maxDays,
    );
  });

  it.each(["second_try", "missed"] as const)("soon, starting over, after %s", (result) => {
    expect(schedulePractice(20, result, now)).toEqual({
      intervalDays: 0,
      dueAt: now + PRACTICE_INTERVAL.againMs,
    });
  });
});

describe("a practice session", () => {
  const now = 1_000_000;
  // A position practised before, unless `attempts` says it is new.
  const item = (id: string, principle: string, dueAt: number, gameId = id, attempts = 1) => ({
    id,
    principle,
    dueAt,
    gameId,
    attempts,
  });
  // A seeded generator (mulberry32), so a test can try many orders and repeat any of them.
  const seeded = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const seeds = Array.from({ length: 50 }, (_, i) => i + 1);

  it("has only positions that are due, longest waiting first, up to its size", () => {
    const items = [
      item("a", "x", now - 10),
      item("b", "y", now + 1),
      item("c", "z", now - 30),
      item("d", "w", now),
    ];
    expect(practiceBatch(items, now, 2).map((i) => i.id)).toEqual(["c", "a"]);
    expect(practiceBatch(items, now, 5).map((i) => i.id)).toEqual(["c", "a", "d"]);
  });

  it("mixes principles rather than grouping them", () => {
    const items = [
      item("a1", "a", now - 50),
      item("a2", "a", now - 40),
      item("a3", "a", now - 30),
      item("b1", "b", now - 20),
      item("c1", "c", now - 10),
    ];
    const batch = practiceBatch(items, now, 5);
    expect(batch.map((i) => i.id)).toEqual(["a1", "b1", "a2", "c1", "a3"]);
  });

  // A new game's lessons all fall due together, in the order they were played.
  const newGames = [
    item("g1a", "p1", now, "g1", 0),
    item("g1b", "p2", now, "g1", 0),
    item("g2a", "p3", now, "g2", 0),
    item("g2b", "p4", now, "g2", 0),
    item("g3a", "p5", now, "g3", 0),
    item("g3b", "p6", now, "g3", 0),
  ];

  it("spreads positions due together across games", () => {
    for (const seed of seeds) {
      const games = practiceBatch(newGames, now, 5, seeded(seed)).map((i) => i.gameId);
      expect(games).toHaveLength(5);
      expect(new Set(games.slice(0, 3)).size).toBe(3);
      games.slice(1).forEach((g, i) => expect(g).not.toBe(games[i]));
    }
  });

  it("still puts a position waiting longer ahead of a later one", () => {
    const items = [...newGames, item("old2", "q2", now - 50, "g1"), item("old1", "q1", now - 90, "g1")];
    for (const seed of seeds) {
      expect(
        practiceBatch(items, now, 5, seeded(seed))
          .map((i) => i.id)
          .slice(0, 2),
      ).toEqual(["old1", "old2"]);
    }
  });

  it("spreads an earlier game's new positions with a later game's", () => {
    const items = [
      ...["a1", "a2", "a3", "a4"].map((id, i) => item(id, `a${i}`, now - 1000, "gA", 0)),
      ...["b1", "b2", "b3", "b4"].map((id, i) => item(id, `b${i}`, now, "gB", 0)),
    ];
    for (const seed of seeds) {
      const games = practiceBatch(items, now, 5, seeded(seed)).map((i) => i.gameId);
      games.slice(1).forEach((g, i) => expect(g).not.toBe(games[i]));
    }
  });

  it("puts positions practised before ahead of new ones", () => {
    const items = [...newGames.map((i) => ({ ...i, dueAt: now - 100 })), item("seen", "q", now - 10, "g9")];
    for (const seed of seeds) {
      expect(practiceBatch(items, now, 5, seeded(seed))[0]?.id).toBe("seen");
    }
  });

  it("fills a session from one game when only one has positions due", () => {
    const items = ["a", "b", "c", "d", "e", "f"].map((id, i) => item(id, `p${i}`, now, "g1"));
    const batch = practiceBatch(items, now, 5, seeded(1));
    expect(batch).toHaveLength(5);
    expect(new Set(batch).size).toBe(5);
  });

  it("changes principle before it spreads games", () => {
    const items = [item("x", "p1", now - 10, "g1"), item("y", "p1", now, "g2"), item("z", "p2", now, "g1")];
    for (const seed of seeds) {
      expect(practiceBatch(items, now, 3, seeded(seed)).map((i) => i.id)).toEqual(["x", "z", "y"]);
    }
  });

  it("varies which of the positions due together comes first", () => {
    const firsts = new Set(seeds.map((seed) => practiceBatch(newGames, now, 5, seeded(seed))[0]?.id));
    expect(firsts.size).toBeGreaterThan(1);
  });
});
