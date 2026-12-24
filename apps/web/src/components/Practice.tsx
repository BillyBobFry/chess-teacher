import type { PracticeItem, PracticeResponse } from "@chess-teacher/contract";
import {
  Game,
  evaluatePractice,
  gradePractice,
  type Engine,
  type Lesson,
  type PracticeResult,
  type RuleJudge,
} from "@chess-teacher/core";
import { lessonTitle } from "@chess-teacher/lesson-text";
import { ParaglideMessage } from "@inlang/paraglide-js-react";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { Move } from "chess.js";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "../api/client.ts";
import { nextPractice, practiceQuery, principleQuery } from "../api/queries.ts";
import { getAnalysis } from "../engine/engines.ts";
import { lineMoves, moveTitle } from "../lib/moves.ts";
import {
  afterAttempt,
  answered,
  attemptOf,
  betterMoveOf,
  missRating,
  missWording,
  moreDue,
  movedOn,
  NEW_PRACTICE,
  practiceHeadline,
  practiceVerdict,
  revealedBetter,
  type Attempt,
  type PracticeStep,
} from "../lib/practice.ts";
import { principleCopy } from "../lib/principles.ts";
import { goBackTo, hrefOf, type LessonScope } from "../lib/router.ts";
import { m } from "../paraglide/messages.js";
import { getLocale } from "../paraglide/runtime.js";
import { Alert } from "../ui/Alert.tsx";
import { Button } from "../ui/Button.tsx";
import { Link } from "../ui/Link.tsx";
import { SkeletonText } from "../ui/Skeleton.tsx";
import { Board, orientationOf, type BoardArrow, type Orientation } from "./Board.tsx";
import { Explanation } from "./Explanation.tsx";
import { GameLayout, GameLayoutSkeleton } from "./GameLayout.tsx";
import { MoveButton, moveMarkup } from "./MoveButton.tsx";
import { Notation } from "./Notation.tsx";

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
 * shown without its principle or the move played until it is answered. With `lesson`, only that
 * lesson's positions, and the lesson is named: the player chose it. `frame` puts a view in the
 * app's shell, as a scrolling page or a game screen.
 */
