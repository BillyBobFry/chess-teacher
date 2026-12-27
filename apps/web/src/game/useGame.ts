/**
 * The game loop: drives the core's session state machine with the browser engines, turns
 * events into UI state (reveals, toasts), saves to the server after every step, and asks
 * for a lesson's AI explanation as soon as it is revealed, once the moves since are saved. With a
 * think time, a move made too soon after the turn started is held, and plays once it's up, unless
 * the player, clearly winning, stopped the wait for the rest of the game.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  CONSEQUENCE,
  finish,
  gameOf,
  isGameOver,
  isLegal,
  isUserTurn,
  lessonMove,
  newSession,
  openReveal,
  openingChoice,
  opponentMove,
  resign as resignGame,
  rewind,
  startUserTurn,
  takeBack,
  canTakeBack,
  userMove,
  type Colour,
  type GameEvent,
  type GameMode,
  type OpeningId,
  type SessionState,
} from "@chess-teacher/core";
import { moveText } from "@chess-teacher/lesson-text";
import { errorText } from "../api/errors.ts";
import { meQuery, queryClient, revealExplanationQuery } from "../api/queries.ts";
import { getEngines, startEngines } from "../engine/engines.ts";
import { useOpeningBook } from "../lib/openings.ts";
import type { GameLoad } from "../lib/play.ts";
import { m } from "../paraglide/messages.js";
import { getLocale } from "../paraglide/runtime.js";
import { ConflictError, Saver, createGame, loadActiveGame, type SavedGame } from "./storage.ts";
import {
  nextWaitSkip,
  offersSkip,
  playsAt,
  secondsLeft,
  turnAnalysis,
  type ThinkTime,
  type WaitSkip,
} from "./think-time.ts";
import { useRedoStack } from "./useRedoStack.ts";
import { useToasts } from "./useToasts.ts";

export type Busy = null | "loading" | "engine" | "preparing" | "checking" | "opponent";

export interface NewGameOptions {
  colour: Colour | "random";
  opponentRating: number;
  easy: boolean;
  /** The opening choice to start from, for the colour chosen; none with a random colour. */
  openingChoice: OpeningId | null;
  /** A test game, when the player turned off being punished for their mistakes. */
  mode: GameMode;
  /** The seconds each of the player's moves after their first waits, from their turn's start. */
  thinkTime: ThinkTime;
}

/** A move the player made before their think time was up: on the board, not yet played. */
export interface Candidate {
  uci: string;
  /** When it plays, on `performance.now()`'s clock. */
  playsAt: number;
  /** The seconds left when the turn's first move was held, said once: one put in its place keeps it. */
  seconds: number;
}

/**
 * A new game for the player of `colour` (drawn already if it was random), with the chosen
 * opening's line played: the opponent's moves in it are the line's, so no bot is asked for them.
 */
export function newGameSession(o: NewGameOptions, colour: Colour, analysisDepth: number): SessionState {
  const config = { analysisDepth, easy: o.easy };
  const choice = o.openingChoice === null ? undefined : openingChoice(o.openingChoice);
  return choice?.colour === colour
    ? newSession({ userColour: colour, config, mode: o.mode, openingChoice: choice })
    : newSession({ userColour: colour, config, mode: o.mode });
}

/**
 * Undo and redo wait while a lesson is open, after the game, and while a move is checked or held:
 * a held move has its own way back, which goes to the same place.
 */
const canStep = (g: SavedGame | null, moving: boolean): g is SavedGame =>
  !!g && !g.reveal && !g.finished && !moving;

/** Whether the user can play `uci` in the game, once nothing else is running. */
const playable = (g: SavedGame | null, uci: string): g is SavedGame =>
  !!g && !g.reveal && !g.finished && isUserTurn(g.state) && isLegal(gameOf(g.state).chess, uci);

/** Which position a turn is in: a new one starts the turn's think time again. */
const turnKey = (g: SavedGame | null) => (g ? `${g.id} ${g.state.moves.join(" ")}` : "");

