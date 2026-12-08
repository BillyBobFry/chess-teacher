import type { CoachNote, GameExplanationResponse } from "@chess-teacher/contract";
import { fullmoveOf, type SessionState } from "@chess-teacher/core";
import { moveText } from "@chess-teacher/lesson-text";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { Move } from "chess.js";
import { useId, useMemo, type ReactNode } from "react";
import { errorText } from "../api/errors.ts";
import { HttpError } from "../api/client.ts";
import { configQuery, gameExplanationMutation, gameExplanationQuery } from "../api/queries.ts";
import { lineMoves } from "../lib/moves.ts";
import { m } from "../paraglide/messages.js";
import { getLocale } from "../paraglide/runtime.js";
import { Alert } from "../ui/Alert.tsx";
import { Button } from "../ui/Button.tsx";
import { Skeleton, SkeletonBlock, SkeletonText } from "../ui/Skeleton.tsx";
import { orientationOf, type Orientation } from "./Board.tsx";
import { MoveButton } from "./MoveButton.tsx";
import { NoteMark } from "./MoveList.tsx";
import { MoveText } from "./MoveText.tsx";

/** How many real moves from a note's move on its text can name and preview. */
const NOTE_MOVES = 6;

/**
 * The notes a game's explanation has for the game as it is: a note on a move the game no
 * longer has (saved since) is left out.
 */
export function shownNotes(result: GameExplanationResponse | null, state: SessionState): CoachNote[] {
  if (result?.status !== "ready") return [];
  return result.notes.filter((n) => state.moves[n.moveIndex] === n.move);
}

/**
 * "Explain this game" in a finished game's review (D18): the coach explains the lessons that
 * have no explanation, which then show in their rows, and writes coach's notes on other moves
 * that cost a lot. Only with a coach on the server, like a lesson's explanation.
 */
export function GameExplanation({
  gameId,
  state,
  onShowMove,
}: {
  gameId: string;
  state: SessionState;
  /** Puts the replay's board on a note's move. */
  onShowMove: (moveIndex: number) => void;
}) {
  const coach = useQuery(configQuery).data?.llmEnabled ?? false;
  const stored = useQuery({ ...gameExplanationQuery(gameId), enabled: coach });
  const explain = useMutation(gameExplanationMutation(gameId));
  if (!coach) return null;
  // Most games have no explanation yet, so what holds its place is the offer to write one (UX-27).
  // "unavailable" needs no placeholder: without a coach (`llmEnabled`) this isn't shown at all.
  if (stored.isPending) return <GameExplanationSkeleton announce />;
  return (
    <GameExplanationView
      result={stored.data ?? null}
      writing={explain.isPending}
      error={explain.isError ? explain.error : null}
      state={state}
      onExplain={(regenerate) => explain.mutate(regenerate)}
      onShowMove={onShowMove}
    />
  );
}

/**
 * The explanation under its heading on its way: the intro's lines of small text, then the
 * button. Read out as loading if `announce`; a screen's skeleton that holds it already is.
 */
export function GameExplanationSkeleton({ announce }: { announce: boolean }) {
  const bars = (
    <>
      <div className="mb-2 text-sm">
        <SkeletonText className="w-full" />
        <SkeletonText className="w-full" />
        <SkeletonText className="w-2/5" />
      </div>
      <SkeletonBlock className="h-11 w-40 rounded-control" />
    </>
  );
  return (
    <ExplanationSection>
      {announce ? <Skeleton label={m.loading()}>{bars}</Skeleton> : <div aria-hidden>{bars}</div>}
    </ExplanationSection>
  );
}

