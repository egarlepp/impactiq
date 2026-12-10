-- v1.584.0: Ask During. Where a question is asked in a demo: a Discovery Question or an
-- Open-Ended Question tied to a whole Use Case or to single steps. Optional; a question with
-- no row here is matched to steps by its wording, as before. An Open-Ended Question's tie to a
-- whole Use Case stays in demo_use_case_links (the Use Case's own pick), so only its ties to
-- single steps are kept here.
CREATE TABLE IF NOT EXISTS "demo_question_links" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "discovery_question_id" uuid REFERENCES "demo_discovery_questions"("id") ON DELETE CASCADE,
  "open_question_id" uuid REFERENCES "demo_open_questions"("id") ON DELETE CASCADE,
  "use_case_id" uuid REFERENCES "demo_use_cases"("id") ON DELETE CASCADE,
  "step_id" uuid REFERENCES "demo_steps"("id") ON DELETE CASCADE,
  CONSTRAINT "demo_question_links_one_question" CHECK (("discovery_question_id" IS NULL) <> ("open_question_id" IS NULL)),
  CONSTRAINT "demo_question_links_one_target" CHECK (("use_case_id" IS NULL) <> ("step_id" IS NULL)),
  CONSTRAINT "demo_question_links_open_step_only" CHECK ("open_question_id" IS NULL OR "step_id" IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS "demo_question_links_discovery_idx" ON "demo_question_links" ("discovery_question_id");
CREATE INDEX IF NOT EXISTS "demo_question_links_open_idx" ON "demo_question_links" ("open_question_id");
CREATE INDEX IF NOT EXISTS "demo_question_links_use_case_idx" ON "demo_question_links" ("use_case_id");
CREATE INDEX IF NOT EXISTS "demo_question_links_step_idx" ON "demo_question_links" ("step_id");
