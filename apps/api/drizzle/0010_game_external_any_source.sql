-- An imported game is one game whichever source it came from: pasted, or fetched from Lichess or
-- Chess.com. Safe on existing rows: only imports from a pasted PGN have had an external id, and
-- those were already unique per player.
DROP INDEX "games_user_source_external_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "games_user_external_idx" ON "games" USING btree ("user_id","external_id") WHERE "games"."external_id" is not null;