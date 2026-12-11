import { isImportedGame, type OpeningFamiliesResponse } from "@chess-teacher/contract";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ListFilter } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { finishedGamesQuery, openingFamiliesQuery, queryClient, savedGameQuery } from "../api/queries.ts";
import { filterCount, filtersOf, searchOf, type GameFilters } from "../lib/filters.ts";
import type { Toast } from "../lib/game-actions.ts";
import { gamePgn } from "../lib/game-pgn.ts";
import { gameDate, gameFacts } from "../lib/result.ts";
import { hrefOf, replaceSearch, useSearch } from "../lib/router.ts";
import { m } from "../paraglide/messages.js";
import { getLocale } from "../paraglide/runtime.js";
import { ActionList, ActionListItem, ActionListSkeleton } from "../ui/ActionList.tsx";
import { Alert } from "../ui/Alert.tsx";
import { Button } from "../ui/Button.tsx";
import { Link } from "../ui/Link.tsx";
import { Popover, PopoverTrigger } from "../ui/Popover.tsx";
import { RadioGroup } from "../ui/RadioGroup.tsx";
import { Select } from "../ui/Select.tsx";
import { Skeleton, SkeletonBlock, SkeletonText } from "../ui/Skeleton.tsx";
import { DeleteGameDialog, GameActions } from "./GameActions.tsx";

/**
 * The player's finished games, newest first; each opens its review, and has its actions menu at
 * the row's end. Filters narrow the list, and live in the page's URL, so a reload or a shared
 * link keeps them.
 */
