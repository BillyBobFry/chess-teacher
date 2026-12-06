import {
  FETCH_COUNTS,
  USERNAME,
  isUsername,
  type FetchCount,
  type FetchService,
  type PlayerName,
  type PlayerService,
} from "@chess-teacher/contract";
import {
  PGN_LIMITS,
  analyseGame,
  parsePgn,
  type Colour,
  type PgnGame,
  type PgnProblem,
} from "@chess-teacher/core";
import { moveText } from "@chess-teacher/lesson-text";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { api } from "../api/client.ts";
import { errorText } from "../api/errors.ts";
import { forgetNameMutation, playerNamesQuery, rememberNameMutation, runMutation } from "../api/queries.ts";
import { getReplayEngines } from "../engine/engines.ts";
import { checkImported, importGame } from "../game/storage.ts";
import {
  fetchErrorText,
  importGames,
  importSummary,
  importedBefore,
  latestName,
  noGamesText,
  outcomeText,
  pgnDate,
  playerName,
  sideOf,
  suggestedSide,
  unreadText,
  type Analyse,
  type ImportChoice,
  type ImportOutcome,
  type ImportProgress,
  type ReadableGame,
} from "../lib/import.ts";
import { hrefOf, navigate } from "../lib/router.ts";
import { LatestRun } from "../lib/run.ts";
import { m } from "../paraglide/messages.js";
import { getLocale, type Locale } from "../paraglide/runtime.js";
import { Alert } from "../ui/Alert.tsx";
import { Button } from "../ui/Button.tsx";
import { Checkbox } from "../ui/Checkbox.tsx";
import { FileButton } from "../ui/FileButton.tsx";
import { Link } from "../ui/Link.tsx";
import { ProgressBar } from "../ui/ProgressBar.tsx";
import { RadioGroup } from "../ui/RadioGroup.tsx";
import { TextArea } from "../ui/TextArea.tsx";
import { TextField } from "../ui/TextField.tsx";

/** A game found in the paste, numbered from 1 as the player sees it, and what they chose for it. */
export interface ImportRow {
  number: number;
  game: PgnGame;
  chosen: boolean;
  side: Colour | null;
  /** The game it was imported as, when the player imported it before: it isn't offered again. */
  already: string | null;
}

/** Games fetched from a site by the player's name there, and whether asking for more may find older ones. */
interface Fetched {
  service: FetchService;
  username: string;
  count: FetchCount;
  more: boolean;
}

type Stage =
  | { kind: "edit"; error: string | null }
  /**
   * `showErrors`: the player pressed Analyse with something still to choose (UX-20). `fetched`:
   * the games came from a site, not a paste.
   */
  | { kind: "choose"; rows: ImportRow[]; showErrors: boolean; fetched: Fetched | null }
  /** `fetchedFrom`: the site the games came from; null when they were pasted. */
  | {
      kind: "analysing";
      rows: ImportRow[];
      fetchedFrom: FetchService | null;
      progress: ImportProgress | null;
      stopping: boolean;
    }
  | {
      kind: "done";
      rows: ImportRow[];
      fetchedFrom: FetchService | null;
      outcomes: Map<number, ImportOutcome>;
    };

/** How the player brings their games: pasting PGN, or fetching them from a site. */
type Method = "pgn" | FetchService;

/** What went wrong fetching: the username to fix (UX-20), or the site's answer (an alert). */
type FetchProblem = { field: string } | { alert: string };

const USERNAME_LABEL: Record<FetchService, () => string> = {
  lichess: m.import_username_lichess,
  chesscom: m.import_username_chesscom,
};
const FETCH_WHAT: Record<FetchService, () => string> = {
  lichess: m.import_fetch_what_lichess,
  chesscom: m.import_fetch_what_chesscom,
};
const FETCHING: Record<FetchService, () => string> = {
  lichess: m.import_fetching_lichess,
  chesscom: m.import_fetching_chesscom,
};
const USERNAME_EMPTY: Record<FetchService, () => string> = {
  lichess: m.import_fetch_username_empty_lichess,
  chesscom: m.import_fetch_username_empty_chesscom,
};

const countOptions = (counts: readonly FetchCount[]) =>
  counts.map((count) => ({ value: String(count), label: m.import_count_games({ count }) }));
const countOf = (value: string): FetchCount | undefined => FETCH_COUNTS.find((n) => String(n) === value);

/** Analyses a game on this device, at the depth a live game is analysed at here. */
const analyse: Analyse = async (played, onProgress, signal) => {
  const { engines, depth } = await getReplayEngines();
  return analyseGame(played, engines, { analysisDepth: depth }, { onProgress, signal });
};

