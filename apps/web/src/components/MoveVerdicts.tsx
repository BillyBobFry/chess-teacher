import { isImportedSource, type GameSource } from "@chess-teacher/contract";
import {
  COSTLY_THRESHOLD,
  fullmoveOf,
  lessonCost,
  winChance,
  type Colour,
  type Lesson,
  type MoveVerdict,
  type VerdictRow,
} from "@chess-teacher/core";
import type { Move } from "chess.js";
import { useId } from "react";
import { lineMoves, moveTitle, spokenMove } from "../lib/moves.ts";
import { m } from "../paraglide/messages.js";
import { getLocale } from "../paraglide/runtime.js";
import { Button } from "../ui/Button.tsx";
import { Disclosure, DisclosureGroup, type Key } from "../ui/Disclosure.tsx";
import { Futures } from "./Futures.tsx";
import { CostlyMark, LessonMark } from "./MoveList.tsx";
import { Notation } from "./Notation.tsx";

/** A costly move's key in the review's group of disclosures, unique beside the lessons' ids. */
export const verdictKey = (line: number, index: number): Key => `verdict-${line}-${index}`;

/** Points of winning chances as the list says them: a whole number (UX-117). */
const points = (cost: number) => Math.round(cost);

/** The first letter in capitals, as a sentence starts: "Knight to f3 was better." */
const capitalised = (text: string) => text.charAt(0).toLocaleUpperCase(getLocale()) + text.slice(1);

/** The box a row's mark sits in, one text line high, so rows with and without one line up. */
const MARK_BOX = "flex h-6 w-3 shrink-0 items-center justify-center";

/** A row that is text: the rule of a disclosure row and the box of its summary, nothing to press. */
const TEXT_ROW = "border-b border-border px-1 py-2.5";

/**
 * The review's list of the player's moves on the line on the board (UX-115 to UX-121): runs of
 * the engine's own choices, costly moves, lessons' moves and moves not judged, from
 * `verdictRows`. A silent move has no row. A costly move opens its comparison in place, in the
 * same disclosure group as the lessons (`open`), so one of them is open at a time; a lesson's
 * move opens its lesson's own row (`onShowLesson`).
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
}) {
  const heading = useId();
  const numberOf = (index: number) => {
    const move = moves[index];
    return move ? fullmoveOf(move.before) : null;
  };
  const indexOf = new Map(
    rows.flatMap((row) => (row.kind === "costly" ? [[verdictKey(line, row.index), row.index] as const] : [])),
  );
  return (
    <section aria-labelledby={heading}>
      <h3 id={heading} className="mt-0 mb-1 text-base">
        {m.verdicts_heading()}
      </h3>
      <p className="mt-0 mb-2 text-sm text-fg-muted">{m.verdicts_intro({ threshold: COSTLY_THRESHOLD })}</p>
      <DisclosureGroup
        className="mb-4"
        expanded={open}
        onExpandedChange={(key) => onOpen(key, key === null ? null : (indexOf.get(key) ?? null))}
      >
        <ol className="m-0 list-none p-0">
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
            return (
              <li key={key} className="pointer-coarse:py-1">
                <Disclosure id={key} summary={<CostlySummary move={move} verdict={row} />}>
                  {open === key && (
                    <Comparison
                      id={String(key)}
                      move={move}
                      // What happened, for as many moves as the engine's line has.
                      played={moves.slice(row.index, row.index + row.best.line.length).map((mv) => mv.lan)}
                      verdict={row}
                      userColour={userColour}
                      source={source}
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

type Costly = Extract<MoveVerdict, { kind: "costly" }>;

/** The engine's better move, played from where the costly move was. */
const betterMove = (move: Move, verdict: Costly): Move | undefined =>
  lineMoves(move.before, [verdict.best.move])[0];

/** "14. Bd3 · 18 points lost · Nf3 was better", said in words (UX-117), with the costly mark. */
function CostlySummary({ move, verdict }: { move: Move; verdict: Costly }) {
  const better = betterMove(move, verdict);
  if (!better) return null;
  const lost = points(verdict.cost);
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
              : m.verdicts_lesson({ move: title, points: points(cost) })
          }
        />
      </span>
      <span className="sr-only">
        {cost === null
          ? m.verdicts_lesson_plain_label({ moveNumber, move: words })
          : m.verdicts_lesson_label({ moveNumber, move: words, points: points(cost) })}
      </span>
    </Button>
  );
}

/**
 * A costly move's comparison (UX-119): what happened after it beside the engine's line, stepped
 * together for as long as the engine's stored line, ending on the difference between the two
 * moves, from the searches before and after the move, not the lines' last positions.
 */
function Comparison({
  id,
  move,
  played,
  verdict,
  userColour,
  source,
}: {
  id: string;
  move: Move;
  /** The move and what followed it in the game (UCI). */
  played: string[];
  verdict: Costly;
  userColour: Colour;
  source: GameSource;
}) {
  const better = betterMove(move, verdict);
  if (!better) return null;
  return (
    <Futures
      lines={{
        id,
        fenBefore: move.before,
        userColour,
        yours: played,
        real: true,
        better: verdict.best.line,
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
        before: Math.round(winChance(verdict.best.score)),
        move: move.san,
        after: Math.round(winChance(verdict.score)),
        points: points(verdict.cost),
      })}
    />
  );
}
