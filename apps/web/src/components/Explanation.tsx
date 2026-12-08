import {
  CONSEQUENCE,
  DEFAULT_CONFIG,
  lessonGap,
  diagnosisFacts,
  facts,
  lessonMoveNumber,
  lessonUserSan,
  MATE_FEATURE,
  sanOf,
  type ConceptId,
  type DiagnosedLesson,
  type FeatureLesson,
  type Lesson,
  type RuleLesson,
} from "@chess-teacher/core";
import {
  claimText,
  conceptText,
  conceptTitle,
  detailText,
  factorText,
  listText,
  principleText,
  principleTitle,
  ruleText,
  undefendedText,
} from "@chess-teacher/lesson-text";
import { ParaglideMessage } from "@inlang/paraglide-js-react";
import type { ReactNode } from "react";
import { lessonMoves, lineMoves, playableMoves, shortLineText } from "../lib/moves.ts";
import { m } from "../paraglide/messages.js";
import { getLocale } from "../paraglide/runtime.js";
import { orientationOf } from "./Board.tsx";
import { LineButton, moveMarkup } from "./MoveButton.tsx";
import { MoveText, knownMoves } from "./MoveText.tsx";

/**
 * The lesson's explanation, built from the same verified facts the coach receives.
 * `coachConcept` is the concept the AI coach chose for a diagnosed lesson, which the
 * concept card shows instead of the recipes' choice (null: none, or not written yet).
 * `better` is the better move the page around it presents (null: none), which the lead names;
 * by default the lesson's best move.
 */
export function Explanation({
  lesson,
  coachConcept,
  better = lesson.bestMove,
}: {
  lesson: Lesson;
  coachConcept: ConceptId | null;
  better?: string | null;
}) {
  switch (lesson.source) {
    case "features":
      return <FeatureExplanation lesson={lesson} better={better} />;
    case "diagnosis":
      return (
        <DiagnosisExplanation lesson={lesson} concept={coachConcept ?? lesson.concept} better={better} />
      );
    case "rule":
      return <RuleExplanation lesson={lesson} better={better} />;
  }
}

/**
 * The lead sentence: the move played and the better move, each previewing its board. A rule
 * can teach a move that cost little or nothing, and then names no better move: the rule's
 * advice is the point, not a move the engine slightly preferred. Nor does it name one when the
 * page presents none (`better` null).
 */
function Lead({ lesson, better }: { lesson: Lesson; better: string | null }) {
  const orientation = orientationOf(lesson.userColour);
  const yours = lineMoves(lesson.fenBefore, [lesson.userMove])[0];
  const costly = lesson.bestMove !== lesson.userMove && lessonGap(lesson) >= DEFAULT_CONFIG.threshold;
  if (better === null || (lesson.source === "rule" && !costly)) {
    return (
      <p className="lead">
        <ParaglideMessage
          message={m.explanation_lead_played}
          inputs={{ moveNumber: lessonMoveNumber(lesson), played: lessonUserSan(lesson) }}
          markup={{ played: (props) => <strong>{moveMarkup(yours, orientation)(props)}</strong> }}
        />
      </p>
    );
  }
  const betterMove = lineMoves(lesson.fenBefore, [better])[0];
  return (
    <p className="lead">
      <ParaglideMessage
        message={m.explanation_lead}
        inputs={{
          moveNumber: lessonMoveNumber(lesson),
          played: lessonUserSan(lesson),
          better: sanOf(lesson.fenBefore, better),
        }}
        markup={{
          played: (props) => <strong>{moveMarkup(yours, orientation)(props)}</strong>,
          better: (props) => <strong>{moveMarkup(betterMove, orientation)(props)}</strong>,
        }}
      />
    </p>
  );
}