export function Practice({
  lesson,
  frame,
  onNewGame,
  onBackToGame,
  onProgress,
}: {
  /** The one lesson to practise, or null for all of them. */
  lesson: LessonScope | null;
  frame: (layout: "page" | "game", view: ReactNode) => ReactNode;
  onNewGame: () => void;
  /** Returns to the game in progress; null when there isn't one. */
  onBackToGame: (() => void) | null;
  onProgress: () => void;
}) {
  const { data, isError, isFetching, refetch } = useQuery(practiceQuery(lesson));
  // A retry in flight shows as loading, not as the error it is retrying.
  const error = isError && !isFetching;
  const analysis = useAnalysis();
  const [session, setSession] = useState(NEW_PRACTICE);
  const [expanded, setExpanded] = useState(PRACTICE_EXPANDED);

  const page = (content: ReactNode) =>
    frame(
      "page",
      <main className="page">
        <h1>{m.practice_title()}</h1>
        {lesson && (
          <div>
            <LessonName lesson={lesson} served={data?.items[0]} />
            <LessonLinks lesson={lesson} />
          </div>
        )}
        {content}
      </main>,
    );

  if (!data) {
    // The skeleton's drawer state is this screen's own, kept for the position when it arrives.
    if (!error)
      return frame(
        "game",
        <PracticeSkeleton lesson={lesson} expanded={expanded} onExpandedChange={setExpanded} />,
      );
    return page(
      <Alert>
        {m.practice_error()}{" "}
        <Button variant="link" onPress={() => void refetch()}>
          {m.games_retry()}
        </Button>
      </Alert>,
    );
  }

  if (data.items.length === 0) {
    // Finishing games is what makes positions to practise (UX-17): the one in progress first.
    return page(
      <>
        <p className="max-w-[65ch]">{emptyText(data, lesson !== null)}</p>
        {/* With nothing yet, games played elsewhere are another way to start. */}
        {data.positions === 0 && <p className="max-w-[65ch]">{m.practice_empty_import()}</p>}
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onPress={onBackToGame ?? onNewGame}>
            {onBackToGame ? m.game_back_to_current() : m.nav_new_game()}
          </Button>
          {data.positions === 0 && (
            <Link variant="secondary" href={hrefOf({ page: "import" })}>
              {m.games_import()}
            </Link>
          )}
        </div>
      </>,
    );
  }

  const item = data.items[session.index];
  if (!item) {
    const { results } = session;
    const found = results.filter((r) => r !== "missed").length;
    // Asked of one lesson, the player may want the rest of it now, not only one session's worth.
    const more = lesson !== null && moreDue(data, session);
    return page(
      <>
        <p className="max-w-[65ch]">
          {m.practice_summary({ found, total: results.length })}{" "}
          {m.practice_summary_first({ count: results.filter((r) => r === "first_try").length })}
        </p>
        <p className="muted max-w-[65ch]">{m.practice_summary_note()}</p>
        <div className="flex flex-wrap gap-2">
          {more && (
            <Button
              variant="primary"
              onPress={() => {
                setSession(NEW_PRACTICE);
                void nextPractice(lesson);
              }}
            >
              {m.practice_lesson_more()}
            </Button>
          )}
          <Button variant={more ? "secondary" : "primary"} onPress={onProgress}>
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
      scope={lesson}
      item={item}
      index={session.index}
      total={data.items.length}
      analysis={analysis}
      onAnswered={(result) => setSession((s) => answered(s, result))}
      onNext={() => {
        const at = Date.now();
        setSession((s) => movedOn(s, at));
      }}
    />,
  );
}

/** A position's panel, shared with the skeleton. Keeps its scrollbar's room, so an answer that
 * makes it scroll doesn't narrow it (UX-27). */
const PANEL = "flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain scrollbar-gutter-stable";

/** Why there is nothing to practise, of one lesson or at all. */
function emptyText({ positions, nextDue }: PracticeResponse, oneLesson: boolean): string {
  if (positions === 0) return oneLesson ? m.practice_lesson_empty_none() : m.practice_empty_none();
  if (nextDue === null) return oneLesson ? m.practice_lesson_empty_waiting() : m.practice_empty_waiting();
  const when = dueText(nextDue);
  return oneLesson ? m.practice_lesson_empty_done({ when }) : m.practice_empty_done({ when });
}

/**
 * The name of the lesson a session is on. A rule's title comes with its page's data, which the
 * player has usually just seen, or with a position `served`; until either does, a bar holds its
 * line (UX-27). With neither to come (the request failed, or no recent game has the lesson) it is
 * "This lesson", so the session never looks like general practice.
 */
function LessonName({ lesson, served }: { lesson: LessonScope; served: PracticeItem | undefined }) {
  const { data, isLoading } = useQuery({
    ...principleQuery(lesson.source, lesson.id),
    enabled: lesson.source === "rule",
  });
  const locale = getLocale();
  const title =
    principleCopy({ ...lesson, title: data?.progress?.title }, locale)?.title ??
    // The server sends the lesson whole, as for the position's answer.
    (served && lessonTitle(served.lesson as Lesson, locale));
  if (!title && isLoading)
    return (
      <div aria-hidden>
        <SkeletonText className="w-3/4 font-serif text-read" />
      </div>
    );
  return <p className="m-0 font-serif text-read font-semibold">{title || m.practice_lesson_unnamed()}</p>;
}

/** From a session on one lesson, the ways to that lesson's page and to practice of every lesson. */
function LessonLinks({ lesson }: { lesson: LessonScope }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-2">
      <Button variant="link" className="min-h-11" onPress={() => goBackTo({ page: "principle", ...lesson })}>
        {m.practice_lesson_back()}
      </Button>
      <Link variant="link" className="min-h-11" href={hrefOf({ page: "practice" })}>
        {m.practice_lesson_all()}
      </Link>
    </div>
  );
}

