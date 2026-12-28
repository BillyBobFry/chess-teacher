import { isImportedSource, type GameSource } from "@chess-teacher/contract";
import {
  EXTEND_PLIES,
  fullmoveOf,
  type BestLine,
  type Colour,
  type Lesson,
  type MoveVerdict,
} from "@chess-teacher/core";
import type { Move } from "chess.js";
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { canExtend, type AnalysisTask, type AnalysisTasks } from "../lib/analysis-tasks.ts";
import { heldHeight } from "../lib/held-height.ts";
import { moveTitle, playableMoves, shortLineText, spokenMove } from "../lib/moves.ts";
import { shownVerdict, verdictTaskKey, type ListedVerdict } from "../lib/verdict-marks.ts";
import { m } from "../paraglide/messages.js";
import { getLocale } from "../paraglide/runtime.js";
import { Alert } from "../ui/Alert.tsx";
import { Button } from "../ui/Button.tsx";
import { ProgressBar } from "../ui/ProgressBar.tsx";
import { orientationOf, type Orientation } from "./Board.tsx";
import { Futures } from "./Futures.tsx";
import { BlockLineButton } from "./MoveButton.tsx";
import { BestMark, CandidateMark, CostlyMark } from "./MoveList.tsx";
import { Notation } from "./Notation.tsx";

/** The first letter in capitals, as a sentence starts: "Knight to f3 was better." */
const capitalised = (text: string) => text.charAt(0).toLocaleUpperCase(getLocale()) + text.slice(1);

/** The box a sentence's mark sits in, one text line high, as in the move list's legend. */
const MARK_BOX = "flex h-6 w-4 shrink-0 items-center justify-center";

/**
 * The review's searches on the device (architecture §5.4, stage 2), by move (`verdictTaskKey`):
 * checking a candidate, and extending a comparison's lines.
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
 * Under the review's move table, what the engine says of the move selected there (UX-115 to
 * UX-121, UX-127), when it is one of the player's with something to say: a costly move's sentence
 * and comparison, a line saying a move was the engine's own choice, a silent move's engine's
 * choice and its line, with no figure, or, in a game saved before best lines, a candidate to
 * check on the device (`searches`). A lesson's move offers its lesson (`onShowLesson`), then the
 * engine's choice as a silent move's. Nothing for a move not judged or the opponent's.
 */
