-- v1.548.0: every install starts with the starter Open-Ended Questions (Playbooks → Open-Ended
-- Questions), approved and for every product. The list is DEMO_BASE_OPEN_QUESTIONS in
-- services/demos/baseOpenQuestions.ts; keep in step, baseOpenQuestions.test.ts checks it.
CREATE TEMP TABLE "base_open_questions" ("n" integer, "group_label" text, "question" text) ON COMMIT DROP;
--> statement-breakpoint
INSERT INTO "base_open_questions" VALUES
  (1, 'First reactions', 'What stands out the most so far?'),
  (2, 'First reactions', 'Is there anything you would want to change?'),
  (3, 'Compared with today', 'How is this better or worse than what you do today?'),
  (4, 'Compared with today', 'What problem or problems would this solve?'),
  (5, 'Use and impact', 'What could you do with this data?'),
  (6, 'Use and impact', 'How would this impact your team or organization?'),
  (7, 'Use and impact', 'How would you use this feature, and how often?'),
  (8, 'Use and impact', 'What part of this feature aligns most with your priorities?')
;
--> statement-breakpoint
-- Added where no question has that text yet (case ignored); a millisecond apart, so each
-- heading keeps this order.
INSERT INTO "demo_open_questions" ("question", "group_label", "all_products", "created_at")
SELECT b."question", b."group_label", true, now() + (b."n" * interval '1 millisecond')
FROM "base_open_questions" AS b
WHERE NOT EXISTS (SELECT 1 FROM "demo_open_questions" AS q WHERE lower(q."question") = lower(b."question"))
ORDER BY b."n";
--> statement-breakpoint
-- Rows Demo Data added with these texts now belong to the base library, so removing Demo Data
-- no longer deletes them: drop their ids from the seed it keeps.
UPDATE "system_settings"
SET "value" = jsonb_set("value", '{openQuestionIds}', COALESCE((
  SELECT jsonb_agg(x) FROM jsonb_array_elements("value"->'openQuestionIds') AS x
  WHERE NOT EXISTS (
    SELECT 1 FROM "demo_open_questions" AS q JOIN "base_open_questions" AS b ON lower(q."question") = lower(b."question")
    WHERE q."id"::text = x #>> '{}'
  )
), '[]'::jsonb))
WHERE "key" = 'demo_content_seed' AND jsonb_typeof("value"->'openQuestionIds') = 'array';
