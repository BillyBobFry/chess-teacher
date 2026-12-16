import {
  FETCH_COUNTS,
  USERNAME,
  isUsername,
  type FetchCount,
  type FetchService,
  type PlayerName,
} from "@chess-teacher/contract";
import { PGN_LIMITS, analyseGame, parsePgn, type Colour } from "@chess-teacher/core";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { api } from "../api/client.ts";
import {
  playerNamesQuery,
  playerSettingsQuery,
  queryClient,
  rememberNameMutation,
  runMutation,
} from "../api/queries.ts";
import { getImportEngines } from "../engine/engines.ts";
import { checkImported, importGame } from "../game/storage.ts";
import {
  FetchedName,
  fetchErrorText,
  importGames,
  importSummary,
  applyRowChange,
  importedBefore,
  latestName,
  noGamesText,
  pgnDate,
  playerName,
  sideOf,
  suggestedSide,
  unreadText,
  gameTitle,
  problemText,
  rowsToAnalyse,
  type Analyse,
  type Fetched,
  type ImportChoice,
  type ImportOutcome,
  type ImportRow,
  type ReadableGame,
  type Ready,
  type RowChange,
  type Stage,
  withChoose,
} from "../lib/import.ts";
import { hrefOf } from "../lib/router.ts";
import { LatestRun } from "../lib/run.ts";
import { m } from "../paraglide/messages.js";
import { getLocale, type Locale } from "../paraglide/runtime.js";
import { Alert } from "../ui/Alert.tsx";
import { Button } from "../ui/Button.tsx";
import { Checkbox } from "../ui/Checkbox.tsx";
import { FileButton } from "../ui/FileButton.tsx";
import { Link } from "../ui/Link.tsx";
import { RadioGroup } from "../ui/RadioGroup.tsx";
import { TextArea } from "../ui/TextArea.tsx";
import { FETCHING, FetchForm, FetchMore, type FetchProblem } from "./ImportFetch.tsx";
import { Analysing, Results } from "./ImportResults.tsx";

/** How the player brings their games: pasting PGN, or fetching them from a site. */
type Method = "pgn" | FetchService;

const USERNAME_EMPTY: Record<FetchService, () => string> = {
  lichess: m.import_fetch_username_empty_lichess,
  chesscom: m.import_fetch_username_empty_chesscom,
};

/** Analyses a game on this device, at the depth a live game is analysed at here. */
const analyse: Analyse = async (played, disabledLessons, onProgress, signal) => {
  const { engines, depth } = await getImportEngines();
  return analyseGame(played, engines, { analysisDepth: depth, disabledLessons }, { onProgress, signal });
};

/** Where and when it was played, as far as the PGN says. */
function whereAndWhen(row: ImportRow, locale: Locale): string {
  const event = row.game.headers.Event?.trim();
  return [pgnDate(row.game.headers, locale), event && event !== "?" ? event : null]
    .filter((fact): fact is string => !!fact)
    .join(" · ");
}

/**
 * Importing games played elsewhere, to practise from: the player pastes PGN or chooses a file,
 * or fetches their most recent games from Lichess or Chess.com by their name there (through our
 * server), picks the games and the side they played in each, and each game is analysed on this
 * device and saved as soon as it's done. The name the player played under is remembered, to
 * choose their side next time, and to fetch by.
 */
