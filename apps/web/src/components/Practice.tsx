import type { PracticeItem } from "@chess-teacher/contract";
import {
  Game,
  evaluatePractice,
  gradePractice,
  type Engine,
  type Lesson,
  type PracticeResult,
  type RuleJudge,
  type RuleLesson,
} from "@chess-teacher/core";
import { lessonTitle, ruleText } from "@chess-teacher/lesson-text";
import { ParaglideMessage } from "@inlang/paraglide-js-react";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { Move } from "chess.js";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "../api/client.ts";
import { practiceQuery } from "../api/queries.ts";
import { getAnalysis } from "../engine/engines.ts";
import { balanceText } from "../lib/balance.ts";
import { lineMoves, moveTitle } from "../lib/moves.ts";
import {
  afterAttempt,
  missWording,
  passWording,
  practiceRatings,
  type Attempt,
  type Compared,
  type PracticeStep,
} from "../lib/practice.ts";
import { m } from "../paraglide/messages.js";
import { getLocale } from "../paraglide/runtime.js";
import { Alert } from "../ui/Alert.tsx";
import { Button } from "../ui/Button.tsx";
import { ARROW, Board, orientationOf, type BoardArrow, type Orientation } from "./Board.tsx";
import { Explanation } from "./Explanation.tsx";
import { GameLayout } from "./GameLayout.tsx";
import { moveMarkup } from "./MoveButton.tsx";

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

  // A check can outlive the position, when the player leaves practice while the engine thinks.
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const onMove = (move: string): boolean => {
    if (step.kind !== "answer" || analysis.status !== "ready") return false;
    const misses = step.misses;
    setCheckFailed(false);
    setStep({ kind: "checking", move, misses });
    evaluatePractice(lesson, item.history, move, analysis).then(
      (e) => {
        if (!live.current) return;
        const next = afterAttempt(misses, {
          move,
          verdict: gradePractice(lesson, move, e),
          reply: e.reply,
          fired: e.fired,
          scores: { move: e.move, original: e.original },
        });
        setStep(next);
        if (next.kind === "reveal") {
          onAnswered(next.result);
          report.mutate(next.result);
        }
      },
      (err: unknown) => {
        console.error("Checking a practice move failed", err);
        if (!live.current) return;
        setCheckFailed(true);
        setStep({ kind: "answer", misses });
      },
    );
    return true;
  };

  // A move being checked, or a miss until the player asks to try again, stays on the board.
  const shownMove =
    step.kind === "checking" ? step.move : step.kind === "retry" ? (step.misses.at(-1)?.move ?? null) : null;
  const board = useMemo(() => {
    if (!shownMove) return { fen: lesson.fenBefore, lastMove: null };
    const game = new Game(lesson.fenBefore);
    const lastMove = game.push(shownMove);
    return { fen: game.fen, lastMove };
  }, [lesson.fenBefore, shownMove]);

  // Focus follows the step for the keyboard: from the board to Try again, and back to the
  // board to play the second try. Not on touch, where focus would only scroll (UX-19).
  const coarse = useMemo(() => matchMedia("(pointer: coarse)").matches, []);
  const boardBox = useRef<HTMLDivElement>(null);
  // Set by the first Try again and never cleared: once the player is trying again, every later
  // answer step (another Try again, or a check that failed) wants the board. The next exercise
  // remounts this component, so it never takes focus on arrival.
  const [focusBoard, setFocusBoard] = useState(false);
  useEffect(() => {
    if (coarse || !focusBoard || step.kind !== "answer") return;
    boardBox.current?.querySelector<HTMLElement>('[role="gridcell"][tabindex="0"]')?.focus();
  }, [coarse, focusBoard, step]);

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
          : step.kind === "retry"
            ? m.practice_not_quite_status()
            : step.misses.length > 0
              ? m.practice_retry_status()
              : m.practice_prompt();

  const lastMiss = step.kind === "answer" || step.kind === "retry" ? step.misses.at(-1) : undefined;

  return (
    <GameLayout
      expanded={expanded}
      onExpandedChange={setExpanded}
      panelLabel={m.practice_title()}
      under={step.kind === "reveal" || step.kind === "retry" ? "3rem" : "0rem"}
      board={
        <>
          <div
            className={`min-h-[1.5em] font-semibold ${canMove ? "text-primary" : ""}`}
            role="status"
            aria-live="polite"
          >
            {status}
          </div>
          <div ref={boardBox} className="contents">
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
          </div>
          {step.kind === "retry" && (
            // Under the board it acts on, where it shows on a phone without opening the drawer.
            <Button
              autoFocus={!coarse}
              variant="primary"
              className="self-start"
              onPress={() => {
                setFocusBoard(true);
                setStep({ kind: "answer", misses: step.misses });
              }}
            >
              {m.practice_try_again_button()}
            </Button>
          )}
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
              {step.kind === "answer" && <p className="mb-0">{m.practice_try_again()}</p>}
              <Ratings lesson={lesson} attempt={lastMiss} revealed={false} />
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

/**
 * A move in a practice message (`{#move}…{/move}`), previewing its board like a lesson's
 * moves. `uci` is played from `fen`.
 */
function MoveMessage({
  message,
  fen,
  uci,
  orientation,
}: {
  message: typeof m.practice_miss_worse;
  fen: string;
  uci: string;
  orientation: Orientation;
}) {
  const move = lineMoves(fen, [uci])[0];
  return (
    <ParaglideMessage
      message={message}
      inputs={{ move: move ? moveTitle(move) : uci }}
      markup={{ move: moveMarkup(move, orientation) }}
    />
  );
}

/**
 * Why an answer isn't a better move: what the engine or the rule made of it. `revealed` once the
 * answer shows what the position teaches, as a rule's own words would before it. Before then
 * nothing names the move played: an answer that is that move is only said to be it.
 */
function MissText({ lesson, attempt, revealed }: { lesson: Lesson; attempt: Attempt; revealed: boolean }) {
  const locale = getLocale();
  const wording = missWording(attempt, revealed);
  if (!wording) return null;
  const orientation = orientationOf(lesson.userColour);
  const said = (message: typeof m.practice_miss_worse) => (
    <p className="m-0">
      <MoveMessage message={message} fen={lesson.fenBefore} uci={attempt.move} orientation={orientation} />
    </p>
  );
  const reply: Move | undefined = attempt.reply
    ? lineMoves(new Game(lesson.fenBefore, [attempt.move]).fen, [attempt.reply])[0]
    : undefined;
  switch (wording) {
    case "same_move":
      return <p className="m-0">{m.practice_miss_same()}</p>;
    case "same_idea":
      return said(m.practice_miss_same_idea);
    case "rule_text":
      // The rule's own text about this move, from its pack: plain text only.
      return lesson.source === "rule" ? (
        <p className="m-0">{ruleText(firedLesson(lesson, attempt), locale)}</p>
      ) : (
        said(m.practice_miss_worse)
      );
    case "worse":
    case "short":
      return (
        <>
          {said(wording === "worse" ? m.practice_miss_worse : m.practice_miss_short)}
          {reply && (
            <p className="mb-0">
              <ParaglideMessage
                message={m.practice_miss_reply}
                inputs={{ reply: moveTitle(reply) }}
                markup={{ reply: moveMarkup(reply, orientation) }}
              />
            </p>
          )}
        </>
      );
  }
}

const COMPARED: Record<Compared, () => string> = {
  better: m.practice_compared_better,
  same: m.practice_compared_same,
  worse: m.practice_compared_worse,
};

/**
 * The engine's balance of power after the answer, and once the answer is shown, after the move
 * played, with which way the answer moved it (`practiceRatings`).
 */
function Ratings({ lesson, attempt, revealed }: { lesson: Lesson; attempt: Attempt; revealed: boolean }) {
  const labelId = useId();
  const ratings = practiceRatings(attempt, lesson.userMove, revealed);
  if (!ratings) return null;
  const orientation = orientationOf(lesson.userColour);
  const row = (message: typeof m.practice_rating_yours, uci: string, score: number) => (
    <div className="flex flex-wrap gap-x-2">
      <dt className="text-fg-muted">
        <MoveMessage message={message} fen={lesson.fenBefore} uci={uci} orientation={orientation} />
      </dt>
      <dd className="m-0">{balanceText(score)}</dd>
    </div>
  );
  return (
    <section className="mt-3">
      {/* Names the list without adding a heading to the page outline. */}
      <p id={labelId} className="m-0 text-sm font-semibold text-fg-muted">
        {m.practice_ratings()}
      </p>
      <dl aria-labelledby={labelId} className="m-0 mt-1 grid gap-1">
        {ratings.original !== null && row(m.practice_rating_game, lesson.userMove, ratings.original)}
        {row(m.practice_rating_yours, attempt.move, ratings.move)}
      </dl>
      {ratings.compared && <p className="m-0 mt-1 font-semibold">{COMPARED[ratings.compared]()}</p>}
    </section>
  );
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
          {final && <Ratings lesson={lesson} attempt={final} revealed />}
        </div>
      ) : (
        final && (
          <div className="max-w-[65ch]">
            <p className="m-0">
              <MoveMessage
                message={
                  passWording(lesson.fenBefore, final, lesson.bestMove) === "best"
                    ? m.practice_correct_best
                    : m.practice_correct_better
                }
                fen={lesson.fenBefore}
                uci={final.move}
                orientation={orientationOf(lesson.userColour)}
              />
            </p>
            <Ratings lesson={lesson} attempt={final} revealed />
          </div>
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