export function VerdictPanel({
  line,
  moves,
  selected,
  verdicts,
  lessons,
  userColour,
  source,
  searches,
  onShowLesson,
}: {
  /** The line on the board, whose moves these are. */
  line: number;
  /** Its moves, in order. */
  moves: Move[];
  /** The index of the move selected (just played on the board), or null at the start. */
  selected: number | null;
  /** The verdict on each of the player's moves, by index, as listed: a candidate stays one. */
  verdicts: ReadonlyMap<number, ListedVerdict>;
  /** The lesson on each lesson's move, by index. */
  lessons: ReadonlyMap<number, Lesson>;
  userColour: Colour;
  /** An imported game's comparison says the engine predicts both sides' moves (UX-121). */
  source: GameSource;
  searches: VerdictSearches;
  onShowLesson: (lesson: Lesson) => void;
}) {
  const move = selected === null ? undefined : moves[selected];
  if (selected === null || !move) return null;
  const key = verdictTaskKey(line, selected);
  const lesson = lessons.get(selected);
  const verdict = verdicts.get(selected);
  const orientation = orientationOf(userColour);
  if (lesson) {
    const lessonLine =
      verdict?.kind === "silent" || verdict?.kind === "costly" ? engineLine(move, verdict.best) : null;
    return (
      <Panel key={key} status={undefined}>
        <Button
          variant="link"
          className="pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          onPress={() => onShowLesson(lesson)}
        >
          {m.verdicts_see_lesson()}
        </Button>
        {/* The lesson already shows what the move lost, so only the engine's choice, as for a silent move. */}
        {lessonLine && (
          <div className="mt-3">
            <EngineChoice move={move} line={lessonLine} orientation={orientation} checked={false} />
          </div>
        )}
      </Panel>
    );
  }
  if (!verdict) return null;
  const check = verdict.kind === "candidate" ? searches.checks.get(key) : undefined;
  const judged = shownVerdict(verdict, searches.checks, line);
  const comparison = (costly: Costly) => (
    <>
      <CostlySentence move={move} verdict={costly} />
      <Comparison
        id={key}
        move={move}
        game={moves.slice(selected).map((mv) => mv.lan)}
        verdict={costly}
        userColour={userColour}
        source={source}
        extension={searches.extensions.get(key)}
        onExtend={() => searches.onExtend(selected, costly.best.line)}
        onStop={() => searches.onStopExtend(selected)}
      />
    </>
  );
  // A saved line that won't play from the move leaves nothing to compare, so no panel at all.
  if (judged.kind === "costly" && betterMove(move, judged))
    return (
      <Panel key={key} status={check?.status}>
        {comparison(judged)}
      </Panel>
    );
  if (judged.kind === "candidate")
    return (
      <Panel key={key} status={check?.status}>
        <Candidate
          move={move}
          check={check}
          onCheck={() => searches.onCheck(selected)}
          onStop={() => searches.onStopCheck(selected)}
        />
      </Panel>
    );
  // A check says what it found, best only when it was the search's own move (UX-116), and
  // otherwise, below, the engine's choice it found, with its line.
  if (check?.status === "done" && judged.kind === "best")
    return (
      <Panel key={key} status={check.status}>
        <CheckedSentence move={move} />
      </Panel>
    );
  if (judged.kind === "best")
    return (
      <Panel key={key} status={undefined}>
        <Sentence
          mark={<BestMark />}
          text={m.verdicts_best({ move: moveTitle(move) })}
          label={m.verdicts_best_label({ moveNumber: fullmoveOf(move.before), move: spokenMove(move) })}
        />
      </Panel>
    );
  if (judged.kind !== "silent") return null;
  const choiceLine = engineLine(move, judged.best);
  if (choiceLine)
    return (
      <Panel key={key} status={check?.status}>
        <EngineChoice
          move={move}
          line={choiceLine}
          orientation={orientation}
          checked={check?.status === "done"}
        />
      </Panel>
    );
  // A check whose line won't play still says what it found, where focus goes as it ends (UX-22);
  // a saved line that won't play leaves nothing to say.
  if (check?.status === "done")
    return (
      <Panel key={key} status={check.status}>
        <Sentence
          mark={null}
          text={m.verdicts_checked_not_costly_only({ move: moveTitle(move) })}
          label={m.verdicts_checked_not_costly_only_label({
            moveNumber: fullmoveOf(move.before),
            move: spokenMove(move),
          })}
        />
      </Panel>
    );
  return null;
}

/**
 * The panel's box, under a divider that sets it apart from the table (UX-49). `status` is a
 * candidate's check's, if any: when a check ends, focus goes to what replaced the control that
 * had it (UX-22), the panel's sentence, or, if it failed or was stopped, the button to check it
 * again.
 */
function Panel({
  status,
  children,
}: {
  status: AnalysisTask<unknown>["status"] | undefined;
  children: ReactNode;
}) {
  const box = useRef<HTMLElement>(null);
  const before = useRef(status);
  useEffect(() => {
    const was = before.current;
    before.current = status;
    if (was !== "running" || status === "running") return;
    const active = document.activeElement;
    if (active !== null && active !== document.body && !box.current?.contains(active)) return;
    const target = status === "done" ? "[data-sentence]" : "button";
    box.current?.querySelector<HTMLElement>(target)?.focus({ preventScroll: true });
  }, [status]);
  return (
    <section ref={box} aria-label={m.verdicts_panel()} className="border-t border-border pt-4 pb-4">
      {children}
    </section>
  );
}

