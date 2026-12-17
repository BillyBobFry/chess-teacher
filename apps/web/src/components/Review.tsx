import type { GameSource } from "@chess-teacher/contract";
import {
  gameOutcome,
  identifyOpening,
  isStandardStart,
  lineOf,
  levelledStretch,
  moveCandidates,
  moveVerdicts,
  playedLine,
  reviewLessons,
  reviewTree,
  type Lesson,
  type MoveVerdict,
  type ReviewLine,
  type SessionState,
} from "@chess-teacher/core";
import { moveText } from "@chess-teacher/lesson-text";
import { ParaglideMessage } from "@inlang/paraglide-js-react";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { gameExplanationQuery } from "../api/queries.ts";
import { getAnalyst } from "../engine/engines.ts";
import { useAnalysisTasks } from "../game/useAnalysisTasks.ts";
import type { Replay } from "../game/useReplay.ts";
import { checkWork, extendWork, runningElsewhere } from "../lib/analysis-tasks.ts";
import { openingBookQuery } from "../lib/openings.ts";
import { punishingMoves } from "../lib/replay.ts";
import { shownVerdicts, verdictMarks, verdictTaskKey } from "../lib/verdict-marks.ts";
import type { Key } from "../ui/Disclosure.tsx";
import { orientationOf } from "./Board.tsx";
import { GameExplanation, shownNotes } from "./GameExplanation.tsx";
import { LessonRow } from "./LessonRow.tsx";
import { MoveList } from "./MoveList.tsx";
import { VerdictPanel, VerdictSlot } from "./VerdictPanel.tsx";
import { m } from "../paraglide/messages.js";
import { getLocale } from "../paraglide/runtime.js";
import { Button } from "../ui/Button.tsx";
import { DisclosureGroup } from "../ui/Disclosure.tsx";
import { SkeletonText } from "../ui/Skeleton.tsx";
import { Notation } from "./Notation.tsx";
import { OpeningPageLink } from "./OpeningPageLink.tsx";

/** A lesson's row in the review, so it can be scrolled to (from a link, or the replay). */
export const lessonRowId = (lessonId: Key) => `review-lesson-${lessonId}`;

/**
 * Post-game review: every lesson, with its explanations and futures on demand. Where the player
 * went back and played on differently, what they played first hangs off the move they went
 * back to, indented, with its own lessons: a tree of the lines they played. Then the moves of the
 * line on the replay's board, each of which puts the board there, the player's marked with the
 * engine's verdict on them, and under them what the engine says of the move selected
 * (`VerdictPanel`).
 */
