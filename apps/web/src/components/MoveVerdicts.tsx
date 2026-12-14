import { isImportedSource, type GameSource } from "@chess-teacher/contract";
import {
  COSTLY_THRESHOLD,
  EXTEND_PLIES,
  fullmoveOf,
  lessonCost,
  type Colour,
  type Lesson,
  type MoveVerdict,
  type VerdictRow,
} from "@chess-teacher/core";
import type { Move } from "chess.js";
import { useEffect, useEffectEvent, useId, useRef } from "react";
import { canExtend, type AnalysisTask, type AnalysisTasks } from "../lib/analysis-tasks.ts";
import { lineMoves, moveTitle, spokenMove } from "../lib/moves.ts";
import { m } from "../paraglide/messages.js";
import { getLocale } from "../paraglide/runtime.js";
import { Alert } from "../ui/Alert.tsx";
import { Button } from "../ui/Button.tsx";
import { Disclosure, DisclosureGroup, type Key } from "../ui/Disclosure.tsx";
import { ProgressBar } from "../ui/ProgressBar.tsx";
import { Futures } from "./Futures.tsx";
import { CostlyMark, LessonMark } from "./MoveList.tsx";
import { Notation } from "./Notation.tsx";

/** A costly move's key in the review's group of disclosures, unique beside the lessons' ids. */
export const verdictKey = (line: number, index: number): Key => `verdict-${line}-${index}`;

/** The first letter in capitals, as a sentence starts: "Knight to f3 was better." */
const capitalised = (text: string) => text.charAt(0).toLocaleUpperCase(getLocale()) + text.slice(1);

/** The box a row's mark sits in, one text line high, so rows with and without one line up. */
const MARK_BOX = "flex h-6 w-3 shrink-0 items-center justify-center";

/** A row that is text: the rule of a disclosure row and the box of its summary, nothing to press. */
const TEXT_ROW = "border-b border-border px-1 py-2.5";

/**
 * The review's searches on the device (architecture §5.4, stage 2), by row key
 * (`verdictKey`): checking a candidate, and extending a comparison's lines.
 */
export interface VerdictSearches {
  checks: AnalysisTasks<MoveVerdict>;
  /** Checks the candidate at `index`. */
  onCheck: (index: number) => void;
  onStopCheck: (index: number) => void;
  extensions: AnalysisTasks<string[]>;
  /** Extends the comparison of the costly move at `index`, whose engine's line is `line`. */
  onExtend: (index: number, line: string[]) => void;
  onStopExtend: (index: number) => void;
}

/**
 * The review's list of the player's moves on the line on the board (UX-115 to UX-121): runs of
 * the engine's own choices, costly moves, lessons' moves and moves not judged, from
 * `verdictRows`; in a game saved before best lines, its candidates, each checked by a search on
 * the device when pressed (`searches`). A silent move has no row. A costly move opens its
 * comparison in place, in the same disclosure group as the lessons (`open`), so one of them is
 * open at a time; a lesson's move opens its lesson's own row (`onShowLesson`).
 */