/** A game that reads, with the player's side chosen: ready to import. */
type Ready = ImportRow & { game: ReadableGame; side: Colour };
const isReady = (row: ImportRow): row is Ready => row.game.ok && row.side !== null;

function problemText(problem: PgnProblem, locale: Locale): string {
  switch (problem.kind) {
    case "bad_start":
      return m.import_problem_bad_start();
    case "variant":
      return m.import_problem_variant({ variant: problem.variant });
    case "no_moves":
      return m.import_problem_no_moves();
    case "illegal_move":
      return m.import_problem_illegal_move({ move: moveText(problem, locale) });
  }
}

/** "Game 2: alice against bob". Names are shown as the PGN has them (UX-41). */
const gameTitle = (row: ImportRow) =>
  m.import_game_title({
    number: row.number,
    white: playerName(row.game.headers, "w") ?? m.import_unknown_player(),
    black: playerName(row.game.headers, "b") ?? m.import_unknown_player(),
  });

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
  const [stage, setStage] = useState<Stage>({ kind: "edit", error: null });
  // Until they load, or if they don't, the account's name alone suggests a side.
  const { data: knownNames = [] } = useQuery(playerNamesQuery);
  /** Names newly remembered by this paste's imports, and which paste that is. */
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
  const fetchedName = useRef<{ fetch: number; name: PlayerName } | null>(null);
  const [focusUsername, setFocusUsername] = useState(0);
  const sectionRef = useRef<HTMLElement>(null);
  const [focusInvalid, setFocusInvalid] = useState(0);
  /** Bumped when a change may have removed the focused control, to put focus on the heading. */
  const [keepFocus, setKeepFocus] = useState(0);
  const shownStage = useRef(stage.kind);

  // Leaving the page stops the analysis, and a fetch; the games already saved stay saved.
  useEffect(
    () => () => {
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
    setStage({ kind: "choose", showErrors: false, rows, fetched });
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
    runMutation(rememberNameMutation, name).then(
      (created) => {
        if (created) fetchedName.current = { fetch: at, name };
      },
      () => {},
    );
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
      outcomes = await importGames(choices, {
        analyse,
        create: importGame,
        remember,
        signal: controller.signal,
        onProgress: (progress) => setStage((s) => (s.kind === "analysing" ? { ...s, progress } : s)),
        fetchedFrom,
      });
    } catch (error) {
      // Each game's own failure is its outcome; this is what nobody foresaw, so the page
      // still reaches its results rather than analysing for ever.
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
          onChange={(rows) => setStage({ ...stage, rows })}
          onEdit={() => {
            reading.current += 1;
            setStage({ kind: "edit", error: null });
          }}
          onAnalyse={() => {
            const chosen = stage.rows.filter((row) => row.chosen && row.game.ok);
            const targets = chosen.filter(isReady);
            if (chosen.length === 0 || targets.length < chosen.length) {
              setStage({ ...stage, showErrors: true });
              setFocusInvalid((n) => n + 1);
              return;
            }
            paste.current += 1;
            // The username a fetch remembered is new to the player too: said, with Forget (UX-15).
            const fetched = fetchedName.current;
            setRemembered(
              fetched && stage.fetched && fetched.fetch === fetches.current ? [fetched.name] : [],
            );
            const before = new Map<number, ImportOutcome>(
              stage.rows.flatMap((row) =>
                row.already === null ? [] : [[row.number, { kind: "already", gameId: row.already }]],
              ),
            );
            void run(stage.rows, targets, before, stage.fetched?.service ?? null);
          }}
          onFetchMore={(more) => {
            if (!stage.fetched) return;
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
  onChange: (rows: ImportRow[]) => void;
  onEdit: () => void;
  onAnalyse: () => void;
  /** Fetch again from the same site, asking for `count` games, to look further back. */
  onFetchMore: (count: FetchCount) => void;
}) {
  const update = (number: number, change: Partial<ImportRow>) =>
    onChange(stage.rows.map((row) => (row.number === number ? { ...row, ...change } : row)));
  const noneChosen = !stage.rows.some((row) => row.chosen && row.game.ok);
  // Every game that reads was imported before: there's nothing to analyse, so it isn't offered.
  const readable = stage.rows.filter((row) => row.game.ok);
  const nothingNew = readable.length > 0 && readable.every((row) => row.already !== null);
  // Fetched, all imported before, and a bigger fetch may reach older games.
  const fetched = stage.fetched;
  const bigger = FETCH_COUNTS.filter((n) => fetched !== null && n > fetched.count);
  const lookFurther = nothingNew && fetched !== null && fetched.more && bigger.length > 0;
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
                <Checkbox isSelected={row.chosen} onChange={(chosen) => update(row.number, { chosen })}>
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
                  onChange={(side) => update(row.number, { side })}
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
      {lookFurther && <FetchMore counts={bigger} onFetchMore={onFetchMore} />}
      <div className="mt-4 flex flex-wrap gap-2">
        {!nothingNew && (
          <Button variant="primary" onPress={onAnalyse}>
            {m.import_analyse()}
          </Button>
        )}
        <Button onPress={onEdit}>{m.import_edit()}</Button>
      </div>
    </>
  );
}

/**
 * Fetching the player's most recent games from a site by their name there: what is fetched,
 * the username, how many, and Fetch; while fetching, Stop. The server does the asking.
 */
function FetchForm({
  service,
  username,
  onUsernameChange,
  count,
  onCountChange,
  fetching,
  problem,
  onFetch,
  onStop,
}: {
  service: FetchService;
  username: string;
  onUsernameChange: (username: string) => void;
  count: FetchCount;
  onCountChange: (count: FetchCount) => void;
  fetching: boolean;
  problem: FetchProblem | null;
  onFetch: () => void;
  onStop: () => void;
}) {
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!fetching) onFetch();
      }}
    >
      <p className="m-0">{FETCH_WHAT[service]()}</p>
      <TextField
        className="max-w-[24ch]"
        label={USERNAME_LABEL[service]()}
        name="username"
        value={username}
        onChange={onUsernameChange}
        autoComplete="off"
        spellCheck="false"
        maxLength={USERNAME.max}
        errorMessage={problem && "field" in problem ? problem.field : undefined}
      />
      <RadioGroup
        label={m.import_count_label()}
        variant="segmented"
        value={String(count)}
        onChange={(value) => {
          const chosen = countOf(value);
          if (chosen) onCountChange(chosen);
        }}
        options={countOptions(FETCH_COUNTS)}
      />
      {problem && "alert" in problem && <Alert>{problem.alert}</Alert>}
      {fetching && (
        <p className="m-0 font-semibold" aria-hidden>
          {FETCHING[service]()}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" type="submit" isPending={fetching}>
          {m.import_fetch()}
        </Button>
        {fetching && <Button onPress={onStop}>{m.import_fetch_stop()}</Button>}
      </div>
    </form>
  );
}

