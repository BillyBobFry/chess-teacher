import { gameOf } from "@chess-teacher/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState, type ReactNode } from "react";
import { configQuery, forgetGame, principleQuery, savedGameQuery, titleRead } from "../api/queries.ts";
import type { Toast } from "../lib/game-actions.ts";
import { gamePgn } from "../lib/game-pgn.ts";
import { principleCopy } from "../lib/principles.ts";
import { gameDate, resultText } from "../lib/result.ts";
import { goBackTo, navigate, usePreviousRoute, type Route } from "../lib/router.ts";
import { m } from "../paraglide/messages.js";
import { getLocale } from "../paraglide/runtime.js";
import { Alert } from "../ui/Alert.tsx";
import { Button } from "../ui/Button.tsx";
import { SkeletonBlock, SkeletonText } from "../ui/Skeleton.tsx";
import { DeleteGameDialog, GameActions } from "./GameActions.tsx";
import { GameExplanationSkeleton } from "./GameExplanation.tsx";
import { GameLayoutSkeleton } from "./GameLayout.tsx";
import { GameReview, REPLAY_CONTROLS } from "./GameReview.tsx";
import { LessonRowSkeleton } from "./LessonRow.tsx";

/**
 * Where a past game's Back button leads: Home or the principle page it was opened from, or else
 * the list of games. `principleName` is null when that page isn't one, or has no name to give.
 */
export function backFrom(
  previous: Route | null,
  principleName: string | null,
): { route: Route; label: string } {
  if (previous?.page === "home") return { route: previous, label: m.home_back() };
  if (previous?.page === "principle" && principleName !== null)
    return { route: previous, label: m.principle_back({ name: principleName }) };
  return { route: { page: "games" }, label: m.games_back() };
}

function useBack(): { route: Route; label: string } {
  const previous = usePreviousRoute();
  const principle = previous?.page === "principle" ? previous : null;
  const client = useQueryClient();
  // A rule's title comes with its page's data, which the player has just seen, at whatever zoom.
  const { data } = useQuery({
    ...principleQuery(principle?.source ?? "rule", principle?.id ?? ""),
    enabled: principle?.source === "rule",
  });
  const copy = principle
    ? principleCopy(
        {
          source: principle.source,
          id: principle.id,
          title: data?.progress?.title ?? titleRead(client, principle.source, principle.id),
        },
        getLocale(),
      )
    : null;
  return backFrom(previous, copy?.title ?? null);
}

/**
 * Above the review: back to where the game was opened from, and at the other end the game's
 * actions, shown, as a game's page has one game and room for its button (UX-44).
 */
function TopRow({ actions }: { actions: ReactNode }) {
  const back = useBack();
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <Button variant="link" onPress={() => goBackTo(back.route)}>
        {back.label}
      </Button>
      {actions}
    </div>
  );
}

/**
 * A past game on its way (UX-27): the replay's board at its size, and the review's panel with
 * the way back, its heading, the result, the coach's section when there is a coach, and a few
 * lessons' rows. Also while the app loads the
 * game in progress, so the screen doesn't change shape between the two.
 */
export function PastGameSkeleton({
  expanded,
  onExpandedChange,
}: {
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
}) {
  const coach = useQuery(configQuery).data?.llmEnabled ?? false;
  return (
    <GameLayoutSkeleton
      label={m.loading()}
      statusLine={null}
      // Whether the replay has the balance of power under it is known once the game is.
      extra={REPLAY_CONTROLS.plain}
      panelLabel={m.review_title()}
      expanded={expanded}
      onExpandedChange={onExpandedChange}
      panel={
        <>
          {/* The actions' button's place is kept (UX-27). */}
          <TopRow actions={<SkeletonBlock className="size-11 rounded-control" />} />
          {/* The review's heading and result, as `.review` sets them, the coach's section, then its lessons. */}
          <div aria-hidden>
            <SkeletonText className="mb-[0.83em] w-1/3 text-[1.5em]" />
            <SkeletonText className="my-4 w-1/2" />
            {coach && <GameExplanationSkeleton announce={false} />}
            <LessonRowSkeleton />
            <LessonRowSkeleton />
            <LessonRowSkeleton />
          </div>
        </>
      }
    />
  );
}

/** The review is what the player came for, so on a phone its drawer starts open. */
export const PAST_GAME_EXPANDED = true;

/** A finished game from the player's account: its replay and its review. */
export function PastGame({
  id,
  openLesson,
  onNewGame,
  onBackToGame,
  onProgress,
  toast,
}: {
  id: string;
  /** A lesson to start open in the review, or null. */
  openLesson: number | null;
  onNewGame: () => void;
  /** Returns to the game in progress; null when there isn't one. */
  onBackToGame: (() => void) | null;
  onProgress: () => void;
  toast: Toast;
}) {
  const { data: game, isError, isFetching, refetch } = useQuery(savedGameQuery(id));
  const back = useBack();
  const goBack = () => goBackTo(back.route);
  // A retry in flight shows as loading, not as the error it is retrying.
  const error = isError && !isFetching;
  const retry = () => void refetch();
  const [expanded, setExpanded] = useState(PAST_GAME_EXPANDED);
  const [deleting, setDeleting] = useState(false);

  const board = useMemo(() => (game ? { game: gameOf(game.state) } : null), [game]);

  if (!game || !board) {
    if (!error) return <PastGameSkeleton expanded={expanded} onExpandedChange={setExpanded} />;
    return (
      <main className="page">
        <Alert className="mb-4">
          {m.game_load_error()}{" "}
          <Button variant="link" onPress={retry}>
            {m.games_retry()}
          </Button>
        </Alert>
        <Button onPress={goBack}>{back.label}</Button>
      </main>
    );
  }

  const date = gameDate(game, getLocale());
  return (
    <>
      <GameReview
        key={game.id}
        gameId={game.id}
        source={game.source}
        state={game.state}
        result={resultText(board.game, game.state)}
        boardId="past"
        openLesson={openLesson}
        expanded={expanded}
        onExpandedChange={setExpanded}
        aboveBoard={null}
        belowBoard={null}
        aboveReview={
          <TopRow
            actions={
              <GameActions
                label={m.game_actions()}
                place="page"
                pgn={async () => gamePgn(game, window.location.origin)}
                toast={toast}
                onRequestDelete={game.finished ? () => setDeleting(true) : null}
              />
            }
          />
        }
        onNewGame={onNewGame}
        onBackToGame={onBackToGame}
        onProgress={onProgress}
      />
      <DeleteGameDialog
        game={deleting ? { id: game.id, date } : null}
        toast={toast}
        onClose={() => setDeleting(false)}
        onDeleted={(deleted) => {
          // Its page is gone: back where the player came from, in place of it in history. Then it
          // is forgotten, which, while its page showed, would have asked for it again.
          navigate(back.route, { replace: true });
          forgetGame(deleted);
        }}
      />
    </>
  );
}
