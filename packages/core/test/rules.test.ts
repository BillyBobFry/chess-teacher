/** Lessons from pack rules in a game (docs/spec/rules.md): asked, taught, deferred, counted, saved. */

import { describe, expect, it } from "vitest";
import {
  DEFAULT_CONFIG,
  Game,
  MATE_SCORE,
  SESSION_STATE_VERSION,
  STANDARD_START,
  lessonFromDossier,
  newSession,
  opponentMove,
  rewind,
  showsBetterLine,
  startUserTurn,
  takeBack,
  upgradeSession,
  userMove,
  type Candidate,
  type Claim,
  type Dossier,
  type Engine,
  type Engines,
  type FiredRule,
  type RuleJudge,
  type RuleQuestion,
  type SavedSessionState,
  type SessionState,
} from "../src/index.ts";

/** A rule that fired, as a judge gives it. */
const fired = (rule: string, extra: Partial<FiredRule> = {}): FiredRule => ({
  rule,
  packVersion: 1,
  squares: ["h5"],
  facts: { piece: { type: "piece_type", value: "q" } },
  text: { "en-GB": { title: "Develop first", text: "{move} brings the {piece} out." } },
  engine: "ignored",
  maxPerGame: null,
  ...extra,
});

/** A judge that fires `rules(question)`, and remembers what it was asked. */
function judge(rules: (q: RuleQuestion) => FiredRule[]): RuleJudge & { asked: RuleQuestion[] } {
  const asked: RuleQuestion[] = [];
  return {
    asked,
    judge: (q) => {
      asked.push(q);
      return rules(q);
    },
  };
}

/**
 * Engines that see nothing wrong anywhere (every position level, so diagnose finds no
 * mistake), whose best line is `line[fen]` where given, and whose opponent plays `reply`.
 */
function quiet(reply: string, lines: Record<string, Candidate> = {}): Engines & { calls: number } {
  const engines = {
    calls: 0,
    analyst: {
      analyse: (fen: string) => {
        engines.calls += 1;
        const line = lines[fen];
        return Promise.resolve(line ? [line] : []);
      },
      play: () => Promise.reject(new Error("the analyst doesn't play")),
    } satisfies Engine,
    opponent: {
      analyse: () => Promise.reject(new Error("the opponent doesn't analyse")),
      play: () => Promise.resolve(reply),
    } satisfies Engine,
  };
  return engines;
}

// 1. e4 e5, and White brings the queen out: 2. Qh5.
const OPENING = ["e2e4", "e7e5"];
const before = new Game(STANDARD_START, OPENING).fen;
const afterQh5 = new Game(STANDARD_START, [...OPENING, "d1h5"]).fen;
const LINES: Record<string, Candidate> = {
  [before]: { move: "g1f3", score: 30, pv: ["g1f3", "b8c6"] },
  // From Black's side, so White's score after 2. Qh5 is 10.
  [afterQh5]: { move: "b8c6", score: -10, pv: ["b8c6", "f1c4"] },
};
const opening = (config: Partial<typeof DEFAULT_CONFIG> = {}): SessionState => ({
  ...newSession({ userColour: "w", config }),
  moves: OPENING,
});

