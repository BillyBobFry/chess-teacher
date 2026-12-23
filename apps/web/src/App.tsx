import type { ConfigResponse } from "@chess-teacher/contract";
import { gameOf, isUserTurn } from "@chess-teacher/core";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { authClient } from "./api/client.ts";
import { configQuery } from "./api/queries.ts";
import { AccountMenu } from "./components/AccountMenu.tsx";
import { DebugSheet } from "./components/DebugSheet.tsx";
import { Board, orientationOf } from "./components/Board.tsx";
import { FinishedGameActions } from "./components/GameActions.tsx";
import { GameLayout, GameLayoutSkeleton, STATUS_LINE, type StatusLine } from "./components/GameLayout.tsx";
import { GameReview } from "./components/GameReview.tsx";
import { HeldMove, StatusLineButton } from "./components/HeldMove.tsx";
import { Games } from "./components/Games.tsx";
import { ImportGames } from "./components/ImportGames.tsx";
import { Licences } from "./components/Licences.tsx";
import { MovesPanel, MovesPanelSkeleton } from "./components/MovesPanel.tsx";
import { NewGame } from "./components/NewGame.tsx";
import { OpeningPage } from "./components/OpeningPage.tsx";
import { PAST_GAME_EXPANDED, PastGame, PastGameSkeleton } from "./components/PastGame.tsx";
import { PRACTICE_EXPANDED, Practice, PracticeSkeleton } from "./components/Practice.tsx";
import { Principle } from "./components/Principle.tsx";
import { Progress } from "./components/Progress.tsx";
import { Reveal } from "./components/Reveal.tsx";
import { SettingsPage } from "./components/Settings.tsx";
import { Shell } from "./components/Shell.tsx";
import { Alert } from "./ui/Alert.tsx";
import { Button } from "./ui/Button.tsx";
import { ConfirmDialog } from "./ui/Dialog.tsx";
import { Skeleton, SkeletonText } from "./ui/Skeleton.tsx";
import { SignIn } from "./components/SignIn.tsx";
import { loadNewGameSettings, saveNewGameSettings } from "./game/new-game-settings.ts";
import { browserStorage } from "./lib/browser-storage.ts";
import { useDrawer, type Panel } from "./game/useDrawer.ts";
import { useGame, type Busy } from "./game/useGame.ts";
import { useUndoShortcuts } from "./game/useUndoShortcuts.ts";
import { resultText } from "./lib/result.ts";
import {
  goBack,
  hrefOf,
  navigate,
  routeOf,
  useFocusOnNavigate,
  usePageTitle,
  usePathname,
  type Route,
} from "./lib/router.ts";
import { m } from "./paraglide/messages.js";

const BUSY_TEXT: Record<Exclude<Busy, null>, () => string> = {
  loading: m.busy_loading,
  engine: m.busy_engine,
  preparing: m.busy_preparing,
  checking: m.busy_checking,
  opponent: m.busy_opponent,
};

