import type { ExplanationResponse, GameExplanationResponse } from "@chess-teacher/contract";
import { STANDARD_START, analyseGame, newSession, type SessionState } from "@chess-teacher/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { gameExplanationMutation, queryClient, reviewExplanationQuery } from "../src/api/queries.ts";
import { LessonExplanation } from "../src/components/AiExplanation.tsx";
import { GameExplanationView } from "../src/components/GameExplanation.tsx";
import { principleCopy } from "../src/lib/principles.ts";
import { SCHOLARS, scholarsEngines } from "./scholars.ts";

// 1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5, played as White.
const STATE: SessionState = {
  ...newSession({ userColour: "w" }),
  moves: ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "c6d4", "f3e5"],
};

const NOTE = {
  moveIndex: 6,
  move: "f3e5",
  headline: "Nxe5 lost a knight",
  note: "After Nxe5 your knight could be taken.",
};

const result = (fields: Partial<GameExplanationResponse>): GameExplanationResponse => ({
  status: "ready",
  lessons: [],
  notes: [],
  coachedGamesRemaining: 29,
  canRegenerate: true,
  ...fields,
});

/** What the player reads, and the buttons they can press, as the view renders. */
function view(props: {
  result: GameExplanationResponse | null;
  writing?: boolean;
  error?: unknown;
  state?: SessionState;
}) {
  const html = renderToStaticMarkup(
    createElement(GameExplanationView, {
      result: props.result,
      writing: props.writing ?? false,
      error: props.error ?? null,
      state: props.state ?? STATE,
      onExplain: () => {},
      onShowMove: () => {},
    }),
  );
  const text = html
    .replace(/<span class="sr-only[^"]*">[^<]*<\/span>/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  const buttons = [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map(([whole, inner = ""]) => ({
    name: inner
      .replace(/<span class="sr-only[^"]*">[^<]*<\/span>/g, "")
      .replace(/<[^>]+>/g, "")
      .replace(/&#x27;/g, "'")
      .trim(),
    pending: whole.includes("data-pending"),
  }));
  return { html, text, buttons };
}

describe("explaining a game", () => {
  it("offers to explain a game not explained yet, saying what it costs", () => {
    const { text, buttons } = view({ result: result({ status: "none", canRegenerate: false }) });
    expect(buttons).toEqual([{ name: "Explain this game", pending: false }]);
    expect(text).toContain("If this game isn't already coached this month, it counts as one coached game");
  });

  it("shows the coach at work while it writes, with the button held", () => {
    const { text, buttons } = view({ result: result({ status: "none" }), writing: true });
    expect(buttons).toEqual([{ name: "Explain this game", pending: true }]);
    expect(text).toContain("Your coach is going through the game");
  });

  it("says when the coach failed, that it cost nothing, and offers to try again", () => {
    const { text, buttons } = view({ result: result({ status: "failed" }) });
    expect(text).toContain("Your coach couldn't explain this game this time");
    expect(text).toContain("doesn't count towards your allowance");
    expect(buttons.map((b) => b.name)).toEqual(["Ask your coach again"]);
  });

  it("says why it can't explain the game once the month's coached games are used up", () => {
    const { text, buttons } = view({ result: result({ status: "quota", canRegenerate: false }) });
    expect(text).toContain("You've used this month's coached games");
    expect(buttons).toEqual([]);
  });

  it("shows nothing on a server with no coach", () => {
    expect(view({ result: result({ status: "unavailable" }) }).html).toBe("");
  });

  it("shows each coach's note, labelled as one, with its move and a way to see it on the board", () => {
    const { text, buttons } = view({ result: result({ notes: [NOTE] }) });
    expect(text).toContain("Coach's note");
    expect(text).toContain("4. ♘xe5");
    expect(text).toContain("♘xe5 lost a knight");
    expect(text).toContain("Written by AI from the engine's evaluations");
    expect(buttons.map((b) => b.name)).toContain("Show on the board");
    expect(buttons.map((b) => b.name)).toContain("Explain this game again");
  });

  it("says how many lessons it explained, to be read in their rows", () => {
    const parts = { headline: "h", what_it_allowed: "w", why_better: "b" };
    const { text } = view({
      result: result({
        lessons: [
          { lessonId: 1, parts },
          { lessonId: 2, parts },
        ],
      }),
    });
    expect(text).toContain("Your coach explained 2 lessons below");
  });

  it("says when there was nothing more to explain", () => {
    expect(view({ result: result({}) }).text).toContain("Your coach found nothing more to say");
  });

  it("leaves out a note on a move the game no longer has", () => {
    const { text } = view({ result: result({ notes: [{ ...NOTE, move: "d1h5" }] }) });
    expect(text).not.toContain("Coach's note");
  });

  it("offers no regeneration once the server won't write it again", () => {
    const { buttons } = view({ result: result({ notes: [NOTE], canRegenerate: false }) });
    expect(buttons.map((b) => b.name)).not.toContain("Explain this game again");
  });
});

