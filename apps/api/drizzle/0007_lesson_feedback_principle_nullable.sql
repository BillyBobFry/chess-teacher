ALTER TABLE "lesson_feedback" ALTER COLUMN "principle" DROP NOT NULL;--> statement-breakpoint
-- Ratings saved before this stored a diagnosed lesson with no concept under the text "null".
UPDATE "lesson_feedback" SET "principle" = NULL WHERE "principle" = 'null';
