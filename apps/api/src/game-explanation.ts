/**
 * A game's explanation (D18): the coach's explanation of each lesson that has none (an
 * imported game's lessons were never revealed, so never got one), and coach's notes on the
 * player's worst moves that no lesson covers. Lessons go through the same prompts and guardrail
 * as at the reveal (explain.ts). A note is riskier, as no lesson's facts stand behind it: the
 * coach gets only what the game saved (the evaluations the move's verdict compares, or for a game
 * saved before best lines those before and after the move, which the server can't check and never
 * computes, having no engine (D4), and the moves really played), and a note that names a move or
 * square the position doesn't have is dropped.
 */

import { CoachNotePartsSchema, type CoachNote, type CoachNoteParts } from "@chess-teacher/contract";
import {
  balanceOf,
  cleanLine,
  diagnosisFacts,
  facts,
  fullmoveOf,
  Game,
  playedLine,
  plyOf,
  reviewLessons,
  sanOf,
  shownLoss,
  variationSan,
  winChance,
  type BestLine,
  type Lesson,
  type SessionState,
} from "@chess-teacher/core";
import type { Locale } from "@chess-teacher/lesson-text";
import {
  callModel,
  explainDiagnosis,
  explainLesson,
  inLanguage,
  inventedSquares,
  occupied,
  PROMPT_VERSION,
  type ExplanationResult,
  type ModelCallLog,
  type ModelResult,
} from "./explain.ts";
import type { CallRecorder } from "./llm-calls.ts";
import type { LlmClient } from "./llm-provider.ts";

/**
 * 1: the first coach's notes. 2: a note on a move with a best line quotes its verdict's figures.
 * Stamped on a game's explanation when it is written, and read by nothing: it is the version
 * current at that write, not which prompt wrote each note, as a regeneration keeps the notes it
 * couldn't write again (`mergeExplanation`) and an old save's notes use the unchanged prompt.
 * Lessons are written with explain.ts's prompts (`PROMPT_VERSION`).
 */
export const NOTE_PROMPT_VERSION = 2;

/**
 * Bounds on one game's explanation, so one request has a bounded cost: at most this many
 * lessons and notes, each one call to the model.
 */
const GAME_EXPLANATION_LIMITS = { lessons: 8, notes: 5 } as const;

/**
 * A move gets a note when it cost at least this much: centipawns (a mate counted as
 * `LOSS_CAP_CP`) and winning chances, in percentage points. Both, so a move that leaves a won
 * game still won isn't noted for the pawns it gave back.
 */
const NOTE_MIN_LOSS_CP = 150;
const NOTE_MIN_WIN_DROP = 10;
const LOSS_CAP_CP = 1000;
/** The real moves the coach sees from the noted move on (included). */
const NOTE_PLIES = 6;
/** The longest saved mating line the coach sees. */
const MATE_LINE_PLIES = 8;

/** What note selection reads of a game. */
export type NotedGame = Pick<
  SessionState,
  "startFen" | "moves" | "userColour" | "line" | "scores" | "mateLines" | "bestLines"
> & { lessons: readonly Pick<Lesson, "ply" | "line">[] };

/**
 * What a note's figures compare the evaluation after the move with: the engine's best move's
 * (`bestLines`), as the move's verdict does, or the evaluation before the move.
 */
export type NoteBasis = { kind: "bestLine"; score: number } | { kind: "scores" };

/** A move that may get a note: its index in the game's moves, and the evaluations either side. */
export interface NoteCandidate {
  moveIndex: number;
  move: string;
  /** The player's evaluation before the move and after it (`SessionState.scores`), which pick it. */
  before: number;
  after: number;
  basis: NoteBasis;
}

const capped = (score: number) => Math.max(-LOSS_CAP_CP, Math.min(LOSS_CAP_CP, score));
const lossOf = (c: NoteCandidate) => capped(c.before) - capped(c.after);

/**
 * What a note on `move` compares, so one move has one number (UX-117): its best line's score, as
 * its verdict does (`moveVerdicts`). Not where the best line gives fewer winning chances than the
 * move played: a save's best lines are the client's (D4), and such a line measures no loss. Then,
 * and in a game saved before best lines, the evaluation before the move, so a later check on the
 * device (`checkMove`) can show another figure than the note.
 */
function basisOf(best: BestLine | null, after: number): NoteBasis {
  return best !== null && winChance(best.score) >= winChance(after)
    ? { kind: "bestLine", score: best.score }
    : { kind: "scores" };
}