export function Review({
  gameId,
  source,
  state,
  result,
  replay,
  openLesson,
  onNewGame,
  onBackToGame,
  onProgress,
}: {
  gameId: string;
  /** Where the game came from: an imported game's lessons are worded for a real opponent. */
  source: GameSource;
  state: SessionState;
  result: string;
  /** The game on the board: which lesson is open, and the line whose moves are listed. */
  replay: Replay;
  /** A lesson to start open and scrolled to (a link from a principle's page), or null. */
  openLesson: number | null;
  onNewGame: () => void;
  /**
   * Returns to a game still in progress, when this review is of an earlier game. Null when
   * there isn't one; then the next step is a new game.
   */
  onBackToGame: (() => void) | null;
  onProgress?: () => void;
}) {
  const lessons = reviewLessons(state);
  const tree = useMemo(() => reviewTree(state), [state]);
  const branched = tree.items.some((i) => i.kind === "line");
  // Praise for a clean game is only earned by finishing it without losing (UX-30).
  const earned = ["won", "drawn"].includes(gameOutcome(state));
  const { open, openLesson: setOpen } = replay;
  const shownLine = useMemo(() => lineOf(state, replay.line), [state, replay.line]);
  const lineMoves = shownLine.moves;
  // A game saved before best lines has candidates instead (none otherwise), checked on request.
  const verdicts = useMemo(
    () =>
      new Map(
        [...moveVerdicts(state, shownLine), ...moveCandidates(state, shownLine)].map((v) => [v.index, v]),
      ),
    [state, shownLine],
  );
  // The searches on the device, for this page only (architecture §5.4, stage 2).
  const checks = useAnalysisTasks<MoveVerdict>();
  const extensions = useAnalysisTasks<string[]>();
  // Selecting another move, or another line, stops the searches of the move that was selected:
  // only its panel shows where they are and offers Stop (UX-109).
  const selectedKey = replay.step > 0 ? verdictTaskKey(replay.line, replay.step - 1) : null;
  const stopElsewhere = useEffectEvent((key: string | null) => {
    for (const at of runningElsewhere(checks.tasks, key)) checks.stop(at);
    for (const at of runningElsewhere(extensions.tasks, key)) extensions.stop(at);
  });
  useEffect(() => stopElsewhere(selectedKey), [selectedKey]);
  // The first lesson on each lesson's move: what its panel offers.
  const lessonOn = useMemo(() => {
    const on = new Map<number, Lesson>();
    for (const { lesson, at } of replay.lessons) if (!on.has(at)) on.set(at, lesson);
    return on;
  }, [replay.lessons]);
  const marks = useMemo(
    () =>
      verdictMarks(
        shownVerdicts([...verdicts.values()], checks.tasks, replay.line),
        new Set(lessonOn.keys()),
      ),
    [verdicts, checks.tasks, replay.line, lessonOn],
  );
  // Counts the moves pressed in the table, so the panel under it shows what it says of each.
  const [pressed, setPressed] = useState(0);
  const table = useRef<HTMLDivElement>(null);
  const tableBox = useCallback(() => table.current, []);
  const lessonAt = useMemo(
    () => new Map(replay.lessons.map(({ lesson, at }) => [at, lesson.kind])),
    [replay.lessons],
  );
  const punished = useMemo(() => punishingMoves(replay.lessons), [replay.lessons]);
  const levelled = useMemo(() => new Set(replay.levelled.keys()), [replay.levelled]);
  // Read from the cache `GameExplanation` fills: never fetched for this alone.
  const explanation = useQuery({ ...gameExplanationQuery(gameId), enabled: false }).data ?? null;
  const notes = useMemo(
    () =>
      // Notes are on the game's own line.
      new Set(replay.line === state.line ? shownNotes(explanation, state).map((n) => n.moveIndex) : []),
    [explanation, state, replay.line],
  );
  useEffect(() => {
    // Instant, so nothing moves under reduced motion (UX-26). Only on arrival: the player
    // scrolls from there.
    if (openLesson !== null)
      document.getElementById(lessonRowId(openLesson))?.scrollIntoView({ block: "start" });
  }, [openLesson]);
  return (
    <section className="review">
      <h2>{m.review_title()}</h2>
      {/* One group: the opening sits right under the result (UX-49). */}
      <div className="muted my-4">
        <p className="m-0">{result}</p>
        <OpeningName startFen={state.startFen} moves={state.moves} />
      </div>
      <GameExplanation gameId={gameId} state={state} onShowMove={replay.showMove} />
      {lessons.length === 0 ? (
        <p>{earned ? m.review_none() : m.review_none_neutral()}</p>
      ) : (
        <>
          {branched && <p className="text-sm text-fg-muted">{m.review_branch_note()}</p>}
          <DisclosureGroup className="mb-4" expanded={open} onExpandedChange={setOpen}>
            <Line line={tree} source={source} state={state} gameId={gameId} open={open} />
          </DisclosureGroup>
        </>
      )}
      <h3 className="mt-0 mb-2 text-base">{m.panel_moves()}</h3>
      <div ref={table}>
        <MoveList
          startFen={state.startFen}
          moves={lineMoves}
          orientation={orientationOf(state.userColour)}
          replay={{
            step: replay.step,
            onStep: (step) => {
              setPressed((n) => n + 1);
              replay.go(step);
            },
            lessons: lessonAt,
            punished,
            levelled,
            notes,
            bookExit: replay.bookExit,
            verdicts: marks,
          }}
        />
      </div>
      {/* What the engine says of the move selected, under the table (UX-117). */}
      <VerdictSlot key={replay.line} reveal={pressed} table={tableBox}>
        <VerdictPanel
          line={replay.line}
          moves={replay.moves}
          selected={replay.step > 0 ? replay.step - 1 : null}
          verdicts={verdicts}
          lessons={lessonOn}
          userColour={state.userColour}
          source={source}
          searches={{
            checks: checks.tasks,
            onCheck: (index) => {
              const move = replay.moves[index];
              const played = shownLine.moves[index];
              const score = shownLine.scores[index];
              if (!move || played === undefined || score === undefined || score === null) return;
              const work = checkWork(getAnalyst, state.config.analysisMultipv, {
                fenBefore: move.before,
                index,
                played,
                score,
              });
              // What it finds shows in the panel whenever its move is selected.
              void checks.start(verdictTaskKey(replay.line, index), work, () => {});
            },
            onStopCheck: (index) => checks.stop(verdictTaskKey(replay.line, index)),
            extensions: extensions.tasks,
            onExtend: (index, line) => {
              const move = replay.moves[index];
              if (!move) return;
              const work = extendWork(getAnalyst, { fenBefore: move.before, line });
              void extensions.start(verdictTaskKey(replay.line, index), work, () => {});
            },
            onStopExtend: (index) => extensions.stop(verdictTaskKey(replay.line, index)),
          }}
          onShowLesson={(lesson) => {
            // Committed first: a lesson open above it closes, and the row would move after the scroll.
            flushSync(() => setOpen(lesson.id));
            // Instant, so nothing moves under reduced motion (UX-26); focus follows, for the keyboard.
            const row = document.getElementById(lessonRowId(lesson.id));
            row?.scrollIntoView({ block: "start" });
            row?.querySelector("button")?.focus({ preventScroll: true });
          }}
        />
      </VerdictSlot>
      <div className="actions">
        {/* With a game in progress, a new game would resign it; the way on is back to that game. */}
        <Button variant="primary" onPress={onBackToGame ?? onNewGame}>
          {onBackToGame ? m.game_back_to_current() : m.nav_new_game()}
        </Button>
        {onProgress && <Button onPress={onProgress}>{m.account_progress()}</Button>}
      </div>
    </section>
  );
}

