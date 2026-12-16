import type { ExplanationResponse } from "@chess-teacher/contract";
import { isConceptId, lessonBestSan, MISSED_CHANCE, type ConceptId, type Lesson } from "@chess-teacher/core";
import { ParaglideMessage } from "@inlang/paraglide-js-react";
import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { errorText } from "../api/errors.ts";
import { ExplanationFailed, type ExplanationQuery } from "../api/queries.ts";
import { lessonMoves } from "../lib/moves.ts";
import { m } from "../paraglide/messages.js";
import { Alert } from "../ui/Alert.tsx";
import { Button } from "../ui/Button.tsx";
import { Skeleton, SkeletonLine } from "../ui/Skeleton.tsx";
import { orientationOf } from "./Board.tsx";
import { Explanation } from "./Explanation.tsx";
import { moveMarkup } from "./MoveButton.tsx";
import { MoveText, knownMoves } from "./MoveText.tsx";

interface Props {
  /** The coach's explanation to load; null when the server has no coach. */
  explanation: ExplanationQuery | null;
  /**
   * In the review, the explanation a game's explanation wrote for a lesson that has no ready one
   * of its own (D18), shown when `explanation` isn't ready; null at the reveal, or when there is none.
   */
  fromGame: ExplanationResponse | null;
  lesson: Lesson;
  /** The real moves from the mistake on. */
  played: string[];
  /**
   * The lessons the game had turned off (`TeachingConfig.disabledLessons`): a concept among them
   * that the coach chose, in an explanation written before it couldn't, isn't shown.
   */
  disabledLessons: readonly string[];
}

/**
 * A lesson's explanation: the coach's, above the measured facts. While the coach writes, a
 * skeleton holds its place and the facts wait, so the player reads the coach first. If it
 * fails after the retries, the player can try again or read the facts without it. The facts
 * stand alone only as a last resort: no coach on the server, the allowance used up, or a
 * lesson the coach has failed on too often.
 */
export function LessonExplanation({ explanation, ...props }: Props) {
  // A rule's lesson is taught in its pack's own words, with no coach (ADR 0002).
  if (!explanation || props.lesson.source === "rule")
    return <Explanation lesson={props.lesson} coachConcept={null} />;
  return <CoachedExplanation explanation={explanation} {...props} />;
}

function CoachedExplanation({
  explanation,
  fromGame,
  lesson,
  played,
  disabledLessons,
}: Props & { explanation: ExplanationQuery }) {
  const query = useQuery(explanation);
  const [withoutCoach, setWithoutCoach] = useState(false);

  if (query.data !== undefined) {
    // A lesson with no ready explanation of its own (never revealed, or one that failed or met
    // the allowance) may have the game's, written for it since.
    const result = query.data?.status === "ready" ? query.data : (fromGame ?? query.data);
    return (
      <>
        <AiExplanation result={result} lesson={lesson} played={played} />
        <Explanation lesson={lesson} coachConcept={coachConcept(result, disabledLessons)} />
      </>
    );
  }
  // Retries, automatic or asked for, show the skeleton again rather than the failure.
  const failed = query.isError && !query.isFetching;
  return (
    <>
      {failed ? (
        <Alert className="mb-3">
          {query.error instanceof ExplanationFailed ? m.ai_error() : errorText(query.error)}
          <span className="mt-2 flex flex-wrap items-center gap-3">
            <Button onPress={() => void query.refetch()}>{m.ai_retry()}</Button>
            {!withoutCoach && (
              <Button variant="link" onPress={() => setWithoutCoach(true)}>
                {m.ai_show_facts()}
              </Button>
            )}
          </span>
        </Alert>
      ) : (
        <CoachSkeleton />
      )}
      {withoutCoach && <Explanation lesson={lesson} coachConcept={null} />}
    </>
  );
}

