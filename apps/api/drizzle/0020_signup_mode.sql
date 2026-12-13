CREATE TABLE "signup_allowlist" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entry" text NOT NULL,
	"kind" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"added_by" text,
	CONSTRAINT "signup_allowlist_entry_unique" UNIQUE("entry")
);
--> statement-breakpoint
ALTER TABLE "instance_settings" ADD COLUMN "signup_mode" text DEFAULT 'invite_only' NOT NULL;--> statement-breakpoint
ALTER TABLE "instance_settings" ADD COLUMN "first_account_claimed_at" timestamp;--> statement-breakpoint
ALTER TABLE "signup_allowlist" ADD CONSTRAINT "signup_allowlist_added_by_user_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- An instance with users keeps its doors as they were: open, its allowance unchanged, unless its
-- allowance is no limit, which open sign-ups never go with (the rule): that one becomes invite-only.
-- A new one, with none, starts invite-only and with no limit on coached games: its first account,
-- the admin, always gets in (D22).
UPDATE "instance_settings" SET "signup_mode" = 'open' WHERE EXISTS (SELECT 1 FROM "user") AND NOT "coached_games_unlimited";--> statement-breakpoint
UPDATE "instance_settings" SET "coached_games_unlimited" = true WHERE NOT EXISTS (SELECT 1 FROM "user");