describe("a rule the move breaks", () => {
  it("is asked about the move with the engine's verdict and its expected reply", async () => {
    const rules = judge(() => []);
    await userMove(opening(), "d1h5", { ...quiet("b8c6", LINES), rules });
    expect(rules.asked).toEqual([
      {
        start: STANDARD_START,
        moves: [...OPENING, "d1h5"],
        eval: { before: 30, after: 10, best: "g1f3", reply: "b8c6" },
      },
    ]);
  });

  it("costs the engine nothing: the verdict is the analysis the move had anyway", async () => {
    const without = quiet("b8c6", LINES);
    await userMove(opening(), "d1h5", without);
    const withRules = quiet("b8c6", LINES);
    await userMove(opening(), "d1h5", { ...withRules, rules: judge(() => [fired("p/early_queen")]) });
    expect(withRules.calls).toBe(without.calls);
  });

  it("becomes a lesson with the rule's own text, taught after the opponent's reply", async () => {
    const engines = { ...quiet("b8c6", LINES), rules: judge(() => [fired("p/early_queen")]) };
    const made = await userMove(opening(), "d1h5", engines);
    expect(made.events).toEqual([{ kind: "created", lessonId: 1 }]);
    expect(made.state.lessons).toMatchObject([
      {
        source: "rule",
        rule: "p/early_queen",
        packVersion: 1,
        squares: ["h5"],
        facts: { piece: { type: "piece_type", value: "q" } },
        text: { "en-GB": { title: "Develop first" } },
        engine: "ignored",
        kind: "consequence",
        userMove: "d1h5",
        bestMove: "g1f3",
        status: "pending",
        deferred: false,
      },
    ]);

    const replied = await opponentMove(made.state, engines);
    expect(replied.events).toEqual([{ kind: "triggered", lessonId: 1 }]);
    expect(replied.state.lessons[0]).toMatchObject({
      status: "triggered",
      deferred: false,
      trigger: { kind: "replied", move: { moveNumber: 2, colour: "b", san: "Nc6" } },
    });
  });

  it("isn't asked about a move that ends the game: there is no reply, and a mate is no mistake", async () => {
    // 1. f3 e5 2. g4, and Black (the player) mates with 2... Qh4#.
    const rules = judge(() => [fired("p/early_queen")]);
    const s = { ...newSession({ userColour: "b" }), moves: ["f2f3", "e7e5", "g2g4"] };
    const r = await userMove(s, "d8h4", { ...quiet(""), rules });
    expect([rules.asked, r.state.lessons]).toEqual([[], []]);
  });

  it("isn't asked about without a judge", async () => {
    const r = await userMove(opening(), "d1h5", quiet("b8c6", LINES));
    expect(r.state.lessons).toEqual([]);
  });

  it("shows the engine's better line only when the rule asks the engine", async () => {
    const taught = async (engine: FiredRule["engine"]) => {
      const engines = { ...quiet("b8c6", LINES), rules: judge(() => [fired("p/r", { engine })]) };
      const [lesson] = (await userMove(opening(), "d1h5", engines)).state.lessons;
      if (!lesson) throw new Error("no lesson");
      return showsBetterLine(lesson);
    };
    expect([await taught("ignored"), await taught("required")]).toEqual([false, true]);
  });
});

describe("one lesson a move", () => {
  // White mates with Re8#; 1. h3 misses it, which diagnose teaches (core.test.ts, a missed checkmate).
  const start = "6k1/5ppp/8/8/8/8/1r3PPP/2BRR1K1 w - - 0 1";
  const at = (moves: string[]) => new Game(start, moves).fen;
  const seen: Record<string, Candidate[]> = {
    [start]: [{ move: "e1e8", score: MATE_SCORE - 1, pv: ["e1e8"] }],
    [at(["h2h3"])]: [{ move: "b2b8", score: -900, pv: ["b2b8", "c1e3"] }],
    [at(["h2h3", "b2b8"])]: [{ move: "c1e3", score: 900, pv: ["c1e3"] }],
  };
  const engines = (rules: RuleJudge): Engines => ({
    analyst: { analyse: (fen) => Promise.resolve(seen[fen] ?? []), play: () => Promise.reject(new Error()) },
    opponent: { analyse: () => Promise.reject(new Error()), play: () => Promise.resolve("b2b8") },
    rules,
  });

  it("goes to diagnosis when both find one: the rule's goes to the review", async () => {
    const e = engines(judge(() => [fired("p/luft")]));
    const made = await userMove(newSession({ userColour: "w", startFen: start }), "h2h3", e);
    expect(made.state.lessons).toMatchObject([
      { source: "diagnosis", mistake: "misses_mate", deferred: false },
      { source: "rule", rule: "p/luft", deferred: true },
    ]);

    // The reply lands the rule's lesson, which stays in the review; the missed mate is shown.
    const replied = await opponentMove(made.state, e);
    expect(replied.state.lessons[1]).toMatchObject({ status: "triggered", deferred: true });
    const turn = await startUserTurn(replied.state, e);
    expect(turn.events).toEqual([{ kind: "chanceGone", lessonId: 1 }]);
    expect(turn.state.lessons[0]).toMatchObject({ status: "triggered", deferred: false });
  });

  it("goes to the first rule in the packs' order when several fire, the rest to the review", async () => {
    const rules = judge(() => [fired("p/early_queen"), fired("p/same_piece_twice")]);
    const e = { ...quiet("b8c6", LINES), rules };
    const made = await userMove(opening(), "d1h5", e);
    expect(made.state.lessons.map((l) => [l.id, l.deferred])).toEqual([
      [1, false],
      [2, true],
    ]);
    const replied = await opponentMove(made.state, e);
    expect(replied.events).toEqual([
      { kind: "triggered", lessonId: 1 },
      { kind: "triggered", lessonId: 2 },
    ]);
    expect(replied.state.lessons.map((l) => [l.status, l.deferred])).toEqual([
      ["triggered", false],
      ["triggered", true],
    ]);
  });
});

