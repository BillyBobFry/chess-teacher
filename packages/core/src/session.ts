/**
 * A game in progress, as a state machine over plain, serialisable state.
 *
 * Every function takes a SessionState and returns a new one plus the events it produced.
 * Nothing here holds a live board or engine between calls, so a game can be saved after
 * any step and resumed later on any device (architecture decision D10).
 */

import { Position, material, opposite, settledBalance, type Colour } from "./board.ts";
import { DIAGNOSE_CONFIG, diagnose } from "./diagnose.ts";
import {
  AnalysisCancelled,
  balanceOf,
  type Candidate,
  type Engine,
  type Engines,
  type StopSignal,
  stoppedBy,
} from "./engine.ts";
import { FEATURES_BY_NAME } from "./features.ts";
import { Game, STANDARD_START, cleanLine, isGameFen, isLegal, plyOf } from "./game.ts";
import {
  CONSEQUENCE,
  DEFAULT_CONFIG,
  MATE_FEATURE,
  MISSED_CHANCE,
  consequenceLanded,
  describeConsequence,
  lessonGap,
  scoreAfter,
  type Lesson,
  type LessonKind,
  type LessonStatus,
  type RuleLesson,
  type TeachingConfig,
} from "./lessons.ts";
import type { OpeningChoice } from "./opening-choices.ts";
import { inBook } from "./openings.ts";
import { chooseOpponentMove, type OpponentMode } from "./opponent.ts";
import {
  awaitedHappened,
  chanceStillThere,
  describeAwaited,
  describeReply,
  lessonFromDossier,
} from "./reveals.ts";
import type { FiredRule } from "./rules.ts";
import { clone, currentLine } from "./session-copy.ts";
import type { Trigger } from "./text.ts";

/**
 * 2: lessons hold their details and trigger as data, not English text.
 * 3: the evaluation after each move (`scores`), and whether the player resigned.
 * 4: lines of play left behind by going back past a revealed lesson (`line`, `branches`).
 * 5: lessons from `diagnose` (claims, concepts and the event they await) beside the older
 *    feature lessons, which say so in `source`.
 * 6: lines left behind keep their evaluations (`Branch.scores`).
 * 7: the engine's line for each evaluation that is a forced mate (`mateLines`).
 * 8: lessons from pack rules (`source: "rule"`), and how many lessons a rule may give a game
 *    (`TeachingConfig.lessonsPerRule`).
 * 9: how the opponent chose each move, indexed like the moves (`modes`), on every line. It was
 *    one entry per opponent's move (`opponentModes`), on the line being played only.
 * 10: how many times the player rewound (`rewinds`).
 * 11: the opening the player chose to start from is `openingChoice`. It was `opening`, which
 *    elsewhere names the opening a game played.
 * 12: the engine's best move and line before each of the player's moves (`bestLines`), on every
 *    line.
 * 13: the packs whose rules teach nothing in the game (`TeachingConfig.disabledPacks`).
 * 14: a lesson says whether it was revealed during the game (`revealed`). It said whether the
 *    player found its cause in the reveal (`foundCause`), null if never asked.
 * 15: the rules that teach nothing in the game (`TeachingConfig.disabledRules`), one by one. It
 *    was whole packs (`disabledPacks`).
 * 16: the lessons that teach nothing in the game, diagnosed concepts as well as rules
 *    (`TeachingConfig.disabledLessons`). It was the rules alone (`disabledRules`).
 * 17: how many times the player took a move back (`takebacks`), and what the player's moves
 *    that going back undid lost (`undone`).
 */
export const SESSION_STATE_VERSION = 17;

/** How many plies of the engine's line a best line keeps. */
const BEST_LINE_PLIES = 6;

/** What a game's undone moves lost (`SessionState.undone`), as `gameLoss` adds it up. */
export interface UndoneLoss {
  /** Points of winning chances, added up. */
  loss: number;
  /** How many of the moves were judged. */
  judged: number;
}

/** The engine's best move in a position the player moved from, and how it goes on. */
export interface BestLine {
  /** The engine's best move (UCI). */
  move: string;
  /** The engine's line (UCI) from that position: `move`, then at most BEST_LINE_PLIES in all. */
  line: string[];
  /** The best move's evaluation, from the player's side, as `SessionState.scores`. */
  score: number;
}

/**
 * A line of play the game left behind: the player went back to before a lesson they had been
 * shown (a rewind, or undoing that far), and played on differently from there.
 */
