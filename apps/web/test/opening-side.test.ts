import { loadOpeningBook } from "@chess-teacher/core";
import { describe, expect, it } from "vitest";
import { openingSide } from "../src/lib/openings.ts";

const book = await loadOpeningBook();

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
    // A line inside Black's opening is still Black's, unless it is White's gambit or attack.
    ["Caro-Kann Defense: Advance Variation", "black"],
    ["Sicilian Defense: Alapin Variation", "black"],
    ["Sicilian Defense: Najdorf Variation, English Attack", "black"],
    ["Scandinavian Defense: Icelandic-Palme Gambit", "black"],
    ["Petrov's Defense: Stafford Gambit", "black"],
    ["Sicilian Defense: Smith-Morra Gambit", "white"],
    ["French Defense: Alekhine-Chatard Attack", "white"],
    ["Caro-Kann Defense: Panov Attack", "white"],
    ["Pirc Defense: Austrian Attack", "white"],
    // Black's gambits, accepted or not.
    ["Englund Gambit", "black"],
    ["Latvian Gambit Accepted", "black"],
    ["Elephant Gambit", "black"],
    ["Benko Gambit Declined", "black"],
    ["Queen's Gambit Declined: Albin Countergambit", "black"],
    // ...and in an opening both sides play into, where Black's gambit is still Black's.
    ["Bird Opening: From's Gambit", "black"],
    ["Italian Game: Rousseau Gambit", "black"],
    ["Italian Game: Two Knights Defense, Traxler Counterattack", "black"],
    ["Ruy Lopez: Marshall Attack", "black"],
    ["Ruy Lopez: Schliemann Defense", "black"],
    ["English Opening: Jaenisch Gambit", "black"],
    ["Italian Game: Blackburne-Kostić Gambit", "black"],
    ["Ruy Lopez: Brentano Gambit", "black"],
    ["Bird Opening: Hobbs Gambit", "black"],
    ["Zukertort Opening: Ross Gambit", "black"],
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
    ["Sicilian Defense: Smith-Morra Gambit Accepted, Chicago Defense", null],
    ["London System", null],
    ["King's Pawn Game", null],
    ["English Opening: King's English Variation", null],
  ] as const)("%s: %s", (name, side) => {
    expect(openingSide(book, name)).toBe(side);
  });
});
