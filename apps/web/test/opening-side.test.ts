import { describe, expect, it } from "vitest";
import { openingSide } from "../src/lib/openings.ts";

describe("openingSide", () => {
  it.each([
    // Black's defences and systems.
    ["Sicilian Defense: Najdorf Variation", "black"],
    ["French Defense: Advance Variation", "black"],
    ["Caro-Kann Defense", "black"],
    ["Pirc Defense", "black"],
    ["Modern Defense", "black"],
    ["Scandinavian Defense: Main Line", "black"],
    ["Alekhine Defense", "black"],
    ["Nimzo-Indian Defense: Rubinstein System", "black"],
    ["King's Indian Defense: Classical Variation", "black"],
    ["Queen's Indian Accelerated", "black"],
    ["Grünfeld Defense: Exchange Variation", "black"],
    ["Benoni Defense: Modern Variation", "black"],
    ["Dutch Defense: Leningrad Variation", "black"],
    ["Slav Defense", "black"],
    // The family decides, whatever its line is called: White's gambit against the Sicilian is
    // still played inside Black's opening.
    ["Sicilian Defense: Smith-Morra Gambit", "black"],
    // Black's gambits, accepted or not.
    ["Englund Gambit", "black"],
    ["Latvian Gambit Accepted", "black"],
    ["Elephant Gambit", "black"],
    ["Benko Gambit Declined", "black"],
    ["Queen's Gambit Declined: Albin Countergambit", "black"],
    // White's attacks and gambits.
    ["King's Indian Attack", "white"],
    ["Trompowsky Attack", "white"],
    ["King's Gambit", "white"],
    ["Danish Gambit", "white"],
    ["Blackmar-Diemer Gambit", "white"],
    ["Italian Game: Evans Gambit", "white"],
    // Neither side's: both play into them, or a gambit's answer has been chosen.
    ["Italian Game: Giuoco Piano", null],
    ["Ruy Lopez: Morphy Defense", null],
    ["Scotch Game", null],
    ["Queen's Gambit", null],
    ["Queen's Gambit Declined: Orthodox Defense", null],
    ["Queen's Gambit Accepted", null],
    ["King's Gambit Accepted: Kieseritzky Gambit", null],
    ["Italian Game: Evans Gambit Accepted", null],
    ["London System", null],
    ["King's Pawn Game", null],
    ["English Opening: King's English Variation", null],
  ] as const)("%s: %s", (name, side) => {
    expect(openingSide(name)).toBe(side);
  });
});