/**
 * Where the panel sits, under the move table. When its panel shrinks, as a move with less to say,
 * or nothing, is selected, it keeps only the height that stops the review's scroll being clamped,
 * which would pull the table down under the pointer (UX-27): all of it with the review at its
 * end, none with the review a panel's height or more from its end. It gives the rest up as the
 * review is scrolled away from its end, so a short panel keeps blank space under it only where
 * giving it up would move the table. `reveal`
 * changes when a move is pressed in the table (`table`): then the review scrolls, at once, as a
 * list's navigation doesn't animate (UX-25), just enough to show the panel, but never so far that
 * the move pressed leaves the view. Give it a `key` per line, so another line starts with no
 * height held.
 */
export function VerdictSlot({
  reveal,
  table,
  children,
}: {
  reveal: number;
  table: () => HTMLElement | null;
  children: ReactNode;
}) {
  const slot = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = content.current;
    const outer = slot.current;
    if (!box || !outer) return;
    // Called on every scroll of the review, where the height held mostly stays as it was.
    let written = "";
    const hold = () => {
      const held = `${heldHeight(
        box.getBoundingClientRect().height,
        outer.getBoundingClientRect().height,
        scrollerOf(outer),
      )}px`;
      if (held === written) return;
      written = held;
      outer.style.minHeight = held;
    };
    hold();
    const observer = new ResizeObserver(hold);
    observer.observe(box);
    // Scrolling the review away from its end leaves room below the view to give the held height up into.
    const scrolled = (e: Event) => {
      if (e.target instanceof Node && e.target.contains(outer)) hold();
    };
    document.addEventListener("scroll", scrolled, { capture: true, passive: true });
    window.addEventListener("resize", hold);
    return () => {
      observer.disconnect();
      document.removeEventListener("scroll", scrolled, { capture: true });
      window.removeEventListener("resize", hold);
    };
  }, []);
  const revealed = useRef(reveal);
  useLayoutEffect(() => {
    if (revealed.current === reveal) return;
    revealed.current = reveal;
    const panel = content.current;
    const pressed = table()?.querySelector('[aria-current="true"]');
    const scroller = panel && scrollerOf(panel);
    if (!panel || !pressed || !scroller || panel.offsetHeight === 0) return;
    const view = scroller.getBoundingClientRect();
    const below = panel.getBoundingClientRect().bottom - view.bottom;
    const room = pressed.getBoundingClientRect().top - view.top;
    if (below > 0 && room > 0) scroller.scrollBy({ top: Math.min(below, room), behavior: "instant" });
  }, [reveal, table]);
  // The gap above is the slot's, kept whatever it holds: a margin on the panel would leave with it.
  return (
    <div ref={slot} className="mt-4">
      <div ref={content}>{children}</div>
    </div>
  );
}

/** The nearest box that scrolls `el`: the review's panel, or the drawer it is in on a phone. */
function scrollerOf(el: HTMLElement): HTMLElement | null {
  for (let at = el.parentElement; at; at = at.parentElement) {
    const { overflowY } = getComputedStyle(at);
    if ((overflowY === "auto" || overflowY === "scroll") && at.scrollHeight > at.clientHeight) return at;
  }
  return null;
}

type Costly = Extract<MoveVerdict, { kind: "costly" }>;

/** The engine's better move, played from where the costly move was, if the saved one plays there. */
const betterMove = (move: Move, verdict: Costly): Move | undefined =>
  playableMoves(move.before, [verdict.best.move])[0];

/**
 * The engine's line before `move`, as far as it plays from there, or null if it doesn't start with
 * the engine's choice: the line as the save keeps it, which nothing on the device has checked (D4).
 */
function engineLine(move: Move, best: BestLine): [Move, ...Move[]] | null {
  const [choice, ...rest] = playableMoves(move.before, best.line);
  return choice && choice.lan === best.move ? [choice, ...rest] : null;
}

/**
 * A line of the panel: its mark, its text with the move in figurines, and the same said in words
 * for screen readers (UX-106). Focusable from code, for when it replaces what had focus.
 */
function Sentence({ mark, text, label }: { mark: ReactNode; text: string; label: string }) {
  return (
    <p data-sentence tabIndex={-1} className="m-0 flex items-start gap-2 outline-none">
      <span className={MARK_BOX}>{mark}</span>
      <span aria-hidden>
        <Notation text={text} />
      </span>
      <span className="sr-only">{label}</span>
    </p>
  );
}