describe("asking for a game's explanation", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    queryClient.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("waits for one another tab is writing, and keeps it for the review", async () => {
    const ready = result({ notes: [NOTE] });
    const answers: Record<string, GameExplanationResponse[]> = {
      POST: [result({ status: "pending", canRegenerate: false })],
      GET: [result({ status: "pending", canRegenerate: false }), ready],
    };
    const bodies: unknown[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
      if (!url.endsWith("/games/g/explanation")) return Response.json({});
      const method = init.method === "POST" ? "POST" : "GET";
      if (method === "POST") bodies.push(JSON.parse(String(init.body)));
      return Response.json(answers[method]!.shift());
    });
    const { mutationFn, onSuccess } = gameExplanationMutation("g");
    const settled = mutationFn(false);
    await vi.runAllTimersAsync();
    const r = await settled;
    onSuccess(r);
    expect(r).toEqual(ready);
    expect(bodies).toEqual([{ locale: "en-GB", regenerate: false }]);
    expect(queryClient.getQueryData(["games", "g", "explanation"])).toEqual(ready);
  });
});

describe("a lesson's explanation in the review", () => {
  const parts = {
    headline: "The game's coach explains this",
    what_it_allowed: "It let your opponent in.",
    why_better: "The better move held.",
  };
  const fromGame: ExplanationResponse = { status: "ready", parts, coachedGamesRemaining: 29 };

  const scholarsLesson = async () => {
    const s = await analyseGame(
      { startFen: STANDARD_START, moves: SCHOLARS, userColour: "b" },
      scholarsEngines,
    );
    const [lesson] = s.lessons;
    if (!lesson) throw new Error("expected a lesson");
    return lesson;
  };

  /**
   * The lesson's text when its own explanation is `own` and the game's has one for it, in a game
   * that had `disabledLessons` turned off.
   */
  async function lessonText(
    own: ExplanationResponse | null,
    disabledLessons: readonly string[] = [],
  ): Promise<string> {
    const lesson = await scholarsLesson();
    const explanation = reviewExplanationQuery("g", lesson.id);
    const client = new QueryClient();
    client.setQueryData(explanation.queryKey, own);
    return renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client },
        createElement(LessonExplanation, { explanation, fromGame, lesson, played: [], disabledLessons }),
      ),
    )
      .replace(/<[^>]+>/g, " ")
      .replace(/&#x27;/g, "'")
      .replace(/\s+/g, " ");
  }

  it("shows the game's explanation of a lesson whose own explanation isn't ready", async () => {
    for (const own of [
      null,
      { status: "quota", coachedGamesRemaining: 0 },
      { status: "error", coachedGamesRemaining: 29, canRetry: false },
    ] satisfies (ExplanationResponse | null)[])
      expect(await lessonText(own), JSON.stringify(own)).toContain(parts.headline);
  });

  it("shows the idea the coach chose, unless the game had it turned off: then the lesson's own", async () => {
    const lesson = await scholarsLesson();
    if (lesson.source !== "diagnosis" || !lesson.concept) throw new Error("expected a diagnosed concept");
    const chosen = lesson.concept === "fork" ? "pin" : "fork";
    const own = { status: "ready", parts: { ...parts, concept: chosen }, coachedGamesRemaining: 29 } as const;
    const title = (id: string) => principleCopy({ source: "diagnosis", id }, "en-GB")?.title ?? id;
    const coached = await lessonText(own);
    expect(coached).toContain(title(chosen));
    expect(coached).not.toContain(title(lesson.concept));
    const turnedOff = await lessonText(own, [chosen]);
    expect(turnedOff).toContain(title(lesson.concept));
    expect(turnedOff).not.toContain(title(chosen));
  });

  it("shows a lesson's own explanation when it has one", async () => {
    const own = {
      status: "ready",
      parts: { ...parts, headline: "Its own" },
      coachedGamesRemaining: 29,
    } as const;
    const text = await lessonText(own);
    expect(text).toContain("Its own");
    expect(text).not.toContain(parts.headline);
  });
});