export function Games({
  onNewGame,
  onBackToGame,
  onBack,
  toast,
}: {
  onNewGame: () => void;
  /** Returns to the game in progress; null when there isn't one. */
  onBackToGame: (() => void) | null;
  onBack: () => void;
  toast: Toast;
}) {
  const filters = filtersOf(useSearch());
  const filtered = filterCount(filters) > 0;
  const {
    data: games,
    isError,
    isFetching,
    isPlaceholderData,
    refetch,
  } = useQuery({
    ...finishedGamesQuery(filters),
    // The list stays while the filtered one loads, rather than giving way to "Loading".
    placeholderData: keepPreviousData,
  });
  // Asked for with the list, so the families are there by the time the filters are opened.
  const openings = useQuery(openingFamiliesQuery);
  // A retry in flight shows as loading, not as the error it is retrying.
  const error = isError && !isFetching;
  const locale = getLocale();
  const list = new Intl.ListFormat(locale, { style: "narrow", type: "unit" });

  // While another filter's list loads, the one shown is the last one's: what the page offers
  // (the Filter button, an empty state) waits for the list it is about.
  const settled = games && !isPlaceholderData ? games : null;
  const heading = useRef<HTMLHeadingElement>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  // The game whose deletion is being confirmed, named as its row is.
  const [deleting, setDeleting] = useState<{ id: string; date: string } | null>(null);
  const page = useRef<HTMLElement>(null);
  // Where focus goes once a game is deleted: a row's key, or null for the heading. A new
  // object for each deletion, so the effect below runs once for each.
  const [refocus, setRefocus] = useState<{ key: string | null } | null>(null);
  // A passive effect, not a layout one: the dialog makes the page inert until its own passive
  // cleanup, which React runs before this in the commit that closes it, and an inert element
  // can't take focus. The dialog's own return of focus, to the deleted row's button, comes in
  // an animation frame and only acts on focus lost to the body; either way this wins.
  useEffect(() => {
    if (!refocus) return;
    const row =
      refocus.key === null
        ? null
        : page.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(refocus.key)}"]`);
    (row ?? heading.current)?.focus();
  }, [refocus]);
  /** The deleted game's row goes: focus moves to the row after it, or before it, or the heading. */
  const deleted = (id: string) => {
    const i = settled?.findIndex((g) => g.id === id) ?? -1;
    const next = i < 0 ? undefined : (settled?.[i + 1] ?? settled?.[i - 1]);
    setDeleting(null);
    setRefocus({ key: next?.id ?? null });
  };

  const retry = () => void refetch();
  const setFilters = (next: GameFilters) => replaceSearch(searchOf(next));
  const clearFilters = () => {
    setFilters({});
    // The button pressed goes with the empty state it was in: focus goes to the page's heading.
    heading.current?.focus();
  };

  return (
    <section ref={page}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h1 ref={heading} tabIndex={-1}>
          {m.games_title()}
        </h1>
        {/* gap-x-4: the Filter button's count overhangs its corner, and stays 8px clear of
            Import games (UX-23). */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {/* With no games at all there's nothing to narrow (UX-17). Shown from the first paint,
              before the list has loaded, so a player with games never sees the row move (UX-27). */}
          {(filtered || settled?.length !== 0) && (
            <Filters
              filters={filters}
              // Families that didn't load are none: the filter is left out, as for a player with none.
              families={openings.isError ? [] : (openings.data?.openings ?? null)}
              onChange={setFilters}
              isLoading={isPlaceholderData}
              isOpen={filtersOpen}
              onOpenChange={setFiltersOpen}
            />
          )}
          {/* Secondary: playing here is what this list is mostly for (UX-12). */}
          <Link variant="secondary" href={hrefOf({ page: "import" })}>
            {m.games_import()}
          </Link>
        </div>
      </div>
      {error && (
        <Alert className="mb-4">
          {m.games_error()}{" "}
          <Button variant="link" onPress={retry}>
            {m.games_retry()}
          </Button>
        </Alert>
      )}
      {(!games || (isPlaceholderData && games.length === 0)) && !error && (
        // A filtered list on its way is read out by the open popover's own status; with the
        // popover closed (Clear filters in the empty state) the skeleton says it, so one does.
        <GamesSkeleton announce={!isPlaceholderData || !filtersOpen} />
      )}
      {/* Each empty state's action has a line of its own, apart from Back below it (UX-49). */}
      {settled?.length === 0 &&
        (filtered ? (
          <>
            <p className="max-w-[65ch]">{m.games_filtered_empty()}</p>
            {/* The filters hide every game: clearing them is the fix (UX-17). */}
            <Button variant="primary" className="mb-4 flex w-fit" onPress={clearFilters}>
              {m.games_filter_clear()}
            </Button>
          </>
        ) : (
          <>
            <p className="max-w-[65ch]">{m.games_empty()}</p>
            {/* Finishing the game in progress is what fills this list (UX-17). */}
            <Button variant="primary" className="mb-4 flex w-fit" onPress={onBackToGame ?? onNewGame}>
              {onBackToGame ? m.game_back_to_current() : m.nav_new_game()}
            </Button>
          </>
        ))}
      {games && games.length > 0 && (
        <ActionList label={m.games_list()} className="mb-4">
          {games.map((g) => {
            const when = gameDate(g, locale);
            const facts = [
              ...gameFacts(g),
              // The opening table's own name, in its English whatever the locale (UX-32).
              ...(g.opening === null ? [] : [g.opening]),
              // An imported game's source may not say how its opponent was rated.
              ...(g.opponentRating === null ? [] : [m.games_opponent_rating({ rating: g.opponentRating })]),
              m.games_lessons({ count: g.lessons }),
              // A game played elsewhere was never rewound here, nor a test game: no rewinds to count.
              ...(isImportedGame(g) || g.mode === "test" ? [] : [m.games_rewinds({ count: g.rewinds })]),
            ];
            return (
              <ActionListItem
                key={g.id}
                id={g.id}
                href={hrefOf({ page: "pastGame", id: g.id })}
                textValue={list.format([when, ...facts])}
                actions={
                  <GameActions
                    label={m.game_actions_row({ date: when })}
                    place="row"
                    pgn={() =>
                      queryClient
                        .fetchQuery(savedGameQuery(g.id))
                        .then((game) => gamePgn(game, window.location.origin))
                    }
                    toast={toast}
                    onRequestDelete={g.finished ? () => setDeleting({ id: g.id, date: when }) : null}
                  />
                }
              >
                <span className="block font-semibold">{when}</span>
                <span className="block text-sm text-fg-muted">{facts.join(" · ")}</span>
              </ActionListItem>
            );
          })}
        </ActionList>
      )}
      <DeleteGameDialog game={deleting} toast={toast} onClose={() => setDeleting(null)} onDeleted={deleted} />
      <Button onPress={onBack}>{m.back()}</Button>
    </section>
  );
}

/**
 * The list on its way: rows in the shape of a game's, its date over a line of facts (UX-27).
 * Read out as loading if `announce`.
 */
function GamesSkeleton({ announce }: { announce: boolean }) {
  const rows = (
    <ActionListSkeleton
      rows={5}
      className="mb-4"
      row={
        <>
          <SkeletonText className="w-40" />
          <SkeletonText className="w-4/5 text-sm" />
        </>
      }
    />
  );
  return announce ? <Skeleton label={m.loading()}>{rows}</Skeleton> : <div aria-hidden>{rows}</div>;
}

/** A filter's "every game" option, which leaves the filter off. */
const ANY = "any";

/**
 * The Filter button, its count of filters on, and the popover that sets them. Each choice
 * applies at once, and the popover says while the list it asked for loads (UX-11, UX-43).
 */
