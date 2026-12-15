import type { GameDebugResponse, LlmCall } from "@chess-teacher/contract";
import { describe, expect, it } from "vitest";
import { debugEntries, debugText, NO_LLM_CALL } from "../src/lib/debug-sheet.ts";

const GAME_ID = "6b1f6f4e-1c5c-4a51-9d55-0a2b8f6b2c11";

const call = (fields: Partial<LlmCall>): LlmCall => ({
  id: "0b6c1a52-8f0e-4b8e-9a43-3f1c2d9e7a10",
  kind: "diagnosis_explanation",
  lessonId: 1,
  ply: 4,
  model: "claude-opus-5-5",
  promptVersion: 6,
  system: "You are a friendly chess coach.",
  prompt: 'Facts about the mistake:\n{"move_played": "Bc4"}',
  reply: '{"headline": "The bishop on c4 hung"}',
  status: "rejected",
  error: "invented squares: c4",
  inputTokens: 400,
  outputTokens: 150,
  durationMs: 1234,
  createdAt: "2026-12-15T10:00:00.000Z",
  ...fields,
});

const sheet = (fields: Partial<GameDebugResponse> = {}): GameDebugResponse => ({
  game: {
    id: GAME_ID,
    source: "played",
    mode: "standard",
    finished: false,
    opponentRating: 1100,
    userColour: "w",
    startFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    moves: ["e2e4", "e7e5", "f1c4", "b8c6", "d1h5"],
    san: ["e4", "e5", "Bc4", "Nc6", "Qh5"],
    revealLessonId: 1,
    stateVersion: 6,
    createdAt: "2026-12-15T09:58:00.000Z",
    updatedAt: "2026-12-15T10:01:00.000Z",
  },
  lessons: [
    {
      id: 1,
      ply: 4,
      line: 0,
      source: "diagnosis",
      kind: "consequence",
      status: "revealed",
      move: "Qh5",
      mistake: "loses_material",
      concept: "loose_pieces",
      principle: null,
      claims: ["The queen on h5 can be attacked."],
      winBefore: 55,
      winAfter: 20,
    },
    {
      id: 2,
      ply: 2,
      line: 0,
      source: "rule",
      kind: "consequence",
      status: "pending",
      move: "Bc4",
      mistake: null,
      concept: null,
      principle: "basics/develop",
      claims: [],
      winBefore: null,
      winAfter: null,
    },
  ],
  explanations: [
    {
      lessonId: 1,
      status: "ready",
      model: "claude-opus-5-5",
      promptVersion: 6,
      locale: "en-GB",
      error: null,
      attempts: 2,
      inputTokens: 400,
      outputTokens: 150,
      text: '{"headline":"Your queen came out early"}',
      updatedAt: "2026-12-15T10:00:05.000Z",
    },
  ],
  gameExplanation: null,
  calls: [
    call({ id: "a", status: "ready", error: null, createdAt: "2026-12-15T10:00:05.000Z" }),
    call({ id: "b", reply: "Sorry, I can't." }),
  ],
  ...fields,
});

describe("the debug sheet's entries", () => {
  it("lists lessons and calls newest first, a lesson's calls after it, newest first", () => {
    expect(debugEntries(sheet()).map((e) => e.key)).toEqual(["lesson:1", "call:a", "call:b", "lesson:2"]);
  });

  it("says a lesson with no call to the model was taught in deterministic text", () => {
    const [lesson1, , , lesson2] = debugEntries(sheet());
    expect(lesson2!.body).toContain(NO_LLM_CALL);
    expect(lesson1!.body).not.toContain(NO_LLM_CALL);
    expect(lesson1!.body).toContain("loses_material");
    expect(lesson1!.body).toContain("The queen on h5 can be attacked.");
    expect(lesson1!.body).toContain("55% -> 20%");
  });

  it("shows a call's outcome on the sheet, and keeps its prompt and reply for its disclosure and its copy", () => {
    const rejected = debugEntries(sheet()).find((e) => e.key === "call:b")!;
    expect(rejected.body).toContain("rejected");
    expect(rejected.body).toContain("invented squares: c4");
    expect(rejected.body).toContain("1234 ms");
    expect(rejected.body).not.toContain("Facts about the mistake");
    expect(rejected.exchange).toEqual({
      system: "You are a friendly chess coach.",
      prompt: 'Facts about the mistake:\n{"move_played": "Bc4"}',
      reply: "Sorry, I can't.",
    });
    expect(rejected.text).toContain("Facts about the mistake");
    expect(rejected.text).toContain("Sorry, I can't.");
  });
});

describe("Copy all", () => {
  it("copies a header, the game and every entry in full", () => {
    const text = debugText(sheet(), new Date("2026-12-15T10:02:00.000Z"));
    expect(text).toContain(`game: ${GAME_ID}`);
    expect(text).toContain("copied: 2026-12-15T10:02:00.000Z");
    expect(text).toContain("1. e4 e5 2. Bc4 Nc6 3. Qh5");
    expect(text).toContain("You are a friendly chess coach.");
    expect(text).toContain("Sorry, I can't.");
    expect(text).toContain(NO_LLM_CALL);
    // Newest first, as on the sheet.
    expect(text.indexOf("Lesson 1")).toBeLessThan(text.indexOf("Lesson 2"));
  });

  it("numbers Black's first move from a position as Black's", () => {
    const blackToMove = sheet({
      game: {
        ...sheet().game,
        startFen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
        moves: ["e7e5"],
        san: ["e5"],
      },
    });
    expect(debugText(blackToMove, new Date())).toContain("1... e5");
  });

  it("says when the game has its explanation, with its notes", () => {
    const text = debugText(
      sheet({
        gameExplanation: {
          status: "ready",
          model: "claude-opus-5-5",
          promptVersion: 6,
          notePromptVersion: 2,
          locale: "en-GB",
          error: "invented squares: a3",
          attempts: 1,
          inputTokens: 900,
          outputTokens: 300,
          text: '{"lessons":[],"notes":[{"moveIndex":4}]}',
          updatedAt: "2026-12-15T10:05:00.000Z",
        },
      }),
      new Date(),
    );
    expect(text).toContain("invented squares: a3");
    expect(text).toContain('"notes":[{"moveIndex":4}]');
  });
});