export function MoveVerdicts({
  rows,
  line,
  moves,
  userColour,
  source,
  lessons,
  open,
  onOpen,
  onShowLesson,
  searches,
}: {
  rows: VerdictRow[];
  /** The line on the board, whose moves these are. */
  line: number;
  /** Its moves, in order. */
  moves: Move[];
  userColour: Colour;
  /** An imported game's comparison says the engine predicts both sides' moves (UX-121). */
  source: GameSource;
  /** The lesson on each lesson's move, by index. */
  lessons: ReadonlyMap<number, Lesson>;
  open: Key | null;
  /** Opens a costly move's comparison at its move, or closes what is open (null). */
  onOpen: (key: Key | null, index: number | null) => void;
  onShowLesson: (lesson: Lesson) => void;
  searches: VerdictSearches;
}) {
  const heading = useId();
  const { checks } = searches;
  const numberOf = (index: number) => {
    const move = moves[index];
    return move ? fullmoveOf(move.before) : null;
  };
  /** A row's verdict, if it is costly: a costly move's, or a candidate's that a check found costly. */
  const costlyOf = (row: VerdictRow): Costly | null => {
    if (row.kind === "costly") return row;
    if (row.kind !== "candidate") return null;
    const check = checks.get(String(verdictKey(line, row.index)));
    return check?.status === "done" && check.result.kind === "costly" ? check.result : null;
  };
  const indexOf = new Map(
    rows.flatMap((row) => {
      const costly = costlyOf(row);
      return costly ? [[verdictKey(line, costly.index), costly.index] as const] : [];
    }),
  );
  const list = useSettledFocus(checks);
  return (
    <section aria-labelledby={heading}>
      <h3 id={heading} className="mt-0 mb-1 text-base">
        {m.verdicts_heading()}
      </h3>
      <p className="mt-0 mb-2 text-sm text-fg-muted">{m.verdicts_intro({ threshold: COSTLY_THRESHOLD })}</p>
      {rows.some((row) => row.kind === "candidate") && (
        <p className="mt-0 mb-2 text-sm text-fg-muted">{m.verdicts_old_note()}</p>
      )}
      <DisclosureGroup
        className="mb-4"
        expanded={open}
        onExpandedChange={(key) => onOpen(key, key === null ? null : (indexOf.get(key) ?? null))}
      >
        <ol ref={list} className="m-0 list-none p-0">
          {rows.map((row) => {
            if (row.kind === "run") {
              const first = numberOf(row.from);
              const last = numberOf(row.to);
              if (first === null || last === null) return null;
              return (
                <li key={`run-${row.from}`} className={TEXT_ROW}>
                  {first === last ? m.verdicts_run_one({ first }) : m.verdicts_run({ first, last })}
                </li>
              );
            }
            const move = moves[row.index];
            if (!move) return null;
            if (row.kind === "notJudged")
              return (
                <li key={`not-judged-${row.index}`} className={TEXT_ROW}>
                  {m.verdicts_not_judged({ moveNumber: fullmoveOf(move.before) })}
                </li>
              );
            if (row.kind === "lesson") {
              const lesson = lessons.get(row.index);
              if (!lesson) return null;
              return (
                // Apart from the next row that is a button, by 8px on touch (UX-23).
                <li key={`lesson-${lesson.id}`} className="border-b border-border pointer-coarse:py-1">
                  <LessonMoveRow move={move} lesson={lesson} onPress={() => onShowLesson(lesson)} />
                </li>
              );
            }
            const key = verdictKey(line, row.index);
            const costly = costlyOf(row);
            if (costly === null) {
              if (row.kind !== "candidate") return null;
              const check = checks.get(String(key));
              return (
                <li key={key} data-row={String(key)} className={CANDIDATE_ROW}>
                  {check?.status === "done" ? (
                    <CheckedRow move={move} verdict={check.result} />
                  ) : (
                    <CandidateRow
                      move={move}
                      check={check}
                      onCheck={() => searches.onCheck(row.index)}
                      onStop={() => searches.onStopCheck(row.index)}
                    />
                  )}
                </li>
              );
            }
            return (
              <li key={key} data-row={String(key)} className="pointer-coarse:py-1">
                <Disclosure id={key} summary={<CostlySummary move={move} verdict={costly} />}>
                  {open === key && (
                    <Comparison
                      id={String(key)}
                      move={move}
                      game={moves.slice(row.index).map((mv) => mv.lan)}
                      verdict={costly}
                      userColour={userColour}
                      source={source}
                      extension={searches.extensions.get(String(key))}
                      onExtend={() => searches.onExtend(row.index, costly.best.line)}
                      onStop={() => searches.onStopExtend(row.index)}
                    />
                  )}
                </Disclosure>
              </li>
            );
          })}
        </ol>
      </DisclosureGroup>
    </section>
  );
}

/**
 * A candidate's row: the row's button, and Stop beside it while it is checked, on one line; once
 * checked, its text in a box as tall as the button, on every pointer, so the list doesn't move.
 */
const CANDIDATE_ROW = "flex items-center gap-2 border-b border-border pointer-coarse:py-1";

/**
 * Keeps keyboard focus on a row when what had it goes as a check ends or stops: the row's
 * button, or the text that replaced it (UX-22). Returns the list's ref.
 */
function useSettledFocus(checks: AnalysisTasks<MoveVerdict>) {
  const list = useRef<HTMLOListElement>(null);
  const before = useRef(checks);
  useEffect(() => {
    const ended = [...before.current].filter(
      ([key, task]) => task.status === "running" && checks.get(key)?.status !== "running",
    );
    before.current = checks;
    const lost = document.activeElement === null || document.activeElement === document.body;
    for (const [key] of ended) {
      const row = list.current?.querySelector(`[data-row="${key}"]`);
      if (!lost && !row?.contains(document.activeElement)) continue;
      row?.querySelector<HTMLElement>("button, [tabindex='-1']")?.focus({ preventScroll: true });
    }
  }, [checks]);
  return list;
}

type Costly = Extract<MoveVerdict, { kind: "costly" }>;

