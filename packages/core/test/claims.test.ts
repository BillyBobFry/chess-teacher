/** What a diagnosed lesson says was undefended or free to take, checked against the board. */

import { describe, expect, it } from "vitest";
import {
  DEFAULT_CONFIG,
  Game,
  diagnose,
  diagnosisFacts,
  lessonFromDossier,
  type Candidate,
  type ClaimFact,
  type Engine,
} from "../src/index.ts";

const candidate = (score: number, pv: string): Candidate => {
  const moves = pv.split(" ");
  return { move: moves[0] ?? "", score, pv: moves };
};

/** The lesson on `move` in `fen`, when the engine answers with these lines before and after it. */
async function lessonOn(fen: string, move: string, best: Candidate, reply: Candidate) {
  const lines: Record<string, Candidate[]> = { [fen]: [best], [new Game(fen, [move]).fen]: [reply] };
  const engine: Engine = {
    analyse: (at) => Promise.resolve(lines[at] ?? []),
    play: () => Promise.reject(new Error("diagnosis plays no moves")),
  };
  const dossier = await diagnose(engine, fen, move, null, []);
  if (!dossier) throw new Error("expected a lesson");
  const lesson = lessonFromDossier(1, 0, dossier, { best: best.score, user: -reply.score }, DEFAULT_CONFIG);
  return { mistake: dossier.kind, concept: dossier.concept, claims: diagnosisFacts(lesson).claims };
}

const of = (claims: ClaimFact[], kind: ClaimFact["kind"]) => claims.filter((c) => c.kind === kind);

describe("13. c4 in a real game, when Nxb5 was better", () => {
  // Black's pawn on b5 is defended by the pawn on c6. The lines are Stockfish 19's, recorded:
  // the better move's at depth 16, and Black's reply at depth 12 and at depth 16.
  const fen = "r3kbnr/p5pp/n1p1bp2/1p2p3/1P2P3/N1PB1N2/P4PPP/R1BR2K1 w kq - 2 13";
  const best = candidate(388, "a3b5 e6d7 b5d6 f8d6 d3a6 e8e7 a2a4 g8h6 c1h6 g7h6 f3h4 d7e6");
  const trades = candidate(20, "a6b4 c4b5 b4d3 d1d3 f8a3 c1a3 c6b5 d3c3 a7a5 a3d6 b5b4");
  const castles = candidate(16, "a6b4 c4b5 e8c8 f3e1 e6g4 f2f3 g4e6 c1b2 f8c5 g1f1 g8e7 d1c1 c5b6");

  it("says nothing of defenders on b5, where White's pawn only arrives and is lost after trades", async () => {
    const { mistake, claims } = await lessonOn(fen, "c3c4", best, trades);
    expect(mistake).toBe("loses_material");
    expect(claims[0]).toMatchObject({ kind: "punishment", wins: { piece: "p", square: "b5" } });
    expect(of(claims, "outnumbered")).toEqual([]);
  });

  it("doesn't call the defended pawn free, nor teach it as left undefended", async () => {
    for (const reply of [trades, castles]) {
      const { concept, claims } = await lessonOn(fen, "c3c4", best, reply);
      expect(of(claims, "free_capture")).toEqual([]);
      expect(concept).not.toBe("free_material");
    }
  });

  it("counts Black's one defender of the pawn when the move only missed winning it", async () => {
    const { mistake, claims } = await lessonOn(fen, "c3c4", best, castles);
    expect(mistake).toBe("misses_material");
    expect(of(claims, "outnumbered")).toMatchObject([
      { target: { piece: "p", square: "b5" }, side: "theirs", attackers: 2, defenders: 1 },
    ]);
  });
});

