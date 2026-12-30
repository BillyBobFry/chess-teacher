import type { ConfigResponse } from "@chess-teacher/contract";
import { gameOf, isGameOver, isUserTurn } from "@chess-teacher/core";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { authClient } from "./api/client.ts";
import { errorText } from "./api/errors.ts";
import { configQuery } from "./api/queries.ts";
import { AccountMenu } from "./components/AccountMenu.tsx";
import { DebugSheet } from "./components/DebugSheet.tsx";
import { Board, orientationOf } from "./components/Board.tsx";
import { FinishedGameActions } from "./components/GameActions.tsx";
import { GameLayout, GameLayoutSkeleton, STATUS_LINE, type StatusLine } from "./components/GameLayout.tsx";
import { GameReview } from "./components/GameReview.tsx";
import { HeldMove, StatusLineButton } from "./components/HeldMove.tsx";
import { Games } from "./components/Games.tsx";
import { ErrorAlert } from "./components/ErrorAlert.tsx";
import { GameLoadFailed, Home } from "./components/Home.tsx";
import { ImportGames } from "./components/ImportGames.tsx";
import { Licences } from "./components/Licences.tsx";
import { MovesPanel, MovesPanelSkeleton } from "./components/MovesPanel.tsx";
import { NewGame, newGameStart } from "./components/NewGame.tsx";
import { OpeningPage } from "./components/OpeningPage.tsx";
import { PAST_GAME_EXPANDED, PastGame, PastGameSkeleton } from "./components/PastGame.tsx";
import { PRACTICE_EXPANDED, Practice, PracticeSkeleton } from "./components/Practice.tsx";
import { Principle } from "./components/Principle.tsx";
import { Progress } from "./components/Progress.tsx";
import { Reveal } from "./components/Reveal.tsx";
import { SettingsPage } from "./components/Settings.tsx";
import { Shell } from "./components/Shell.tsx";
import { Button } from "./ui/Button.tsx";
import { ConfirmDialog } from "./ui/Dialog.tsx";
import { Skeleton, SkeletonText } from "./ui/Skeleton.tsx";
import { ThinkingMark } from "./ui/ThinkingMark.tsx";
import { SignIn } from "./components/SignIn.tsx";
import { loadNewGameSettings, saveNewGameSettings } from "./game/new-game-settings.ts";
import { browserStorage } from "./lib/browser-storage.ts";
import { useDrawer, type Panel } from "./game/useDrawer.ts";
import { useGame, type Busy } from "./game/useGame.ts";
import { useUndoShortcuts } from "./game/useUndoShortcuts.ts";
import { failedStart } from "./lib/failed-start.ts";
import { playView } from "./lib/play.ts";
import { resultText } from "./lib/result.ts";
import {
  goBack,
  hrefOf,
  navigate,
  routeOf,
  useFocusAfterRetry,
  useFocusOnNavigate,
  usePageTitle,
  usePathname,
  type Route,
} from "./lib/router.ts";
import { useLasting } from "./lib/useLasting.ts";
import { m } from "./paraglide/messages.js";

const BUSY_TEXT: Record<Exclude<Busy, null>, () => string> = {
  loading: m.busy_loading,
  engine: m.busy_engine,
  preparing: m.busy_preparing,
  checking: m.busy_checking,
  opponent: m.busy_opponent,
};

/** How long the board is busy before the mark joins the words that say so. */
const THINKING_MARK_DELAY_MS = 500;

const HOME: Route = { page: "home" };
const NEW: Route = { page: "new" };
/** The board: the game in progress, or the one just finished here. */
const PLAY: Route = { page: "play" };

const noStep = () => {};

/** A game to start, and the choices to remember for the next one. */
type Start = ReturnType<typeof newGameStart>;