/** The engine's better move, played from where the costly move was. */
const betterMove = (move: Move, verdict: Costly): Move | undefined =>
  lineMoves(move.before, [verdict.best.move])[0];

/** "14. Bd3 · 18 points lost · Nf3 was better", said in words (UX-117), with the costly mark. */
function CostlySummary({ move, verdict }: { move: Move; verdict: Costly }) {
  const better = betterMove(move, verdict);
  if (!better) return null;
  const lost = verdict.shown.points;
  return (
    <span className="flex items-start gap-2">
      <span className={MARK_BOX}>
        <CostlyMark />
      </span>
      <span aria-hidden>
        <Notation text={m.verdicts_costly({ move: moveTitle(move), points: lost, better: better.san })} />
      </span>
      <span className="sr-only">
        {m.verdicts_costly_label({
          moveNumber: fullmoveOf(move.before),
          move: spokenMove(move),
          points: lost,
          better: capitalised(spokenMove(better)),
        })}
      </span>
    </span>
  );
}

/**
 * A lesson's move in the list: its lesson's mark, and its own figure only when that reaches the
 * threshold (`lessonCost`), so no row says "1 points" (UX-117). Pressing it opens the lesson.
 */
function LessonMoveRow({ move, lesson, onPress }: { move: Move; lesson: Lesson; onPress: () => void }) {
  const cost = lessonCost(lesson);
  const title = moveTitle(move);
  const moveNumber = fullmoveOf(move.before);
  const words = spokenMove(move);
  return (
    <Button
      variant="item"
      className="flex w-full items-start gap-2 py-2.5 pointer-coarse:min-h-11"
      onPress={onPress}
    >
      <span className={MARK_BOX}>
        <LessonMark kind={lesson.kind} mark="mistake" />
      </span>
      <span aria-hidden>
        <Notation
          text={
            cost === null
              ? m.verdicts_lesson_plain({ move: title })
              : m.verdicts_lesson({ move: title, points: cost })
          }
        />
      </span>
      <span className="sr-only">
        {cost === null
          ? m.verdicts_lesson_plain_label({ moveNumber, move: words })
          : m.verdicts_lesson_label({ moveNumber, move: words, points: cost })}
      </span>
    </Button>
  );
}

/**
 * A candidate's row before it is checked: a button with no figure and no better move, as
 * nothing is known of either yet. While it is checked it waits, its name unchanged (UX-12),
 * with Stop beside it; if the check fails it says so, and pressing it again tries again.
 */
function CandidateRow({
  move,
  check,
  onCheck,
  onStop,
}: {
  move: Move;
  check: AnalysisTask<MoveVerdict> | undefined;
  onCheck: () => void;
  onStop: () => void;
}) {
  const checking = check?.status === "running";
  const title = moveTitle(move);
  const moveNumber = fullmoveOf(move.before);
  return (
    <div className="flex grow flex-col">
      <div className="flex items-center gap-2">
        <Button
          variant="item"
          className="flex grow items-start gap-2 py-2.5 pointer-coarse:min-h-11"
          isPending={checking}
          onPress={onCheck}
        >
          <span className={MARK_BOX} />
          <span aria-hidden>
            <Notation
              text={checking ? m.verdicts_checking({ move: title }) : m.verdicts_candidate({ move: title })}
            />
          </span>
          <span className="sr-only">
            {m.verdicts_candidate_label({ moveNumber, move: spokenMove(move) })}
          </span>
        </Button>
        {checking && (
          <Button className="shrink-0" onPress={onStop}>
            {m.verdicts_stop_checking()}
          </Button>
        )}
      </div>
      {check?.status === "failed" && (
        <Alert className="mb-2">{m.verdicts_check_failed({ moveNumber })}</Alert>
      )}
    </div>
  );
}

/**
 * A checked candidate the search found not costly: text, nothing to open. It says best only
 * when the move was the search's own move (UX-116). It takes focus when it replaces the
 * button that had it (`useSettledFocus`).
 */
function CheckedRow({ move, verdict }: { move: Move; verdict: MoveVerdict }) {
  const title = moveTitle(move);
  const moveNumber = fullmoveOf(move.before);
  const words = spokenMove(move);
  const best = verdict.kind === "best";
  return (
    <span
      tabIndex={-1}
      className="flex grow items-start gap-2 px-1 py-2.5 outline-none pointer-coarse:min-h-11"
    >
      <span className={MARK_BOX} />
      <span aria-hidden>
        <Notation
          text={
            best ? m.verdicts_checked_best({ move: title }) : m.verdicts_checked_not_costly({ move: title })
          }
        />
      </span>
      <span className="sr-only">
        {best
          ? m.verdicts_checked_best_label({ moveNumber, move: words })
          : m.verdicts_checked_not_costly_label({ moveNumber, move: words })}
      </span>
    </span>
  );
}