export interface Branch {
  /** The line's id, as its lessons hold it in `Lesson.line`. */
  id: number;
  /** All its moves, from the start position (the part it shares with other lines included). */
  moves: string[];
  /** The evaluation after each of its moves, as `SessionState.scores`; empty before version 6. */
  scores: (number | null)[];
  /** The engine's mating lines, as `SessionState.mateLines`; empty before version 7. */
  mateLines: (string[] | null)[];
  /** How the opponent chose its moves, as `SessionState.modes`; empty before version 9. */
  modes: (OpponentMode | null)[];
  /** The engine's best lines, as `SessionState.bestLines`; all null before version 12. */
  bestLines: (BestLine | null)[];
}

/**
 * How a game is played. A standard game teaches as it goes: the opponent levels up to punish a
 * mistake, and each lesson is shown when it lands. A test game is the player on their own, to
 * see how they do: the opponent never gets better to punish a mistake, there are no lessons or
 * warnings while it is played and no move is taken back, and its lessons wait for the review.
 */
export type GameMode = "standard" | "test";

export interface SessionState {
  version: number;
  startFen: string;
  /** UCI moves: the source of truth for the position. */
  moves: string[];
  userColour: Colour;
  config: TeachingConfig;
  lessons: Lesson[];
  /**
   * How the opponent chose each of its moves. Indexed like `moves`; null for the player's moves,
   * and for the opponent's moves in a game saved before version 9, which didn't keep them by
   * move. It can be shorter than `moves`: the moves past its end are null too.
   */
  modes: (OpponentMode | null)[];
  /** Analysis of the current position, if already done (saves re-analysing on resume). */
  analysis: { fen: string; candidates: Candidate[] } | null;
  /**
   * The engine's evaluation after each move, from the user's side, in centipawns (mates as
   * ±(MATE_SCORE − plies)). Indexed like `moves`; null where the position wasn't analysed.
   * Recorded from analysis the game does anyway, so it costs no extra engine time. It can be
   * shorter than `moves` while a move's analysis is still to come.
   */
  scores: (number | null)[];
  /**
   * The engine's line (UCI) from the position after each move, where its evaluation (`scores`)
   * is a mate still to be played; null elsewhere. Indexed like `scores`, and no longer than it.
   * The review shows it to say how the mate goes; the engine may have stopped short of the mate.
   */
  mateLines: (string[] | null)[];
  /**
   * The engine's best move and line in the position each of the player's moves was played from,
   * from the analysis the game does anyway. Indexed like `moves`, and as long as it; null for the
   * opponent's moves, where the engine saw no move, and for every move of a game saved before
   * version 12.
   */
  bestLines: (BestLine | null)[];
  /** The player ended the game before it was over by the rules. */
  resigned: boolean;
  /**
   * How a game played elsewhere ended for the player, as its source records it (a PGN's
   * `Result`), when the board didn't decide it: on time, by resigning, by a draw agreed. Absent
   * for a game played here, which ends by the rules or by `resigned`, and for an import whose
   * source doesn't say. Optional, so saves without it need no upgrade.
   */
  result?: RecordedResult;
  /** The id of the line being played (`moves`), as its lessons hold it in `Lesson.line`. */
  line: number;
  /** Lines left behind, oldest first. */
  branches: Branch[];
  /** How many times the player rewound to before a lesson's mistake. Undoing a move doesn't count. */
  rewinds: number;
  /**
   * How many times the player took a move back (`takeBack`) on the way to this state. Redo
   * restores the state from before the undo, this count and `undone` with it, so an undo then a
   * redo counts as 0. Null for a game saved before version 17.
   */
  takebacks: number | null;
  /**
   * What the player's moves that a take-back or a rewind undid lost: their points of winning
   * chances by their verdicts (`moveVerdicts`), added up, and how many were judged. A move undone
   * again after being played again counts each time. Null for a game saved before version 17,
   * which didn't keep them.
   */
  undone: UndoneLoss | null;
  /**
   * The opening the player chose to start from (`OPENING_CHOICES`): its moves are the first
   * `plies` of every line, played for both sides before the player's first decision, so going
   * back never goes into them. Absent when the game started from its start position. Optional,
   * so saves without it need no upgrade.
   */
  openingChoice?: { id: string; plies: number };
  /** How the game is played. Absent for a standard game, and in saves from before test games. */
  mode?: GameMode;
}

export type GameEventKind = "created" | "warning" | "triggered" | "chanceGone" | "fixed" | "expired";

/** Something that happened to a lesson. What to say about it is the app's choice. */
export interface GameEvent {
  kind: GameEventKind;
  lessonId: number;
}

export interface StepResult {
  state: SessionState;
  events: GameEvent[];
}

/**
 * A game about to start. With an `openingChoice`, from the standard position with the opening's line
 * already played: its moves are the game's first, as any moves are, but were the line's, not
 * the player's or the opponent's choices, so no lesson comes of them and no bot played them.
 */
