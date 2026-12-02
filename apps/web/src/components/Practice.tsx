import type { PracticeItem } from "@chess-teacher/contract";
import {
  Game,
  evaluatePractice,
  fullmoveOf,
  gradePractice,
  sanOf,
  turnOf,
  type Engine,
  type Lesson,
  type PracticeResult,
  type RuleJudge,
  type RuleLesson,
} from "@chess-teacher/core";
import { lessonTitle, moveText, ruleText } from "@chess-teacher/lesson-text";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "../api/client.ts";
import { practiceQuery } from "../api/queries.ts";
import { getAnalysis } from "../engine/engines.ts";
import { afterAttempt, missWording, type Attempt, type PracticeStep } from "../lib/practice.ts";
import { m } from "../paraglide/messages.js";
import { getLocale } from "../paraglide/runtime.js";
import { Alert } from "../ui/Alert.tsx";
import { Button } from "../ui/Button.tsx";
import { ARROW, Board, orientationOf, type BoardArrow } from "./Board.tsx";
import { Explanation } from "./Explanation.tsx";
import { GameLayout } from "./GameLayout.tsx";

type Analysis =
  | { status: "starting" }
  | { status: "ready"; engine: Engine; depth: number; rules: RuleJudge | null }
  | { status: "failed" };

/** The engine and the packs' rules, started when practice opens: answers are checked on the device. */
function useAnalysis(): Analysis {
  const [analysis, setAnalysis] = useState<Analysis>({ status: "starting" });
  useEffect(() => {
    let live = true;
    getAnalysis().then(
      (a) => live && setAnalysis({ status: "ready", ...a }),
      (err: unknown) => {
        console.error("The engine didn't start for practice", err);
        if (live) setAnalysis({ status: "failed" });
      },
    );
    return () => {
      live = false;
    };
  }, []);
  return analysis;
}

/**
 * A practice session: positions from the player's past mistakes, mixed across principles, each
 * shown without its principle or the move played until it is answered. `frame` puts a view in
 * the app's shell, as a scrolling page or a game screen.
 */
export function Practice({
  frame,
  onNewGame,
  onBackToGame,
  onProgress,
}: {
  frame: (layout: "page" | "game", view: ReactNode) => ReactNode;
  onNewGame: () => void;
  /** Returns to the game in progress; null when there isn't one. */
  onBackToGame: (() => void) | null;
  onProgress: () => void;
}) {
  const { data, isError, isFetching, refetch } = useQuery(practiceQuery);
  // A retry in flight shows as loading, not as the error it is retrying.
  const error = isError && !isFetching;
  const analysis = useAnalysis();
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<PracticeResult[]>([]);

  const page = (content: ReactNode) =>
    frame(
      "page",
      <main className="page">
        <h1>{m.practice_title()}</h1>
        {content}
      </main>,
    );

  if (!data) {
    return page(
      error ? (
        <Alert>
          {m.practice_error()}{" "}
          <Button variant="link" onPress={() => void refetch()}>
            {m.games_retry()}
          </Button>
        </Alert>
      ) : (
        <p className="muted">{m.loading()}</p>
      ),
    );
  }

  if (data.items.length === 0) {
    // Finishing games is what makes positions to practise (UX-17): the one in progress first.
    return page(
      <>
        <p className="max-w-[65ch]">
          {data.positions === 0
            ? m.practice_empty_none()
            : data.nextDue
              ? m.practice_empty_done({ when: dueText(data.nextDue) })
              : m.practice_empty_waiting()}
        </p>
        <Button variant="primary" onPress={onBackToGame ?? onNewGame}>
          {onBackToGame ? m.game_back_to_current() : m.nav_new_game()}
        </Button>
      </>,
    );
  }

  const item = data.items[index];
  if (!item) {
    const found = results.filter((r) => r !== "missed").length;
    return page(
      <>
        <p className="max-w-[65ch]">
          {m.practice_summary({ found, total: results.length })}{" "}
          {m.practice_summary_first({ count: results.filter((r) => r === "first_try").length })}
        </p>
        <p className="muted max-w-[65ch]">{m.practice_summary_note()}</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onPress={onProgress}>
            {m.practice_to_progress()}
          </Button>
          <Button onPress={onNewGame}>{m.nav_new_game()}</Button>
        </div>
      </>,
    );
  }

  return frame(
    "game",
    <Exercise
      key={item.id}
      item={item}
      index={index}
      total={data.items.length}
      analysis={analysis}
      onAnswered={(result) => setResults((r) => [...r, result])}
      onNext={() => setIndex((i) => i + 1)}
    />,
  );
}