function Filters({
  filters,
  families,
  onChange,
  isLoading,
  isOpen,
  onOpenChange,
}: {
  filters: GameFilters;
  /** The opening families played; null while they load. */
  families: readonly OpeningFamily[] | null;
  onChange: (next: GameFilters) => void;
  isLoading: boolean;
  /** Whether the popover is open: its status, not the list's skeleton, then says it is loading. */
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}) {
  const count = filterCount(filters);
  const any = { value: ANY, label: m.games_filter_any() } as const;
  const on = <T extends string>(value: T | typeof ANY): T | undefined => (value === ANY ? undefined : value);
  return (
    <PopoverTrigger isOpen={isOpen} onOpenChange={onOpenChange}>
      <Button
        {...(count > 0 && {
          badge: {
            text: new Intl.NumberFormat(getLocale()).format(count),
            label: m.games_filter_on({ count }),
          },
        })}
      >
        <ListFilter aria-hidden className="size-5 shrink-0" />
        {m.games_filter()}
      </Button>
      <Popover label={m.games_filter_label()} size="large">
        <div className="flex flex-col gap-5">
          <RadioGroup
            variant="segmented"
            label={m.games_filter_source()}
            value={filters.source ?? ANY}
            options={[
              any,
              { value: "played", label: m.games_filter_played_here() },
              { value: "imported", label: m.games_filter_imported() },
            ]}
            onChange={(v) => onChange({ ...filters, source: on(v) })}
          />
          <RadioGroup
            variant="segmented"
            label={m.games_filter_test()}
            value={filters.mode ?? ANY}
            options={[
              { value: ANY, label: m.games_filter_test_shown() },
              { value: "standard", label: m.games_filter_test_hidden() },
              { value: "test", label: m.games_filter_test_only() },
            ]}
            onChange={(v) => onChange({ ...filters, mode: on(v) })}
          />
          <RadioGroup
            variant="segmented"
            label={m.games_filter_outcome()}
            value={filters.outcome ?? ANY}
            options={[
              any,
              { value: "won", label: m.games_won() },
              { value: "lost", label: m.games_lost() },
              { value: "drawn", label: m.games_drawn() },
            ]}
            onChange={(v) => onChange({ ...filters, outcome: on(v) })}
          />
          <RadioGroup
            variant="segmented"
            label={m.games_filter_colour()}
            value={filters.colour ?? ANY}
            options={[any, { value: "w", label: m.colour_white() }, { value: "b", label: m.colour_black() }]}
            onChange={(v) => onChange({ ...filters, colour: on(v) })}
          />
          <OpeningFilter
            value={filters.family}
            families={families}
            onChange={(family) => onChange({ ...filters, family })}
          />
          {/* Always there, so pressing it never takes away the control focus is on (UX-22). */}
          <div className="flex items-center justify-between gap-4">
            <Button variant="link" onPress={() => onChange({})}>
              {m.games_filter_clear()}
            </Button>
            <span role="status" className="text-sm text-fg-muted">
              {isLoading ? m.loading() : ""}
            </span>
          </div>
        </div>
      </Popover>
    </PopoverTrigger>
  );
}

type OpeningFamily = OpeningFamiliesResponse["openings"][number];

/**
 * The opening family to narrow the list to, from those the player's finished games played, each
 * with its count of games. A family the page's URL names that isn't among them is offered too,
 * so it can be changed back. Left out when there is no family to offer (UX-17, UX-54); while the
 * families load, its place is kept, as most players who have games have one (UX-27).
 */
export function OpeningFilter({
  value,
  families,
  onChange,
}: {
  value: string | undefined;
  /** Null while they load. */
  families: readonly OpeningFamily[] | null;
  onChange: (family: string | undefined) => void;
}) {
  if (families === null && value === undefined)
    return (
      <div aria-hidden className="flex max-w-md flex-col gap-1">
        <SkeletonText className="w-20" />
        <SkeletonBlock className="h-11 w-full rounded-control" />
        <SkeletonText className="w-3/4 text-sm" />
      </div>
    );
  const played = families ?? [];
  if (played.length === 0 && value === undefined) return null;
  const stale = value !== undefined && !played.some((f) => f.family === value);
  return (
    <Select
      label={m.games_filter_opening()}
      value={value ?? ANY}
      options={[
        { value: ANY, label: m.games_filter_opening_any() },
        ...(stale ? [{ value, label: value }] : []),
        ...played.map((f) => ({
          value: f.family,
          label: f.family,
          description: m.games_filter_opening_games({ count: f.games }),
        })),
      ]}
      description={m.games_filter_opening_variations()}
      onChange={(v) => onChange(v === ANY ? undefined : v)}
    />
  );
}