/** Signed out → sign-in screen; signed in → the page the URL names. */
export function App() {
  const session = authClient.useSession();
  const configResult = useQuery(configQuery);
  // Without the server's answer, sign-in by email still works and the coach stays off.
  const config: ConfigResponse | null =
    configResult.data ??
    (configResult.isError
      ? // Who may sign up unknown, the sign-up screen says nothing of it: the server decides anyway.
        { googleEnabled: false, llmEnabled: false, signupMode: "open" }
      : null);
  const pathname = usePathname();
  const known = routeOf(pathname);
  const isPage = known !== null;
  const route = known ?? HOME;
  const signedIn = !!session.data;

  // A path that isn't a page (a typo, an old link) shows Home, so say so in the address bar;
  // `/settings` shows its first area, so the address bar names it.
  const area = route.page === "settings" ? route.area : null;
  const opensArea = area !== null && pathname.replace(/\/$/, "") !== hrefOf({ page: "settings", area });
  useEffect(() => {
    if (!isPage) navigate(HOME, { replace: true });
    else if (opensArea && area !== null) navigate({ page: "settings", area }, { replace: true });
  }, [isPage, opensArea, area]);

  usePageTitle(route, signedIn);

  useFocusOnNavigate(pathname);

  // Signed in, `GameApp` shows it: what the game is doing (one being started) isn't lost by reading it.
  if (route.page === "licences" && (!session.data || !config)) {
    return (
      <Shell layout="page" toasts={null}>
        <main className="page">
          <Licences onBack={() => goBack(HOME)} />
        </main>
      </Shell>
    );
  }
  // Public, like the licences; signed in, it's one of the app's pages, with its header.
  if (route.page === "opening" && !session.isPending && !session.data) {
    return (
      <Shell layout="page" toasts={null}>
        <main className="page">
          <OpeningPage key={route.id} id={route.id} signedIn={false} onBack={() => goBack(HOME)} />
        </main>
      </Shell>
    );
  }
  if (session.isPending || !config) {
    return (
      <Shell layout="page" toasts={null}>
        <main className="page muted">{m.loading()}</main>
      </Shell>
    );
  }
  // Signed out on any page: signing in shows the page the URL names.
  if (!session.data) {
    return (
      <Shell layout="page" toasts={null}>
        <main className="page">
          <SignIn config={config} />
        </main>
      </Shell>
    );
  }
  return (
    <GameApp
      key={session.data.user.id}
      route={route}
      userName={session.data.user.name}
      llmEnabled={config.llmEnabled}
    />
  );
}

/**
 * A page's heading on its way. An h1's line and margins, as the browser sets them: an
 * approximation shared by the pages, as Progress's heading has no top margin and Principle's has a
 * back link above.
 */
function PageSkeleton() {
  return (
    <Skeleton label={BUSY_TEXT.loading()}>
      <SkeletonText className="my-[0.67em] w-1/2 text-[2em]" />
    </Skeleton>
  );
}

