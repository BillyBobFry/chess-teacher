import { isImportedGame } from "@chess-teacher/contract";
import { useQuery } from "@tanstack/react-query";
import { finishedGamesQuery } from "../api/queries.ts";
import { gameDate, gameFacts } from "../lib/result.ts";
import { hrefOf } from "../lib/router.ts";
import { m } from "../paraglide/messages.js";
import { getLocale } from "../paraglide/runtime.js";
import { ActionList, ActionListItem } from "../ui/ActionList.tsx";
import { Alert } from "../ui/Alert.tsx";
import { Button } from "../ui/Button.tsx";
import { Link } from "../ui/Link.tsx";

/** The player's finished games, newest first; each opens its review. */
export function Games({
  onNewGame,
  onBackToGame,
  onBack,
}: {
  onNewGame: () => void;
  /** Returns to the game in progress; null when there isn't one. */
  onBackToGame: (() => void) | null;
  onBack: () => void;
}) {
  const { data: games, isError, isFetching, refetch } = useQuery(finishedGamesQuery);
  // A retry in flight shows as loading, not as the error it is retrying.
  const error = isError && !isFetching;
  const locale = getLocale();
  const list = new Intl.ListFormat(locale, { style: "narrow", type: "unit" });

  const retry = () => void refetch();

  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h1>{m.games_title()}</h1>
        {/* Secondary: playing here is what this list is mostly for (UX-12). */}
        <Link variant="secondary" href={hrefOf({ page: "import" })}>
          {m.games_import()}
        </Link>
      </div>
      {error && (
        <Alert className="mb-4">
          {m.games_error()}{" "}
          <Button variant="link" onPress={retry}>
            {m.games_retry()}
          </Button>
        </Alert>
      )}
      {!games && !error && <p className="muted">{m.loading()}</p>}
      {games?.length === 0 && (
        <>
          <p className="max-w-[65ch]">{m.games_empty()}</p>
          {/* Finishing the game in progress is what fills this list (UX-17). */}
          <Button variant="primary" className="mb-4" onPress={onBackToGame ?? onNewGame}>
            {onBackToGame ? m.game_back_to_current() : m.nav_new_game()}
          </Button>
        </>
      )}
      {games && games.length > 0 && (
        <ActionList label={m.games_list()} className="mb-4">
          {games.map((g) => {
            const when = gameDate(g, locale);
            const facts = [
              ...gameFacts(g),
              // An imported game's source may not say how its opponent was rated.
              ...(g.opponentRating === null ? [] : [m.games_opponent_rating({ rating: g.opponentRating })]),
              m.games_lessons({ count: g.lessons }),
              // A game played elsewhere was never rewound here: it has no rewinds to count.
              ...(isImportedGame(g) ? [] : [m.games_rewinds({ count: g.rewinds })]),
            ];
            return (
              <ActionListItem
                key={g.id}
                id={g.id}
                href={hrefOf({ page: "pastGame", id: g.id })}
                textValue={list.format([when, ...facts])}
              >
                <span className="block font-semibold">{when}</span>
                <span className="block text-sm text-fg-muted">{facts.join(" · ")}</span>
              </ActionListItem>
            );
          })}
        </ActionList>
      )}
      <Button onPress={onBack}>{m.back()}</Button>
    </section>
  );
}