export function useGame(opts: {
  llmEnabled: boolean;
  /**
   * The think time of a game in progress the app loads: not saved with the game, so the one this
   * device last started a game with.
   */
  resumedThinkTime: ThinkTime;
}) {
  const [game, setGame] = useState<SavedGame | null>(null);
  const gameRef = useRef<SavedGame | null>(null);
  const [load, setLoad] = useState<GameLoad>("loading");
  /** The latest load of the game in progress: one overtaken, or left with the page, is dropped. */
  const loadRun = useRef(0);
  const [busy, setBusy] = useState<Busy>("loading");
  const [pendingMove, setPendingMove] = useState<string | null>(null);
  const { toasts, toast, clearToasts } = useToasts();
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);
  const enginesReady = useRef(false);
  const saver = useRef<Saver | null>(null);
  /** Lessons just revealed: ask for their explanation once the game is saved. */
  const wantExplanation = useRef(new Set<number>());
  const llmEnabled = opts.llmEnabled;
  /** The user's move is being checked: too late to undo the move before it. */
  const checking = useRef(false);
  const { redoStates, redoRef, setRedoStates } = useRedoStack();
  const [thinkTime, setThinkTime] = useState(opts.resumedThinkTime);
  const thinkTimeRef = useRef(opts.resumedThinkTime);
  /** When the position now on the board came, for the think time of the player's turn in it. */
  const turn = useRef({ key: "", start: 0 });
  const [candidate, setCandidateState] = useState<Candidate | null>(null);
  const candidateRef = useRef<Candidate | null>(null);
  const candidateTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** Whether the think time of the turn on the board is still running. */
  const [turnWaiting, setTurnWaiting] = useState(false);
  const turnTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [skip, setSkipState] = useState<WaitSkip>("waiting");
  const skipRef = useRef<WaitSkip>("waiting");
  /** The game the wait's state is for: another game on the board waits again. */
  const skipGame = useRef<string | null>(null);
  /** The turn whose analysis last decided the wait's state, so each turn decides it once. */
  const skipTurn = useRef("");
  /** A stopped wait came back this turn: the status line says so. */
  const [waitBack, setWaitBack] = useState(false);
  /** When the game on the board ended here, which its PGN is dated by, however late it is made. */
  const [finishedAt, setFinishedAt] = useState<Date | null>(null);
  /** The game `finishedAt` is for, so each ending is timed once. */
  const finishedGame = useRef<string | null>(null);

  const me = useQuery(meQuery).data ?? null;
  /** Null while it loads: the engines load it too, before the player's first move is judged. */
  const book = useOpeningBook();

  /** A lesson's AI explanation, once the moves since are saved (D5). */
  const explanationQuery = useCallback(
    (gameId: string, lessonId: number) =>
      revealExplanationQuery(gameId, lessonId, async () => {
        await saver.current?.flush();
      }),
    [],
  );

  const setCandidate = useCallback((next: Candidate | null) => {
    clearTimeout(candidateTimer.current);
    candidateRef.current = next;
    setCandidateState(next);
  }, []);

  const setSkip = useCallback((next: WaitSkip) => {
    skipRef.current = next;
    setSkipState(next);
  }, []);

  /** Run the new turn's think time, to say when it is up. */
  const startTurnClock = useCallback((start: number) => {
    clearTimeout(turnTimer.current);
    const thinkTime = thinkTimeRef.current;
    setTurnWaiting(thinkTime > 0);
    if (thinkTime === 0) return;
    const ends = start + thinkTime * 1000;
    // As for a held move, the clock decides, not the timer.
    const tick = () => {
      const rest = ends - performance.now();
      if (rest > 0) turnTimer.current = setTimeout(tick, rest);
      else setTurnWaiting(false);
    };
    turnTimer.current = setTimeout(tick, ends - performance.now());
  }, []);

  /**
   * Put a game on the board. A new position starts a new turn, and drops a move held in the last.
   * Once the player's turn is analysed, their score there decides whether the wait may be stopped,
   * or, stopped, comes back.
   */
  const show = useCallback(
    (g: SavedGame | null) => {
      gameRef.current = g;
      setGame(g);
      // A lesson is the one interruption (UX-105), and on a phone the toast would cover its buttons.
      if (g?.reveal) clearToasts("opponentSpotted");
      const key = turnKey(g);
      const newTurn = key !== turn.current.key;
      if (newTurn) {
        turn.current = { key, start: performance.now() };
        startTurnClock(turn.current.start);
        setWaitBack(false);
      }
      if (candidateRef.current && (newTurn || !g || g.finished)) setCandidate(null);
      const ended = g?.finished ? g.id : null;
      if (ended !== finishedGame.current) {
        finishedGame.current = ended;
        setFinishedAt(ended === null ? null : new Date());
      }
      const id = g?.id ?? null;
      if (id !== skipGame.current) {
        skipGame.current = id;
        setSkip("waiting");
      }
      // Decided even while a lesson is open: the analysis is of the position on the board, so fresh.
      const candidates = g && !g.finished ? turnAnalysis(g.state) : null;
      if (candidates && key !== skipTurn.current) {
        skipTurn.current = key;
        const next = nextWaitSkip(skipRef.current, candidates[0]?.score ?? null);
        if (skipRef.current === "skipped" && next !== "skipped") setWaitBack(true);
        setSkip(next);
      }
    },
    [clearToasts, setCandidate, setSkip, startTurnClock],
  );

  const onSaved = useCallback(
    (saved: SavedGame) => {
      if (gameRef.current?.id === saved.id) {
        gameRef.current = { ...gameRef.current, stateVersion: saved.stateVersion };
      }
      if (!llmEnabled) return;
      for (const lessonId of [...wantExplanation.current]) {
        const lesson = saved.state.lessons.find((l) => l.id === lessonId);
        if (!lesson) continue;
        wantExplanation.current.delete(lessonId);
        // Its move was undone, so it will never be shown: don't spend the player's allowance.
        if (lesson.status !== "rewound") void queryClient.prefetchQuery(explanationQuery(saved.id, lessonId));
      }
    },
    [llmEnabled, explanationQuery],
  );

  const attachSaver = useCallback(
    (g: SavedGame) => {
      saver.current = new Saver(g.stateVersion, onSaved, (err) => {
        setError(err instanceof ConflictError ? err.message : errorText(err));
        if (err instanceof ConflictError) {
          // Another device moved on: load the latest version instead of overwriting it. It keeps
          // this tab's think time, as the other device's isn't saved with the game.
          void loadActiveGame().then((latest) => {
            setRedoStates([]);
            show(latest);
            if (latest) attachSaver(latest);
          });
        }
      });
    },
    [onSaved, setRedoStates, show],
  );

  const commit = useCallback(
    (next: SavedGame) => {
      show(next);
      saver.current?.save(next);
    },
    [show],
  );

  const engines = useCallback(async (opponentRating: number) => {
    if (!enginesReady.current) setBusy("engine");
    const result = await getEngines(opponentRating);
    enginesReady.current = true;
    return result;
  }, []);

  /** Apply events to the saved game: open a reveal, show toasts, queue explanations. */
  const handle = useCallback(
    (g: SavedGame, events: GameEvent[]): SavedGame => {
      let { state, reveal } = g;
      for (const e of events) {
        const lesson = g.state.lessons.find((l) => l.id === e.lessonId);
        if (!lesson) continue;
        if ((e.kind === "triggered" || e.kind === "chanceGone") && !lesson.deferred && !reveal) {
          ({ state, reveal } = openReveal(state, lesson.id));
          // Written now, not when the lesson was created, so it can say what really happened. A
          // rule's lesson has none: its pack's text is the lesson.
          if (lesson.source !== "rule") wantExplanation.current.add(lesson.id);
        } else if (e.kind === "fixed") {
          toast(
            lesson.kind === CONSEQUENCE
              ? m.toast_fixed({ move: moveText(lessonMove(lesson), getLocale()) })
              : m.toast_found_chance({ move: moveText(lessonMove(lesson), getLocale()) }),
            "success",
          );
        } else if (e.kind === "warning") {
          toast(m.toast_opponent_spotted(), "info", "opponentSpotted");
        }
      }
      // The redo moves would replay past a lesson the player has now been shown.
      if (reveal && !g.reveal) setRedoStates([]);
      return { ...g, state, reveal };
    },
    [setRedoStates, toast],
  );

  /** Run the game forward until it needs the user (their move, or a reveal). */
  const advance = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    try {
      for (;;) {
        const g = gameRef.current;
        if (!g || g.finished || g.reveal) break;
        if (isGameOver(g.state)) {
          commit({ ...g, state: finish(g.state), finished: true });
          break;
        }
        const { engines: e } = await engines(g.opponentRating);
        if (isUserTurn(g.state)) {
          if (g.state.analysis?.fen === gameOf(g.state).fen) break; // ready for the user's move
          setBusy("preparing");
          const r = await startUserTurn(g.state, e);
          if (gameRef.current?.id !== g.id || gameRef.current.state !== g.state) continue;
          commit(handle({ ...gameRef.current, state: r.state }, r.events));
        } else {
          setBusy("opponent");
          const r = await opponentMove(g.state, e);
          if (gameRef.current?.id !== g.id || gameRef.current.state !== g.state) continue;
          commit(handle({ ...gameRef.current, state: r.state }, r.events));
        }
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      running.current = false;
      setBusy(null);
    }
  }, [commit, engines, handle]);

  /** Load the user's game in progress, if any. */
  const loadGame = useCallback(() => {
    const run = ++loadRun.current;
    loadActiveGame()
      .then((g) => {
        if (run !== loadRun.current) return;
        show(g);
        if (g) attachSaver(g);
        setLoad("loaded");
        setBusy(null);
        void advance();
      })
      .catch((err: unknown) => {
        if (run !== loadRun.current) return;
        console.warn("The game in progress didn't load", err);
        setLoad("failed");
        setBusy(null);
      });
  }, [advance, attachSaver, show]);

  // While the engines start.
  useEffect(() => {
    startEngines();
    loadGame();
    return () => {
      loadRun.current += 1;
    };
  }, [loadGame]);

  const retryLoad = useCallback(() => {
    setLoad("retrying");
    setBusy("loading");
    loadGame();
  }, [loadGame]);

  // A held move is gone with the page, as nothing of it was saved.
  useEffect(
    () => () => {
      clearTimeout(candidateTimer.current);
      clearTimeout(turnTimer.current);
    },
    [],
  );

  /** Play the user's move (UCI), then the game on to their next turn. */
  const play = useCallback(
    (g: SavedGame, uci: string) => {
      running.current = true;
      checking.current = true;
      setRedoStates([]);
      setPendingMove(uci);
      setBusy("checking");
      void (async () => {
        try {
          const { engines: e } = await engines(g.opponentRating);
          const r = await userMove(g.state, uci, e);
          if (gameRef.current?.id === g.id && gameRef.current.state === g.state) {
            commit(handle({ ...gameRef.current, state: r.state }, r.events));
          }
        } catch (err) {
          setError(errorText(err));
        } finally {
          running.current = false;
          checking.current = false;
          setPendingMove(null);
          setBusy(null);
          void advance();
        }
      })();
    },
    [advance, commit, engines, handle, setRedoStates],
  );

  /** Play a held move now, if it still can be. */
  const playHeld = useCallback(
    (held: Candidate) => {
      setCandidate(null);
      const latest = gameRef.current;
      // If it can't be played now (a lesson opened, the game ended elsewhere), it is dropped, by
      // design: playing it later would play a move made for another moment.
      if (!running.current && playable(latest, held.uci)) play(latest, held.uci);
    },
    [play, setCandidate],
  );

  /**
   * The user moves (UCI). Returns false if it can't be played now. Before the think time is up,
   * the move is held in place of any held already, and plays when the first would have.
   */
  const move = useCallback(
    (uci: string): boolean => {
      const g = gameRef.current;
      if (running.current || !playable(g, uci)) return false;
      const thinkTime = skipRef.current === "skipped" ? 0 : thinkTimeRef.current;
      const at = playsAt(g.state, uci, thinkTime, turn.current.start, book);
      const now = performance.now();
      if (at === null || now >= at) {
        setCandidate(null);
        play(g, uci);
        return true;
      }
      setCandidate({ uci, playsAt: at, seconds: candidateRef.current?.seconds ?? secondsLeft(at, now) });
      // Said once: the held move's status replaces it, and a cancel mustn't say it again.
      setWaitBack(false);
      const due = () => {
        const held = candidateRef.current;
        if (!held) return;
        // A timer can fire early or late; the clock decides, so wait on for any time left.
        const rest = held.playsAt - performance.now();
        if (rest > 0) {
          candidateTimer.current = setTimeout(due, rest);
          return;
        }
        playHeld(held);
      };
      candidateTimer.current = setTimeout(due, at - now);
      return true;
    },
    [book, play, playHeld, setCandidate],
  );

  /** Cancel a held move: the turn goes on, and its think time with it. */
  const cancelCandidate = useCallback(() => setCandidate(null), [setCandidate]);

  /** Stop the wait for the rest of the game, or until the lead falls away: a held move plays now. */
  const skipWait = useCallback(() => {
    setSkip("skipped");
    const held = candidateRef.current;
    if (held) playHeld(held);
  }, [playHeld, setSkip]);

  const newGame = useCallback(
    async (o: NewGameOptions) => {
      const colour = o.colour === "random" ? (Math.random() < 0.5 ? "w" : "b") : o.colour;
      // Starting a new game resigns an unfinished one, so it shows up as done.
      const old = gameRef.current;
      if (old && !old.finished) {
        commit({ ...old, state: resignGame(old.state), reveal: null, finished: true });
        await saver.current?.flush();
      }
      const { depth } = await engines(o.opponentRating);
      setBusy(null);
      const created = await createGame({
        state: newGameSession(o, colour, depth),
        opponentRating: o.opponentRating,
        reveal: null,
        finished: false,
      });
      wantExplanation.current.clear();
      setRedoStates([]);
      thinkTimeRef.current = o.thinkTime;
      setThinkTime(o.thinkTime);
      show(created);
      attachSaver(created);
      void advance();
    },
    [advance, attachSaver, commit, engines, setRedoStates, show],
  );

  // ---- the reveal

  const closeReveal = useCallback(() => {
    const g = gameRef.current;
    if (!g) return;
    // The position is the same, so the turn's think time runs on: time spent in the lesson counts.
    commit({ ...g, reveal: null });
    void advance();
  }, [advance, commit]);

  const rewindTo = useCallback(
    (lessonId: number) => {
      const g = gameRef.current;
      if (!g) return;
      setRedoStates([]);
      commit({ ...g, state: rewind(g.state, lessonId), reveal: null, finished: false });
      void advance();
    },
    [advance, commit, setRedoStates],
  );

  // ---- undo and redo: take back the user's latest move (and the reply), or play them again

  const undo = useCallback(() => {
    const g = gameRef.current;
    if (!canStep(g, checking.current || !!candidateRef.current)) return;
    const back = takeBack(g.state);
    if (!back) return;
    setRedoStates([...redoRef.current, g.state]);
    // Anything the engine is working on for the old position is dropped when it returns.
    commit({ ...g, state: back });
    void advance();
  }, [advance, commit, redoRef, setRedoStates]);

  const redo = useCallback(() => {
    const g = gameRef.current;
    const next = redoRef.current.at(-1);
    if (!canStep(g, checking.current || !!candidateRef.current) || !next) return;
    setRedoStates(redoRef.current.slice(0, -1));
    commit({ ...g, state: next });
    void advance();
  }, [advance, commit, redoRef, setRedoStates]);

  const resign = useCallback(() => {
    const g = gameRef.current;
    if (!g || g.finished) return;
    commit({ ...g, state: resignGame(g.state), reveal: null, finished: true });
  }, [commit]);

  return {
    game,
    finishedAt,
    /** Whether the game in progress has been looked for; until it is `loaded`, no `game` says nothing. */
    load,
    retryLoad,
    busy,
    pendingMove,
    thinkTime,
    candidate,
    cancelCandidate,
    skipOffered:
      !!game &&
      !game.finished &&
      offersSkip(game.state, thinkTime, skip, book) &&
      (turnWaiting || !!candidate),
    skipWait,
    waitBack,
    toasts,
    toast,
    error,
    me,
    move,
    newGame,
    closeReveal,
    rewindTo,
    undo,
    redo,
    canUndo: canStep(game, !!pendingMove || !!candidate) && canTakeBack(game.state),
    canRedo: canStep(game, !!pendingMove || !!candidate) && redoStates.length > 0,
    resign,
    explanationQuery,
    dismissError: () => setError(null),
  };
}
