-- When an imported game was played, as its PGN says: games are listed, and counted in progress
-- and practice, by that date, or by when they were last played here. And the names a player
-- played under on other sites, remembered so their side in the next import is chosen for them.
CREATE TABLE "player_names" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"service" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP INDEX "games_user_updated_idx";--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "played_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "played_time_known" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "player_names" ADD CONSTRAINT "player_names_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "player_names_user_service_name_idx" ON "player_names" USING btree ("user_id","service",lower("name"));--> statement-breakpoint
CREATE INDEX "games_user_date_idx" ON "games" USING btree ("user_id",coalesce("played_at", "updated_at" at time zone 'UTC'));