export function newSession(
  opts: { userColour: Colour; config?: Partial<TeachingConfig>; mode?: GameMode } & (
    { startFen?: string; openingChoice?: undefined } | { startFen?: undefined; openingChoice: OpeningChoice }
  ),
): SessionState {
  const { openingChoice } = opts;
  if (openingChoice && openingChoice.colour !== opts.userColour)
    throw new Error(`The opening ${openingChoice.id} is for the other colour.`);
  const moves = openingChoice ? [...openingChoice.moves] : [];
  return {
    version: SESSION_STATE_VERSION,
    startFen: opts.startFen ?? STANDARD_START,
    moves,
    userColour: opts.userColour,
    // A test game's opponent never levels up, so it never warns that it will (`easy`) either.
    config: { ...DEFAULT_CONFIG, ...opts.config, ...(opts.mode === "test" ? { levelUp: false } : {}) },
    lessons: [],
    modes: [],
    analysis: null,
    scores: [],
    mateLines: [],
    // The opening's moves were played before the engine was asked about any.
    bestLines: moves.map(() => null),
    resigned: false,
    line: 0,
    branches: [],
    rewinds: 0,
    takebacks: 0,
    undone: { loss: 0, judged: 0 },
    ...(openingChoice ? { openingChoice: { id: openingChoice.id, plies: openingChoice.moves.length } } : {}),
    ...(opts.mode === "test" ? { mode: "test" } : {}),
  };
}

export const isTestGame = (s: Pick<SessionState, "mode">): boolean => s.mode === "test";

/**
 * What a step of a game tells the player: nothing in a test game, whose lessons wait for the
 * review.
 */
const told = (s: SessionState, events: GameEvent[]): GameEvent[] => (isTestGame(s) ? [] : events);

// ------------------------------------------------------------------ helpers

export const gameOf = (s: Pick<SessionState, "startFen" | "moves">): Game => new Game(s.startFen, s.moves);

const pending = (s: SessionState, kind?: LessonKind): Lesson[] =>
  s.lessons.filter((l) => l.status === "pending" && (kind === undefined || l.kind === kind));

const resolve = (l: Lesson, status: LessonStatus, game: Game): void => {
  l.status = status;
  l.resolvedPly = game.ply;
};

const event = (kind: GameEventKind, lesson: Lesson): GameEvent => ({ kind, lessonId: lesson.id });

/**
 * Record the evaluation (user's side) of the position after the latest move, and the engine's
 * line (`pv`) from there if the evaluation is a mate still to be played.
 */
function recordScore(s: SessionState, score: number, pv: string[]): void {
  const index = s.moves.length - 1;
  if (index < 0) return;
  while (s.scores.length < index) s.scores.push(null);
  s.scores[index] = score;
  while (s.mateLines.length < index) s.mateLines.push(null);
  const balance = balanceOf(score);
  s.mateLines[index] = balance.kind === "mate" && balance.moves > 0 && pv.length ? pv : null;
}

/**
 * Record the engine's best move (`best`, from `fen`, the position before the latest move) and the
 * legal start of its line; null if the engine saw none.
 */
function recordBestLine(s: SessionState, fen: string, best: Candidate | undefined): void {
  const index = s.moves.length - 1;
  while (s.bestLines.length < index) s.bestLines.push(null);
  s.bestLines[index] = best ? bestLineOf(fen, best) : null;
}

/**
 * The engine's best move from `fen` as a save keeps it: its line's legal start, at most
 * BEST_LINE_PLIES; null if not even the move is legal.
 */
export function bestLineOf(fen: string, best: Candidate): BestLine | null {
  // The line starts with the move it is the line of, whatever a stale line says.
  const line = cleanLine(fen, best.pv[0] === best.move ? best.pv : [best.move], BEST_LINE_PLIES);
  return line.length ? { move: best.move, line, score: best.score } : null;
}

/**
 * The lesson the opponent is currently trying to demonstrate (the biggest pending one). Only
 * consequences: a missed chance (a missed mate among them) never levels the opponent up.
 */
function activeLesson(s: SessionState): Lesson | null {
  let best: Lesson | null = null;
  for (const l of pending(s, CONSEQUENCE)) {
    // One already bound for the review: another lesson was taught on its move.
    if (l.deferred) continue;
    if (!best || lessonGap(l) > lessonGap(best)) best = l;
  }
  return best;
}