/** "14. Bd3 · 18 points lost · Nf3 was better", said in words (UX-117), with the costly mark. */
function CostlySentence({ move, verdict }: { move: Move; verdict: Costly }) {
  const better = betterMove(move, verdict);
  if (!better) return null;
  const points = verdict.shown.points;
  return (
    <Sentence
      mark={<CostlyMark />}
      text={m.verdicts_costly({ move: moveTitle(move), points, better: better.san })}
      label={m.verdicts_costly_label({
        moveNumber: fullmoveOf(move.before),
        move: spokenMove(move),
        points,
        better: capitalised(spokenMove(better)),
      })}
    />
  );
}

/** A checked candidate the search found was its own move: checked, and best. */
function CheckedSentence({ move }: { move: Move }) {
  return (
    <Sentence
      mark={<BestMark />}
      text={m.verdicts_checked_best({ move: moveTitle(move) })}
      label={m.verdicts_checked_best_label({ moveNumber: fullmoveOf(move.before), move: spokenMove(move) })}
    />
  );
}

/**
 * The engine's choice before a move that was not it (UX-127): "14. Bd3 · Nf3 was the engine's
 * choice", or after a check, that the move was checked and not costly, said in words too, then
 * the engine's line as a button that steps through it like every line (UX-58). It names the
 * choice and nothing more: no figure and no verdict, as a silent move's alternative may be of
 * equal value, so never "better" or "best" (UX-59).
 */
function EngineChoice({
  move,
  line,
  orientation,
  checked,
}: {
  move: Move;
  /** The engine's line, from its choice (`engineLine`). */
  line: [Move, ...Move[]];
  orientation: Orientation;
  /** A candidate the device's search found not costly, which says it was checked. */
  checked: boolean;
}) {
  const [choice] = line;
  const params = { move: moveTitle(move), choice: choice.san };
  const words = {
    moveNumber: fullmoveOf(move.before),
    move: spokenMove(move),
    choice: capitalised(spokenMove(choice)),
  };
  return (
    <>
      <Sentence
        mark={null}
        text={checked ? m.verdicts_checked_not_costly(params) : m.verdicts_engine_choice(params)}
        label={checked ? m.verdicts_checked_not_costly_label(words) : m.verdicts_engine_choice_label(words)}
      />
      {/* Under the sentence's text, past its mark's box. */}
      <div className="mt-1 ps-6">
        <BlockLineButton moves={line} orientation={orientation}>
          {m.verdicts_engine_line({ line: shortLineText(line) })}
        </BlockLineButton>
      </div>
    </>
  );
}

/**
 * A candidate before it is checked: that it may be costly, with no figure and no better move, as
 * nothing is known of either yet, why, and the button to check it. While it is checked the button
 * waits, its name unchanged (UX-12), with Stop beside it, and selecting another move stops it
 * (`runningElsewhere`); if the check fails it says so, and pressing it again tries again.
 */
function Candidate({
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
  const moveNumber = fullmoveOf(move.before);
  return (
    <>
      <Sentence
        mark={<CandidateMark />}
        text={m.verdicts_candidate({ move: moveTitle(move) })}
        label={m.verdicts_candidate_label({ moveNumber, move: spokenMove(move) })}
      />
      <p className="mt-1 mb-3 text-sm text-fg-muted">{m.verdicts_old_note()}</p>
      {/* Short enough to stay on one line beside Stop, so nothing moves while it checks (UX-27). */}
      <div className="flex items-center gap-2">
        <Button isPending={checking} onPress={onCheck}>
          {m.verdicts_check()}
        </Button>
        {checking && <Button onPress={onStop}>{m.verdicts_stop_checking()}</Button>}
      </div>
      {check?.status === "failed" && (
        <Alert className="mt-2">{m.verdicts_check_failed({ moveNumber })}</Alert>
      )}
    </>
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
 * the state when the control that had it goes. Selecting another move stops the search
 * (`runningElsewhere`).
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