/** The coach's box, the shape of the explanation it's writing (UX-27). */
function CoachSkeleton() {
  return (
    <CoachBox>
      <Skeleton label={m.ai_writing()}>
        {/* Bars on the explanation's line boxes: the serif headline, then two labels each
            with two lines of reading text, then the foot. */}
        <div className="grid gap-2">
          <SkeletonLine className="mt-1 h-7 w-4/5" />
          <SkeletonLine className="mt-2 h-4 w-1/4" />
          <SkeletonLine className="h-5 w-full" />
          <SkeletonLine className="h-5 w-2/3" />
          <SkeletonLine className="mt-2 h-4 w-1/3" />
          <SkeletonLine className="h-5 w-full" />
          <SkeletonLine className="h-5 w-3/5" />
          <SkeletonLine className="h-3 w-1/2" />
        </div>
      </Skeleton>
    </CoachBox>
  );
}

function CoachBox({ children }: { children: ReactNode }) {
  return (
    // The coach's colour rules it off from the facts; what the coach says is set in the serif.
    <div className="mb-4 border-t-2 border-success pt-2.5">
      <div className="text-sm font-semibold text-success">{m.ai_label()}</div>
      {children}
    </div>
  );
}

/**
 * The concept the coach chose, once its explanation is ready, unless the game had it turned off
 * (null otherwise, so the lesson's own shows).
 */
function coachConcept(
  result: ExplanationResponse | null,
  disabledLessons: readonly string[],
): ConceptId | null {
  if (result?.status !== "ready") return null;
  const concept = result.parts?.concept;
  return isConceptId(concept) && !disabledLessons.includes(concept) ? concept : null;
}

const Note = ({ children }: { children: ReactNode }) => (
  <p className="mt-0 mb-3 text-xs text-fg-muted">{children}</p>
);

/**
 * The coach's explanation: a headline and two short paragraphs. If there isn't one, a note says
 * why (allowance used up, or the coach failed too often) above the facts; with no coach on the
 * server, or for a lesson that was never revealed, nothing.
 */
function AiExplanation({
  result,
  lesson,
  played,
}: { result: ExplanationResponse | null } & Pick<Props, "lesson" | "played">) {
  const orientation = orientationOf(lesson.userColour);
  const { better } = lessonMoves(lesson);
  // The coach writes about the two lines it was given; the real moves may come up too.
  const known = knownMoves(lesson, [played]);
  const missedChance = lesson.kind === MISSED_CHANCE;

  if (!result) return null;
  if (result.status === "quota") return <Note>{m.ai_quota()}</Note>;
  // A coach that tried and didn't manage says so, so the facts aren't mistaken for a lesson the
  // coach never saw. A server without an LLM ("unavailable") says nothing.
  if (result.status === "rejected") return <Note>{m.ai_rejected()}</Note>;
  if (result.status === "error" || (result.status === "ready" && !result.parts && !result.text))
    return <Note>{m.ai_failed()}</Note>;
  if (result.status !== "ready") return null;

  const text = (t: string) => <MoveText text={t} known={known} orientation={orientation} />;
  const foot = (
    <div className="text-xs text-fg-muted">
      {/* With no limit on the instance, there is no allowance to count down. */}
      {result.coachedGamesRemaining === null
        ? m.ai_foot_unlimited()
        : m.ai_foot({ remaining: result.coachedGamesRemaining })}
    </div>
  );
  if (!result.parts) {
    // Explanations stored before they were structured: one paragraph.
    return (
      <CoachBox>
        <p className="mt-1 mb-2 font-serif text-read">{text(result.text ?? "")}</p>
        {foot}
      </CoachBox>
    );
  }
  const { headline, what_it_allowed, why_better } = result.parts;
  return (
    <CoachBox>
      <p className="mt-1 mb-2 font-serif text-xl leading-snug font-semibold">{text(headline)}</p>
      <dl className="mt-0 mb-2">
        <dt className="mt-3 text-sm font-semibold text-fg-muted">
          {missedChance ? m.ai_what_missed() : m.ai_what_allowed()}
        </dt>
        <dd className="m-0 mt-0.5 font-serif text-read">{text(what_it_allowed)}</dd>
        <dt className="mt-3 text-sm font-semibold text-fg-muted">
          <ParaglideMessage
            message={m.ai_why_better}
            inputs={{ move: lessonBestSan(lesson) }}
            markup={{ move: moveMarkup(better, orientation) }}
          />
        </dt>
        <dd className="m-0 mt-0.5 font-serif text-read">{text(why_better)}</dd>
      </dl>
      {foot}
    </CoachBox>
  );
}