/**
 * The opening the game played, by its ECO code and name ("B90 · Sicilian Defense: Najdorf
 * Variation"), worked out from its moves so every save has it. Nothing for a game the table
 * can't name. The names are the table's, in English. The name is the game's main line
 * (`state.moves`), whichever line is being replayed; the book's mark in the moves follows the
 * replayed line.
 */
export function OpeningName({ startFen, moves }: { startFen: string; moves: readonly string[] }) {
  const { data: book, isPending, errorUpdateCount } = useQuery(openingBookQuery);
  const opening = useMemo(() => book && identifyOpening(book, startFen, moves), [book, startFen, moves]);
  // Every first move from the start is named, so such a game always has a name: hold its line
  // while the book loads (UX-27), and nothing under it moves when the name comes. Quietly: it's
  // a detail, not what the page is waiting for. If the book can't load, the line goes, and
  // stays gone while it's tried again (on mounting again), so the page doesn't jump.
  if (isPending && errorUpdateCount === 0 && isStandardStart(startFen) && moves.length > 0)
    return (
      <div aria-hidden>
        <SkeletonText className="w-64 max-w-full" />
      </div>
    );
  if (!opening) return null;
  // The name is a link to the opening's page, when it has one; the code stays text.
  return (
    <p className="m-0">
      <ParaglideMessage
        message={m.review_opening}
        inputs={{ eco: opening.eco, name: opening.name }}
        markup={{
          opening: ({ children }) => <OpeningPageLink name={opening.name}>{children}</OpeningPageLink>,
        }}
      />
    </p>
  );
}

/** One line of play: its lessons, and the lines left behind from it, in the order they happened. */
function Line({
  line,
  source,
  state,
  gameId,
  open,
}: {
  line: ReviewLine;
  source: GameSource;
  state: SessionState;
  gameId: string;
  open: Key | null;
}) {
  const locale = getLocale();
  return (
    <ol className="m-0 list-none p-0">
      {line.items.map((item) =>
        item.kind === "lesson" ? (
          // The margin keeps what's just above it in view when it's scrolled to, such as the
          // earlier try it's in.
          <li key={`lesson-${item.lesson.id}`} id={lessonRowId(item.lesson.id)} className="scroll-mt-12">
            <LessonRow
              id={item.lesson.id}
              lesson={item.lesson}
              source={source}
              mode={state.mode ?? "standard"}
              played={playedLine(state, item.lesson)}
              gameId={gameId}
              disabledLessons={state.config.disabledLessons}
              open={open === item.lesson.id}
              // The tree already shows which try it was in.
              note={null}
              fullStrength={levelledStretch(state, item.lesson)}
            />
          </li>
        ) : (
          <li key={`line-${item.line.id}`} className="mt-3 mb-1 border-s-2 border-border ps-3">
            {item.line.firstMove && (
              <p className="m-0 text-sm font-semibold text-fg-muted">
                <Notation text={m.review_branch({ move: moveText(item.line.firstMove, locale) })} />
              </p>
            )}
            <Line line={item.line} source={source} state={state} gameId={gameId} open={open} />
          </li>
        ),
      )}
    </ol>
  );
}
