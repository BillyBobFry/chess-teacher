import {
  CONSEQUENCE,
  lessonMove,
  missesMate,
  missesMaterial,
  playedLine,
  userMovesAgo,
  type Lesson,
  type SessionState,
} from "@chess-teacher/core";
import { lessonTitle, moveText, triggerText } from "@chess-teacher/lesson-text";
import { ParaglideMessage } from "@inlang/paraglide-js-react";
import { Hourglass, TriangleAlert } from "lucide-react";
import type { ExplanationQuery } from "../api/queries.ts";
import { lessonMoves } from "../lib/moves.ts";
import { LessonExplanation } from "./AiExplanation.tsx";
import { Futures, lessonFutures } from "./Futures.tsx";
import { LessonFeedback } from "./LessonFeedback.tsx";
import { LessonSwing } from "./LessonSwing.tsx";
import { orientationOf } from "./Board.tsx";
import { moveMarkup } from "./MoveButton.tsx";
import { m } from "../paraglide/messages.js";
import { getLocale } from "../paraglide/runtime.js";
import { Button } from "../ui/Button.tsx";
import { Notation } from "./Notation.tsx";

interface Props {
  gameId: string;
  state: SessionState;
  lesson: Lesson;
  /** The coach's explanation; null when the server has no coach. */
  explanation: ExplanationQuery | null;
  onRewind: () => void;
  onContinue: () => void;
}

/** The move that caused it, the explanation and the two futures → rewind or carry on. */
export function Reveal({ gameId, state, lesson, explanation, onRewind, onContinue }: Props) {
  const locale = getLocale();
  const ago = userMovesAgo(state, lesson);
  const move = moveText(lessonMove(lesson), locale);
  const missedMaterial = missesMaterial(lesson);
  const missedMate = missesMate(lesson);
  // A rule's lesson opens with what it teaches: for a habit (castle early) the reply shows
  // nothing in particular.
  const headline =
    lesson.source === "rule"
      ? lessonTitle(lesson, locale)
      : lesson.kind === CONSEQUENCE && lesson.trigger
        ? triggerText(lesson.trigger, locale)
        : ago === 1
          ? missedMate
            ? m.reveal_missed_mate_last()
            : missedMaterial
              ? m.reveal_missed_material_last()
              : m.reveal_missed_last()
          : missedMate
            ? m.reveal_mate_chance_gone()
            : missedMaterial
              ? m.reveal_material_chance_gone()
              : m.reveal_chance_gone();
  const consequence = lesson.kind === CONSEQUENCE;
  const Icon = consequence ? TriangleAlert : Hourglass;
  const markup = { move: moveMarkup(lessonMoves(lesson).yours, orientationOf(lesson.userColour)) };
  const sub =
    lesson.kind === CONSEQUENCE ? (
      ago === 1 ? (
        <ParaglideMessage
          message={lesson.source === "rule" ? m.reveal_rule_cause : m.reveal_cause_last}
          inputs={{ move }}
          markup={markup}
        />
      ) : (
        <ParaglideMessage
          message={lesson.source === "rule" ? m.reveal_rule_cause_ago : m.reveal_cause_ago}
          inputs={{ ago, move }}
          markup={markup}
        />
      )
    ) : ago === 1 ? (
      <ParaglideMessage message={m.reveal_missed_last_detail} inputs={{ move }} markup={markup} />
    ) : (
      <ParaglideMessage message={m.reveal_missed_ago_detail} inputs={{ ago, move }} markup={markup} />
    );

  return (
    <section className="reveal" aria-live="polite">
      <div
        className={`mb-4 flex items-start gap-3 rounded-panel p-3.5 ${consequence ? "bg-warning-subtle" : "bg-chance-subtle"}`}
      >
        <Icon
          aria-hidden
          className={`mt-1 size-5 shrink-0 ${consequence ? "text-warning" : "text-chance"}`}
        />
        <div>
          <h2 className={`m-0 text-xl leading-snug ${consequence ? "text-warning" : "text-chance"}`}>
            <Notation text={headline} />
          </h2>
          <p className="mt-1 mb-0">{sub}</p>
        </div>
      </div>

      {/* The figure points at the move (UX-125). */}
      <LessonSwing lesson={lesson} />
      <LessonExplanation
        explanation={explanation}
        fromGame={null}
        lesson={lesson}
        played={playedLine(state, lesson)}
        disabledLessons={state.config.disabledLessons}
      />
      <Futures {...lessonFutures(lesson, playedLine(state, lesson))} end={null} />
      <LessonFeedback gameId={gameId} lessonId={lesson.id} />
      <div className="actions">
        <Button variant="primary" onPress={onRewind}>
          <Notation text={m.reveal_rewind({ move })} />
        </Button>
        <Button onPress={onContinue}>{m.reveal_carry_on()}</Button>
      </div>
    </section>
  );
}