async function analysis(s: SessionState, game: Game, engines: Engines): Promise<Candidate[]> {
  if (s.analysis?.fen !== game.fen) {
    const candidates = game.isGameOver()
      ? []
      : await engines.analyst.analyse(game.fen, {
          depth: s.config.analysisDepth,
          multipv: s.config.analysisMultipv,
        });
    s.analysis = { fen: game.fen, candidates };
  }
  // Only ever called on the user's turn, so the side to move's score is the user's.
  const best = s.analysis.candidates[0];
  if (best) recordScore(s, best.score, best.pv);
  return s.analysis.candidates;
}

// ------------------------------------------------------------------ turn flow

/** Whether the player can still take a missed chance, judged from the engine's best line now. */
function chanceStillOpen(lesson: Lesson, now: Candidate, fen: string, s: SessionState): boolean {
  if (lesson.source === "diagnosis") return chanceStillThere(lesson, now.score);
  // A rule's lesson is never a missed chance, so it never gets here.
  if (lesson.source === "rule") return true;
  // A missed mate has no feature to measure; startUserTurn leaves those to expire.
  if (lesson.feature === MATE_FEATURE) return true;
  const feat = FEATURES_BY_NAME[lesson.feature];
  const line = new Game(fen);
  for (const m of now.pv.slice(0, s.config.linePlies)) {
    if (!isLegal(line.chess, m)) break;
    line.push(m);
  }
  const nowBest = feat.measure(new Position(line.fen), s.userColour)[0];
  return (
    (nowBest - lesson.predicted) / feat.unit >= 0.5 * ((lesson.bestValue - lesson.predicted) / feat.unit)
  );
}

/**
 * Call when it's the user's turn. Checks whether missed chances have gone. `paced` is a live
 * game's one lesson at a time; the analysis of an imported game isn't (`analyseGame`).
 */
export async function startUserTurn(
  state: SessionState,
  engines: Engines,
  paced = true,
): Promise<StepResult> {
  const s = clone(state);
  const game = gameOf(s);
  const events: GameEvent[] = [];
  const cands = await analysis(s, game, engines);
  // A test game shows no lessons, so has none to pace.
  const oneAtATime = paced && !isTestGame(s);
  // One lesson at a time: a chance that went on the same move as another lesson was revealed
  // (the opponent's reply often does both), or along with another chance, goes to the review.
  let shown = s.lessons.some(
    (l) => l.line === s.line && l.status === "triggered" && !l.deferred && l.resolvedPly === game.ply,
  );
  for (const lesson of pending(s, MISSED_CHANCE)) {
    if (game.ply - lesson.ply > 2 * s.config.expiryMoves) {
      resolve(lesson, "expired", game);
      events.push(event("expired", lesson));
      continue;
    }
    if (lesson.source === "features" && lesson.feature === MATE_FEATURE) continue;
    const now = cands[0];
    if (now && chanceStillOpen(lesson, now, game.fen, s)) {
      lesson.chanceMove = now.move;
      continue;
    }
    resolve(lesson, "triggered", game);
    lesson.trigger = { kind: "chance_gone" };
    lesson.deferred = shown;
    events.push(event("chanceGone", lesson));
    if (!shown && oneAtATime) sendWaitingToReview(s, game, events);
    shown = true;
  }
  return { state: s, events: told(s, events) };
}

/** A missed mate is taken by any move that still forces mate, not only the engine's first. */
const keepsMate = (lesson: Lesson, userScore: number): boolean => {
  const balance = balanceOf(userScore);
  return (
    lesson.source === "diagnosis" &&
    lesson.mistake === "misses_mate" &&
    balance.kind === "mate" &&
    balance.winning
  );
};