/** When the next position is due, as the player's locale writes a date and time. */
const dueText = (iso: string) =>
  new Intl.DateTimeFormat(getLocale(), { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));

/** One position: the board, the question, and once answered, the lesson it came from. */
function Exercise({
  item,
  index,
  total,
  analysis,
  onAnswered,
  onNext,
}: {
  item: PracticeItem;
  index: number;
  total: number;
  analysis: Analysis;
  onAnswered: (result: PracticeResult) => void;
  onNext: () => void;
}) {
  // The server sends the lesson whole, as on a principle's page; the contract types only its id.
  const lesson = item.lesson as Lesson;
  const orientation = orientationOf(lesson.userColour);
  const [step, setStep] = useState<PracticeStep>({ kind: "answer", misses: [] });
  const [checkFailed, setCheckFailed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const report = useMutation({
    mutationFn: (result: PracticeResult) => api.practiceResult(item.id, { result }),
  });

  const canMove = step.kind === "answer" && analysis.status === "ready";

  const onMove = (move: string): boolean => {
    if (step.kind !== "answer" || analysis.status !== "ready") return false;
    const misses = step.misses;
    setCheckFailed(false);
    setStep({ kind: "checking", move, misses });
    evaluatePractice(lesson, item.history, move, analysis).then(
      (e) => {
        const next = afterAttempt(misses, {
          move,
          verdict: gradePractice(lesson, move, e),
          reply: e.reply,
          fired: e.fired,
        });
        setStep(next);
        if (next.kind === "reveal") {
          onAnswered(next.result);
          report.mutate(next.result);
        }
      },
      (err: unknown) => {
        console.error("Checking a practice move failed", err);
        setCheckFailed(true);
        setStep({ kind: "answer", misses });
      },
    );
    return true;
  };

  const board = useMemo(() => {
    if (step.kind !== "checking") return { fen: lesson.fenBefore, lastMove: null };
    const game = new Game(lesson.fenBefore);
    const lastMove = game.push(step.move);
    return { fen: game.fen, lastMove };
  }, [lesson.fenBefore, step]);

  // At the answer, the move played and the better move, as arrows the caption explains (UX-101).
  const arrows: BoardArrow[] = [];
  if (step.kind === "reveal") {
    arrows.push({ from: lesson.userMove.slice(0, 2), to: lesson.userMove.slice(2, 4), color: ARROW.yours });
    if (lesson.bestMove !== lesson.userMove)
      arrows.push({
        from: lesson.bestMove.slice(0, 2),
        to: lesson.bestMove.slice(2, 4),
        color: ARROW.better,
      });
  }

  const status =
    analysis.status === "starting"
      ? m.practice_engine()
      : step.kind === "checking"
        ? m.practice_checking()
        : step.kind === "reveal"
          ? step.result === "missed"
            ? m.practice_answer_status()
            : m.practice_found_status()
          : step.misses.length > 0
            ? m.practice_retry_status()
            : m.practice_prompt();

  const lastMiss = step.kind === "answer" ? step.misses.at(-1) : undefined;

  return (
    <GameLayout
      expanded={expanded}
      onExpandedChange={setExpanded}
      panelLabel={m.practice_title()}
      under={step.kind === "reveal" ? "3rem" : "0rem"}
      board={
        <>
          <div
            className={`min-h-[1.5em] font-semibold ${canMove ? "text-primary" : ""}`}
            role="status"
            aria-live="polite"
          >
            {status}
          </div>
          <Board
            id="practice"
            label={m.practice_board()}
            fen={board.fen}
            orientation={orientation}
            focusable
            lastMove={board.lastMove}
            arrows={arrows}
            onMove={canMove ? onMove : undefined}
          />
          {step.kind === "reveal" && (
            <p className="muted small m-0">
              {arrows.length > 1 ? m.practice_arrows_both() : m.practice_arrows_played()}
            </p>
          )}
        </>
      }
      panel={
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain">
          <div>
            <h1 className="m-0 text-xl">{m.practice_title()}</h1>
            <p className="muted small m-0 tabular-nums">{m.practice_position({ index: index + 1, total })}</p>
          </div>
          {analysis.status === "failed" && <Alert>{m.practice_engine_error()}</Alert>}
          {checkFailed && <Alert>{m.practice_engine_error()}</Alert>}
          {step.kind !== "reveal" && !lastMiss && (
            <p className="m-0 max-w-[65ch]">
              {lesson.userColour === "w" ? m.practice_context_white() : m.practice_context_black()}
            </p>
          )}
          {lastMiss && (
            <div className="max-w-[65ch]">
              <MissText lesson={lesson} attempt={lastMiss} revealed={false} />
              <p className="mb-0">{m.practice_try_again()}</p>
            </div>
          )}
          {step.kind === "reveal" && (
            <Answer
              lesson={lesson}
              step={step}
              onNext={onNext}
              last={index + 1 >= total}
              saveFailed={report.isError}
              onRetrySave={() => report.mutate(step.result)}
              saving={report.isPending}
            />
          )}
        </div>
      }
    />
  );
}

/** The answer as a move to show ("12. Nf3"), in the position it was played in. */
const moveRef = (fen: string, move: string) => ({
  moveNumber: fullmoveOf(fen),
  colour: turnOf(fen),
  san: sanOf(fen, move),
});

/**
 * Why an answer isn't a better move: what the engine or the rule made of it. `revealed` once the
 * answer shows what the position teaches, as a rule's own words would before it.
 */
function MissText({ lesson, attempt, revealed }: { lesson: Lesson; attempt: Attempt; revealed: boolean }) {
  const locale = getLocale();
  const wording = missWording(attempt, revealed);
  if (!wording) return null;
  const move = moveText(moveRef(lesson.fenBefore, attempt.move), locale);
  const after = new Game(lesson.fenBefore, [attempt.move]).fen;
  const reply = attempt.reply ? moveText(moveRef(after, attempt.reply), locale) : null;
  switch (wording) {
    case "same_move":
      return <p className="m-0">{m.practice_miss_same({ move })}</p>;
    case "same_idea":
      return <p className="m-0">{m.practice_miss_same_idea({ move })}</p>;
    case "rule_text":
      // The rule's own text about this move, from its pack: plain text only.
      return lesson.source === "rule" ? (
        <p className="m-0">{ruleText(firedLesson(lesson, attempt), locale)}</p>
      ) : (
        <p className="m-0">{m.practice_miss_worse({ move })}</p>
      );
    case "worse":
    case "short":
      return (
        <>
          <p className="m-0">
            {wording === "worse" ? m.practice_miss_worse({ move }) : m.practice_miss_short({ move })}
          </p>
          {reply && <p className="mb-0">{m.practice_miss_reply({ reply })}</p>}
        </>
      );
  }
}

/** The rule's lesson as the rule fired on the answer: its text about that move, with its facts. */
const firedLesson = (lesson: RuleLesson, attempt: Attempt): RuleLesson =>
  attempt.fired
    ? { ...lesson, userMove: attempt.move, facts: attempt.fired.facts, text: attempt.fired.text }
    : lesson;

/** After the answer: how it went, then the lesson it came from, with what it teaches. */
function Answer({
  lesson,
  step,
  last,
  onNext,
  saveFailed,
  saving,
  onRetrySave,
}: {
  lesson: Lesson;
  step: Extract<PracticeStep, { kind: "reveal" }>;
  last: boolean;
  onNext: () => void;
  saveFailed: boolean;
  saving: boolean;
  onRetrySave: () => void;
}) {
  const locale = getLocale();
  const final = step.attempts.at(-1);
  return (
    <>
      {step.result === "missed" ? (
        <div className="max-w-[65ch]">
          {final && <MissText lesson={lesson} attempt={final} revealed />}
          <p className="mb-0">{m.practice_missed()}</p>
        </div>
      ) : (
        final && (
          <p className="m-0 max-w-[65ch]">
            {m.practice_correct({ move: moveText(moveRef(lesson.fenBefore, final.move), locale) })}
          </p>
        )
      )}
      <section className="max-w-[65ch]">
        <p className="m-0 text-sm font-semibold text-fg-muted">{m.practice_principle()}</p>
        <h2 className="mt-0 mb-2 text-lg">{lessonTitle(lesson, locale)}</h2>
        <Explanation lesson={lesson} coachConcept={null} />
      </section>
      {saveFailed && (
        <Alert>
          {m.practice_save_error()}{" "}
          <Button variant="link" onPress={onRetrySave} isDisabled={saving}>
            {m.games_retry()}
          </Button>
        </Alert>
      )}
      <Button variant="primary" className="self-start" onPress={onNext}>
        {last ? m.practice_finish() : m.practice_next()}
      </Button>
    </>
  );
}
