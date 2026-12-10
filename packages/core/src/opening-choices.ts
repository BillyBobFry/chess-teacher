/**
 * The openings a player can choose to start a game from. Each is a short line from the standard
 * position, played for both sides, that ends with the player to move. The game then goes on as
 * usual, so the opening book (`openings.ts`) names it in the review like any other game. What
 * each opening is called and the idea behind it are the app's to say, in the player's locale.
 */

import type { Colour } from "./board.ts";

interface OpeningLine {
  /** Stable: a saved game keeps it (`SessionState.openingChoice`), and the app keys its text by it. */
  id: string;
  /** The side the player plays. */
  colour: Colour;
  /** How the opening book names the line once played: its name starts with this. */
  name: string;
  /** UCI moves from the standard start, 2 to 8 of them, ending with the player to move. */
  moves: readonly string[];
}

export const OPENING_CHOICES = [
  // White, after 1. e4
  {
    id: "italian",
    colour: "w",
    name: "Italian Game",
    moves: ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "f8c5"],
  },
  {
    id: "ruy-lopez",
    colour: "w",
    name: "Ruy Lopez",
    moves: ["e2e4", "e7e5", "g1f3", "b8c6", "f1b5", "a7a6"],
  },
  { id: "scotch", colour: "w", name: "Scotch Game", moves: ["e2e4", "e7e5", "g1f3", "b8c6", "d2d4", "e5d4"] },
  {
    id: "four-knights",
    colour: "w",
    name: "Four Knights Game",
    moves: ["e2e4", "e7e5", "g1f3", "b8c6", "b1c3", "g8f6"],
  },
  { id: "vienna", colour: "w", name: "Vienna Game", moves: ["e2e4", "e7e5", "b1c3", "g8f6"] },
  { id: "kings-gambit", colour: "w", name: "King's Gambit", moves: ["e2e4", "e7e5", "f2f4", "e5f4"] },
  // White, other first moves
  { id: "queens-gambit", colour: "w", name: "Queen's Gambit", moves: ["d2d4", "d7d5", "c2c4", "e7e6"] },
  {
    id: "london",
    colour: "w",
    name: "Queen's Pawn Game: London System",
    moves: ["d2d4", "g8f6", "g1f3", "d7d5", "c1f4", "e7e6"],
  },
  {
    id: "colle",
    colour: "w",
    name: "Queen's Pawn Game: Colle System",
    moves: ["d2d4", "d7d5", "g1f3", "g8f6", "e2e3", "e7e6"],
  },
  {
    id: "catalan",
    colour: "w",
    name: "Catalan Opening",
    moves: ["d2d4", "g8f6", "c2c4", "e7e6", "g2g3", "d7d5"],
  },
  { id: "english", colour: "w", name: "English Opening", moves: ["c2c4", "e7e5"] },
  { id: "reti", colour: "w", name: "Réti Opening", moves: ["g1f3", "d7d5", "c2c4", "c7c6"] },
  // Black, against 1. e4
  { id: "open-game", colour: "b", name: "King's Knight Opening", moves: ["e2e4", "e7e5", "g1f3"] },
  { id: "sicilian", colour: "b", name: "Sicilian Defense", moves: ["e2e4", "c7c5", "g1f3"] },
  { id: "french", colour: "b", name: "French Defense", moves: ["e2e4", "e7e6", "d2d4", "d7d5", "b1c3"] },
  {
    id: "caro-kann",
    colour: "b",
    name: "Caro-Kann Defense",
    moves: ["e2e4", "c7c6", "d2d4", "d7d5", "b1c3"],
  },
  { id: "scandinavian", colour: "b", name: "Scandinavian Defense", moves: ["e2e4", "d7d5", "e4d5"] },
  { id: "pirc", colour: "b", name: "Pirc Defense", moves: ["e2e4", "d7d6", "d2d4", "g8f6", "b1c3"] },
  // Black, against 1. d4
  {
    id: "queens-gambit-declined",
    colour: "b",
    name: "Queen's Gambit Declined",
    moves: ["d2d4", "d7d5", "c2c4", "e7e6", "b1c3"],
  },
  { id: "slav", colour: "b", name: "Slav Defense", moves: ["d2d4", "d7d5", "c2c4", "c7c6", "g1f3"] },
  {
    id: "kings-indian",
    colour: "b",
    name: "King's Indian Defense",
    moves: ["d2d4", "g8f6", "c2c4", "g7g6", "b1c3"],
  },
  {
    id: "nimzo-indian",
    colour: "b",
    name: "Nimzo-Indian Defense",
    moves: ["d2d4", "g8f6", "c2c4", "e7e6", "b1c3", "f8b4", "e2e3"],
  },
  { id: "dutch", colour: "b", name: "Dutch Defense", moves: ["d2d4", "f7f5", "c2c4"] },
  {
    id: "grunfeld",
    colour: "b",
    name: "Grünfeld Defense",
    moves: ["d2d4", "g8f6", "c2c4", "g7g6", "b1c3", "d7d5", "g1f3"],
  },
] as const satisfies readonly OpeningLine[];

export type OpeningChoice = (typeof OPENING_CHOICES)[number];
export type OpeningId = OpeningChoice["id"];

/** The openings a player of this colour can choose, in the order to offer them. */
export const openingChoices = (colour: Colour): readonly OpeningChoice[] =>
  OPENING_CHOICES.filter((c) => c.colour === colour);

/** The opening with this id, if there is one (a saved id may be from an older list). */
export const openingChoice = (id: string): OpeningChoice | undefined =>
  OPENING_CHOICES.find((c) => c.id === id);
