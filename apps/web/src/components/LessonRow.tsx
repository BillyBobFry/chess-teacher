import { isImportedSource, type GameSource } from "@chess-teacher/contract";
import {
  CONSEQUENCE,
  lessonMove,
  MISSED_CHANCE,
  type GameMode,
  type Lesson,
  type LevelledStretch,
} from "@chess-teacher/core";
import { lessonTitle, moveText } from "@chess-teacher/lesson-text";
import { useQuery } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { configQuery, gameExplanationQuery, reviewExplanationQuery } from "../api/queries.ts";
import { m } from "../paraglide/messages.js";
import { getLocale } from "../paraglide/runtime.js";
import { Disclosure, DisclosureSkeleton, type Key } from "../ui/Disclosure.tsx";
import { SkeletonText } from "../ui/Skeleton.tsx";
import { LessonExplanation } from "./AiExplanation.tsx";
import { Futures, lessonFutures } from "./Futures.tsx";
import { LessonFeedback } from "./LessonFeedback.tsx";
import { Notation } from "./Notation.tsx";

/** A lesson row's summary: its move beside its title over a line of what happened. */
const SUMMARY_GRID = "grid grid-cols-[6rem_1fr] gap-x-3 gap-y-0.5";

/**
 * What became of a lesson; `tick` marks the outcomes the player can be pleased with. An
 * imported game's opponent was a real player, not ours, and nothing was shown during it, so
 * its lessons say only what happened in the game. One that expired wasn't punished before it
 * expired or the game ended (ADR 0003): "didn't lead to a quick punishment". A test game's are
 * worded alike: its opponent never got better to punish a mistake, and there were no lessons or
 * warnings while it was played either.
 */
function outcome(l: Lesson, source: GameSource, mode: GameMode): { text: string; tick: boolean } {
  const plain = (text: string) => ({ text, tick: false });
  const imported = isImportedSource(source) || mode === "test";
  if (l.status === "fixed") return { text: m.outcome_fixed(), tick: true };
  if (l.status === "triggered" && l.deferred) return plain(m.outcome_deferred());
  if (l.status === "triggered" && l.revealed) return plain(m.outcome_revealed());
  if (l.status === "triggered" && imported)
    return plain(l.kind === MISSED_CHANCE ? m.outcome_imported_chance_gone() : m.outcome_imported_punished());
  if (l.status === "triggered")
    return plain(l.kind === MISSED_CHANCE ? m.outcome_shown() : m.outcome_not_shown());
  if (l.status === "superseded") return plain(m.outcome_superseded());
  if (l.kind === CONSEQUENCE) return plain(imported ? m.outcome_imported_unpunished() : m.outcome_got_away());
  return plain(m.outcome_missed());
}

/**
 * A finished lesson as a row of a `DisclosureGroup`: its move, what it teaches and what became
 * of it; opened, its explanations and futures. `id` is its key in the group, unique there.
 */
export function LessonRow({
  id,
  lesson,
  source,
  mode,
  played,
  gameId,
  disabledLessons,
  open,
  note,
  fullStrength,
}: {
  id: Key;
  lesson: Lesson;
  /** Where its game came from: an imported game's lessons are worded for a real opponent. */
  source: GameSource;
  /** How its game was played: a test game's lessons are worded as an imported game's. */
  mode: GameMode;
  /** The moves really played from the mistake on (`playedLine`). */
  played: string[];
  gameId: string;
  /** The lessons its game had turned off (`TeachingConfig.disabledLessons`). */
  disabledLessons: readonly string[];
  open: boolean;
  /** Said after the outcome, where the row's place doesn't already say it. */
  note: string | null;
  /** The opponent's moves at full strength to punish it (`levelledStretch`), or null. */
  fullStrength: LevelledStretch | null;
}) {
  const locale = getLocale();
  const o = outcome(lesson, source, mode);
  return (
    <Disclosure
      id={id}
      summary={
        <span className={SUMMARY_GRID}>
          <span className={`font-semibold ${fullStrength ? "row-span-3" : "row-span-2"}`}>
            <Notation text={moveText(lessonMove(lesson), locale)} />
          </span>
          <span>
            <Notation text={lessonTitle(lesson, locale)} />
          </span>
          <span className="text-sm text-fg-muted">
            {o.text}
            {o.tick && <Check aria-hidden className="ms-1 inline size-4 align-[-0.15em] text-success" />}
            {note && ` · ${note}`}
          </span>
          {fullStrength && (
            <span className="col-start-2 text-sm text-fg-muted">{m.review_full_strength(fullStrength)}</span>
          )}
        </span>
      }
    >
      {open && (
        <LessonBody lesson={lesson} played={played} gameId={gameId} disabledLessons={disabledLessons} />
      )}
    </Disclosure>
  );
}

/**
 * An open lesson: the coach's explanation saved at its reveal, or else the one the game's
 * explanation wrote for it (D18), the facts, the futures.
 */
function LessonBody({
  lesson,
  played,
  gameId,
  disabledLessons,
}: {
  lesson: Lesson;
  played: string[];
  gameId: string;
  disabledLessons: readonly string[];
}) {
  const coach = useQuery(configQuery).data?.llmEnabled ?? false;
  const game = useQuery({ ...gameExplanationQuery(gameId), enabled: coach }).data;
  const parts =
    game?.status === "ready" ? game.lessons.find((l) => l.lessonId === lesson.id)?.parts : undefined;
  return (
    <>
      <LessonExplanation
        explanation={coach ? reviewExplanationQuery(gameId, lesson.id) : null}
        fromGame={
          game && parts ? { status: "ready", parts, coachedGamesRemaining: game.coachedGamesRemaining } : null
        }
        lesson={lesson}
        played={played}
        disabledLessons={disabledLessons}
      />
      <Futures {...lessonFutures(lesson, played)} end={null} />
      <LessonFeedback gameId={gameId} lessonId={lesson.id} />
    </>
  );
}

/** A lesson's row on its way, inside a `Skeleton`: its move, title and line of what happened. */
export function LessonRowSkeleton() {
  return (
    <DisclosureSkeleton
      summary={
        <div className={SUMMARY_GRID}>
          <SkeletonText className="row-span-2 w-12" />
          <SkeletonText className="w-4/5" />
          <SkeletonText className="w-1/2 text-sm" />
        </div>
      }
    />
  );
}
