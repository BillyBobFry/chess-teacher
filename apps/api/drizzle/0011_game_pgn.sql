-- An imported game keeps its own PGN, as pasted or fetched: stored only, never sent back. Null for
-- a game played here, and for the games imported before it was kept.
ALTER TABLE "games" ADD COLUMN "pgn" text;