describe("a piece lost on the square it moved to", () => {
  it("was outnumbered, not undefended, when its defender went in the trades there", async () => {
    // 1. Ne5 Bxe5 2. Rxe5 Rxe5: the rook defended the knight, and nothing is left to defend the rook.
    const { concept, claims } = await lessonOn(
      "4k3/4r3/3b4/8/8/5N2/8/4R1K1 w - - 0 1",
      "f3e5",
      candidate(0, "g1f2 e8f7"),
      candidate(500, "d6e5 e1e5 e7e5 g1f2 e5e6"),
    );
    // The punishment names the rook won on e5, so the count names the square, not a second piece.
    expect(claims[0]).toMatchObject({ kind: "punishment", wins: { piece: "r", square: "e5" } });
    expect(of(claims, "outnumbered")).toMatchObject([
      { target: null, side: "yours", square: "e5", attackers: 2, defenders: 1 },
    ]);
    expect(concept).toBe("count_attackers");
  });

  it("doesn't teach counting when it had as many defenders as attackers", async () => {
    // 1. Ne4 Ba6+ 2. Kd2 Rxe4: the check drove off the king that defended the knight.
    const { mistake, concept, claims } = await lessonOn(
      "2b1r1k1/8/8/8/8/2NK4/8/8 w - - 0 1",
      "c3e4",
      candidate(0, "d3d2 g8f7"),
      candidate(500, "c8a6 d3d2 e8e4 d2c3 g8f7"),
    );
    expect(mistake).toBe("loses_material");
    expect(of(claims, "outnumbered")).toEqual([]);
    expect(concept).not.toBe("count_attackers");
    expect(concept).not.toBe("hanging_piece");
  });

  it("was undefended when it is a pawn taken en passant", async () => {
    const { concept, claims } = await lessonOn(
      "4k3/8/8/8/3p4/8/4P3/4K3 w - - 0 1",
      "e2e4",
      candidate(0, "e1d1 e8e7"),
      candidate(500, "d4e3 e1d1 e8e7"),
    );
    expect(of(claims, "outnumbered")).toMatchObject([
      { target: { piece: "p", square: "e3" }, side: "yours", attackers: 1, defenders: 0 },
    ]);
    expect(concept).toBe("hanging_piece");
  });

  it("was undefended when nothing ever defended it", async () => {
    const { concept, claims } = await lessonOn(
      "3qk3/8/8/8/8/5N2/8/6K1 w - - 0 1",
      "f3h4",
      candidate(0, "g1f2 e8f7"),
      candidate(500, "d8h4 g1g2 e8f7"),
    );
    expect(of(claims, "outnumbered")).toMatchObject([
      { target: { piece: "n", square: "h4" }, side: "yours", attackers: 1, defenders: 0 },
    ]);
    expect(concept).toBe("hanging_piece");
  });
});

describe("a better move that takes something", () => {
  it("is a free capture when nothing can take back", async () => {
    // White's rook could take the knight on d5; after 1. Kf1 it gets away.
    const { concept, claims } = await lessonOn(
      "6k1/8/8/3n4/8/8/8/3R2K1 w - - 0 1",
      "g1f1",
      candidate(400, "d1d5 g8f7 g1f2"),
      candidate(0, "d5f6 f1g1 g8f7"),
    );
    expect(of(claims, "free_capture")).toMatchObject([{ move: "Rxd5", took: { piece: "n", square: "d5" } }]);
    expect(concept).toBe("free_material");
  });

  it("is a free capture when the king can't legally take back", async () => {
    // The king on e6 attacks d5, but the bishop on g2 covers it.
    const { concept, claims } = await lessonOn(
      "8/8/4k3/3n4/8/8/6B1/3R2K1 w - - 0 1",
      "g1f1",
      candidate(600, "d1d5 e6f6 g1f2"),
      candidate(0, "d5c3 f1f2 e6f6"),
    );
    expect(of(claims, "free_capture")).toMatchObject([{ move: "Rxd5", took: { piece: "n", square: "d5" } }]);
    expect(concept).toBe("free_material");
  });

  it("is a free capture when the only defender is pinned to the king", async () => {
    const { concept, claims } = await lessonOn(
      "4k3/8/2n5/1B6/3p4/5N2/8/6K1 w - - 0 1",
      "f3d2",
      candidate(500, "f3d4 e8d7 g1f2"),
      candidate(0, "e8d7 g1f2 d7d6"),
    );
    expect(of(claims, "free_capture")).toMatchObject([{ move: "Nxd4", took: { piece: "p", square: "d4" } }]);
    expect(concept).toBe("free_material");
  });

  it("is a free capture en passant, of a pawn nothing defended", async () => {
    const { concept, claims } = await lessonOn(
      "4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1",
      "e1f1",
      candidate(500, "e5d6 e8f8 e1f2"),
      candidate(0, "e8e7 f1f2 e7e6"),
    );
    expect(of(claims, "outnumbered")).toMatchObject([
      { target: { piece: "p", square: "d6" }, side: "theirs", attackers: 1, defenders: 0 },
    ]);
    expect(of(claims, "free_capture")).toMatchObject([{ move: "exd6", took: { piece: "p", square: "d6" } }]);
    expect(concept).toBe("free_material");
  });
});
