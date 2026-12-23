-- The material pack's new lost_in_exchanges rule teaches under the Count attackers and defenders
-- switch, beside diagnosis's lesson of that title: a player who had turned that switch off meant
-- no such lesson, so the rule goes off as well, after the others (as 0025 did for hanging_piece).
UPDATE "user" SET "disabled_lessons" = array_append("disabled_lessons", 'chess-teacher/material/lost_in_exchanges')
  WHERE 'count_attackers' = ANY("disabled_lessons")
    AND NOT 'chess-teacher/material/lost_in_exchanges' = ANY("disabled_lessons");