function GameApp({ route, userName, llmEnabled }: { route: Route; userName: string; llmEnabled: boolean }) {
  // Read once: a game in progress keeps the think time it started with, whatever is chosen next.
  const [resumedThinkTime] = useState(() => loadNewGameSettings(browserStorage()).thinkTime);
  const g = useGame({ llmEnabled, resumedThinkTime });
  /** Asking before a new game resigns the one in progress; with `start`, the game to start then. */
  const [confirmingNewGame, setConfirmingNewGame] = useState<{ start: Start | null } | null>(null);
  /** The game in progress the player agreed to resign, while they choose the new one. */
  const [resigning, setResigning] = useState<string | null>(null);
  const [confirmingResign, setConfirmingResign] = useState(false);
  // The game whose debug sheet is open.
  const [debugging, setDebugging] = useState<string | null>(null);
  const saved = g.game;
  // The game on screen, whose debug sheet the account menu offers an operator.
  const debugGame = route.page === "pastGame" ? route.id : route.page === "play" ? (saved?.id ?? null) : null;
  // Gone from the screen, the sheet is closed: it doesn't open again by itself when it is back.
  if (debugging !== null && debugging !== debugGame) setDebugging(null);
  const inProgress = !!saved && !saved.finished;
  // Agreed for one visit to the form: opened again, starting a game asks again.
  if (resigning !== null && route.page !== "new") setResigning(null);
  // Home offers the game in progress and a new one itself, so its header doesn't too.
  const atHome = route.page === "home";
  // Away from the game in progress (a page from the account menu, or choosing a new game),
  // the way back to it is always in the header.
  const awayFromGame = inProgress && route.page !== "play";
  const backToGame = () => {
    if (route.page !== "play") navigate(PLAY);
  };
  const chooseNewGame = () => {
    if (route.page !== "new") navigate(NEW);
  };
  // Starting a new game resigns one in progress, so that asks first (UX-15).
  const requestNewGame = () => (inProgress ? setConfirmingNewGame({ start: null }) : chooseNewGame());

  const starting = useMutation({
    mutationFn: async ({ start: { game, remembered } }: { start: Start; from: Route["page"] }) => {
      // A random colour stores `openingChoice: null`, on purpose: an opening is for one colour,
      // so none is remembered.
      saveNewGameSettings(browserStorage(), remembered);
      await g.newGame(game);
    },
    onSuccess: () => {
      // Unless the player went to another page meanwhile, where the header leads to the game. The
      // form gives way to the board, so Back from it isn't the form again.
      const page = routeOf(window.location.pathname)?.page;
      if (page === "home" || page === "new") navigate(PLAY, { replace: page === "new" });
    },
  });
  // Said on the page it was started from, not on another opened since, nor on coming back to it.
  const startedHere = starting.variables?.from === route.page;
  const startError = starting.error && startedHere ? errorText(starting.error) : null;
  /** On the pages a game is started from: a start that failed, else what else went wrong. */
  const gameError = startError ?? g.error;
  const dismissError = () => (startError === null ? g.dismissError() : forgetStart());
  const { error: startFailure, reset: forgetStart } = starting;
  const startFailureShown = useRef(false);
  const { toast } = g;
  useEffect(() => {
    const next = failedStart({
      failed: startFailure !== null,
      onItsPage: startedHere,
      shown: startFailureShown.current,
    });
    startFailureShown.current = next === "show";
    if (next === "tell") toast(m.new_game_failed({ reason: errorText(startFailure) }), "critical");
    if (next === "tell" || next === "forget") forgetStart();
  }, [startFailure, startedHere, forgetStart, toast]);
  useFocusAfterRetry(g.load === "retrying");
  // The form can be reached with a game in progress without being asked (its address, or Back).
  const start = (next: Start) => {
    // Not known to have no game in progress, none is started: it would be resigned unasked.
    if (starting.isPending || g.load !== "loaded") return;
    if (inProgress && resigning !== saved.id) setConfirmingNewGame({ start: next });
    else starting.mutate({ start: next, from: route.page });
  };

  const noGame =
    route.page === "play" &&
    playView({ load: g.load, hasGame: !!saved, starting: starting.isPending }) === "home";
  useEffect(() => {
    if (noGame) navigate(HOME, { replace: true });
  }, [noGame]);

  // A move being checked is shown made, and a held move too, though neither is played yet.
  const heldUci = g.held?.uci ?? null;
  const board = useMemo(() => {
    if (!saved) return null;
    const game = gameOf(saved.state);
    const lastMove = g.pendingMove
      ? game.push(g.pendingMove)
      : (game.chess.history({ verbose: true }).at(-1) ?? null);
    // Not the last move: the board marks it, but says the opponent's, as nothing new is played.
    const heldMove = heldUci ? game.push(heldUci) : null;
    return { fen: game.fen, lastMove, heldMove, game };
  }, [saved, g.pendingMove, heldUci]);
  const boardBox = useRef<HTMLDivElement>(null);

  const { undo, redo } = g;
  // Only with the board on screen: away from it, a move would be taken back unseen.
  const onBoard = route.page === "play";
  useUndoShortcuts(onBoard ? undo : noStep, onBoard ? redo : noStep);

  // Whatever the board is busy with, so going from one thing to the next doesn't restart the mark.
  // A short wait has the words alone: a mark that flashes up distracts (UX-11).
  const markShown = useLasting(g.busy !== null, THINKING_MARK_DELAY_MS);

  const canMove =
    !!saved && !saved.finished && !saved.reveal && !g.busy && !g.pendingMove && isUserTurn(saved.state);
  const panel: Panel = saved?.finished ? "review" : saved?.reveal ? "lesson" : "moves";
  const drawer = useDrawer(panel, canMove);

  const nav = (
    <>
      {atHome ? null : awayFromGame ? (
        <Button onPress={backToGame}>{m.game_back_to_current()}</Button>
      ) : (
        // A lesson can open on the move that ended the game, before it is marked finished.
        inProgress &&
        !isGameOver(saved.state) && (
          <Button onPress={() => setConfirmingResign(true)}>{m.nav_resign()}</Button>
        )
      )}
      {saved && !atHome && route.page !== "new" && (
        <Button onPress={requestNewGame}>{m.nav_new_game()}</Button>
      )}
      {saved && board && (
        <ConfirmDialog
          open={confirmingResign}
          title={m.confirm_resign_title()}
          body={m.confirm_resign_body({ moveNumber: board.game.chess.moveNumber() })}
          confirmLabel={m.confirm_resign_confirm()}
          cancelLabel={m.confirm_resign_cancel()}
          pending={false}
          onClose={(confirmed) => {
            setConfirmingResign(false);
            if (confirmed) g.resign();
          }}
        />
      )}
      {saved && board && (
        <ConfirmDialog
          open={confirmingNewGame !== null}
          title={m.confirm_new_game_title()}
          body={m.confirm_new_game_body({ moveNumber: board.game.chess.moveNumber() })}
          confirmLabel={m.confirm_new_game_confirm()}
          cancelLabel={m.confirm_new_game_cancel()}
          pending={false}
          onClose={(confirmed) => {
            setConfirmingNewGame(null);
            // Keep playing means play: from a past game or another page, that's back to the board.
            if (!confirmed) backToGame();
            else if (confirmingNewGame?.start)
              starting.mutate({ start: confirmingNewGame.start, from: route.page });
            else {
              chooseNewGame();
              setResigning(saved.id);
            }
          }}
        />
      )}
      <AccountMenu
        userName={userName}
        me={g.me}
        onNewGame={requestNewGame}
        onBackToGame={inProgress ? backToGame : null}
        onDebug={debugGame ? () => setDebugging(debugGame) : null}
      />
      {g.me?.canDebug && debugGame && (
        <DebugSheet
          key={debugGame}
          gameId={debugGame}
          isOpen={debugging === debugGame}
          onClose={() => setDebugging(null)}
        />
      )}
    </>
  );

  // Its header stays bare, as it is signed out.
  if (route.page === "licences")
    return (
      <Shell layout="page" toasts={g.toasts}>
        <main className="page">
          <Licences onBack={() => goBack(HOME)} />
        </main>
      </Shell>
    );

  if (atHome)
    return (
      <Shell nav={nav} layout="page" toasts={g.toasts}>
        <main className="page">
          <Home
            load={g.load}
            onRetryLoad={g.retryLoad}
            game={
              inProgress && board
                ? {
                    opponentRating: saved.opponentRating,
                    colour: saved.state.userColour,
                    moveNumber: board.game.chess.moveNumber(),
                  }
                : null
            }
            error={gameError}
            onDismissError={dismissError}
            starting={starting.isPending}
            onResume={backToGame}
            onNewGame={requestNewGame}
            // As the form would start it untouched: every game punishes until that is turned off.
            onStart={() => start(newGameStart({ ...loadNewGameSettings(browserStorage()), punish: true }))}
          />
        </main>
      </Shell>
    );

  // Every other page waits for the game in progress, since what it offers depends on it. Meanwhile a
  // game screen shows its own skeleton (UX-27), and any other page its heading's.
  if (g.load === "loading") {
    if (route.page === "play") {
      return (
        <Shell nav={nav} layout="game" toasts={g.toasts}>
          <GameLayoutSkeleton
            label={BUSY_TEXT.loading()}
            // As the game will lay it out: a think time's status line is a tall one.
            statusLine={resumedThinkTime > 0 ? "tall" : "line"}
            extra={resumedThinkTime > 0 ? STATUS_LINE.tall.extra : STATUS_LINE.line.extra}
            panelLabel={m.panel_moves()}
            panel={<MovesPanelSkeleton />}
            expanded={drawer.expanded}
            onExpandedChange={drawer.setExpanded}
          />
        </Shell>
      );
    }
    // Each drawer as its screen will start it, not as the play screen's is, so it doesn't move
    // when the screen arrives. Only for the moment the app loads, so its toggle does nothing:
    // the drawer stays as the screen will start it, which is intended.
    if (route.page === "pastGame" || route.page === "practice") {
      return (
        <Shell nav={nav} layout="game" toasts={g.toasts}>
          {route.page === "pastGame" ? (
            <PastGameSkeleton expanded={PAST_GAME_EXPANDED} onExpandedChange={() => {}} />
          ) : (
            <PracticeSkeleton
              lesson={route.page === "practice" ? (route.lesson ?? null) : null}
              expanded={PRACTICE_EXPANDED}
              onExpandedChange={() => {}}
            />
          )}
        </Shell>
      );
    }
    return (
      <Shell nav={nav} layout="page" toasts={g.toasts}>
        <main className="page">
          <PageSkeleton />
        </main>
      </Shell>
    );
  }

  if (route.page === "progress") {
    return (
      <Shell nav={nav} layout="page" toasts={g.toasts}>
        <main className="page">
          <Progress onBack={() => goBack(HOME)} onNewGame={requestNewGame} />
        </main>
      </Shell>
    );
  }

  if (route.page === "practice") {
    return (
      <Practice
        // Another lesson, or all of them, is another session.
        key={hrefOf(route)}
        lesson={route.lesson ?? null}
        frame={(layout, view) => (
          <Shell nav={nav} layout={layout} toasts={g.toasts}>
            {view}
          </Shell>
        )}
        onNewGame={requestNewGame}
        onBackToGame={inProgress ? backToGame : null}
        onProgress={() => navigate({ page: "progress" })}
      />
    );
  }

  if (route.page === "import") {
    return (
      <Shell nav={nav} layout="page" toasts={g.toasts}>
        <main className="page">
          <ImportGames userName={userName} />
        </main>
      </Shell>
    );
  }

  if (route.page === "principle") {
    return (
      <Shell nav={nav} layout="page" toasts={g.toasts}>
        <main className="page">
          <Principle key={`${route.source}:${route.id}`} source={route.source} id={route.id} />
        </main>
      </Shell>
    );
  }

  if (route.page === "opening") {
    return (
      <Shell nav={nav} layout="page" toasts={g.toasts}>
        <main className="page">
          <OpeningPage key={route.id} id={route.id} signedIn onBack={() => goBack(HOME)} />
        </main>
      </Shell>
    );
  }

  if (route.page === "settings") {
    return (
      <Shell nav={nav} layout="page" toasts={g.toasts}>
        {/* Wider than a page's column: the nav of areas stands beside the area's own column. */}
        <main className="mx-auto w-full max-w-4xl px-4 py-8">
          <SettingsPage
            area={route.area}
            isAdmin={g.me?.isAdmin ?? null}
            toast={g.toast}
            onBack={() => goBack(HOME)}
          />
        </main>
      </Shell>
    );
  }

  if (route.page === "games") {
    return (
      <Shell nav={nav} layout="page" toasts={g.toasts}>
        <main className="page">
          <Games
            onNewGame={requestNewGame}
            onBackToGame={inProgress ? backToGame : null}
            onBack={() => goBack(HOME)}
            toast={g.toast}
          />
        </main>
      </Shell>
    );
  }

  if (route.page === "pastGame") {
    return (
      <Shell nav={nav} layout="game" toasts={g.toasts}>
        <PastGame
          // A new lesson to open is a fresh review, opened on it.
          key={`${route.id}:${route.lesson ?? ""}`}
          id={route.id}
          openLesson={route.lesson ?? null}
          onNewGame={requestNewGame}
          onBackToGame={inProgress ? backToGame : null}
          onProgress={() => navigate({ page: "progress" })}
          toast={g.toast}
        />
      </Shell>
    );
  }

  // The board, or a new game: each needs to know whether there is a game in progress.
  if (g.load !== "loaded")
    return (
      <Shell nav={nav} layout="page" toasts={g.toasts}>
        <main className="page">
          <GameLoadFailed
            title={route.page === "new" ? m.new_game_title() : m.app_name()}
            retrying={g.load === "retrying"}
            onRetry={g.retryLoad}
          />
        </main>
      </Shell>
    );

  if (route.page === "new") {
    return (
      <Shell nav={nav} layout="page" toasts={g.toasts}>
        <main className="page">
          {gameError && <ErrorAlert className="mb-4" error={gameError} onDismiss={dismissError} />}
          <NewGame
            busy={starting.isPending}
            initial={loadNewGameSettings(browserStorage())}
            onStart={start}
          />
        </main>
      </Shell>
    );
  }

  // Only until the address changes to Home's, or the game being started shows.
  if (!saved || !board)
    return (
      <Shell nav={nav} layout="page" toasts={g.toasts}>
        <main className="page">
          <PageSkeleton />
        </main>
      </Shell>
    );

  const state = saved.state;
  const orientation = orientationOf(state.userColour);
  const revealLesson = saved.reveal ? state.lessons.find((l) => l.id === saved.reveal!.lessonId) : undefined;
  const status = saved.finished ? (
    resultText(board.game, state)
  ) : saved.reveal ? (
    m.status_paused()
  ) : g.busy ? (
    // In a row, so the mark never wraps onto a line of its own and moves the board (UX-27).
    <span className="flex items-center gap-1.5">
      {BUSY_TEXT[g.busy]()}
      <ThinkingMark shown={markShown} />
    </span>
  ) : isUserTurn(state) ? (
    g.waitBack ? (
      m.status_your_move_wait_back()
    ) : (
      m.status_your_move()
    )
  ) : (
    "…"
  );

  // With a think time, the status line has room for Cancel move and Stop waiting all game, so the
  // board never moves when a move is held or the wait may be stopped (UX-27).
  const statusLineKind: StatusLine = g.thinkTime > 0 && !saved.finished ? "tall" : "line";
  // Cancelled, played or stopped, a status line button goes: focus goes back to the board, not the page.
  const focusBoard = () =>
    boardBox.current?.querySelector<HTMLElement>('[role="gridcell"][tabindex="0"]')?.focus();
  // Offered only while the player can move: not while their turn is being got ready.
  const offerSkip = g.skipOffered && canMove;
  const statusLine = (
    <div className={STATUS_LINE[statusLineKind].row}>
      <div className={canMove ? "text-primary" : ""} role="status" aria-live="polite">
        {g.held ? (
          // Said once when the move is held, while the count beside it, shown only, counts down.
          <span className="sr-only">{m.status_move_held({ seconds: g.held.seconds })}</span>
        ) : (
          status
        )}
      </div>
      {(g.held || offerSkip) && (
        // 8px between Cancel move and Stop waiting (UX-23).
        <div className="flex items-center gap-2">
          {g.held && (
            <HeldMove
              playsAt={g.held.playsAt}
              brief={offerSkip}
              onCancel={g.cancelHeld}
              focusAfter={focusBoard}
            />
          )}
          {offerSkip && (
            <StatusLineButton onPress={g.skipWait} focusAfter={focusBoard}>
              {m.game_stop_waiting()}
            </StatusLineButton>
          )}
        </div>
      )}
    </div>
  );
  const error = g.error && <ErrorAlert error={g.error} onDismiss={g.dismissError} />;

  if (saved.finished) {
    return (
      <Shell nav={nav} layout="game" toasts={g.toasts}>
        <GameReview
          key={saved.id}
          gameId={saved.id}
          // The game just played, here.
          source="played"
          state={state}
          result={resultText(board.game, state)}
          boardId="main"
          openLesson={null}
          expanded={drawer.expanded}
          onExpandedChange={drawer.setExpanded}
          aboveBoard={statusLine}
          belowBoard={error}
          aboveReview={
            g.finishedAt && <FinishedGameActions game={saved} finishedAt={g.finishedAt} toast={g.toast} />
          }
          onNewGame={chooseNewGame}
          onBackToGame={null}
          onProgress={() => navigate({ page: "progress" })}
        />
      </Shell>
    );
  }

  return (
    <Shell nav={nav} layout="game" toasts={g.toasts}>
      <GameLayout
        expanded={drawer.expanded}
        onExpandedChange={drawer.setExpanded}
        panelLabel={panel === "lesson" ? m.panel_lesson() : m.panel_moves()}
        extra={STATUS_LINE[statusLineKind].extra}
        board={
          <>
            {statusLine}
            <div ref={boardBox} className="contents">
              <Board
                id="main"
                label={m.board_game()}
                fen={board.fen}
                orientation={orientation}
                focusable
                lastMove={board.lastMove}
                heldMove={board.heldMove}
                onMove={canMove ? g.move : undefined}
              />
            </div>
            {error}
          </>
        }
        panel={
          revealLesson && saved.reveal ? (
            <Reveal
              gameId={saved.id}
              state={state}
              lesson={revealLesson}
              explanation={llmEnabled ? g.explanationQuery(saved.id, revealLesson.id) : null}
              onRewind={() => g.rewindTo(revealLesson.id)}
              onContinue={g.closeReveal}
            />
          ) : (
            <MovesPanel
              startFen={state.startFen}
              moves={state.moves}
              orientation={orientation}
              onUndo={undo}
              onRedo={redo}
              canUndo={g.canUndo}
              canRedo={g.canRedo}
              mode={state.mode ?? "standard"}
            />
          )
        }
      />
    </Shell>
  );
}