/**
 * The panel's heading, with `position`, which position this is, and the lesson the session is on
 * when it is on one. Its name then takes the position's line, which moves up beside the heading:
 * a phone's drawer has no line to spare before what the player needs to read.
 */
function PracticeHeading({
  lesson,
  served,
  position,
}: {
  lesson: LessonScope | null;
  served: PracticeItem | undefined;
  position: ReactNode;
}) {
  const title = <h1 className="m-0 text-xl">{m.practice_title()}</h1>;
  if (!lesson)
    return (
      <div>
        {title}
        {position}
      </div>
    );
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        {title}
        {position}
      </div>
      <LessonName lesson={lesson} served={served} />
    </div>
  );
}

/**
 * A practice session on its way (UX-27), as its first position will be: the board under its
 * prompt, and the panel with its heading, which position it is and a line on the side to play.
 * Not one lesson's links, which come last in the panel, so they never move as it arrives.
 * Also while the app loads the game in progress.
 */
export function PracticeSkeleton({
  lesson,
  expanded,
  onExpandedChange,
}: {
  lesson: LessonScope | null;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
}) {
  return (
    <GameLayoutSkeleton
      label={m.loading()}
      statusLine="line"
      extra="0rem"
      panelLabel={m.practice_title()}
      expanded={expanded}
      onExpandedChange={onExpandedChange}
      panel={
        <div className={PANEL} data-drawer-scroller>
          <PracticeHeading
            lesson={lesson}
            served={undefined}
            position={
              <div aria-hidden>
                <SkeletonText className="small w-24" />
              </div>
            }
          />
          <div aria-hidden className="max-w-[65ch]">
            <SkeletonText className="w-full" />
            <SkeletonText className="w-1/2" />
          </div>
        </div>
      }
    />
  );
}

/** A position is to be played on the board, so on a phone its drawer starts put away. */
export const PRACTICE_EXPANDED = false;

/** When the next position is due, as the player's locale writes a date and time. */
const dueText = (iso: string) =>
  new Intl.DateTimeFormat(getLocale(), { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));

