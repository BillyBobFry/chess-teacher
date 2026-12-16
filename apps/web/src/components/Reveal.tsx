import type { RevealState } from "@chess-teacher/contract";
import {
  CONSEQUENCE,
  Game,
  lessonMove,
  missesMate,
  missesMaterial,
  playedLine,
  plyOf,
  recentUserMoves,
  userMovesAgo,
  type Lesson,
  type SessionState,
} from "@chess-teacher/core";
import { lessonTitle, moveText, triggerText } from "@chess-teacher/lesson-text";
import { ParaglideMessage } from "@inlang/paraglide-js-react";
import { Check, Hourglass, TriangleAlert } from "lucide-react";
import { useState } from "react";
import type { ExplanationQuery } from "../api/queries.ts";
import { lessonMoves, lineMoves, moveTitle } from "../lib/moves.ts";
import { LessonExplanation } from "./AiExplanation.tsx";
import { Futures, lessonFutures } from "./Futures.tsx";
import { LessonFeedback } from "./LessonFeedback.tsx";
import { LessonSwing } from "./LessonSwing.tsx";
import { Board, orientationOf } from "./Board.tsx";
import { moveMarkup } from "./MoveButton.tsx";
import { m } from "../paraglide/messages.js";
import { getLocale } from "../paraglide/runtime.js";
import { Button } from "../ui/Button.tsx";
import { RadioGroup } from "../ui/RadioGroup.tsx";
import { Notation } from "./Notation.tsx";

interface Props {
  gameId: string;
  state: SessionState;
  lesson: Lesson;
  reveal: RevealState;
  hint: string | null;
  /** The coach's explanation; null when the server has no coach. */
  explanation: ExplanationQuery | null;
  onGuess: (ply: number) => void;
  onShowAnswer: () => void;
  onRewind: () => void;
  onContinue: () => void;
}

/** Find the cause → explanation and the two futures → rewind or carry on. */
export function Reveal({
  gameId,
  state,
  lesson,
  reveal,
  hint,
  explanation,
  onGuess,
  onShowAnswer,
  onRewind,
  onContinue,
}: Props) {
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
        m.reveal_cause_recent()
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

      {reveal.step === "find" ? (
        <FindCause
          state={state}
          lesson={lesson}
          reveal={reveal}
          hint={hint}
          onGuess={onGuess}
          onShowAnswer={onShowAnswer}
        />
      ) : (
        <div className="explain">
          {lesson.foundCause && (
            <p className="found flex items-center gap-1.5">
              <Check aria-hidden className="size-5 shrink-0" /> {m.reveal_found()}
            </p>
          )}
          {/* Only once the cause is known: the figure would point at the move (UX-125). */}
          <LessonSwing lesson={lesson} />
          <LessonExplanation
            explanation={explanation}
            fromGame={null}
            lesson={lesson}
            played={playedLine(state, lesson)}
          />
          <Futures {...lessonFutures(lesson, playedLine(state, lesson))} end={null} />
          <LessonFeedback gameId={gameId} lessonId={lesson.id} />
          <div className="actions">
            <Button variant="primary" onPress={onRewind}>
              <Notation text={m.reveal_rewind({ move })} />
            </Button>
            <Button onPress={onContinue}>{m.reveal_carry_on()}</Button>
          </div>
        </div>
      )}
    </section>
  );
}

/**
 * "Find the cause": the player picks one of their recent moves, sees it on a board (the
 * position before it, with the move as an arrow), and commits the guess (UX-42).
 */
function FindCause({
  state,
  lesson,
  reveal,
  hint,
  onGuess,
  onShowAnswer,
}: Pick<Props, "state" | "lesson" | "reveal" | "hint" | "onGuess" | "onShowAnswer">) {
  const locale = getLocale();
  const orientation = orientationOf(lesson.userColour);
  const start = plyOf(state.startFen);
  const choices = recentUserMoves(state, lesson).flatMap(([ply, ref]) => {
    const index = ply - start;
    const uci = state.moves[index];
    const played = uci
      ? lineMoves(new Game(state.startFen, state.moves.slice(0, index)).fen, [uci])[0]
      : undefined;
    return played ? [{ ply, label: moveText(ref, locale), move: played }] : [];
  });
  const open = choices.filter((c) => !reveal.wrong.includes(c.ply));
  const [picked, setPicked] = useState(open[0]?.ply ?? null);
  // A wrong guess is ruled out, so the selection moves on to a move still open.
  const current = open.find((c) => c.ply === picked) ?? open[0];

  return (
    <div className="find">
      <p className="prompt">{m.reveal_find()}</p>
      {current && (
        <div className="mx-auto mb-3 w-full max-w-64">
          <Board
            id={`cause-${lesson.id}`}
            label={m.moves_board_before({ move: moveTitle(current.move) })}
            fen={current.move.before}
            orientation={orientation}
            focusable={false}
            arrows={[{ from: current.move.from, to: current.move.to, kind: "move" }]}
            showNotation={false}
          />
        </div>
      )}
      <RadioGroup
        label={m.reveal_choices()}
        variant="segmented"
        value={String(current?.ply ?? "")}
        onChange={(v) => setPicked(Number(v))}
        options={choices.map((c) => ({
          value: String(c.ply),
          label: <Notation text={c.label} />,
          isDisabled: reveal.wrong.includes(c.ply),
        }))}
      />
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button variant="primary" isDisabled={!current} onPress={() => current && onGuess(current.ply)}>
          {m.reveal_choose()}
        </Button>
        <Button variant="link" onPress={onShowAnswer}>
          {m.reveal_show_answer()}
        </Button>
      </div>
      {reveal.attempts > 0 && <p className="not-that">{m.reveal_not_that()}</p>}
      {hint && <p className="hint">{m.reveal_hint({ hint })}</p>}
    </div>
  );
}
