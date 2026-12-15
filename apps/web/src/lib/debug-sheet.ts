/**
 * A game's debug sheet (`GET /games/{id}/debug`) as text, for an operator on DEBUG_USER_IDS to
 * read on the sheet and paste to an assistant. It is a transcript of data, like the prompts it
 * quotes, so it is written in English whatever the app's locale: the sheet's controls are the
 * catalogue's (UX-32).
 */

import type { GameDebugResponse, LlmCall } from "@chess-teacher/contract";
import { writeClipboard, type ClipboardDeps } from "./game-actions.ts";

/** What a lesson with no call to the model shows: its text came from the catalogue or its pack. */
export const NO_LLM_CALL = "no LLM call (deterministic text)";

/** One lesson or call on the sheet. */
export interface DebugEntry {
  key: string;
  title: string;
  /** Its fields, one per line: what the sheet shows of it. */
  body: string;
  /** A call's prompt and the model's reply as it came, shown when asked for. */
  exchange: Pick<LlmCall, "system" | "prompt" | "reply"> | null;
  /** All of it, as its Copy copies it. */
  text: string;
}

type Lesson = GameDebugResponse["lessons"][number];

const orNone = (value: string | number | null) => (value === null ? "-" : String(value));

const tokens = (input: number | null, output: number | null) =>
  `tokens ${orNone(input)} in / ${orNone(output)} out`;

function lessonEntry(sheet: GameDebugResponse, lesson: Lesson): DebugEntry {
  const explanation = sheet.explanations.find((e) => e.lessonId === lesson.id) ?? null;
  const called = sheet.calls.some((c) => c.lessonId === lesson.id);
  const lines = [
    `source: ${lesson.source} | kind: ${lesson.kind} | status: ${lesson.status} | line ${lesson.line}`,
    ...(lesson.mistake !== null || lesson.concept !== null
      ? [`mistake: ${orNone(lesson.mistake)} | concept: ${orNone(lesson.concept)}`]
      : []),
    ...(lesson.principle !== null ? [`principle: ${lesson.principle}`] : []),
    ...(lesson.winBefore !== null && lesson.winAfter !== null
      ? [`winning chances: ${lesson.winBefore}% -> ${lesson.winAfter}%`]
      : []),
    ...(lesson.claims.length ? ["claims:", ...lesson.claims.map((c) => `- ${c}`)] : []),
    ...(explanation
      ? [
          `explanation: ${explanation.status} | ${orNone(explanation.model)} | prompt v${explanation.promptVersion} | ` +
            `${explanation.locale} | attempts ${explanation.attempts} | ` +
            tokens(explanation.inputTokens, explanation.outputTokens),
          ...(explanation.error !== null ? [`explanation error: ${explanation.error}`] : []),
          ...(explanation.text !== null ? [`explanation text: ${explanation.text}`] : []),
        ]
      : []),
    // An explanation saved before its calls were kept had a call all the same.
    ...(explanation || called ? [] : [`AI text: ${NO_LLM_CALL}`]),
  ];
  const title = `Lesson ${lesson.id}, ply ${lesson.ply}: ${lesson.move}`;
  const body = lines.join("\n");
  return { key: `lesson:${lesson.id}`, title, body, exchange: null, text: `## ${title}\n${body}` };
}

type Exchange = NonNullable<DebugEntry["exchange"]>;

/** A call's entry as copied, with its system prompt as `system` gives it. */
const callText = (title: string, body: string, exchange: Exchange, system: string) =>
  [
    `## ${title}`,
    body,
    "### system",
    system,
    "### prompt",
    exchange.prompt,
    "### reply",
    exchange.reply ?? "(none)",
  ].join("\n");

function callEntry(call: LlmCall): DebugEntry {
  const about = [
    call.lessonId !== null ? `lesson ${call.lessonId}` : null,
    call.ply !== null ? `ply ${call.ply}` : null,
  ].filter((part) => part !== null);
  const title = `LLM call: ${call.kind}${about.length ? `, ${about.join(", ")}` : ""}`;
  const body = [
    `status: ${call.status}${call.error !== null ? ` | error: ${call.error}` : ""}`,
    `${call.model} | prompt v${call.promptVersion} | ${tokens(call.inputTokens, call.outputTokens)} | ${call.durationMs} ms`,
    `at: ${call.createdAt}`,
  ].join("\n");
  const exchange = { system: call.system, prompt: call.prompt, reply: call.reply };
  return {
    key: `call:${call.id}`,
    title,
    body,
    exchange,
    text: callText(title, body, exchange, call.system),
  };
}

