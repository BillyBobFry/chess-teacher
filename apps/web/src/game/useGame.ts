/**
 * The game loop: drives the core's session state machine with the browser engines, turns
 * events into UI state (reveals, toasts), saves to the server after every step, and asks
 * for a lesson's AI explanation as soon as it is revealed, once the moves since are saved.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  CONSEQUENCE,
  finish,
  gameOf,
  guessCause,
  hints,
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
  showCause,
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
import { hintText, moveText } from "@chess-teacher/lesson-text";
import { errorText } from "../api/errors.ts";
import { meQuery, queryClient, revealExplanationQuery } from "../api/queries.ts";
import { getEngines, startEngines } from "../engine/engines.ts";
import { m } from "../paraglide/messages.js";
import { getLocale } from "../paraglide/runtime.js";
import { ConflictError, Saver, createGame, loadActiveGame, type SavedGame } from "./storage.ts";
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

/** Undo and redo wait while a lesson is open, after the game, and while a move is checked. */
const canStep = (g: SavedGame | null, checking: boolean): g is SavedGame =>
  !!g && !g.reveal && !g.finished && !checking;

export function useGame(opts: { llmEnabled: boolean }) {
  const [game, setGame] = useState<SavedGame | null>(null);
  const gameRef = useRef<SavedGame | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState<Busy>("loading");
  const [pendingMove, setPendingMove] = useState<string | null>(null);
  const { toasts, toast } = useToasts();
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

  const me = useQuery(meQuery).data ?? null;

  /** A lesson's AI explanation, once the moves since are saved (D5). */
  const explanationQuery = useCallback(
    (gameId: string, lessonId: number) =>
      revealExplanationQuery(gameId, lessonId, async () => {
        await saver.current?.flush();
      }),
    [],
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
          // Another device moved on: load the latest version instead of overwriting it.
          void loadActiveGame().then((latest) => {
            setRedoStates([]);
            gameRef.current = latest;
            setGame(latest);
            if (latest) attachSaver(latest);
          });
        }
      });
    },
    [onSaved, setRedoStates],
  );

  const commit = useCallback((next: SavedGame) => {
    gameRef.current = next;
    setGame(next);
    saver.current?.save(next);
  }, []);

  const engines = useCallback(async (opponentRating: number) => {
    if (!enginesReady.current) setBusy("engine");
    const result = await getEngines(opponentRating);
    enginesReady.current = true;
    return result;
  }, []);

  /** Apply events to the saved game: open a reveal, show toasts, queue explanations. */
  const handle = useCallback(
    (g: SavedGame, events: GameEvent[]): SavedGame => {
      let reveal = g.reveal;
      for (const e of events) {
        const lesson = g.state.lessons.find((l) => l.id === e.lessonId);
        if (!lesson) continue;
        if ((e.kind === "triggered" || e.kind === "chanceGone") && !lesson.deferred && !reveal) {
          reveal = openReveal(g.state, lesson);
          // Written now, not when the lesson was created, so it can say what really happened;
          // usually ready by the time the player has found the cause. A rule's lesson has none:
          // its pack's text is the lesson.
          if (lesson.source !== "rule") wantExplanation.current.add(lesson.id);
        } else if (e.kind === "fixed") {
          toast(
            lesson.kind === CONSEQUENCE
              ? m.toast_fixed({ move: moveText(lessonMove(lesson), getLocale()) })
              : m.toast_found_chance({ move: moveText(lessonMove(lesson), getLocale()) }),
            "success",
          );
        } else if (e.kind === "warning") {
          toast(m.toast_opponent_spotted());
        }
      }
      // The redo moves would replay past a lesson the player has now been shown.
      if (reveal && !g.reveal) setRedoStates([]);
      return { ...g, reveal };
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

  // Load the user's game in progress, if any, while the engines start.
  useEffect(() => {
    let cancelled = false;
    startEngines();
    loadActiveGame()
      .then((g) => {
        if (cancelled) return;
        gameRef.current = g;
        setGame(g);
        if (g) attachSaver(g);
        setLoaded(true);
        setBusy(null);
        void advance();
      })
      .catch((err) => {
        if (cancelled) return;
        setError(errorText(err));
        setLoaded(true);
        setBusy(null);
      });
    return () => {
      cancelled = true;
    };
  }, [advance, attachSaver]);

  /** The user plays a move (UCI). Returns false if it can't be played now. */
  const move = useCallback(
    (uci: string): boolean => {
      const g = gameRef.current;
      if (!g || running.current || g.reveal || g.finished || !isUserTurn(g.state)) return false;
      if (!isLegal(gameOf(g.state).chess, uci)) return false;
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
      return true;
    },
    [advance, commit, engines, handle, setRedoStates],
  );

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
      gameRef.current = created;
      setGame(created);
      attachSaver(created);
      void advance();
    },
    [advance, attachSaver, commit, engines, setRedoStates],
  );

  // ---- the reveal: find the cause, then the explanation

  const guess = useCallback(
    (ply: number) => {
      const g = gameRef.current;
      if (!g?.reveal) return;
      const next = guessCause(g.state, g.reveal, ply);
      if (next) commit({ ...g, ...next });
    },
    [commit],
  );

  const showAnswer = useCallback(() => {
    const g = gameRef.current;
    if (!g?.reveal) return;
    commit({ ...g, ...showCause(g.state, g.reveal) });
  }, [commit]);

  const closeReveal = useCallback(() => {
    const g = gameRef.current;
    if (!g) return;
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
    if (!canStep(g, checking.current)) return;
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
    if (!canStep(g, checking.current) || !next) return;
    setRedoStates(redoRef.current.slice(0, -1));
    commit({ ...g, state: next });
    void advance();
  }, [advance, commit, redoRef, setRedoStates]);

  const resign = useCallback(() => {
    const g = gameRef.current;
    if (!g || g.finished) return;
    commit({ ...g, state: resignGame(g.state), reveal: null, finished: true });
  }, [commit]);

  const currentHint = (() => {
    const g = game;
    if (!g?.reveal || g.reveal.attempts === 0) return null;
    const lesson = g.state.lessons.find((l) => l.id === g.reveal!.lessonId);
    const hint = lesson ? hints(lesson)[g.reveal.attempts - 1] : undefined;
    return hint ? hintText(hint, getLocale()) : null;
  })();

  return {
    game,
    loaded,
    busy,
    pendingMove,
    toasts,
    error,
    me,
    currentHint,
    move,
    newGame,
    guess,
    showAnswer,
    closeReveal,
    rewindTo,
    undo,
    redo,
    canUndo: canStep(game, !!pendingMove) && canTakeBack(game.state),
    canRedo: canStep(game, !!pendingMove) && redoStates.length > 0,
    resign,
    explanationQuery,
    dismissError: () => setError(null),
  };
}