/** A dossier on `move` in `fen` (White's), for a diagnosed lesson made by hand. */
const dossierOn = (fen: string, move: string): Dossier => ({
  fenBefore: fen,
  user: "w",
  userMove: move,
  bestMove: "g1f3",
  winBefore: 54,
  winAfter: 24,
  balanceBefore: 0,
  kind: "positional",
  claims: [],
  concept: null,
  secondary: null,
});
/** A punishment that takes a piece later in its line, not with the first reply. */
const lostLater: Claim = {
  kind: "punishment",
  outcome: { line: ["b8c6"], side: "b", mates: false, balanceEnd: -3, captures: [], key: null, motifs: [] },
  lost: 3,
};

describe("a rule's lesson bound for the review", () => {
  it("goes there when the opponent is pursuing a bigger lesson from an earlier move", async () => {
    // A blunder on move 1 (it cost 600) still waits to be punished; 2. Qh5 costs only 20.
    const earlier = lessonFromDossier(
      1,
      0,
      { ...dossierOn(STANDARD_START, "e2e4"), kind: "loses_material", claims: [lostLater] },
      { best: 300, user: -300 },
      DEFAULT_CONFIG,
    );
    const e = { ...quiet("b8c6", LINES), rules: judge(() => [fired("p/early_queen")]) };
    const made = await userMove({ ...opening(), lessons: [earlier] }, "d1h5", e);
    expect(made.state.lessons.map((l) => [l.source, l.deferred])).toEqual([
      ["diagnosis", false],
      ["rule", true],
    ]);
  });

  it("leaves diagnosis's lesson on the same move waiting when it lands on its own", async () => {
    const e = { ...quiet("b8c6", LINES), rules: judge(() => [fired("p/early_queen")]) };
    const made = (await userMove(opening(), "d1h5", e)).state;
    const [ruled] = made.lessons;
    if (!ruled) throw new Error("expected a lesson");
    // As if diagnosis had found 2. Qh5 lost material later in its line: it taught the move,
    // and the rule's lesson only goes to the review. 2... Nc6 takes nothing.
    const diagnosed = lessonFromDossier(
      2,
      made.line,
      { ...dossierOn(before, "d1h5"), kind: "loses_material", claims: [lostLater] },
      { best: 30, user: -300 },
      DEFAULT_CONFIG,
    );
    const state = { ...made, lessons: [{ ...ruled, deferred: true }, diagnosed] };
    const replied = await opponentMove(state, e);
    expect(replied.state.lessons.map((l) => [l.source, l.status, l.deferred])).toEqual([
      ["rule", "triggered", true],
      ["diagnosis", "pending", false],
    ]);
  });
});

describe("how often a rule teaches", () => {
  /** 1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5, with `rules` firing on each of White's moves. */
  async function play(
    rules: FiredRule[],
    config: Partial<typeof DEFAULT_CONFIG> = {},
  ): Promise<SessionState> {
    const replies = ["e7e5", "b8c6", "f8c5"];
    const e: Engines = {
      ...quiet(""),
      opponent: {
        analyse: () => Promise.reject(new Error()),
        play: () => Promise.resolve(replies.shift() ?? ""),
      },
      rules: judge(() => rules),
    };
    let s = newSession({ userColour: "w", config });
    for (const move of ["e2e4", "g1f3", "f1c4"]) {
      s = (await userMove(s, move, e)).state;
      s = (await opponentMove(s, e)).state;
    }
    return s;
  }
  const taught = (s: SessionState) => s.lessons.map((l) => (l.source === "rule" ? [l.rule, l.ply] : null));

  it("teaches each rule twice a game at most", async () => {
    expect(DEFAULT_CONFIG.lessonsPerRule).toBe(2);
    expect(taught(await play([fired("p/always")]))).toEqual([
      ["p/always", 0],
      ["p/always", 2],
    ]);
  });

  it("follows the host's number, and a rule's own number over it, counting each rule on its own", async () => {
    expect((await play([fired("p/always")], { lessonsPerRule: 3 })).lessons).toHaveLength(3);
    const s = await play([fired("p/once", { maxPerGame: 1 }), fired("p/always")]);
    expect(taught(s)).toEqual([
      ["p/once", 0],
      ["p/always", 0],
      ["p/always", 2],
    ]);
  });

  it("doesn't count a lesson whose move was taken back", async () => {
    const e = { ...quiet("e7e5"), rules: judge(() => [fired("p/once", { maxPerGame: 1 })]) };
    const made = (await userMove(newSession({ userColour: "w" }), "e2e4", e)).state;
    const back = takeBack(made);
    if (!back) throw new Error("expected a move to take back");
    const again = (await userMove(back, "d2d4", e)).state;
    expect(again.lessons.map((l) => l.status)).toEqual(["rewound", "pending"]);
  });
});

