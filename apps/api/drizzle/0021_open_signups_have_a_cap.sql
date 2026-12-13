-- The rule (D22): open sign-ups never go with no limit. With the allowance no longer set by the
-- environment (D23), a stored "no limit" an environment's allowance used to override would now be
-- in effect: an instance in that state becomes invite-only, the safe direction, as in 0020.
UPDATE "instance_settings" SET "signup_mode" = 'invite_only' WHERE "signup_mode" = 'open' AND "coached_games_unlimited";--> statement-breakpoint
ALTER TABLE "instance_settings" ADD CONSTRAINT "instance_settings_open_signups_have_a_cap" CHECK (not ("instance_settings"."signup_mode" = 'open' and "instance_settings"."coached_games_unlimited"));