function DiagnosisExplanation({
  lesson,
  concept,
  better,
}: {
  lesson: DiagnosedLesson;
  concept: ConceptId | null;
  better: string | null;
}) {
  const f = diagnosisFacts(lesson);
  const locale = getLocale();
  const orientation = orientationOf(lesson.userColour);
  const known = knownMoves(lesson, []);
  // The whole of a missed mate, which the lesson's own lines stop short of when it is long.
  const missedWin = lesson.claims.find((c) => c.kind === "missed_win");
  const [firstMating, ...restMating] = missedWin?.outcome.mates
    ? playableMoves(lesson.fenBefore, missedWin.outcome.line)
    : [];
  return (
    <div className="explanation">
      <Lead lesson={lesson} better={better} />
      {f.claims.length > 0 && (
        <>
          <h3 className="mt-4 mb-1 font-sans text-sm font-semibold text-fg-muted">{m.explanation_facts()}</h3>
          <ul className="m-0 grid gap-1.5 ps-5">
            {f.claims.map((c, i) => (
              <li key={i}>
                {c.kind === "missed_win" && c.mates && firstMating ? (
                  <LineButton moves={[firstMating, ...restMating]} orientation={orientation}>
                    {claimText({ ...c, line: shortLineText([firstMating, ...restMating]) }, locale)}
                  </LineButton>
                ) : (
                  <MoveText text={claimText(c, locale)} known={known} orientation={orientation} />
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {concept && (
        <PrincipleBox title={conceptTitle(concept, locale)}>{conceptText(concept, locale)}</PrincipleBox>
      )}
    </div>
  );
}

/**
 * A rule's lesson: the move, then the rule's text from its pack. Its title is not repeated:
 * the reveal's headline and the review row's summary already show it. A pack can come from
 * anyone, so its words are only ever text, never markup or a message with its own.
 */
function RuleExplanation({ lesson, better }: { lesson: RuleLesson; better: string | null }) {
  return (
    <div className="explanation">
      <Lead lesson={lesson} better={better} />
      <PrincipleBox title={null}>{ruleText(lesson, getLocale())}</PrincipleBox>
    </div>
  );
}

function FeatureExplanation({
  lesson,
  better: shownBetter,
}: {
  lesson: FeatureLesson;
  better: string | null;
}) {
  const f = facts(lesson);
  const locale = getLocale();
  const mate = lesson.feature === MATE_FEATURE;
  const orientation = orientationOf(lesson.userColour);
  const { better } = lessonMoves(lesson);
  return (
    <div className="explanation">
      <Lead lesson={lesson} better={shownBetter} />
      {mate ? (
        <p>{m.explanation_mate()}</p>
      ) : lesson.kind === CONSEQUENCE ? (
        <dl className="facts">
          <dt>{m.facts_before()}</dt>
          <dd>{detailText(f.before_your_move, locale)}</dd>
          <dt>{m.facts_your_line()}</dt>
          <dd>{detailText(f.end_of_your_line, locale)}</dd>
          <dt>{m.facts_better_line()}</dt>
          <dd>{detailText(f.end_of_better_line, locale)}</dd>
        </dl>
      ) : (
        <>
          <p>
            {lesson.feature === "their_pawns" ? (
              <ParaglideMessage
                message={m.explanation_missed_pawns}
                inputs={{ better: f.better_was }}
                markup={{ better: moveMarkup(better, orientation) }}
              />
            ) : lesson.feature === "material" ? (
              <ParaglideMessage
                message={m.explanation_missed_material}
                inputs={{ better: f.better_was }}
                markup={{ better: moveMarkup(better, orientation) }}
              />
            ) : (
              <ParaglideMessage
                message={m.explanation_missed_improved}
                inputs={{ better: f.better_was, factor: factorText(f.key_factor, locale) }}
                markup={{ better: moveMarkup(better, orientation) }}
              />
            )}
          </p>
          <dl className="facts">
            <dt>{m.facts_better_line()}</dt>
            <dd>{detailText(f.end_of_better_line, locale)}</dd>
            <dt>{m.facts_your_line()}</dt>
            <dd>{detailText(f.end_of_your_line, locale)}</dd>
          </dl>
        </>
      )}
      {lesson.principle === "hanging" && f.pieces_left_undefended_by_your_move.length > 0 && (
        <p>
          {m.explanation_undefended({
            pieces: listText(
              f.pieces_left_undefended_by_your_move.map((u) => undefendedText(u, locale)),
              locale,
            ),
          })}
        </p>
      )}
      <PrincipleBox title={principleTitle(f.principle, locale)}>
        {principleText(f.principle, locale)}
      </PrincipleBox>
    </div>
  );
}

/**
 * What a lesson teaches, set apart as a rule is in a chess book: a rule down its side, in the
 * serif (UX-110). `title` is null where the headline or the row above already says it.
 */
function PrincipleBox({ title, children }: { title: string | null; children: ReactNode }) {
  return (
    <div className="my-4 border-s-2 border-fg ps-3.5 font-serif">
      {title && <div className="text-lg leading-snug font-semibold">{title}</div>}
      <p className={`m-0 text-read ${title ? "mt-1" : ""}`}>{children}</p>
    </div>
  );
}
