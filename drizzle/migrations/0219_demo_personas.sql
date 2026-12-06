-- v1.540.0: Demo Roles are shown to users as Demo Personas, and each persona gets a profile:
-- goals (what they are after), context (the situation they work in) and frustrations (what
-- gets in their way). The table keeps its name.
ALTER TABLE "demo_roles" ADD COLUMN IF NOT EXISTS "goals" text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE "demo_roles" ADD COLUMN IF NOT EXISTS "context" text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE "demo_roles" ADD COLUMN IF NOT EXISTS "frustrations" text DEFAULT '' NOT NULL;
--> statement-breakpoint
-- The base library (DEMO_BASE_PERSONAS in services/demos/basePersonas.ts; keep in step,
-- basePersonas.test.ts checks it). Every install gets these, approved.
CREATE TEMP TABLE "base_personas" ("label" text, "group_label" text, "goals" text, "context" text, "frustrations" text) ON COMMIT DROP;
--> statement-breakpoint
INSERT INTO "base_personas" VALUES
  ('Chief Information Officer', 'Executive', 'Fewer tools to run and pay for, a platform the business can build on, and clear evidence that IT spend moves business results.', 'Reports to the CEO and owns the technology budget and roadmap. Joins for the first and last few minutes and judges the vendor as much as the product.', 'Projects that overrun, tools bought by one team that nobody else can use, and dashboards that cannot answer a board question.'),
  ('Chief Operating Officer', 'Executive', 'Processes that run the same way every time, faster cycle times and a view of where work is stuck before customers notice.', 'Runs the day-to-day business across several departments. Thinks in throughput, cost per transaction and service levels, not features.', 'Work handed between teams by email and spreadsheet, and numbers that arrive a month late and disagree with each other.'),
  ('VP Operations', 'Executive', 'Meet service levels with the team they have, scale without adding headcount and spot problems early.', 'Owns several operations teams and their targets. Usually the economic sponsor when the change is about process.', 'Every change to a process waits in the IT queue, and managers spend hours each week building status reports by hand.'),
  ('IT Director', 'IT', 'A platform that is secure, supportable and fits the current architecture, with a rollout the team can deliver on time.', 'Manages the infrastructure and application teams. Will own the product after go-live and weighs every new tool against support load.', 'Shadow IT, vendors that promise easy integration and then need custom code, and tools that leave IT holding the support burden.'),
  ('System Administrator', 'IT', 'Simple setup, single sign-on, clear permissions and fewer support tickets.', 'Hands-on with the systems every day. Will configure and maintain the product, and asks the detailed "how does it really work" questions.', 'Manual user provisioning, settings hidden in several places and logs that do not say what went wrong.'),
  ('Integration Developer', 'IT', 'Documented, stable APIs, events to react to, and a way to test without touching production.', 'Connects the product to the systems the company already runs. Judges the product by its API, its limits and its error messages.', 'Undocumented rate limits, breaking changes without notice and sync jobs that fail quietly.'),
  ('Security Lead', 'Security', 'Least-privilege access, a full audit trail and evidence ready for the next audit.', 'Reviews every new vendor and has to sign off before purchase. Brings a questionnaire and asks about data storage and access.', 'Vendors who answer security questions vaguely, access nobody reviews and leavers who keep their accounts.'),
  ('Compliance Officer', 'Security', 'Show auditors who did what and when, keep policies enforced and spend less time collecting evidence.', 'Owns audits and regulatory reporting. Cares about retention, approvals and exportable records more than about speed.', 'Evidence spread across email and spreadsheets, and controls that depend on people remembering a manual step.'),
  ('Operations Manager', 'Business', 'Know who owns each request, hit targets and give the team less repetitive admin.', 'Runs a team that will use the product every day. Their adoption decides whether the rollout succeeds.', 'Requests that fall between people, chasing status updates, and tools that add clicks instead of removing them.'),
  ('Business Analyst', 'Business', 'Turn process requirements into working workflows and reports without waiting for developers.', 'Maps today''s processes and writes the requirements. Likely to become the main builder or admin after rollout.', 'Long change requests for small tweaks, and reports that cannot be changed without a ticket.'),
  ('Procurement', '', 'A fair price, clear terms and a purchase that follows company policy.', 'Joins late in the cycle to compare vendors and negotiate. Needs pricing, contract terms and the security review to be complete.', 'Surprise costs after signing, unclear licensing and vendors who go around the buying process.')
;
--> statement-breakpoint
-- A persona with that name that has no profile yet gets this one; one with any profile text is left alone.
UPDATE "demo_roles" AS r
SET "goals" = b."goals", "context" = b."context", "frustrations" = b."frustrations"
FROM "base_personas" AS b
WHERE lower(r."label") = lower(b."label") AND r."goals" = '' AND r."context" = '' AND r."frustrations" = '';
--> statement-breakpoint
-- Added where no persona has that name yet (names are unique, case ignored).
INSERT INTO "demo_roles" ("label", "group_label", "goals", "context", "frustrations")
SELECT b."label", b."group_label", b."goals", b."context", b."frustrations"
FROM "base_personas" AS b
WHERE NOT EXISTS (SELECT 1 FROM "demo_roles" AS r WHERE lower(r."label") = lower(b."label"));
--> statement-breakpoint
-- Rows Demo Data added under these names now belong to the base library, so removing
-- Demo Data no longer deletes them: drop their ids from the seed it keeps.
UPDATE "system_settings"
SET "value" = jsonb_set("value", '{roleIds}', COALESCE((
  SELECT jsonb_agg(x) FROM jsonb_array_elements("value"->'roleIds') AS x
  WHERE NOT EXISTS (
    SELECT 1 FROM "demo_roles" AS r JOIN "base_personas" AS b ON lower(r."label") = lower(b."label")
    WHERE r."id"::text = x #>> '{}'
  )
), '[]'::jsonb))
WHERE "key" = 'demo_content_seed' AND jsonb_typeof("value"->'roleIds') = 'array';