/** What the player sees of a game's explanation, from where it has got. */
export function GameExplanationView({
  result,
  writing,
  error,
  state,
  onExplain,
  onShowMove,
}: {
  /** The stored explanation; null when it couldn't be read. */
  result: GameExplanationResponse | null;
  /** A request for it is in flight. */
  writing: boolean;
  /** Why the last request failed, or null. */
  error: unknown;
  state: SessionState;
  onExplain: (regenerate: boolean) => void;
  onShowMove: (moveIndex: number) => void;
}) {
  const status = result?.status ?? "none";
  if (status === "unavailable") return null;
  const failed = status === "failed" || (error !== null && status !== "ready");
  const failure = error instanceof HttpError ? errorText(error) : m.game_explain_failed();
  const writingNote = writing && (
    <p className="mt-2 mb-0 text-sm" aria-live="polite">
      {m.game_explain_writing()}
    </p>
  );

  let body;
  if (status === "ready" && result) {
    body = (
      <>
        <Explained result={result} state={state} onShowMove={onShowMove} />
        {error !== null && <Alert className="mt-2">{failure}</Alert>}
        {result.canRegenerate && (
          <Button variant="link" className="min-h-11" isPending={writing} onPress={() => onExplain(true)}>
            {m.game_explain_again()}
          </Button>
        )}
        {writingNote}
      </>
    );
  } else if (status === "quota") {
    body = <p className="m-0 text-sm text-fg-muted">{m.game_explain_quota()}</p>;
  } else if (failed && result?.status === "failed" && !result.canRegenerate) {
    body = <Alert>{m.game_explain_given_up()}</Alert>;
  } else {
    body = (
      <>
        <p className="mt-0 mb-2 text-sm text-fg-muted">{m.game_explain_intro()}</p>
        {failed && !writing && <Alert className="mb-2">{failure}</Alert>}
        <Button isPending={writing} onPress={() => onExplain(false)}>
          {failed ? m.ai_retry() : m.game_explain()}
        </Button>
        {writingNote}
      </>
    );
  }
  return <ExplanationSection>{body}</ExplanationSection>;
}

/** The game's explanation under its heading, from loading to ready. */
function ExplanationSection({ children }: { children: ReactNode }) {
  const titleId = useId();
  return (
    <section className="mb-4" aria-labelledby={titleId}>
      <h3 id={titleId} className="mt-0 mb-2 text-base">
        {m.game_explain_title()}
      </h3>
      {children}
    </section>
  );
}

/** A ready explanation: how many lessons it explained, and its notes. */
function Explained({
  result,
  state,
  onShowMove,
}: {
  result: GameExplanationResponse;
  state: SessionState;
  onShowMove: (moveIndex: number) => void;
}) {
  const moves = useMemo(() => lineMoves(state.startFen, state.moves), [state.startFen, state.moves]);
  const notes = shownNotes(result, state);
  const orientation = orientationOf(state.userColour);
  if (result.lessons.length === 0 && notes.length === 0)
    return <p className="m-0 text-sm">{m.game_explain_nothing()}</p>;
  return (
    <>
      {result.lessons.length > 0 && (
        <p className="mt-0 mb-2 text-sm">{m.game_explain_lessons({ count: result.lessons.length })}</p>
      )}
      {notes.length > 0 && (
        <ol className="m-0 flex list-none flex-col gap-5 p-0">
          {notes.map((note) => (
            <NoteBox
              key={note.moveIndex}
              note={note}
              moves={moves}
              orientation={orientation}
              onShowMove={onShowMove}
            />
          ))}
        </ol>
      )}
    </>
  );
}

/** One coach's note: labelled as one, under its move, which the board can show. */
function NoteBox({
  note,
  moves,
  orientation,
  onShowMove,
}: {
  note: CoachNote;
  moves: Move[];
  orientation: Orientation;
  onShowMove: (moveIndex: number) => void;
}) {
  const move = moves[note.moveIndex];
  if (!move) return null;
  const known = { lines: moves.slice(note.moveIndex, note.moveIndex + NOTE_MOVES), named: [move] };
  const text = (t: string) => <MoveText text={t} known={known} orientation={orientation} />;
  const numbered = moveText(
    { moveNumber: fullmoveOf(move.before), colour: move.color, san: move.san },
    getLocale(),
  );
  return (
    <li className="border-t-2 border-success pt-2.5">
      <p className="m-0 flex items-center gap-2 text-sm font-semibold text-success">
        <NoteMark />
        <span>
          {m.coach_note_label()}
          {" · "}
          <MoveButton move={move} orientation={orientation}>
            {numbered}
          </MoveButton>
        </span>
      </p>
      <p className="mt-1 mb-1 font-serif text-lg leading-snug font-semibold">{text(note.headline)}</p>
      <p className="m-0 font-serif text-read">{text(note.note)}</p>
      <p className="mt-2 mb-0 text-xs text-fg-muted">{m.coach_note_foot()}</p>
      <Button variant="link" className="min-h-11" onPress={() => onShowMove(note.moveIndex)}>
        {m.coach_note_show()}
      </Button>
    </li>
  );
}