export async function userMove(state: SessionState, move: string, engines: Engines): Promise<StepResult> {
  const s = clone(state);
  const game = gameOf(s);
  if (game.turn !== s.userColour) throw new Error("It is not the user's turn.");
  if (!isLegal(game.chess, move)) throw new Error(`Illegal move: ${move}`);
  const events: GameEvent[] = [];
  const fenBefore = game.fen;
  const cands = await analysis(s, game, engines);

  game.push(move);
  s.moves.push(move);
  recordBestLine(s, fenBefore, cands[0]);
  const after = game.isGameOver()
    ? []
    : await engines.analyst.analyse(game.fen, { depth: s.config.analysisDepth, multipv: 1 });
  const userScore = scoreAfter(game, after, s.userColour);
  recordScore(s, userScore, after[0]?.pv ?? []);

  // Did the user fix something before it was punished?
  for (const lesson of pending(s)) {
    if (lesson.kind === CONSEQUENCE && userScore >= lesson.bestScore - Math.floor(s.config.threshold / 2)) {
      resolve(lesson, "fixed", game);
      events.push(event("fixed", lesson));
    } else if (
      lesson.kind === MISSED_CHANCE &&
      (lesson.chanceMove === move || keepsMate(lesson, userScore))
    ) {
      resolve(lesson, "fixed", game);
      events.push(event("fixed", lesson));
    }
  }

  // A bad move that leaves material to be taken muddies the credit for older material lessons
  // even when it isn't taught itself (in a position already lost, say): whatever falls next
  // may be its fault, so those lessons go to the review.
  const best = cands[0];
  const posAfter = new Position(game.fen);
  const onBoard = material(posAfter, s.userColour) - material(posAfter, opposite(s.userColour));
  if (
    best &&
    best.score - userScore >= s.config.threshold &&
    settledBalance(game.fen, s.userColour) < onBoard - 0.5
  ) {
    for (const older of pending(s, CONSEQUENCE))
      if (awaitsMaterial(older)) resolve(older, "superseded", game);
  }

  // No lessons during the opening: a move into the book is never taught, not even asked about
  // (no diagnosis, no rules), and the game is judged from where it leaves the book
  // (architecture §5.1).
  if (engines.book && inBook(engines.book, s.startFen, game.fen)) {
    s.analysis = null;
    return { state: s, events: told(s, events) };
  }

  // The opponent's move before this one: taking back a piece they just took isn't a win.
  const lastOpp = s.moves.length >= 2 ? s.moves[s.moves.length - 2] : undefined;
  const previous =
    lastOpp === undefined ? null : { fen: new Game(s.startFen, s.moves.slice(0, -2)).fen, move: lastOpp };
  const dossier = await diagnose(
    engines.analyst,
    fenBefore,
    move,
    previous,
    s.config.disabledLessons,
    DIAGNOSE_CONFIG,
    {
      before: cands,
      after,
    },
  );
  if (dossier) {
    const lesson = lessonFromDossier(
      s.lessons.length + 1,
      s.line,
      dossier,
      { best: cands[0]?.score ?? userScore, user: userScore },
      s.config,
    );
    // Credit assignment: once a newer mistake waits for the same kind of event, we can no
    // longer tell which move caused what, so the older lesson goes to the review.
    for (const older of pending(s)) {
      if (older.source === "diagnosis" && older.awaits.kind === lesson.awaits.kind)
        resolve(older, "superseded", game);
    }
    s.lessons.push(lesson);
    events.push(event("created", lesson));
    if (s.config.easy && lesson.kind === CONSEQUENCE && s.config.levelUp) {
      events.push(event("warning", lesson));
    }
  }

  // The packs' rules, asked with the analysis the move has had already: no engine time, but
  // for a rule that fires advising a move that analysis didn't score (`advisedMove`).
  const reply = after[0]?.pv[0];
  // A move that ends the game has no reply to wait for: a mate is no habit to correct.
  const broken = game.isGameOver()
    ? []
    : engines.rules?.judge({
        start: s.startFen,
        moves: s.moves,
        eval: best
          ? { before: best.score, after: userScore, best: best.move, ...(reply ? { reply } : {}) }
          : null,
      });
  // One lesson a move: diagnosis's if it found one, else the first rule in the packs' order.
  // (Every rule on a move sees the same engine drop, so the drop can't choose between them.)
  // The others go to the review once the reply lands, as lessons revealed together do. So do
  // they all when the opponent is pursuing a lesson from earlier at least as big (concept §4): a rule's
  // lesson lands on the very next reply, and would cut that one short.
  const pursued = activeLesson(s);
  let taught =
    dossier !== null || (pursued !== null && lessonGap(pursued) >= (best?.score ?? userScore) - userScore);
  for (const rule of (broken ?? []).filter(
    (r) =>
      !s.config.disabledLessons.includes(r.rule) &&
      ruleLessons(s, r.rule) < (r.maxPerGame ?? s.config.lessonsPerRule),
  )) {
    // A rule that advises a move is taught with it, and only if the engine thinks it good.
    let better = best;
    if (rule.advice) {
      const advised = await advisedMove(s, engines, rule.advice, { fenBefore, cands, userScore });
      if (!advised) continue;
      better = advised;
    }
    const lesson = ruleLesson(s, rule, { fenBefore, move, game, best: better, after, userScore });
    lesson.deferred = taught;
    taught = true;
    s.lessons.push(lesson);
    events.push(event("created", lesson));
  }
  s.analysis = null;
  return { state: s, events: told(s, events) };
}

/** Lessons that wait for material to fall, which a newer material blunder muddies. */
const awaitsMaterial = (l: Lesson): boolean => {
  switch (l.source) {
    case "features":
      return l.feature === "material";
    case "diagnosis":
      return l.awaits.kind === "material";
    case "rule":
      return false;
  }
};