/** One position: the board, the question, and once answered, the lesson it came from. */
function Exercise({
  scope,
  item,
  index,
  total,
  analysis,
  onAnswered,
  onNext,
}: {
  /** The lesson the session is on, or null for all of them. */
  scope: LessonScope | null;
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
  const [expanded, setExpanded] = useState(PRACTICE_EXPANDED);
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
        const next = afterAttempt(misses, attemptOf(move, gradePractice(lesson, move, e), e));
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
  // The board, the caption and the words all present the same better move.
  const better =
    step.kind === "reveal" ? revealedBetter(lesson.fenBefore, step.attempts, betterMoveOf(lesson)) : null;
  const arrows: BoardArrow[] = [];
  if (step.kind === "reveal") {
    arrows.push({ from: lesson.userMove.slice(0, 2), to: lesson.userMove.slice(2, 4), kind: "yours" });
    if (better !== null) arrows.push({ from: better.slice(0, 2), to: better.slice(2, 4), kind: "better" });
  }

  // Text only, its moves in figurines: a live region announces its content, and a control in it
  // would be read out.
  const status =
    analysis.status === "starting"
      ? m.practice_engine()
      : step.kind === "checking"
        ? m.practice_checking()
        : step.kind === "reveal"
          ? practiceHeadline(lesson.fenBefore, step, better)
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
      extra={step.kind === "reveal" || step.kind === "retry" ? "3rem" : "0rem"}
      board={
        <>
          <div
            className={`min-h-[1.5em] font-semibold ${canMove ? "text-primary" : ""}`}
            role="status"
            aria-live="polite"
          >
            <Notation text={status} />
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
        <div className={PANEL} data-drawer-scroller>
          <PracticeHeading
            lesson={scope}
            served={item}
            position={
              <p className="muted small m-0 tabular-nums">
                {m.practice_position({ index: index + 1, total })}
              </p>
            }
          />
          {analysis.status === "failed" && <Alert>{m.practice_engine_error()}</Alert>}
          {checkFailed && <Alert>{m.practice_engine_error()}</Alert>}
          {step.kind !== "reveal" && !lastMiss && (
            <p className="m-0 max-w-[65ch]">
              {lesson.userColour === "w" ? m.practice_context_white() : m.practice_context_black()}
            </p>
          )}
          {lastMiss && <Miss lesson={lesson} attempt={lastMiss} />}
          {step.kind === "reveal" && (
            <Answer
              lesson={lesson}
              step={step}
              better={better}
              onNext={onNext}
              last={index + 1 >= total}
              saveFailed={report.isError}
              onRetrySave={() => report.mutate(step.result)}
              saving={report.isPending}
            />
          )}
          {/* Last, so on a short phone the drawer shows how an answer went without opening it. */}
          {scope && <LessonLinks lesson={scope} />}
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

/** A move on its own, previewing its board like a lesson's moves. `uci` is played from `fen`. */
function MoveName({ fen, uci, orientation }: { fen: string; uci: string; orientation: Orientation }) {
  const move = lineMoves(fen, [uci])[0];
  return move ? (
    <MoveButton move={move} orientation={orientation}>
      {moveTitle(move)}
    </MoveButton>
  ) : (
    uci
  );
}

/**
 * Why an answer isn't a better move, with the engine's expected reply to it where there is one.
 * Before the answer nothing names the move played or the principle: an answer that is the move
 * played is only said to be it, and one that breaks the rule again only makes the same mistake.
 */
function MissText({ lesson, attempt }: { lesson: Lesson; attempt: Attempt }) {
  const wording = missWording(attempt);
  if (!wording) return null;
  const orientation = orientationOf(lesson.userColour);
  const said = (message: typeof m.practice_miss_worse) => (
    <MoveMessage message={message} fen={lesson.fenBefore} uci={attempt.move} orientation={orientation} />
  );
  if (wording === "same_move") return m.practice_miss_same();
  if (wording === "same_idea") return said(m.practice_miss_same_idea);
  const move: Move | undefined = lineMoves(lesson.fenBefore, [attempt.move])[0];
  const reply: Move | undefined = attempt.reply
    ? lineMoves(new Game(lesson.fenBefore, [attempt.move]).fen, [attempt.reply])[0]
    : undefined;
  if (!move || !reply) return said(wording === "worse" ? m.practice_miss_worse : m.practice_miss_short);
  return (
    <ParaglideMessage
      message={wording === "worse" ? m.practice_miss_worse_reply : m.practice_miss_short_reply}
      inputs={{ move: moveTitle(move), reply: moveTitle(reply) }}
      markup={{ move: moveMarkup(move, orientation), reply: moveMarkup(reply, orientation) }}
    />
  );
}

/**
 * How an answer went, in one sentence: the first and largest text in the panel, so the player
 * reads the verdict before the ratings it comes from.
 */
function Verdict({ children }: { children: ReactNode }) {
  return <p className="m-0 font-serif text-lg leading-snug font-semibold">{children}</p>;
}

/**
 * Moves the engine rated, one under another so they fit a phone: what each is, then the move and
 * its rating. Named as the engine's, since the ratings are (UX-103), with the verdict drawn from
 * them, when it is the engine's, between the name and the moves.
 */
function EngineRatings({
  lesson,
  verdict,
  rows,
  children,
}: {
  lesson: Lesson;
  verdict: ReactNode | null;
  rows: { label: string; move: string; facts: string[] }[];
  children?: ReactNode;
}) {
  const labelId = useId();
  const orientation = orientationOf(lesson.userColour);
  return (
    <section>
      {/* Names the list without adding a heading to the page outline. */}
      <p id={labelId} className="m-0 text-sm font-semibold text-fg-muted">
        {m.practice_engine_view()}
      </p>
      {verdict !== null && (
        <div className="mt-1">
          <Verdict>{verdict}</Verdict>
        </div>
      )}
      <dl aria-labelledby={labelId} className={`m-0 grid gap-2 ${verdict !== null ? "mt-3" : "mt-1"}`}>
        {rows.map((row) => (
          <div key={row.label}>
            <dt className="text-sm text-fg-muted">{row.label}</dt>
            <dd className="m-0">
              <MoveName fen={lesson.fenBefore} uci={row.move} orientation={orientation} />
              {row.facts.map((fact) => ` · ${fact}`).join("")}
            </dd>
          </div>
        ))}
      </dl>
      {children}
    </section>
  );
}

/**
 * A miss before the answer: why it isn't a better move, first and largest, then its rating
 * (`missRating`). The why is the engine's, under its name, unless the rule judged the move or
 * there is no rating to show: then it stands above the ratings, not as the engine's.
 */
export function Miss({ lesson, attempt }: { lesson: Lesson; attempt: Attempt }) {
  const rating = missRating(attempt, lesson.userMove);
  const text = <MissText lesson={lesson} attempt={attempt} />;
  if (!rating) {
    return (
      <div className="max-w-[65ch]">
        <Verdict>{text}</Verdict>
      </div>
    );
  }
  const facts = rating.versus ? [rating.rating, rating.versus] : [rating.rating];
  const rows = [{ label: m.practice_row_yours(), move: attempt.move, facts }];
  if (!attempt.verdict.pass && attempt.verdict.why === "rule") {
    return (
      <div className="flex max-w-[65ch] flex-col gap-3">
        <Verdict>{text}</Verdict>
        <EngineRatings lesson={lesson} verdict={null} rows={rows} />
      </div>
    );
  }
  return (
    <div className="max-w-[65ch]">
      <EngineRatings lesson={lesson} verdict={text} rows={rows} />
    </div>
  );
}

/**
 * After the answer: the verdict, how the moves it comes from compare, then the lesson it came
 * from, with what it teaches.
 */
function Answer({
  lesson,
  step,
  better,
  last,
  onNext,
  saveFailed,
  saving,
  onRetrySave,
}: {
  lesson: Lesson;
  step: Extract<PracticeStep, { kind: "reveal" }>;
  /** The better move to present (`revealedBetter`), as the board does. */
  better: string | null;
  last: boolean;
  onNext: () => void;
  saveFailed: boolean;
  saving: boolean;
  onRetrySave: () => void;
}) {
  const locale = getLocale();
  // Two answers: the verdict is of the last, and the first, a miss, is only named.
  const first = step.attempts.length > 1 ? step.attempts[0] : undefined;
  const answer = practiceVerdict(lesson.fenBefore, step, lesson.userMove, better);
  return (
    <>
      {answer && (
        <div className="max-w-[65ch]">
          <EngineRatings
            lesson={lesson}
            verdict={answer.verdict === null ? null : <Notation text={answer.verdict} />}
            rows={answer.rows.map((r) => ({ label: r.label, move: r.move, facts: [r.rating] }))}
          >
            {first && (
              <p className="m-0 mt-2 text-sm text-fg-muted">
                <MoveMessage
                  message={m.practice_first_try}
                  fen={lesson.fenBefore}
                  uci={first.move}
                  orientation={orientationOf(lesson.userColour)}
                />
              </p>
            )}
          </EngineRatings>
        </div>
      )}
      <section className="max-w-[65ch]">
        <p className="m-0 text-sm font-semibold text-fg-muted">{m.practice_principle()}</p>
        <h2 className="mt-0 mb-2 text-xl">
          <Notation text={lessonTitle(lesson, locale)} />
        </h2>
        <Explanation lesson={lesson} coachConcept={null} better={better} />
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
