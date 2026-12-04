-- Games imported from elsewhere (a pasted PGN first). Games already saved were played here.
-- An import's opponent rating is its source's, which may be unknown; each is imported once.
ALTER TABLE "games" ALTER COLUMN "opponent_rating" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "source" text DEFAULT 'played' NOT NULL;--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "external_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "games_user_source_external_idx" ON "games" USING btree ("user_id","source","external_id") WHERE "games"."external_id" is not null;