/**
 * The player's moves on the line being played that lost the most, with no lesson on them: at
 * most `max`, the biggest losses, in the order they were played. Only where the game saved an
 * evaluation on both sides of the move. Picked by those evaluations alone, as a game saved before
 * best lines has nothing else, except that a move the save's best line says was the engine's own
 * choice is never noted (William's decision): its verdict calls it best, and a note saying it cost
 * winning chances would contradict the list.
 */
export function noteCandidates(
  game: NotedGame,
  max: number = GAME_EXPLANATION_LIMITS.notes,
): NoteCandidate[] {
  const start = plyOf(game.startFen);
  const taught = new Set(game.lessons.filter((l) => l.line === game.line).map((l) => l.ply - start));
  // White moves at even plies.
  const players = game.userColour === "w" ? 0 : 1;
  const found: NoteCandidate[] = [];
  game.moves.forEach((move, i) => {
    if ((start + i) % 2 !== players || taught.has(i)) return;
    const before = game.scores[i - 1];
    const after = game.scores[i];
    if (before === undefined || before === null || after === undefined || after === null) return;
    const best = game.bestLines[i] ?? null;
    if (best?.move === move) return;
    const candidate = { moveIndex: i, move, before, after, basis: basisOf(best, after) };
    if (lossOf(candidate) >= NOTE_MIN_LOSS_CP && winChance(before) - winChance(after) >= NOTE_MIN_WIN_DROP)
      found.push(candidate);
  });
  return found
    .sort((a, b) => lossOf(b) - lossOf(a) || a.moveIndex - b.moveIndex)
    .slice(0, max)
    .sort((a, b) => a.moveIndex - b.moveIndex);
}

/** An evaluation from the player's side, in words for the prompt. */
function evaluation(score: number): string {
  const b = balanceOf(score);
  if (b.kind === "mate") {
    // A save's scores are the client's (D4): a score past any real mate gives no count worth saying.
    if (Math.abs(b.moves) > 100) return `${b.winning ? "the student" : "the opponent"} has a forced mate`;
    if (b.moves === 0) return b.winning ? "the student has checkmated" : "the student is checkmated";
    return `${b.winning ? "the student" : "the opponent"} can force mate in ${b.moves}`;
  }
  const pawns = Number(Math.abs(b.pawns).toFixed(1));
  if (pawns === 0) return "level";
  return `the student is ${pawns} ${pawns === 1 ? "pawn" : "pawns"} ${b.pawns > 0 ? "ahead" : "behind"}`;
}

/**
 * A note's facts as the model sees them, worded in en-GB, what its figures compare, and the
 * positions either side of the move.
 */
export interface NoteFacts {
  prompt: ReturnType<typeof notePrompt>;
  basis: NoteBasis["kind"];
  fenBefore: string;
  fenAfter: string;
}

function notePrompt(game: NotedGame, c: NoteCandidate, fenBefore: string, fenAfter: string) {
  // A saved mating line is the client's: only its legal start is used.
  const mateLine = (index: number, fen: string) => {
    const line = cleanLine(fen, game.mateLines[index] ?? [], MATE_LINE_PLIES);
    return line.length ? variationSan(fen, line) : null;
  };
  const played = {
    move_played: sanOf(fenBefore, c.move),
    move_number: fullmoveOf(fenBefore),
    player_colour: game.userColour === "w" ? "White" : "Black",
    position_before_the_move: fenBefore,
  };
  const real = variationSan(fenBefore, game.moves.slice(c.moveIndex, c.moveIndex + NOTE_PLIES));
  if (c.basis.kind === "bestLine") {
    // The verdict's figures, and words from the same score: the saved mating line before the
    // move is another search's, and would start with the best move, which no note names.
    const shown = shownLoss(winChance(c.basis.score), winChance(c.after));
    return {
      ...played,
      evaluation_with_the_engines_best_move: evaluation(c.basis.score),
      evaluation_after_the_move: evaluation(c.after),
      winning_chances: `${shown.before}% with the engine's best move, ${shown.after}% after the move played: ${shown.points} ${shown.points === 1 ? "point" : "points"} lost`,
      moves_played_in_the_game: real,
      predicted_mate_after_the_move: mateLine(c.moveIndex, fenAfter),
    };
  }
  const chances = (score: number) => Math.round(winChance(score));
  return {
    ...played,
    evaluation_before_the_move: evaluation(c.before),
    evaluation_after_the_move: evaluation(c.after),
    winning_chances: `${chances(c.before)}% before the move, ${chances(c.after)}% after it`,
    moves_played_in_the_game: real,
    predicted_mate_before_the_move: mateLine(c.moveIndex - 1, fenBefore),
    predicted_mate_after_the_move: mateLine(c.moveIndex, fenAfter),
  };
}