/**
 * A costly move's comparison (UX-119): what happened after it beside the engine's line, stepped
 * together for as long as the engine's line, ending on the difference between the two moves,
 * from the searches before and after the move, not the lines' last positions. A stored line
 * that ends before the difference shows on the board can be extended by the device's analyst
 * (`extension`); the difference at its end stays the same, as it is the moves', not the lines'.
 */
function Comparison({
  id,
  move,
  game,
  verdict,
  userColour,
  source,
  extension,
  onExtend,
  onStop,
}: {
  id: string;
  move: Move;
  /** The move and every move after it in the game (UCI). */
  game: string[];
  verdict: Costly;
  userColour: Colour;
  source: GameSource;
  extension: AnalysisTask<string[]> | undefined;
  onExtend: () => void;
  onStop: () => void;
}) {
  const better = betterMove(move, verdict);
  if (!better) return null;
  const stored = verdict.best.line;
  const line = extension?.status === "done" ? extension.result : stored;
  return (
    <>
      <Futures
        lines={{
          id,
          fenBefore: move.before,
          userColour,
          // What happened, for as many moves as the engine's line has.
          yours: game.slice(0, line.length),
          real: true,
          better: line,
        }}
        text={{
          note: (isImportedSource(source) ? m.comparison_note_imported : m.comparison_note)({
            better: better.san,
          }),
          yours: m.comparison_yours(),
          better: m.comparison_engine(),
        }}
        end={m.comparison_difference({
          better: better.san,
          before: verdict.shown.before,
          move: move.san,
          after: verdict.shown.after,
          points: verdict.shown.points,
        })}
      />
      {canExtend(move.before, userColour, stored, game.slice(0, stored.length)) && (
        <ExtendLines
          task={extension}
          added={line.length - stored.length}
          onExtend={onExtend}
          onStop={onStop}
        />
      )}
    </>
  );
}

/**
 * Extending a comparison's lines: the offer, the search's progress with Stop (UX-109), and once
 * done, how far they went. Each state is laid over the others in one slot, as tall as the
 * tallest, so nothing under it moves as one gives way to the next (UX-27); focus goes with
 * the state when the control that had it goes. Closing the comparison stops the search, as
 * leaving the page does (UX-109), as nothing would show where it is or stop it.
 */
function ExtendLines({
  task,
  added,
  onExtend,
  onStop,
}: {
  task: AnalysisTask<string[]> | undefined;
  /** Plies the engine's line has gained. */
  added: number;
  onExtend: () => void;
  onStop: () => void;
}) {
  const status = task?.status ?? "offered";
  const plies = task?.status === "running" ? task.progress : 0;
  const where = m.comparison_extending({ plies, total: EXTEND_PLIES });
  const stopOnClose = useEffectEvent(() => {
    if (task?.status === "running") onStop();
  });
  useEffect(() => () => stopOnClose(), []);
  const slot = useRef<HTMLDivElement>(null);
  const shown = useRef(status);
  useEffect(() => {
    if (shown.current === status) return;
    shown.current = status;
    const active = document.activeElement;
    if (active !== document.body && !slot.current?.contains(active)) return;
    slot.current?.querySelector<HTMLElement>("[data-shown] button, [data-shown] [tabindex='-1']")?.focus();
  }, [status]);
  const layer = (on: boolean) => ({
    className: `col-start-1 row-start-1 flex flex-col items-start gap-2 ${on ? "" : "invisible"}`,
    "data-shown": on ? "" : undefined,
  });
  return (
    <div className="mt-3">
      {status === "failed" && <Alert className="mb-2">{m.comparison_extend_failed()}</Alert>}
      <div ref={slot} className="grid">
        <div {...layer(status === "offered" || status === "failed")}>
          <p className="m-0 text-sm text-fg-muted">{m.comparison_extend_note()}</p>
          <Button onPress={onExtend}>{m.comparison_extend()}</Button>
        </div>
        <div {...layer(status === "running")}>
          <p className="m-0 tabular-nums" aria-hidden>
            {where}
          </p>
          <ProgressBar value={plies} max={EXTEND_PLIES} label={where} />
          <Button onPress={onStop}>{m.comparison_stop_extending()}</Button>
        </div>
        <div {...layer(status === "done")}>
          <p tabIndex={-1} className="m-0 text-sm text-fg-muted outline-none">
            {m.comparison_extended({ plies: added })}
          </p>
        </div>
      </div>
    </div>
  );
}
