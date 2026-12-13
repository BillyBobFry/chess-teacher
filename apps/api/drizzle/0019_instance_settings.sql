CREATE TABLE "instance_settings" (
	"id" text PRIMARY KEY DEFAULT 'instance' NOT NULL,
	"admin_user_id" text,
	"llm_provider" text,
	"llm_model" text,
	"llm_base_url" text,
	"llm_api_key_enc" text,
	"coached_games_per_month" integer,
	"coached_games_unlimited" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "instance_settings_singleton" CHECK ("instance_settings"."id" = 'instance')
);
--> statement-breakpoint
ALTER TABLE "instance_settings" ADD CONSTRAINT "instance_settings_admin_user_id_user_id_fk" FOREIGN KEY ("admin_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- The one row, with the earliest user as the admin of an instance that has users already (D21).
INSERT INTO "instance_settings" ("id", "admin_user_id")
SELECT 'instance', (SELECT "id" FROM "user" ORDER BY "created_at", "id" LIMIT 1)
ON CONFLICT ("id") DO NOTHING;
