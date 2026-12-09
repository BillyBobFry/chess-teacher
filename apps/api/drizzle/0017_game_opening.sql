ALTER TABLE "games" ADD COLUMN "opening" text;--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "opening_family" text GENERATED ALWAYS AS (split_part("games"."opening", ':', 1)) STORED;