/**
 * How many lessons a rule has given this game, on any line: all but those whose move was
 * taken back or rewound before they counted.
 */
const ruleLessons = (s: SessionState, rule: string): number =>
  s.lessons.filter((l) => l.source === "rule" && l.rule === rule && l.status !== "rewound").length;

/**
 * The best of the moves a rule advises, if the engine rates it at most the rule's margin below
 * its best move and the player's move cost at least that margin against it; otherwise null, and
 * the rule isn't taught. One more search, among the advised moves only, unless the analysis
 * the move had already scored one of them.
 */
async function advisedMove(
  s: SessionState,
  engines: Engines,
  advice: NonNullable<FiredRule["advice"]>,
  m: { fenBefore: string; cands: Candidate[]; userScore: number },
): Promise<Candidate | null> {
  const best = m.cands[0];
  if (!best || advice.moves.length === 0) return null;
  const [advised] = m.cands.some((c) => advice.moves.includes(c.move))
    ? m.cands.filter((c) => advice.moves.includes(c.move))
    : await engines.analyst.analyse(m.fenBefore, {
        depth: s.config.analysisDepth,
        multipv: 1,
        moves: advice.moves,
      });
  if (!advised || !advice.moves.includes(advised.move)) return null;
  // A search among the advised moves alone can score one above the full search's best move (a
  // different search, not a better move): it is no better than the best, so cap it there.
  const score = Math.min(advised.score, best.score);
  const nearBest = best.score - score <= advice.margin;
  const costly = score - m.userScore >= advice.margin;
  return nearBest && costly ? { ...advised, score } : null;
}

/** A rule's lesson on the player's move, from the analysis `userMove` already has. */
function ruleLesson(
  s: SessionState,
  rule: FiredRule,
  m: {
    fenBefore: string;
    move: string;
    /** The game after the move. */
    game: Game;
    best: Candidate | undefined;
    after: Candidate[];
    userScore: number;
  },
): RuleLesson {
  return {
    source: "rule",
    id: s.lessons.length + 1,
    line: s.line,
    ply: plyOf(m.fenBefore),
    userColour: s.userColour,
    fenBefore: m.fenBefore,
    userMove: m.move,
    bestMove: m.best?.move ?? m.move,
    bestScore: m.best?.score ?? m.userScore,
    userScore: m.userScore,
    kind: CONSEQUENCE,
    userLine: [m.move, ...cleanLine(m.game.fen, m.after[0]?.pv ?? [], s.config.linePlies - 1)],
    bestLine: cleanLine(m.fenBefore, m.best?.pv ?? [m.move], s.config.linePlies),
    status: "pending",
    resolvedPly: null,
    trigger: null,
    deferred: false,
    revealed: false,
    chanceMove: null,
    rule: rule.rule,
    packVersion: rule.packVersion,
    squares: rule.squares,
    facts: rule.facts,
    text: rule.text,
    engine: rule.engine,
  };
}

export async function opponentMove(
  state: SessionState,
  engines: Engines,
): Promise<StepResult & { move: string; mode: OpponentMode }> {
  const s = clone(state);
  const game = gameOf(s);
  if (game.turn === s.userColour) throw new Error("It is the user's turn.");
  const active = s.config.levelUp ? activeLesson(s) : null;
  const { move, mode } = await chooseOpponentMove(game, active, engines, s.config);
  const events = replyPlayed(s, game, move, mode, !isTestGame(s));
  return { state: s, events: told(s, events), move, mode };
}

/**
 * The opponent's `move` is played in `s` (changed in place; `game` is its position): the
 * lessons it reveals are revealed. `mode` is how the opponent chose it, null if no bot did.
 * `paced`: one lesson at a time, as in a live game (`checkConsequences`).
 */
function replyPlayed(
  s: SessionState,
  game: Game,
  move: string,
  mode: OpponentMode | null,
  paced: boolean,
): GameEvent[] {
  const fenBeforeReply = game.fen;
  game.push(move);
  s.moves.push(move);
  while (s.modes.length < s.moves.length - 1) s.modes.push(null);
  s.modes[s.moves.length - 1] = mode;
  // The opponent's moves have no best line, but keep the list as long as the moves, so taking
  // a move back gives back exactly the state before it.
  while (s.bestLines.length < s.moves.length) s.bestLines.push(null);
  // A game over needs no engine to score; otherwise the user's next turn analyses it.
  if (game.isGameOver()) recordScore(s, scoreAfter(game, [], s.userColour), []);
  s.analysis = null;
  return checkConsequences(s, game, move, fenBeforeReply, paced);
}

/** Following and stopping a long analysis. */
export interface AnalysisProgress {
  /** After each move: how many of the game's moves (`total`) have been analysed. */
  onProgress?: (ply: number, total: number) => void;
  signal?: StopSignal;
}