/** The game (or choosing a new one); every other page leads back to it. */
const PLAY: Route = { page: "play" };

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
  const route = known ?? PLAY;
  const signedIn = !!session.data;

  // A path that isn't a page (a typo, an old link) shows the game, so say so in the address bar;
  // `/settings` shows its first area, so the address bar names it.
  const area = route.page === "settings" ? route.area : null;
  const opensArea = area !== null && pathname.replace(/\/$/, "") !== hrefOf({ page: "settings", area });
  useEffect(() => {
    if (!isPage) navigate(PLAY, { replace: true });
    else if (opensArea && area !== null) navigate({ page: "settings", area }, { replace: true });
  }, [isPage, opensArea, area]);

  usePageTitle(route, signedIn);

  useFocusOnNavigate(pathname);

  if (route.page === "licences") {
    return (
      <Shell layout="page" toasts={null}>
        <main className="page">
          <Licences onBack={() => goBack(PLAY)} />
        </main>
      </Shell>
    );
  }
  // Public, like the licences; signed in, it's one of the app's pages, with its header.
  if (route.page === "opening" && !session.isPending && !session.data) {
    return (
      <Shell layout="page" toasts={null}>
        <main className="page">
          <OpeningPage key={route.id} id={route.id} signedIn={false} onBack={() => goBack(PLAY)} />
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

function GameApp({
  route,
  userName,
  llmEnabled,
}: {
  route: Exclude<Route, { page: "licences" }>;
  userName: string;
  llmEnabled: boolean;
}) {
  // Read once: a game in progress keeps the think time it started with, whatever is chosen next.
  const [resumedThinkTime] = useState(() => loadNewGameSettings(browserStorage()).thinkTime);
  const g = useGame({ llmEnabled, resumedThinkTime });
  const [choosing, setChoosing] = useState(false);
  const [confirmingNewGame, setConfirmingNewGame] = useState(false);
  const [confirmingResign, setConfirmingResign] = useState(false);
  // The game whose debug sheet is open.
  const [debugging, setDebugging] = useState<string | null>(null);
  const saved = g.game;
  // The game on screen, whose debug sheet the account menu offers an operator.
  const debugGame =
    route.page === "pastGame" ? route.id : route.page === "play" && !choosing ? (saved?.id ?? null) : null;
  // Gone from the screen, the sheet is closed: it doesn't open again by itself when it is back.
  if (debugging !== null && debugging !== debugGame) setDebugging(null);
  const inProgress = !!saved && !saved.finished;
  // Away from the game in progress (a page from the account menu, or choosing a new game),
  // the way back to it is always in the header.
  const awayFromGame = inProgress && (route.page !== "play" || choosing);
  const backToGame = () => {
    if (route.page !== "play") navigate(PLAY);
    setChoosing(false);
  };
  const chooseNewGame = () => {
    if (route.page !== "play") navigate(PLAY);
    setChoosing(true);
  };
  // Starting a new game resigns one in progress, so that asks first (UX-15).
  const requestNewGame = () => (saved && !saved.finished ? setConfirmingNewGame(true) : chooseNewGame());

  // A move being checked is shown made, and a held move too, though neither is played yet.
  const heldUci = g.candidate?.uci ?? null;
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
  useUndoShortcuts(undo, redo);

  const canMove =
    !!saved && !saved.finished && !saved.reveal && !g.busy && !g.pendingMove && isUserTurn(saved.state);
  const panel: Panel = saved?.finished ? "review" : saved?.reveal ? "lesson" : "moves";
  const drawer = useDrawer(panel, canMove);

  const nav = (
    <>
      {awayFromGame ? (
        <Button onPress={backToGame}>{m.game_back_to_current()}</Button>
      ) : (
        inProgress && (
          <Button onPress={() => setConfirmingResign(true)} isDisabled={!!saved.reveal}>
            {m.nav_resign()}
          </Button>
        )
      )}
      {saved && !choosing && <Button onPress={requestNewGame}>{m.nav_new_game()}</Button>}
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
          open={confirmingNewGame}
          title={m.confirm_new_game_title()}
          body={m.confirm_new_game_body({ moveNumber: board.game.chess.moveNumber() })}
          confirmLabel={m.confirm_new_game_confirm()}
          cancelLabel={m.confirm_new_game_cancel()}
          pending={false}
          onClose={(confirmed) => {
            setConfirmingNewGame(false);
            // Keep playing means play: from a past game or another page, that's back to the board.
            if (confirmed) chooseNewGame();
            else backToGame();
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

  // Every page waits for the game in progress, since what it offers depends on it. Meanwhile a
  // game screen shows its own skeleton (UX-27), and any other page its heading's.
  if (!g.loaded) {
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
          <Skeleton label={BUSY_TEXT.loading()}>
            {/* An h1's line and margins, as the browser sets them: an approximation shared by the
                pages, as Progress's heading has no top margin and Principle's has a back link above. */}
            <SkeletonText className="my-[0.67em] w-1/2 text-[2em]" />
          </Skeleton>
        </main>
      </Shell>
    );
  }

  if (route.page === "progress") {
    return (
      <Shell nav={nav} layout="page" toasts={g.toasts}>
        <main className="page">
          <Progress onBack={() => goBack(PLAY)} onNewGame={requestNewGame} />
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
          <OpeningPage key={route.id} id={route.id} signedIn onBack={() => goBack(PLAY)} />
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
            onBack={() => goBack(PLAY)}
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
            onBack={() => goBack(PLAY)}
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

  if (choosing || !saved || !board) {
    return (
      <Shell nav={nav} layout="page" toasts={g.toasts}>
        <main className="page">
          {g.error && <Alert className="mb-4">{g.error}</Alert>}
          <NewGame
            busy={g.busy === "engine"}
            initial={loadNewGameSettings(browserStorage())}
            onStart={async ({ game, remembered }) => {
              // A random colour stores `openingChoice: null`, on purpose: an opening is for one colour,
              // so none is remembered.
              saveNewGameSettings(browserStorage(), remembered);
              await g.newGame(game);
              setChoosing(false);
            }}
          />
        </main>
      </Shell>
    );
  }

  const state = saved.state;
  const orientation = orientationOf(state.userColour);
  const revealLesson = saved.reveal ? state.lessons.find((l) => l.id === saved.reveal!.lessonId) : undefined;
  const status = saved.finished
    ? resultText(board.game, state)
    : saved.reveal
      ? m.status_paused()
      : g.busy
        ? BUSY_TEXT[g.busy]()
        : isUserTurn(state)
          ? g.waitBack
            ? m.status_your_move_wait_back()
            : m.status_your_move()
          : "…";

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
        {g.candidate ? (
          // Said once when the move is held, while the count beside it, shown only, counts down.
          <span className="sr-only">{m.status_move_held({ seconds: g.candidate.seconds })}</span>
        ) : (
          status
        )}
      </div>
      {(g.candidate || offerSkip) && (
        // 8px between Cancel move and Stop waiting (UX-23).
        <div className="flex items-center gap-2">
          {g.candidate && (
            <HeldMove
              playsAt={g.candidate.playsAt}
              brief={offerSkip}
              onCancel={g.cancelCandidate}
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
  const error = g.error && (
    <Alert>
      {g.error}{" "}
      <Button variant="link" onPress={g.dismissError}>
        {m.dismiss()}
      </Button>
    </Alert>
  );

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
          onNewGame={() => setChoosing(true)}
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
