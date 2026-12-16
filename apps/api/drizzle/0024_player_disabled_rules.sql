ALTER TABLE "user" ADD COLUMN "disabled_rules" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
-- A pack turned off becomes every rule it had (RULES_BY_PACK_V14 in packages/core/src/saved.ts);
-- a pack the app no longer has, none.
UPDATE "user" SET "disabled_rules" = ARRAY(
  SELECT r.rule FROM unnest("disabled_packs") WITH ORDINALITY AS p(pack, n)
  JOIN (VALUES
    ('chess-teacher/material', 1, 'chess-teacher/material/hanging_piece'),
    ('chess-teacher/material', 2, 'chess-teacher/material/missed_free_piece'),
    ('chess-teacher/pieces', 1, 'chess-teacher/pieces/bishop_pair_given_up'),
    ('chess-teacher/opening', 1, 'chess-teacher/opening/early_queen'),
    ('chess-teacher/opening', 2, 'chess-teacher/opening/same_piece_twice'),
    ('chess-teacher/opening', 3, 'chess-teacher/opening/castling_delayed')
  ) AS r(pack, i, rule) ON r.pack = p.pack
  ORDER BY p.n, r.i
) WHERE cardinality("disabled_packs") > 0;--> statement-breakpoint
ALTER TABLE "user" DROP COLUMN "disabled_packs";