/** An imported game's opponent: its moves were played already (`replyPlayed`), so it is never asked. */
const playedAlready = () =>
  Promise.reject(new Error("analyseGame asked the opponent, whose moves were played already."));
const PLAYED_ALREADY: Engine = { analyse: playedAlready, play: playedAlready };

/**
 * A game played elsewhere (imported), analysed as if the player had played it here: each of
 * the player's moves goes through `userMove` as in a live game, and the opponent's moves are
 * the ones really played, revealing the lessons they punish, so no bot ever moves. Not one
 * lesson at a time: a lesson still waiting when another is revealed stays waiting, as the real
 * opponent may punish it later. A lesson the opponent never punished, or not before it expired,
 * ends as one the player got away with. Returns the game finished
 * (`finish`), ready for the review and practice. `config` goes over the live game's, so a
 * caller with time to spare can analyse deeper. Throws, before asking the engine anything, if
 * the start position or a move isn't legal (docs/gardener/adr/0003-an-imported-game-is-replayed.md).
 * `progress.onProgress` hears after each move how many of the game's moves are analysed, and
 * once `progress.signal` is aborted it stops the engine's search and throws `AnalysisCancelled`.
 * It needs no opponent: the game's own moves are its moves.
 */
export async function analyseGame(
  played: { startFen: string; moves: readonly string[]; userColour: Colour },
  withoutOpponent: Omit<Engines, "opponent">,
  config?: Partial<TeachingConfig>,
  progress?: AnalysisProgress,
): Promise<SessionState> {
  if (!isGameFen(played.startFen)) throw new Error(`Illegal startFen: ${played.startFen}`);
  const check = new Game(played.startFen);
  played.moves.forEach((move, i) => {
    if (!isLegal(check.chess, move)) throw new Error(`Illegal move ${i + 1}: ${move}`);
    check.push(move);
  });
  const total = played.moves.length;
  const goOn = () => {
    if (progress?.signal?.aborted) throw new AnalysisCancelled();
  };
  const signal = progress?.signal;
  const { analyst } = withoutOpponent;
  const engines: Engines = {
    ...withoutOpponent,
    // Every search stops with the analysis, so Stop doesn't wait for the one under way.
    analyst: signal ? stoppedBy(analyst, signal) : analyst,
    opponent: PLAYED_ALREADY,
  };
  // The opponent was no bot: it never levelled up.
  let s = newSession({
    userColour: played.userColour,
    startFen: played.startFen,
    config: { ...config, levelUp: false },
  });
  for (const [i, move] of played.moves.entries()) {
    goOn();
    const game = gameOf(s);
    if (game.turn === s.userColour) {
      s = (await startUserTurn(s, engines, false)).state;
      s = (await userMove(s, move, engines)).state;
    } else {
      s = clone(s);
      replyPlayed(s, game, move, null, false);
    }
    progress?.onProgress?.(i + 1, total);
  }
  goOn();
  // As before the player's next move in a live game: a missed chance the last reply took is gone.
  if (isUserTurn(s) && !isGameOver(s)) s = (await startUserTurn(s, engines, false)).state;
  return finish(s);
}

function hasLanded(lesson: Lesson, game: Game, last: string): boolean {
  switch (lesson.source) {
    case "features":
      return consequenceLanded(lesson, game);
    case "diagnosis":
      return awaitedHappened(lesson, game, last);
    case "rule":
      // A rule's lesson waits for the opponent's reply, whatever it is.
      return true;
  }
}

function describeLanded(lesson: Lesson, game: Game, last: string, fenBefore: string): Trigger {
  switch (lesson.source) {
    case "features":
      return describeConsequence(lesson, game);
    case "diagnosis":
      return describeAwaited(lesson, game, last, fenBefore);
    case "rule":
      return describeReply(lesson, last, fenBefore);
  }
}

/**
 * Revealed after the opponent's `last` move (played from `fenBefore`). `paced`: a live game's
 * one lesson at a time. Unpaced (the analysis of an imported game, `analyseGame`), the lessons
 * still waiting stay pending once one is revealed; which lessons are bound for the review doesn't
 * change.
 */
