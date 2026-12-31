import { Game, type Lesson } from "@chess-teacher/core";
import { lessonTitle } from "@chess-teacher/lesson-text";
import { ParaglideMessage } from "@inlang/paraglide-js-react";
import type { Move } from "chess.js";
import { useId, type ReactNode } from "react";
import { lineMoves, moveTitle } from "../lib/moves.ts";
import {
  missRating,
  missWording,
  practiceVerdict,
  type Attempt,
  type PracticeStep,
} from "../lib/practice.ts";
import { m } from "../paraglide/messages.js";
import { getLocale } from "../paraglide/runtime.js";
import { Alert } from "../ui/Alert.tsx";
import { Button } from "../ui/Button.tsx";
import { orientationOf, type Orientation } from "./Board.tsx";
import { Explanation } from "./Explanation.tsx";
import { MoveButton, moveMarkup } from "./MoveButton.tsx";
import { Notation } from "./Notation.tsx";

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
export function Answer({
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
