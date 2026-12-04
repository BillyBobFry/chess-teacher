import { MATE_SCORE, STANDARD_START, Game, type Candidate, type Engines } from "@chess-teacher/core";

/** 1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6?? 4. Qxf7#: Black blunders into the scholar's mate. */
export const SCHOLARS = ["e2e4", "e7e5", "f1c4", "b8c6", "d1h5", "g8f6", "h5f7"];

export const at = (moves: string[]) => new Game(STANDARD_START, moves).fen;

/**
 * Engines whose analyst sees 3... Nf6 walk into mate where 3... g6 holds, and a level position
 * anywhere else. An imported game's opponent never moves, so it fails if asked.
 */
export const scholarsEngines: Engines = {
  analyst: {
    analyse: (fen) => {
      const lines: Record<string, Candidate[]> = {
        [at(SCHOLARS.slice(0, 5))]: [{ move: "g7g6", score: -30, pv: ["g7g6", "h5f3", "g8f6"] }],
        [at(SCHOLARS.slice(0, 6))]: [{ move: "h5f7", score: MATE_SCORE - 1, pv: ["h5f7"] }],
      };
      const seen = lines[fen];
      if (seen) return Promise.resolve(seen);
      const [move] = new Game(fen).chess.moves({ verbose: true });
      return Promise.resolve(move ? [{ move: move.lan, score: 0, pv: [move.lan] }] : []);
    },
    play: () => Promise.reject(new Error("the analyst doesn't play")),
  },
  opponent: {
    analyse: () => Promise.reject(new Error("an imported game's opponent doesn't move")),
    play: () => Promise.reject(new Error("an imported game's opponent doesn't move")),
  },
};