describe("the teaching opponent, after a rule's lesson", () => {
  it("plays the reply the engine expected, which the rule may have read, with no new analysis", async () => {
    // The engine expected 2... Nc6; the opponent at the player's level would play 2... a6.
    const e = { ...quiet("a7a6", LINES), rules: judge(() => [fired("p/early_queen")]) };
    const made = await userMove(opening(), "d1h5", e);
    const before = e.calls;
    const replied = await opponentMove(made.state, e);
    expect([replied.move, replied.mode]).toEqual(["b8c6", "levelled"]);
    expect(e.calls).toBe(before);
  });

  it("doesn't warn that it has spotted something: a rule's lesson isn't a threat", async () => {
    const e = { ...quiet("b8c6", LINES), rules: judge(() => [fired("p/early_queen")]) };
    const made = await userMove(opening({ easy: true }), "d1h5", e);
    expect(made.events).toEqual([{ kind: "created", lessonId: 1 }]);
  });
});

describe("how the opponent chose each move", () => {
  /**
   * 1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. d3 a6, then `more` replies: a rule fires on 2. Qh5 and on
   * 3. Bc4, and each is shown on the reply. The engine expected 2... Nc6, so the opponent levels
   * up to play it; it expected nothing after 3. Bc4.
   */
  function rules(more: string[] = []): Engines {
    const replies = ["e7e5", "g8f6", "a7a6", ...more];
    return {
      ...quiet("", LINES),
      opponent: {
        analyse: () => Promise.reject(new Error()),
        play: () => Promise.resolve(replies.shift() ?? ""),
      },
      rules: judge((q) => (["d1h5", "f1c4"].includes(q.moves.at(-1) ?? "") ? [fired("p/r")] : [])),
    };
  }
  async function played(e: Engines): Promise<SessionState> {
    let s = newSession({ userColour: "w" });
    for (const move of ["e2e4", "d1h5", "f1c4", "d2d3"]) {
      s = (await userMove(s, move, e)).state;
      s = (await opponentMove(s, e)).state;
    }
    return s;
  }
  const PLAYED = [null, "normal", null, "levelled", null, "normal", null, "normal"];

  it("is known for each of the opponent's moves, and none of the player's", async () => {
    const s = await played(rules());
    expect(s.moves).toHaveLength(8);
    expect(s.modes).toEqual(PLAYED);
  });

  it("goes with the moves taken back", async () => {
    const back = takeBack(await played(rules()));
    expect(back?.moves).toHaveLength(6);
    expect(back?.modes).toEqual(PLAYED.slice(0, 6));
  });

  it("goes with the moves rewound, and stays on the line left behind", async () => {
    const r = rewind(await played(rules()), 2);
    expect(r.moves).toEqual(["e2e4", "e7e5", "d1h5", "b8c6"]);
    expect(r.modes).toEqual(PLAYED.slice(0, 4));
    // 3. Bc4's lesson was shown on 3... Nf6, past where play went back to.
    expect(r.branches).toEqual([expect.objectContaining({ id: 0, modes: PLAYED })]);
  });

  it("is recorded afresh on the new line, and the line left behind keeps its own", async () => {
    const e = rules(["d7d6"]);
    let s = rewind(await played(e), 2);
    s = (await userMove(s, "g1f3", e)).state;
    s = (await opponentMove(s, e)).state;
    expect(s.moves.slice(4)).toEqual(["g1f3", "d7d6"]);
    expect(s.modes).toEqual([...PLAYED.slice(0, 4), null, "normal"]);
    expect(s.branches[0]?.modes).toEqual(PLAYED);
  });

  it("is kept through a save and a load, on the line played and those left behind", async () => {
    const e = rules(["d7d6"]);
    let s = rewind(await played(e), 2);
    s = (await userMove(s, "g1f3", e)).state;
    s = (await opponentMove(s, e)).state;
    expect(upgradeSession(JSON.parse(JSON.stringify(s)) as SavedSessionState)).toEqual(s);
  });
});

describe("saving a game with rule lessons", () => {
  it("keeps a rule lesson through a save and a load", async () => {
    const made = await userMove(opening(), "d1h5", {
      ...quiet("b8c6", LINES),
      rules: judge(() => [fired("p/early_queen")]),
    });
    const loaded = upgradeSession(JSON.parse(JSON.stringify(made.state)) as SavedSessionState);
    expect(loaded).toEqual(made.state);
  });

  it("brings a version 7 save up to date as it was, with the host's number of lessons a rule", () => {
    const saved: SavedSessionState = { ...opening(), version: 7 };
    delete saved.config.lessonsPerRule;
    expect(upgradeSession(saved)).toEqual({ ...opening(), version: SESSION_STATE_VERSION });
  });
});