/** Every game fetched was imported before: fetching more of them may reach older ones. */
function FetchMore({
  counts,
  onFetchMore,
}: {
  counts: FetchCount[];
  onFetchMore: (count: FetchCount) => void;
}) {
  const [first] = counts;
  const [count, setCount] = useState<FetchCount | undefined>(first);
  return (
    <div className="mt-4 flex flex-col gap-3">
      <p className="m-0">{m.import_all_fetched_imported()}</p>
      <RadioGroup
        label={m.import_count_label()}
        variant="segmented"
        value={count === undefined ? null : String(count)}
        onChange={(value) => setCount(countOf(value))}
        options={countOptions(counts)}
      />
      <Button className="self-start" onPress={() => count !== undefined && onFetchMore(count)}>
        {m.import_fetch_more()}
      </Button>
    </div>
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
  onChange,
}: {
  row: ImportRow;
  showError: boolean;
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
      options={[
        { value: "w", label: white ? m.import_side_white({ name: white }) : m.import_side_white_unnamed() },
        { value: "b", label: black ? m.import_side_black({ name: black }) : m.import_side_black_unnamed() },
      ]}
    />
  );
}

export function Analysing({
  stage,
  onStop,
}: {
  stage: Extract<Stage, { kind: "analysing" }>;
  onStop: () => void;
}) {
  const p = stage.progress;
  const games = stage.rows.filter((row) => row.chosen && row.game.ok).length;
  const where = p
    ? m.import_progress({ game: p.game, games: p.games, move: p.ply, moves: p.plies })
    : m.import_progress({ game: 1, games, move: 0, moves: 0 });
  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 font-semibold tabular-nums" aria-hidden>
        {stage.stopping ? m.import_stopping() : where}
      </p>
      <ProgressBar value={p?.ply ?? 0} max={Math.max(1, p?.plies ?? 1)} label={where} />
      <p className="m-0 text-sm text-fg-muted">{m.import_progress_note()}</p>
      <Button className="self-start" onPress={onStop} isDisabled={stage.stopping}>
        {m.import_stop()}
      </Button>
    </div>
  );
}

