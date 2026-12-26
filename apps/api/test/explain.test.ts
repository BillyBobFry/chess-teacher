/** The guardrail on the coach's explanations: which squares the facts let it name. */

import type { DiagnosisFacts } from "@chess-teacher/core";
import { describe, expect, it } from "vitest";
import { explainDiagnosis, inventedSquares } from "../src/explain.ts";
import type { LlmClient } from "../src/llm-provider.ts";

describe("the squares an explanation may name", () => {
  it("include the ones the facts name inside a move", () => {
    expect(inventedSquares("Nxf6 guards h5", '{"moves":"7. Qh5+ Kd7","better_move":"Nxf6"}')).toBeNull();
  });

  it.each([
    ["Kd7", "d7"],
    ["Nbd7", "d7"],
    ["gxf6", "f6"],
    ["exf6", "f6"],
    ["dxe5", "e5"],
    ["R1e1", "e1"],
    ["Qh4xe1", "h4 and e1"],
    ["7.Qh5+", "h5"],
    ["exd8=Q#", "d8"],
  ])("%s in the facts lets it name %s", (move, squares) => {
    expect(inventedSquares(`Look at ${squares}.`, `{"moves":"${move}"}`)).toBeNull();
  });

  it("leave out one the facts don't name", () => {
    expect(inventedSquares("It weakens g4", '{"moves":"7. Qh5+ Kd7"}')).toBe("invented squares: g4");
  });

  it("don't include a disambiguating file or rank read as a square", () => {
    expect(inventedSquares("It weakens b7 and d1", '{"moves":"Nbd7 R1d2"}')).toBe("invented squares: b7, d1");
  });

  it.each([
    ["Qh5", "h5"],
    ["gxf6", "f6"],
    ["Nbd7", "d7"],
    ["R1e1", "e1"],
    ["Qh4xe1", "h4, e1"],
    ["e8Q", "e8"],
  ])("are checked inside a move it writes itself: %s", (move, squares) => {
    expect(inventedSquares(`Then ${move} wins`, '{"moves":"1. a3"}')).toBe(`invented squares: ${squares}`);
  });

  it("aren't read out of words and numbers", () => {
    expect(inventedSquares("Stage1 code1234 based5 a10 cab12", "")).toBeNull();
  });
});

describe("a diagnosed lesson's explanation", () => {
  // Black recaptured on f6 with the g-pawn, opening the h5-e8 diagonal: ...Nxf6 was better.
  const FACTS: DiagnosisFacts = {
    move_number: 6,
    player_colour: "black",
    you_played: "gxf6",
    better_was: "Nxf6",
    position: "rnbqkbnr/ppp3pp/3p1P2/8/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 6",
    your_line: "6...gxf6 7. Qh5+ Kd7",
    better_line: "6...Nxf6 7. d4",
    mistake: "positional",
    winning_chances_before: 50,
    winning_chances_after: 20,
    claims: [
      {
        kind: "punishment",
        line: "7. Qh5+ Kd7 8. Nf3 Qe8 9. Qxe8+ Kxe8",
        mates: false,
        wins: null,
      },
    ],
    concept: null,
    secondary_concept: null,
  };

  const explain = (whyBetter: string, facts: Partial<DiagnosisFacts> = {}) => {
    const client: LlmClient = {
      complete: async () => ({
        text: JSON.stringify({
          headline: "The king lost its shelter",
          what_it_allowed: "Your move opened a line to your king.",
          why_better: whyBetter,
        }),
        stop: "end",
        model: "test",
        inputTokens: 0,
        outputTokens: 0,
      }),
    };
    return explainDiagnosis(
      client,
      "test",
      { ...FACTS, ...facts },
      { movesPlayed: "6...gxf6 7. Qh5+", trigger: null },
      [],
      "en-GB",
      null,
    );
  };

  it("is kept when it names squares the facts give only inside moves", async () => {
    const r = await explain(
      "Nxf6 develops a knight which guards h5, so your king isn't driven to d7 by Kd7.",
    );
    expect(r).toMatchObject({ status: "ready" });
  });

  it("is rejected when it names an empty square no fact mentions", async () => {
    const r = await explain("Nxf6 develops a knight which guards g4.");
    expect(r).toMatchObject({ status: "rejected", error: "invented squares: g4" });
  });

  it("is rejected when only a move it writes names the square", async () => {
    const r = await explain("Nxf6 stops Qg4 at once.");
    expect(r).toMatchObject({ status: "rejected", error: "invented squares: g4" });
  });

  it.each([
    // A bishop on a7, and b7 empty.
    ["b7", "4k3/b7/8/8/8/8/8/4K3 b - - 0 6"],
    // A rook on a8 and a bishop on c8, and b5 empty.
    ["b5", "r1b5/4k3/8/8/8/8/8/4K3 b - - 0 6"],
  ])("is rejected when only the position's FEN spells the square: %s", async (square, position) => {
    const r = await explain(`Nxf6 guards ${square}.`, { position });
    expect(r).toMatchObject({ status: "rejected", error: `invented squares: ${square}` });
  });

  it("may name the en passant square and the squares with a piece on them", async () => {
    const position = "4k3/8/8/8/3pP3/8/8/4K3 b - e3 0 6";
    expect(await explain("The pawn on d4 could take on e3.", { position })).toMatchObject({
      status: "ready",
    });
  });
});
