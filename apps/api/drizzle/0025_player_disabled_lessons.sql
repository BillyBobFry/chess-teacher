-- The rules a player turned off are lessons turned off now, beside the diagnosed concepts they
-- may turn off too: the same ids, in the same order (a concept's id never has a `/`).
ALTER TABLE "user" RENAME COLUMN "disabled_rules" TO "disabled_lessons";--> statement-breakpoint
-- The rule's switch now turns diagnosis's lesson of that title off too (one title, one switch):
-- turning it off meant that lesson, so it goes off as well, after the others.
UPDATE "user" SET "disabled_lessons" = array_append("disabled_lessons", 'hanging_piece')
  WHERE 'chess-teacher/material/hanging_piece' = ANY("disabled_lessons")
    AND NOT 'hanging_piece' = ANY("disabled_lessons");