export function Results({
  stage,
  remembered,
  locale,
  onRetry,
  onMore,
}: {
  stage: Extract<Stage, { kind: "done" }>;
  /** Names the imports remembered that weren't before. */
  remembered: PlayerName[];
  locale: Locale;
  onRetry: (targets: Ready[]) => void;
  onMore: () => void;
}) {
  const shown = stage.rows.filter((row) => !row.game.ok || stage.outcomes.has(row.number));
  const unreadable = stage.rows.filter((row) => !row.game.ok).length;
  const remaining = stage.rows
    .filter((row) =>
      ["failed", "unanalysed", "cancelled"].includes(stage.outcomes.get(row.number)?.kind ?? ""),
    )
    .filter(isReady);
  const saved = [...stage.outcomes.values()].some(
    (outcome) => outcome.kind === "imported" || outcome.kind === "already",
  );
  const summary = importSummary(stage.outcomes.values(), unreadable);
  return (
    <>
      <h2 tabIndex={-1}>{m.import_results_heading()}</h2>
      {/* The page's status region reads this out. */}
      {summary.map((line) => (
        <p key={line} className="my-1">
          {line}
        </p>
      ))}
      {remembered.map((name) => (
        <RememberedName key={`${name.service}:${name.name}`} name={name} />
      ))}
      <ol className="mt-4 mb-0 list-none border-b border-border p-0">
        {shown.map((row) => (
          <ResultRow key={row.number} row={row} outcome={stage.outcomes.get(row.number)} locale={locale} />
        ))}
      </ol>
      <div className="mt-4 flex flex-wrap gap-2">
        {saved && (
          <Button variant="primary" onPress={() => navigate({ page: "practice" })}>
            {m.import_practise()}
          </Button>
        )}
        {remaining.length > 0 && <Button onPress={() => onRetry(remaining)}>{m.import_retry()}</Button>}
        <Button onPress={onMore}>{m.import_more()}</Button>
        <Link variant="secondary" href={hrefOf({ page: "games" })}>
          {m.import_to_games()}
        </Link>
      </div>
    </>
  );
}

const REMEMBERED: Record<PlayerService, (name: { name: string }) => string> = {
  lichess: m.import_remembered_lichess,
  chesscom: m.import_remembered_chesscom,
  other: m.import_remembered_other,
};

const FORGOT: Record<PlayerService, (name: { name: string }) => string> = {
  lichess: m.import_forgot_lichess,
  chesscom: m.import_forgot_chesscom,
  other: m.import_forgot_other,
};

/**
 * A name the import remembered, in a quiet line, with Forget. Forgetting happens at once and
 * offers Undo (UX-15); the one button does both, so focus stays on it.
 */
function RememberedName({ name }: { name: PlayerName }) {
  const textId = useId();
  const forget = useMutation(forgetNameMutation);
  const undo = useMutation(rememberNameMutation);
  const forgotten = forget.isSuccess;
  const failed = forget.isError
    ? m.import_forget_failed({ reason: errorText(forget.error) })
    : undo.isError
      ? m.import_remember_failed({ reason: errorText(undo.error) })
      : null;
  const press = () => {
    if (forgotten) {
      undo.mutate(name, { onSuccess: () => forget.reset() });
    } else {
      undo.reset();
      forget.mutate(name);
    }
  };
  return (
    <>
      <p className="my-1 flex flex-wrap items-center gap-x-2 text-sm text-fg-muted">
        <span id={textId} aria-live="polite" className="[overflow-wrap:anywhere]">
          {(forgotten ? FORGOT : REMEMBERED)[name.service]({ name: name.name })}
        </span>
        {/* UX-23: the line is the link's 44px target. */}
        <Button
          variant="link"
          className="min-h-11 min-w-11"
          aria-describedby={textId}
          isPending={forget.isPending || undo.isPending}
          onPress={press}
        >
          {forgotten ? m.import_forget_undo() : m.import_forget()}
        </Button>
      </p>
      {failed && <Alert className="my-1">{failed}</Alert>}
    </>
  );
}

function ResultRow({
  row,
  outcome,
  locale,
}: {
  row: ImportRow;
  outcome: ImportOutcome | undefined;
  locale: Locale;
}) {
  const titleId = useId();
  const status = !row.game.ok
    ? problemText(row.game.problem, locale)
    : outcomeText(outcome ?? { kind: "cancelled" });
  const gameId = outcome?.kind === "imported" || outcome?.kind === "already" ? outcome.gameId : null;
  return (
    <li className="flex flex-col gap-1 border-t border-border py-3">
      <p id={titleId} className="m-0 font-semibold [overflow-wrap:anywhere]">
        {gameTitle(row)}
      </p>
      <p className={`m-0 text-sm ${row.game.ok && gameId ? "text-fg-muted" : "text-warning"}`}>{status}</p>
      {/* UX-23: on a line of its own, the link's target is the 44px line it sits on. */}
      {gameId && (
        <Link
          variant="link"
          className="min-h-11 self-start"
          aria-describedby={titleId}
          href={hrefOf({ page: "pastGame", id: gameId })}
        >
          {m.import_see_review()}
        </Link>
      )}
    </li>
  );
}