export function ImportGames({
  userName,
}: {
  /** The account's name, to suggest the player's side. */ userName: string;
}) {
  const locale = getLocale();
  const [text, setText] = useState("");
  const [stage, setStageState] = useState<Stage>({ kind: "edit", error: null });
  /**
   * The stage last set, for what an await finds changed when it ends. Written when the stage is
   * set, not when it renders: a render can come after the await resumes.
   */
  const latestStage = useRef(stage);
  const setStage = useCallback((next: Stage | ((now: Stage) => Stage)) => {
    latestStage.current = typeof next === "function" ? next(latestStage.current) : next;
    setStageState(latestStage.current);
  }, []);
  // Until they load, or if they don't, the account's name alone suggests a side.
  const { data: knownNames = [] } = useQuery(playerNamesQuery);
  /**
   * Names newly remembered by this paste's imports, and which paste that is. Leaving the games to
   * choose from counts as another, so an Analyse still waiting for a name doesn't start.
   */
  const [remembered, setRemembered] = useState<PlayerName[]>([]);
  const paste = useRef(0);
  /** Which reading of the games this is, so a late answer about an earlier one is dropped. */
  const reading = useRef(0);
  const running = useRef<AbortController | null>(null);
  const [method, setMethod] = useState<Method>("pgn");
  /** The usernames typed, by site; until one is, the one last remembered for it. */
  const [usernames, setUsernames] = useState<Partial<Record<FetchService, string>>>({});
  const [count, setCount] = useState<FetchCount>(FETCH_COUNTS[0]);
  const [fetching, setFetching] = useState<FetchService | null>(null);
  const [fetchProblem, setFetchProblem] = useState<FetchProblem | null>(null);
  const [fetchRun] = useState(() => new LatestRun());
  /** Which fetch this is, and the username a fetch remembered that wasn't before. */
  const fetches = useRef(0);
  const [fetchedName] = useState(() => new FetchedName());
  const [focusUsername, setFocusUsername] = useState(0);
  const sectionRef = useRef<HTMLElement>(null);
  const [focusInvalid, setFocusInvalid] = useState(0);
  /** Bumped when a change may have removed the focused control, to put focus on the heading. */
  const [keepFocus, setKeepFocus] = useState(0);
  const shownStage = useRef(stage.kind);

  // Leaving the page stops the analysis, and a fetch; the games already saved stay saved.
  useEffect(
    () => () => {
      paste.current += 1;
      running.current?.abort();
      fetchRun.stop();
    },
    [fetchRun],
  );

  // UX-20: a fetch that failed puts focus back on the username, to fix it or fetch again.
  useEffect(() => {
    if (focusUsername > 0) sectionRef.current?.querySelector<HTMLElement>('input[name="username"]')?.focus();
  }, [focusUsername]);

  // UX-20: pressing Read or Analyse with something to fix moves focus to the first field to fix.
  useEffect(() => {
    if (focusInvalid > 0)
      sectionRef.current
        ?.querySelector<HTMLElement>("[data-invalid] input, [data-invalid] textarea")
        ?.focus();
  }, [focusInvalid]);

  const focusHeading = () => {
    const section = sectionRef.current;
    const heading = section?.querySelector<HTMLElement>("h2") ?? section?.querySelector<HTMLElement>("h1");
    heading?.focus({ preventScroll: true });
  };

  // Each stage replaces the controls of the one before, focused one included: focus moves to
  // the new stage's heading rather than dropping to the page.
  useEffect(() => {
    if (shownStage.current === stage.kind) return;
    shownStage.current = stage.kind;
    focusHeading();
  }, [stage.kind]);

  // A game found imported before replaces its row's controls, and may leave nothing to analyse:
  // if the focused control went with them, focus moves to the heading too.
  useEffect(() => {
    if (keepFocus > 0 && !sectionRef.current?.contains(document.activeElement)) focusHeading();
  }, [keepFocus]);

  const showError = (error: string) => {
    setStage({ kind: "edit", error });
    setFocusInvalid((n) => n + 1);
  };

  /**
   * Reads games pasted, or fetched from a site (`fetched`), into the games to choose from. A
   * fetched game's side is the one whose name is the username fetched by.
   */
  const read = (pasted: string, fetched: Fetched | null) => {
    // What's pasted wins over a fetch still under way: its answer, should it come, is dropped.
    if (!fetched) stopFetch();
    const parsed = parsePgn(pasted);
    if (parsed.kind !== "games") {
      const problem = unreadText(parsed);
      return fetched ? failFetch({ alert: problem }) : showError(problem);
    }
    const rows = parsed.games.map((game, i) => ({
      number: i + 1,
      game,
      chosen: game.ok,
      side: fetched
        ? sideOf(game.headers, fetched.username)
        : suggestedSide(game.headers, userName, knownNames),
      already: null,
    }));
    setStage({ kind: "choose", showErrors: false, rows, fetched, waiting: false });
    void markImportedBefore(rows);
  };

  const stopFetch = () => {
    fetchRun.stop();
    setFetching(null);
  };

  const failFetch = (problem: FetchProblem) => {
    setFetchProblem(problem);
    setStage({ kind: "edit", error: null });
    setFocusUsername((n) => n + 1);
  };

  /** The username shown for a site: as typed, or the one last remembered for it. */
  const usernameFor = (service: FetchService) => usernames[service] ?? latestName(knownNames, service) ?? "";

  /**
   * Fetches the player's most recent games from a site, through the server, and reads them as a
   * paste. The username is remembered for the site once it found a game: in the background, as
   * it only fills the field next time.
   */
  const fetchGames = async (service: FetchService, games: FetchCount) => {
    const username = usernameFor(service).trim();
    if (username === "") return failFetch({ field: USERNAME_EMPTY[service]() });
    if (!isUsername(username))
      return failFetch({ field: m.import_fetch_username_invalid({ max: USERNAME.max }) });
    const signal = fetchRun.start();
    const at = ++fetches.current;
    setFetchProblem(null);
    setFetching(service);
    let found;
    try {
      found = await api.fetchGames({ service, username, count: games }, signal);
    } catch (error) {
      // Stopped, or replaced by another fetch or a paste: whatever stopped it said so.
      if (!fetchRun.finish(signal)) return;
      setFetching(null);
      return failFetch({ alert: fetchErrorText(error, service, username) });
    }
    if (!fetchRun.finish(signal)) return;
    setFetching(null);
    if (found.games.length === 0) return failFetch({ alert: noGamesText(service, username, found.more) });
    const name = { service, name: username };
    fetchedName.remember(at, name, runMutation(rememberNameMutation, name));
    read(found.games.join("\n\n"), { service, username, count: games, more: found.more });
  };

  /**
   * Once the server says which games the player imported before, they're shown so and left out,
   * as long as the player is still choosing from this reading. Until then, or if it never says,
   * the server refuses a repeat when it's saved.
   */
  const markImportedBefore = async (rows: ImportRow[]) => {
    const at = ++reading.current;
    const readable = rows.filter((row): row is ImportRow & { game: ReadableGame } => row.game.ok);
    const known = await importedBefore(
      readable.map((row) => row.game),
      checkImported,
    );
    const byNumber = new Map(readable.map((row, i) => [row.number, known[i] ?? null]));
    if (reading.current !== at || ![...byNumber.values()].some((id) => id !== null)) return;
    if (sectionRef.current?.contains(document.activeElement)) setKeepFocus((n) => n + 1);
    setStage((s) =>
      s.kind !== "choose"
        ? s
        : {
            ...s,
            rows: s.rows.map((row) => {
              const already = byNumber.get(row.number) ?? null;
              return already === null ? row : { ...row, already, chosen: false };
            }),
          },
    );
  };

  const readFile = async (file: File) => {
    // Bytes are at least characters, so a file within the limit is never refused by this.
    if (file.size > PGN_LIMITS.characters)
      return showError(m.import_error_too_long({ max: PGN_LIMITS.games }));
    try {
      const content = await file.text();
      setText(content);
      read(content, null);
    } catch {
      showError(m.import_error_file());
    }
  };

  /** In the background: a name not remembered only leaves a side to choose next time. */
  const remember = (name: PlayerName) => {
    const at = paste.current;
    runMutation(rememberNameMutation, name).then(
      (created) => {
        if (created && paste.current === at) setRemembered((names) => [...names, name]);
      },
      () => {},
    );
  };

  const run = async (
    rows: ImportRow[],
    targets: Ready[],
    before: Map<number, ImportOutcome>,
    fetchedFrom: FetchService | null,
  ) => {
    const controller = new AbortController();
    running.current = controller;
    setStage({ kind: "analysing", rows, fetchedFrom, progress: null, stopping: false });
    const choices: ImportChoice[] = targets.map((row) => ({ game: row.game, userColour: row.side }));
    let outcomes: ImportOutcome[];
    try {
      // Read now, not when the page opened: a change made since applies to this import.
      const { disabledLessons } = await queryClient.fetchQuery(playerSettingsQuery);
      outcomes = await importGames(choices, {
        analyse,
        disabledLessons,
        create: importGame,
        remember,
        signal: controller.signal,
        onProgress: (progress) => setStage((s) => (s.kind === "analysing" ? { ...s, progress } : s)),
        fetchedFrom,
      });
    } catch (error) {
      // Each game's own failure is its outcome; this is the settings not read, or what nobody
      // foresaw, so the page still reaches its results rather than analysing for ever.
      outcomes = targets.map(() => ({ kind: "failed", error }));
    }
    if (running.current !== controller) return;
    running.current = null;
    const merged = new Map(before);
    targets.forEach((row, i) => {
      const outcome = outcomes[i];
      if (outcome) merged.set(row.number, outcome);
    });
    setStage({ kind: "done", rows, fetchedFrom, outcomes: merged });
  };

  return (
    <section ref={sectionRef} className="max-w-[65ch]">
      <h1 tabIndex={-1}>{m.import_title()}</h1>
      {/* Mounted throughout, so a screen reader reads out each change to it. */}
      <div className="sr-only" role="status">
        {fetching ? FETCHING[fetching]() : importStatus(stage)}
      </div>
      <p>{m.import_intro()}</p>

      {stage.kind === "edit" && (
        <div className="flex flex-col gap-4">
          <RadioGroup<Method>
            label={m.import_method_label()}
            variant="segmented"
            value={method}
            onChange={(chosen) => {
              // A fetch is for the form it was asked from: another method stops it.
              stopFetch();
              setMethod(chosen);
              setFetchProblem(null);
            }}
            options={[
              { value: "pgn", label: m.import_method_pgn() },
              { value: "lichess", label: m.import_method_lichess() },
              { value: "chesscom", label: m.import_method_chesscom() },
            ]}
          />
          {method === "pgn" ? (
            <>
              <TextArea
                label={m.import_pgn_label()}
                description={m.import_pgn_hint({ max: PGN_LIMITS.games })}
                errorMessage={stage.error ?? undefined}
                value={text}
                onChange={setText}
                rows={8}
              />
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" onPress={() => read(text, null)}>
                  {m.import_read()}
                </Button>
                <FileButton
                  acceptedFileTypes={[".pgn", "application/x-chess-pgn", "text/plain"]}
                  onSelect={readFile}
                >
                  {m.import_file()}
                </FileButton>
              </div>
            </>
          ) : (
            <FetchForm
              key={method}
              service={method}
              username={usernameFor(method)}
              onUsernameChange={(name) => setUsernames((names) => ({ ...names, [method]: name }))}
              count={count}
              onCountChange={setCount}
              fetching={fetching === method}
              problem={fetchProblem}
              onFetch={() => void fetchGames(method, count)}
              onStop={() => {
                stopFetch();
                setFocusUsername((n) => n + 1);
              }}
            />
          )}
        </div>
      )}

      {stage.kind === "choose" && (
        <ChooseGames
          stage={stage}
          locale={locale}
          onChange={(number, change) => setStage((s) => applyRowChange(s, number, change))}
          onEdit={() => {
            paste.current += 1;
            reading.current += 1;
            setStage({ kind: "edit", error: null });
          }}
          onAnalyse={async () => {
            const { chosen, targets } = rowsToAnalyse(stage.rows);
            if (chosen === 0 || targets.length < chosen) {
              setStage((s) => withChoose(s, { showErrors: true }));
              setFocusInvalid((n) => n + 1);
              return;
            }
            const at = ++paste.current;
            // The username a fetch remembered is new to the player too: said, with Forget (UX-15).
            // The request to remember it may still be under way, so this waits for it, with the
            // choices held as they are (UX-12).
            setStage((s) => withChoose(s, { waiting: true }));
            const fetched = stage.fetched ? await fetchedName.read(fetches.current) : [];
            // Games found imported before while it waited were unticked: the choices are read again.
            const now = latestStage.current;
            const ready = now.kind === "choose" && paste.current === at ? rowsToAnalyse(now.rows) : null;
            // Pressed again, the games left, or nothing left to analyse, while it waited.
            if (now.kind !== "choose" || !ready || ready.targets.length === 0) {
              setStage((s) => withChoose(s, { waiting: false }));
              return;
            }
            setRemembered(fetched);
            void run(now.rows, ready.targets, ready.before, now.fetched?.service ?? null);
          }}
          onFetchMore={(more) => {
            if (!stage.fetched) return;
            paste.current += 1;
            setMethod(stage.fetched.service);
            setCount(more);
            setStage({ kind: "edit", error: null });
            void fetchGames(stage.fetched.service, more);
          }}
        />
      )}

      {stage.kind === "analysing" && (
        <Analysing
          stage={stage}
          onStop={() => {
            running.current?.abort();
            setStage((s) => (s.kind === "analysing" ? { ...s, stopping: true } : s));
          }}
        />
      )}

      {stage.kind === "done" && (
        <Results
          stage={stage}
          remembered={remembered}
          locale={locale}
          onRetry={(targets) => void run(stage.rows, targets, stage.outcomes, stage.fetchedFrom)}
          onMore={() => {
            setText("");
            setStage({ kind: "edit", error: null });
          }}
        />
      )}
    </section>
  );
}

