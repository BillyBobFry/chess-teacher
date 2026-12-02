CREATE TABLE "practice_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"game_id" uuid NOT NULL,
	"lesson_id" integer NOT NULL,
	"interval_days" integer DEFAULT 0 NOT NULL,
	"due_at" timestamp NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"first_try" integer DEFAULT 0 NOT NULL,
	"last_result" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "practice_items" ADD CONSTRAINT "practice_items_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "practice_items" ADD CONSTRAINT "practice_items_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "practice_items_game_lesson_idx" ON "practice_items" USING btree ("game_id","lesson_id");--> statement-breakpoint
CREATE INDEX "practice_items_user_due_idx" ON "practice_items" USING btree ("user_id","due_at");