function checkConsequences(
  s: SessionState,
  game: Game,
  last: string,
  fenBefore: string,
  paced: boolean,
): GameEvent[] {
  const events: GameEvent[] = [];
  const landed: Lesson[] = [];
  const byRecency = [...pending(s, CONSEQUENCE)].sort((a, b) => b.ply - a.ply);
  for (const lesson of byRecency) {
    const since = game.ply - lesson.ply;
    if (since < 2) continue; // need at least the opponent's reply
    if (hasLanded(lesson, game, last)) {
      landed.push(lesson);
    } else if (since > 2 * s.config.expiryMoves) {
      resolve(lesson, "expired", game);
      events.push(event("expired", lesson));
    }
  }
  // One lesson at a time: reveal the biggest, defer the rest to the review. One that lost to
  // another lesson on its own move is already bound for the review.
  landed.sort((a, b) => lessonGap(b) - lessonGap(a));
  let shown = false;
  for (const lesson of landed) {
    resolve(lesson, "triggered", game);
    lesson.trigger = describeLanded(lesson, game, last, fenBefore);
    lesson.deferred ||= shown;
    shown ||= !lesson.deferred;
    events.push(event("triggered", lesson));
  }
  if (shown && paced) sendWaitingToReview(s, game, events);
  return events;
}

/**
 * One lesson at a time (concept §4): once a lesson is shown, the opponent stops pursuing the
 * mistakes still waiting to be punished, so the next lesson doesn't land straight after it.
 * They go to the review as ones the player got away with.
 */
function sendWaitingToReview(s: SessionState, game: Game, events: GameEvent[]): void {
  for (const lesson of pending(s, CONSEQUENCE)) {
    resolve(lesson, "expired", game);
    events.push(event("expired", lesson));
  }
}

/** Game over: anything still pending becomes "you got away with it". */
export function finish(state: SessionState): SessionState {
  const s = clone(state);
  const game = gameOf(s);
  for (const lesson of pending(s)) resolve(lesson, "expired", game);
  return s;
}

/**
 * The player ends the game: a loss, then the review. A game already over by the rules (a
 * lesson can open on the move that ends it) keeps its real result.
 */
export function resign(state: SessionState): SessionState {
  const s = finish(state);
  s.resigned = !gameOf(s).isGameOver();
  return s;
}

/** How a finished game ended for the user. */
export type GameOutcome =
  | "won"
  | "drawn"
  | "lost"
  /**
   * Stopped early by a version that didn't record resigning, or a game played elsewhere whose
   * source doesn't say how it ended.
   */
  | "ended";

/** How a game played elsewhere ended for the player, as its source records it. */
export type RecordedResult = Exclude<GameOutcome, "ended">;

/** The board decides first; then the result a game played elsewhere records; then resigning. */
export function gameOutcome(
  s: Pick<SessionState, "startFen" | "moves" | "userColour" | "resigned" | "result">,
): GameOutcome {
  const game = gameOf(s);
  if (game.isCheckmate()) return game.turn === s.userColour ? "lost" : "won";
  if (game.isGameOver()) return "drawn";
  if (s.result) return s.result;
  return s.resigned ? "lost" : "ended";
}

/** A lesson being shown. Shaped like the contract's `RevealState`, which saves it with the game. */
export interface RevealState {
  lessonId: number;
}

/**
 * Show a lesson: the reveal opens on what its move caused and the lesson, and the lesson is
 * recorded as revealed during the game.
 */
export function openReveal(
  state: SessionState,
  lessonId: number,
): { state: SessionState; reveal: RevealState } {
  const s = clone(state);
  const lesson = s.lessons.find((l) => l.id === lessonId);
  if (lesson) lesson.revealed = true;
  return { state: s, reveal: { lessonId } };
}

export const isGameOver = (s: SessionState): boolean => gameOf(s).isGameOver();
export const isUserTurn = (s: SessionState): boolean => gameOf(s).turn === s.userColour;

/** How many of the user's own moves ago the lesson's move was (1 = their last move). */
export function userMovesAgo(s: SessionState, lesson: Lesson): number {
  return Math.max(1, Math.ceil((gameOf(s).ply - lesson.ply) / 2));
}

/** A line of play and its records, from the start position: the current line or a branch. */
export function lineOf(s: SessionState, line: number): Branch {
  if (line === s.line) return currentLine(s);
  const branch = s.branches.find((b) => b.id === line);
  if (!branch) throw new Error(`No line ${line}`);
  return branch;
}

/**
 * The moves actually played from a lesson's mistake (included) up to when it was resolved
 * (revealed, fixed or expired), or up to now if it's still pending. Capped at `maxPlies`.
 * A lesson on a line the game has left behind reads that line's moves.
 */
export function playedLine(s: SessionState, lesson: Lesson, maxPlies = 16): string[] {
  const { moves } = lineOf(s, lesson.line);
  const start = lesson.ply - plyOf(s.startFen);
  const end = (lesson.resolvedPly ?? plyOf(s.startFen) + moves.length) - plyOf(s.startFen);
  return moves.slice(start, Math.min(end, start + maxPlies, moves.length));
}