export function noteFacts(game: NotedGame, c: NoteCandidate): NoteFacts {
  const replay = new Game(game.startFen, game.moves.slice(0, c.moveIndex));
  const fenBefore = replay.fen;
  replay.push(c.move);
  const fenAfter = replay.fen;
  return { prompt: notePrompt(game, c, fenBefore, fenAfter), basis: c.basis.kind, fenBefore, fenAfter };
}

/**
 * A move in SAN, as a coach would write one in text: castling with letters or zeros, and a
 * piece's move with its letter in either case. A pawn's move is a square, checked as one.
 */
const SAN =
  /\b(?:[O0]-[O0](?:-[O0])?|[KQRBNkqrbn][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8](?:=[QRBN])?|[a-h][1-8]=[QRBN])[+#]?/g;
/** A move as written, without what doesn't change which move it is. */
const bare = (san: string) => san.replace(/[x+#]/g, "").replace(/0/g, "O");
/** The moves a move as written can be: "bxc5" is a pawn's capture, or a bishop's. */
const readings = (san: string) => {
  const piece = san.charAt(0);
  return /[kqrbn]/.test(piece) ? [san, piece.toUpperCase() + san.slice(1)] : [san];
};
/** The en passant square a FEN gives, if any. */
const enPassant = (fen: string) => fen.split(" ")[3] ?? "-";

/**
 * Whether a note says only what the position allows: every square it names is in the facts or
 * has a piece on it, before or after the move; every move it names is in the facts, or legal
 * before or after the move. Says what's wrong, or null.
 */
export function checkNote(note: CoachNoteParts, f: NoteFacts): string | null {
  const said = `${note.headline} ${note.note}`;
  // The position's FEN can spell a square ("/b7/") or look like a move ("/Bb5"): only the
  // facts' other fields, and the board itself, count.
  const told = JSON.stringify({ ...f.prompt, position_before_the_move: null });
  const squares = inventedSquares(
    said,
    [
      told,
      ...occupied(f.fenBefore),
      ...occupied(f.fenAfter),
      enPassant(f.fenBefore),
      enPassant(f.fenAfter),
    ].join(" "),
  );
  if (squares) return squares;
  const known = new Set(
    [
      ...(told.match(SAN) ?? []),
      ...new Game(f.fenBefore).chess.moves(),
      ...new Game(f.fenAfter).chess.moves(),
    ].map(bare),
  );
  const invented = [...new Set(said.match(SAN) ?? [])].filter(
    (m) => !readings(m).some((r) => known.has(bare(r))),
  );
  return invented.length ? `moves not in the position: ${invented.join(", ")}` : null;
}

const NOTE_COACH = `You are a friendly chess coach. Your student knows how the pieces move but \
not the strategy (rated about 600 to 1400). You will receive one of their moves from a finished \
game,`;

const NOTE_REAL_MOVES = `- "moves_played_in_the_game" are the real moves, starting with \
"move_played": describe them as events in the game.`;

const NOTE_PARTS = `Fill in two short parts:
- "headline": what the move did, in at most 10 words. No move sequences.
- "note": 1–2 sentences, at most 45 words.
Do not mention any move or square that isn't in the facts or on the board. Mention at most one \
short sequence of up to three moves. Plain text in each part: no markdown.`;

/** The instructions for a note, by what its figures compare (`NoteBasis`). */
const NOTE_PROMPTS: Record<NoteBasis["kind"], string> = {
  bestLine: `${NOTE_COACH} the position it was played from, and what a chess engine measured \
during the game: the evaluation and the student's winning chances the engine's best move would \
have given, those after the move played, and the points of winning chances lost between them. \
Every fact is correct. No lesson covers this move, so you are writing a short note on it, not a \
lesson.

${NOTE_REAL_MOVES}
- "predicted_mate_after_the_move", when present, is the engine's prediction: any of its moves \
that isn't in the real game has NOT happened, so describe it conditionally.
- "evaluation_with_the_engines_best_move" and the first figure of "winning_chances" are what the \
student would have had after the engine's best move, to compare with the move played. The best \
move itself is not given. Don't name or guess it, and don't claim a reason the facts don't show: \
say what the move cost and, only if the moves played show it plainly, what it allowed.
- A small loss is not a blunder: under 10 points lost, say plainly that the move cost a little, \
don't call it bad, and never invent a reason for it.

${NOTE_PARTS}`,
  scores: `${NOTE_COACH} the position before it, and what a chess engine measured during the \
game: how the evaluation and the student's winning chances changed with the move. Every fact is \
correct. No lesson covers this move, so you are writing a short note on it, not a lesson.

${NOTE_REAL_MOVES}
- "predicted_mate_before_the_move" and "predicted_mate_after_the_move", when present, are the \
engine's predictions: any of their moves that isn't in the real game has NOT happened, so \
describe it conditionally.
- No better move is given. Don't name one, and don't claim a reason the facts don't show: say \
what the move cost and, only if the moves played show it plainly, what it allowed.

${NOTE_PARTS}`,
};

const NOTE_SCHEMA = {
  type: "object",
  properties: { headline: { type: "string" }, note: { type: "string" } },
  required: ["headline", "note"],
  additionalProperties: false,
};

function parseNote(raw: string): CoachNoteParts | null {
  try {
    const note = CoachNotePartsSchema.safeParse(JSON.parse(raw));
    return note.success ? note.data : null;
  } catch {
    return null;
  }
}

async function explainNote(
  client: LlmClient,
  model: string,
  f: NoteFacts,
  locale: Locale,
  log: ModelCallLog | null,
): Promise<ModelResult<CoachNoteParts>> {
  return callModel(
    client,
    model,
    inLanguage(NOTE_PROMPTS[f.basis], locale),
    `Facts about the move:\n${JSON.stringify(f.prompt, null, 2)}`,
    NOTE_SCHEMA,
    parseNote,
    (note) => checkNote(note, f),
    log,
  );
}

/** A lesson the coach can explain: a rule's lesson is taught in its pack's own words. */
type CoachedLesson = Exclude<Lesson, { source: "rule" }>;

/**
 * The lessons a game's explanation explains: the ones the review shows, but a rule's, without
 * an explanation of their own (`explained`), at most `max`, in the order they were made.
 */
function lessonsToExplain(
  state: SessionState,
  explained: ReadonlySet<number>,
  max: number = GAME_EXPLANATION_LIMITS.lessons,
): CoachedLesson[] {
  return reviewLessons(state)
    .filter((l): l is CoachedLesson => l.source !== "rule" && !explained.has(l.id))
    .slice(0, max);
}

/**
 * A lesson's explanation, as at its reveal, from its saved facts and the moves played since: the
 * call to make, or null when the saved facts don't read.
 */
function savedLessonCall(
  client: LlmClient,
  model: string,
  state: SessionState,
  lesson: CoachedLesson,
  locale: Locale,
  log: ModelCallLog | null,
): (() => Promise<ExplanationResult>) | null {
  try {
    const soFar = {
      movesPlayed: variationSan(lesson.fenBefore, playedLine(state, lesson)),
      trigger: lesson.trigger,
    };
    if (lesson.source === "features") {
      const f = facts(lesson);
      return () => explainLesson(client, model, f, soFar, locale, log);
    }
    const f = diagnosisFacts(lesson);
    return () => explainDiagnosis(client, model, f, soFar, state.config.disabledLessons, locale, log);
  } catch {
    return null;
  }
}

/** A note's call to make, or null when the saved moves don't replay to it. */
function noteCall(
  client: LlmClient,
  model: string,
  state: SessionState,
  c: NoteCandidate,
  locale: Locale,
  log: ModelCallLog | null,
): (() => Promise<ModelResult<CoachNoteParts>>) | null {
  try {
    const f = noteFacts(state, c);
    return () => explainNote(client, model, f, locale, log);
  } catch {
    return null;
  }
}

/** What one game's explanation wrote, and what it cost. */
export interface GameExplanationRun {
  lessons: { lessonId: number; parts: NonNullable<ExplanationResult["parts"]> }[];
  notes: CoachNote[];
  /** What it asked the model to write, whether or not it was written. */
  tried: { lessonIds: number[]; notes: Pick<CoachNote, "moveIndex" | "move">[] };
  /** Calls to the model, and how many answered with something kept. */
  attempted: number;
  succeeded: number;
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  /** Why each call that failed did, for the record. */
  errors: string[];
}

/**
 * Writes a game's explanation: its lessons and notes at once, each a call to the model. One that
 * fails, or fails a check, is left out; a lesson whose saved facts don't read is skipped. Each
 * call is reported to `calls`, for an operator on DEBUG_USER_IDS.
 */
export async function explainGame(
  client: LlmClient,
  model: string,
  state: SessionState,
  explained: ReadonlySet<number>,
  locale: Locale,
  calls: CallRecorder["log"] | null,
): Promise<GameExplanationRun> {
  // Saved facts that don't read are skipped before any call, as the lesson's own route refuses them.
  const lessons = lessonsToExplain(state, explained).flatMap((lesson) => {
    const log =
      calls?.({
        kind: "game_explanation",
        lessonId: lesson.id,
        ply: lesson.ply,
        promptVersion: PROMPT_VERSION,
      }) ?? null;
    const call = savedLessonCall(client, model, state, lesson, locale, log);
    return call ? [{ lesson, call }] : [];
  });
  const start = plyOf(state.startFen);
  const notes = noteCandidates(state).flatMap((candidate) => {
    const log =
      calls?.({
        kind: "coach_note",
        lessonId: null,
        ply: start + candidate.moveIndex,
        promptVersion: NOTE_PROMPT_VERSION,
      }) ?? null;
    const call = noteCall(client, model, state, candidate, locale, log);
    return call ? [{ candidate, call }] : [];
  });
  // Anything else that throws is a call that failed, not one that wasn't made.
  const settle = async <T>(
    call: () => Promise<T>,
  ): Promise<T | { status: "error"; model: string; error: string }> => {
    try {
      return await call();
    } catch (err) {
      console.error(err);
      return { status: "error", model, error: err instanceof Error ? err.message : String(err) };
    }
  };
  const [lessonResults, noteResults] = await Promise.all([
    Promise.all(lessons.map((l) => settle(l.call))),
    Promise.all(notes.map((n) => settle(n.call))),
  ]);
  const run: GameExplanationRun = {
    lessons: [],
    notes: [],
    tried: {
      lessonIds: lessons.map((l) => l.lesson.id),
      notes: notes.map(({ candidate: c }) => ({ moveIndex: c.moveIndex, move: c.move })),
    },
    attempted: 0,
    succeeded: 0,
    model,
    inputTokens: 0,
    outputTokens: 0,
    costUsd: 0,
    errors: [],
  };
  const tally = (r: Omit<ModelResult<unknown>, "value">) => {
    run.attempted += 1;
    run.model = r.model;
    run.inputTokens += r.inputTokens ?? 0;
    run.outputTokens += r.outputTokens ?? 0;
    run.costUsd += r.costUsd ?? 0;
    if (r.status === "ready") run.succeeded += 1;
    else run.errors.push(r.error ?? r.status);
  };
  lessonResults.forEach((r, i) => {
    const lesson = lessons[i]?.lesson;
    if (!lesson) return;
    tally(r);
    if (r.status === "ready" && "parts" in r && r.parts)
      run.lessons.push({ lessonId: lesson.id, parts: r.parts });
  });
  noteResults.forEach((r, i) => {
    const c = notes[i]?.candidate;
    if (!c) return;
    tally(r);
    if (r.status === "ready" && "value" in r && r.value)
      run.notes.push({ moveIndex: c.moveIndex, move: c.move, ...r.value });
  });
  return run;
}

/**
 * A game's explanation written again: what this run wrote, and for each part it tried but
 * couldn't write, the one written before, so a regeneration that partly fails loses nothing.
 */
export function mergeExplanation(
  previous: Pick<GameExplanationRun, "lessons" | "notes">,
  run: GameExplanationRun,
): Pick<GameExplanationRun, "lessons" | "notes"> {
  const sameNote = (a: Pick<CoachNote, "moveIndex" | "move">) => (b: Pick<CoachNote, "moveIndex" | "move">) =>
    a.moveIndex === b.moveIndex && a.move === b.move;
  return {
    lessons: run.tried.lessonIds.flatMap((id) => {
      const lesson =
        run.lessons.find((l) => l.lessonId === id) ?? previous.lessons.find((l) => l.lessonId === id);
      return lesson ? [lesson] : [];
    }),
    notes: run.tried.notes.flatMap((tried) => {
      const note = run.notes.find(sameNote(tried)) ?? previous.notes.find(sameNote(tried));
      return note ? [note] : [];
    }),
  };
}