/**
 * What the page's status region says: the games found imported before, the game being
 * analysed, then the results. Announced by game, not by move: a move every second would drown
 * everything else.
 */
export function importStatus(stage: Stage): string {
  switch (stage.kind) {
    case "analysing": {
      if (stage.stopping) return m.import_stopping();
      const games = stage.rows.filter((row) => row.chosen && row.game.ok).length;
      const p = stage.progress;
      return m.import_progress_game({ game: p?.game ?? 1, games: p?.games ?? games });
    }
    case "done":
      return importSummary(stage.outcomes.values(), stage.rows.filter((row) => !row.game.ok).length).join(
        " ",
      );
    case "choose": {
      if (stage.waiting) return m.import_analyse_waiting();
      const count = stage.rows.filter((row) => row.already !== null).length;
      return count > 0 ? m.import_found_already({ count }) : "";
    }
    case "edit":
      return "";
  }
}

export function ChooseGames({
  stage,
  locale,
  onChange,
  onEdit,
  onAnalyse,
  onFetchMore,
}: {
  stage: Extract<Stage, { kind: "choose" }>;
  locale: Locale;
  /** A change to one game's row, applied to the latest rows, not to this render's. */
  onChange: (number: number, change: RowChange) => void;
  onEdit: () => void;
  onAnalyse: () => Promise<void>;
  /** Fetch again from the same site, asking for `count` games, to look further back. */
  onFetchMore: (count: FetchCount) => void;
}) {
  const noneChosen = !stage.rows.some((row) => row.chosen && row.game.ok);
  // Every game that reads was imported before: there's nothing to analyse, so it isn't offered.
  const readable = stage.rows.filter((row) => row.game.ok);
  const nothingNew = readable.length > 0 && readable.every((row) => row.already !== null);
  // Fetched, all imported before, and a bigger fetch may reach older games.
  const fetched = stage.fetched;
  const bigger = FETCH_COUNTS.filter((n) => fetched !== null && n > fetched.count);
  const lookFurther = nothingNew && fetched !== null && fetched.more && bigger.length > 0;
  const { waiting } = stage;
  return (
    <>
      <h2 tabIndex={-1}>{m.import_games_heading()}</h2>
      <ol className="m-0 list-none border-b border-border p-0">
        {stage.rows.map((row) => {
          const facts = whereAndWhen(row, locale);
          if (row.already !== null) return <ImportedBefore key={row.number} row={row} gameId={row.already} />;
          return (
            <li key={row.number} className="flex flex-col gap-2 border-t border-border py-4">
              {row.game.ok ? (
                <Checkbox
                  isSelected={row.chosen}
                  isDisabled={waiting}
                  onChange={(chosen) => onChange(row.number, { chosen })}
                >
                  <span className="font-semibold [overflow-wrap:anywhere]">{gameTitle(row)}</span>
                </Checkbox>
              ) : (
                <p className="m-0 font-semibold [overflow-wrap:anywhere]">{gameTitle(row)}</p>
              )}
              {facts && <p className="m-0 text-sm text-fg-muted [overflow-wrap:anywhere]">{facts}</p>}
              {!row.game.ok && (
                <p className="m-0 text-sm text-warning">{problemText(row.game.problem, locale)}</p>
              )}
              {row.game.ok && row.chosen && (
                <SideChoice
                  row={row}
                  showError={stage.showErrors && row.side === null}
                  isDisabled={waiting}
                  onChange={(side) => onChange(row.number, { side })}
                />
              )}
            </li>
          );
        })}
      </ol>
      {stage.showErrors && noneChosen && !nothingNew && (
        <Alert className="mt-4">{m.import_none_chosen()}</Alert>
      )}
      {nothingNew && !lookFurther && <p className="mt-4 mb-0">{m.import_nothing_new()}</p>}
      {lookFurther && <FetchMore counts={bigger} isDisabled={waiting} onFetchMore={onFetchMore} />}
      {waiting && (
        <p className="mt-4 mb-0 font-semibold" aria-hidden>
          {m.import_analyse_waiting()}
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        {!nothingNew && (
          <Button variant="primary" isPending={waiting} onPress={() => void onAnalyse()}>
            {m.import_analyse()}
          </Button>
        )}
        <Button isDisabled={waiting} onPress={onEdit}>
          {m.import_edit()}
        </Button>
      </div>
    </>
  );
}

/** A game the player imported before: said so, with its review, and not offered again. */
function ImportedBefore({ row, gameId }: { row: ImportRow; gameId: string }) {
  const titleId = useId();
  return (
    <li className="flex flex-col gap-1 border-t border-border py-4">
      <p id={titleId} className="m-0 font-semibold [overflow-wrap:anywhere]">
        {gameTitle(row)}
      </p>
      <p className="m-0 text-sm text-fg-muted">{m.import_outcome_already()}</p>
      {/* UX-23: on a line of its own, the link's target is the 44px line it sits on. */}
      <Link
        variant="link"
        className="min-h-11 self-start"
        aria-describedby={titleId}
        href={hrefOf({ page: "pastGame", id: gameId })}
      >
        {m.import_see_review()}
      </Link>
    </li>
  );
}

function SideChoice({
  row,
  showError,
  isDisabled,
  onChange,
}: {
  row: ImportRow;
  showError: boolean;
  isDisabled: boolean;
  onChange: (side: Colour) => void;
}) {
  const white = playerName(row.game.headers, "w");
  const black = playerName(row.game.headers, "b");
  return (
    <RadioGroup
      label={m.import_side_label()}
      variant="segmented"
      value={row.side}
      onChange={onChange}
      errorMessage={showError ? m.import_side_error() : undefined}
      isDisabled={isDisabled}
      options={[
        { value: "w", label: white ? m.import_side_white({ name: white }) : m.import_side_white_unnamed() },
        { value: "b", label: black ? m.import_side_black({ name: black }) : m.import_side_black_unnamed() },
      ]}
    />
  );
}