/**
 * The sheet's lessons and calls, newest first by the move they are about; a lesson comes before
 * the calls made for it, which come newest first.
 */
export function debugEntries(sheet: GameDebugResponse): DebugEntry[] {
  const items = [
    ...sheet.lessons.map((l) => ({ ply: l.ply, rank: 0, at: "", entry: lessonEntry(sheet, l) })),
    ...sheet.calls.map((c) => ({
      // A lesson's call is placed with its lesson.
      ply: sheet.lessons.find((l) => l.id === c.lessonId)?.ply ?? c.ply ?? Number.MAX_SAFE_INTEGER,
      rank: 1,
      at: c.createdAt,
      entry: callEntry(c),
    })),
  ];
  return items
    .sort((a, b) => b.ply - a.ply || a.rank - b.rank || b.at.localeCompare(a.at))
    .map((item) => item.entry);
}

/** The game's moves with their numbers, as from its start position: "1. e4 e5 2. Nf3". */
function numbered(startFen: string, san: readonly string[]): string {
  const [, turn = "w", , , , fullmove = "1"] = startFen.split(" ");
  const first = Number(fullmove) || 1;
  const offset = turn === "b" ? 1 : 0;
  return san
    .map((move, i) => {
      const ply = i + offset;
      const number = first + Math.floor(ply / 2);
      if (ply % 2 === 0) return `${number}. ${move}`;
      return i === 0 ? `${number}... ${move}` : move;
    })
    .join(" ");
}

/** The game as the sheet's header has it. */
export function debugHeader(sheet: GameDebugResponse, copiedAt: Date): string {
  const { game } = sheet;
  return [
    "# Chess Teacher debug sheet",
    `game: ${game.id}`,
    `copied: ${copiedAt.toISOString()}`,
    `source: ${game.source} | mode: ${game.mode} | ${game.finished ? "finished" : "in progress"} | ` +
      `player: ${game.userColour === "w" ? "White" : "Black"} | opponent rating: ${orNone(game.opponentRating)}`,
    `saved: version ${game.stateVersion}, ${game.updatedAt} | revealing lesson: ${orNone(game.revealLessonId)}`,
    `start: ${game.startFen}`,
    `moves: ${numbered(game.startFen, game.san) || "(none)"}`,
    `uci: ${game.moves.join(" ") || "(none)"}`,
  ].join("\n");
}

/**
 * Everything on the sheet, prompts and replies in full, as Copy all copies it. Each system prompt
 * is printed once, before the entries, and each call names its own: they are long, and nearly
 * every call has the same one.
 */
export function debugText(sheet: GameDebugResponse, copiedAt: Date): string {
  const g = sheet.gameExplanation;
  const gameExplanation = g
    ? [
        "## Game explanation",
        `status: ${g.status} | ${orNone(g.model)} | prompt v${g.promptVersion}, notes v${g.notePromptVersion} | ` +
          `${g.locale} | attempts ${g.attempts} | ${tokens(g.inputTokens, g.outputTokens)}`,
        ...(g.error !== null ? [`errors:\n${g.error}`] : []),
        `text: ${g.text}`,
      ].join("\n")
    : null;
  const entries = debugEntries(sheet);
  const systems = [...new Set(entries.flatMap((e) => (e.exchange ? [e.exchange.system] : [])))];
  const label = (system: string) => `system prompt ${systems.indexOf(system) + 1}`;
  return [
    debugHeader(sheet, copiedAt),
    ...(gameExplanation ? [gameExplanation] : []),
    ...systems.map((system) => `## ${label(system)}\n${system}`),
    ...entries.map((e) =>
      e.exchange ? callText(e.title, e.body, e.exchange, `${label(e.exchange.system)} (above)`) : e.text,
    ),
  ].join("\n\n");
}

/** Copies text from the sheet; false when it wasn't copied, as the clipboard can refuse it. */
export async function copyDebugText(text: string, deps: ClipboardDeps): Promise<boolean> {
  try {
    await writeClipboard(Promise.resolve(text), deps);
    return true;
  } catch {
    return false;
  }
}
