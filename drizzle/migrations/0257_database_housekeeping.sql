-- v1.641.0: database housekeeping. No table, column or row changes; every existing id stays as it is.

-- 1. New rows get time-ordered UUIDs (version 7). Random ones land all over the primary key index;
-- these are added at its end, so the busy tables (activities, audit events, job runs, AI requests)
-- write less and stay cached. uuidv7() is built in from Postgres 18. On an older server the
-- random default stays, which works the same.
DO $$
DECLARE c record;
BEGIN
  IF current_setting('server_version_num')::int < 180000 THEN
    RAISE NOTICE 'uuidv7() needs Postgres 18; new ids stay random';
    RETURN;
  END IF;
  FOR c IN
    SELECT table_name, column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND data_type = 'uuid' AND column_default = 'gen_random_uuid()'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ALTER COLUMN %I SET DEFAULT uuidv7()', c.table_name, c.column_name);
  END LOOP;
END $$;
--> statement-breakpoint
-- 2. Deleting a nudge rule that anyone had dismissed or snoozed was refused by this key.
ALTER TABLE "nudge_dismissals" DROP CONSTRAINT IF EXISTS "nudge_dismissals_nudge_rule_id_nudge_rules_id_fk";
--> statement-breakpoint
ALTER TABLE "nudge_dismissals" ADD CONSTRAINT "nudge_dismissals_nudge_rule_id_nudge_rules_id_fk"
  FOREIGN KEY ("nudge_rule_id") REFERENCES "nudge_rules"("id") ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE "nudge_dismissals" DROP CONSTRAINT IF EXISTS "nudge_dismissals_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "nudge_dismissals" ADD CONSTRAINT "nudge_dismissals_user_id_users_id_fk"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;
--> statement-breakpoint
-- 3. Indexes that repeat the start of a primary key or unique constraint on the same table.
DROP INDEX IF EXISTS "holiday_dates_calendar_idx", "user_pto_days_user_idx", "fx_rates_currency_idx",
  "dashboard_presets_user_idx", "sf_user_alignments_user_id_idx", "non_activity_events_user_idx",
  "idx_subteams_team", "activity_sf_tickets_activity_id_idx";
--> statement-breakpoint
-- 4. Foreign keys with no index: Postgres reads the whole table to check them on a delete, and joins
-- on them can't use an index. Left out: "who did this" columns (created_by and the like), which are
-- only looked up when a user is deleted.
CREATE INDEX IF NOT EXISTS "activities_activity_type_id_idx" ON "activities" ("activity_type_id");
CREATE INDEX IF NOT EXISTS "activities_subtype_id_idx" ON "activities" ("subtype_id");
CREATE INDEX IF NOT EXISTS "activity_ai_assessment_scores_assessment_id_idx" ON "activity_ai_assessment_scores" ("assessment_id");
CREATE INDEX IF NOT EXISTS "activity_ai_assessment_scores_provider_id_idx" ON "activity_ai_assessment_scores" ("provider_id");
CREATE INDEX IF NOT EXISTS "activity_ai_note_items_ai_note_id_idx" ON "activity_ai_note_items" ("ai_note_id");
CREATE INDEX IF NOT EXISTS "activity_ai_note_items_copied_note_id_idx" ON "activity_ai_note_items" ("copied_note_id");
CREATE INDEX IF NOT EXISTS "activity_ai_notes_provider_id_idx" ON "activity_ai_notes" ("provider_id");
CREATE INDEX IF NOT EXISTS "activity_sync_audit_user_id_idx" ON "activity_sync_audit" ("user_id");
CREATE INDEX IF NOT EXISTS "activity_templates_activity_type_id_idx" ON "activity_templates" ("activity_type_id");
CREATE INDEX IF NOT EXISTS "activity_templates_subtype_id_idx" ON "activity_templates" ("subtype_id");
CREATE INDEX IF NOT EXISTS "activity_templates_team_id_idx" ON "activity_templates" ("team_id");
CREATE INDEX IF NOT EXISTS "activity_type_teams_team_id_idx" ON "activity_type_teams" ("team_id");
CREATE INDEX IF NOT EXISTS "ai_assessment_assignments_activity_type_id_idx" ON "ai_assessment_assignments" ("activity_type_id");
CREATE INDEX IF NOT EXISTS "ai_assessment_assignments_assessment_id_idx" ON "ai_assessment_assignments" ("assessment_id");
CREATE INDEX IF NOT EXISTS "ai_assessment_assignments_subtype_id_idx" ON "ai_assessment_assignments" ("subtype_id");
CREATE INDEX IF NOT EXISTS "ai_assessments_ai_note_profile_id_idx" ON "ai_assessments" ("ai_note_profile_id");
CREATE INDEX IF NOT EXISTS "ai_assessments_team_id_idx" ON "ai_assessments" ("team_id");
CREATE INDEX IF NOT EXISTS "ai_classification_cache_activity_type_id_idx" ON "ai_classification_cache" ("activity_type_id");
CREATE INDEX IF NOT EXISTS "ai_classification_cache_activity_type_subtype_id_idx" ON "ai_classification_cache" ("activity_type_subtype_id");
CREATE INDEX IF NOT EXISTS "ai_classification_cache_provider_id_idx" ON "ai_classification_cache" ("provider_id");
CREATE INDEX IF NOT EXISTS "ai_feature_routes_provider_id_idx" ON "ai_feature_routes" ("provider_id");
CREATE INDEX IF NOT EXISTS "ai_requests_provider_id_idx" ON "ai_requests" ("provider_id");
CREATE INDEX IF NOT EXISTS "ai_requests_requested_by_idx" ON "ai_requests" ("requested_by");
CREATE INDEX IF NOT EXISTS "announcement_dismissals_announcement_id_idx" ON "announcement_dismissals" ("announcement_id");
CREATE INDEX IF NOT EXISTS "announcements_subteam_id_idx" ON "announcements" ("subteam_id");
CREATE INDEX IF NOT EXISTS "announcements_target_user_id_idx" ON "announcements" ("target_user_id");
CREATE INDEX IF NOT EXISTS "announcements_team_id_idx" ON "announcements" ("team_id");
CREATE INDEX IF NOT EXISTS "attach_rate_fields_team_id_idx" ON "attach_rate_fields" ("team_id");
CREATE INDEX IF NOT EXISTS "capacity_user_overrides_team_id_idx" ON "capacity_user_overrides" ("team_id");
CREATE INDEX IF NOT EXISTS "cost_user_overrides_team_id_idx" ON "cost_user_overrides" ("team_id");
CREATE INDEX IF NOT EXISTS "crm_field_mapping_teams_team_id_idx" ON "crm_field_mapping_teams" ("team_id");
CREATE INDEX IF NOT EXISTS "crm_field_mappings_team_id_idx" ON "crm_field_mappings" ("team_id");
CREATE INDEX IF NOT EXISTS "crm_historical_type_map_activity_type_id_idx" ON "crm_historical_type_map" ("activity_type_id");
CREATE INDEX IF NOT EXISTS "deal_discovery_reads_gong_call_id_idx" ON "deal_discovery_reads" ("gong_call_id");
CREATE INDEX IF NOT EXISTS "demo_assessments_provider_id_idx" ON "demo_assessments" ("provider_id");
CREATE INDEX IF NOT EXISTS "demo_notes_note_id_idx" ON "demo_notes" ("note_id");
CREATE INDEX IF NOT EXISTS "demo_template_products_product_id_idx" ON "demo_template_products" ("product_id");
CREATE INDEX IF NOT EXISTS "demo_templates_pain_id_idx" ON "demo_templates" ("pain_id");
CREATE INDEX IF NOT EXISTS "demo_use_case_links_outcome_id_idx" ON "demo_use_case_links" ("outcome_id");
CREATE INDEX IF NOT EXISTS "demo_use_case_links_question_id_idx" ON "demo_use_case_links" ("question_id");
CREATE INDEX IF NOT EXISTS "demo_use_case_links_story_id_idx" ON "demo_use_case_links" ("story_id");
CREATE INDEX IF NOT EXISTS "demo_use_case_links_value_id_idx" ON "demo_use_case_links" ("value_id");
CREATE INDEX IF NOT EXISTS "demo_value_statement_links_outcome_id_idx" ON "demo_value_statement_links" ("outcome_id");
CREATE INDEX IF NOT EXISTS "demo_value_statement_links_pain_id_idx" ON "demo_value_statement_links" ("pain_id");
CREATE INDEX IF NOT EXISTS "demos_pain_id_idx" ON "demos" ("pain_id");
CREATE INDEX IF NOT EXISTS "demos_subtype_id_idx" ON "demos" ("subtype_id");
CREATE INDEX IF NOT EXISTS "demos_template_id_idx" ON "demos" ("template_id");
CREATE INDEX IF NOT EXISTS "doc_source_products_product_id_idx" ON "doc_source_products" ("product_id");
CREATE INDEX IF NOT EXISTS "flight_deck_completions_item_id_idx" ON "flight_deck_completions" ("item_id");
CREATE INDEX IF NOT EXISTS "flight_deck_items_team_id_idx" ON "flight_deck_items" ("team_id");
CREATE INDEX IF NOT EXISTS "keyword_rule_teams_team_id_idx" ON "keyword_rule_teams" ("team_id");
CREATE INDEX IF NOT EXISTS "keyword_rules_activity_type_id_idx" ON "keyword_rules" ("activity_type_id");
CREATE INDEX IF NOT EXISTS "keyword_rules_team_id_idx" ON "keyword_rules" ("team_id");
CREATE INDEX IF NOT EXISTS "login_events_demo_access_link_id_idx" ON "login_events" ("demo_access_link_id");
CREATE INDEX IF NOT EXISTS "mcp_tool_calls_api_key_id_idx" ON "mcp_tool_calls" ("api_key_id");
CREATE INDEX IF NOT EXISTS "mcp_tool_calls_user_id_idx" ON "mcp_tool_calls" ("user_id");
CREATE INDEX IF NOT EXISTS "notifications_team_id_idx" ON "notifications" ("team_id");
CREATE INDEX IF NOT EXISTS "nudge_dismissals_nudge_rule_id_idx" ON "nudge_dismissals" ("nudge_rule_id");
CREATE INDEX IF NOT EXISTS "nudge_dismissals_user_id_idx" ON "nudge_dismissals" ("user_id");
CREATE INDEX IF NOT EXISTS "nudge_events_nudge_rule_id_idx" ON "nudge_events" ("nudge_rule_id");
CREATE INDEX IF NOT EXISTS "nudge_events_team_id_idx" ON "nudge_events" ("team_id");
CREATE INDEX IF NOT EXISTS "nudge_rule_teams_team_id_idx" ON "nudge_rule_teams" ("team_id");
CREATE INDEX IF NOT EXISTS "nudge_rules_team_id_idx" ON "nudge_rules" ("team_id");
CREATE INDEX IF NOT EXISTS "okta_group_role_mappings_team_id_idx" ON "okta_group_role_mappings" ("team_id");
CREATE INDEX IF NOT EXISTS "product_teams_team_id_idx" ON "product_teams" ("team_id");
CREATE INDEX IF NOT EXISTS "sf_event_type_config_team_id_idx" ON "sf_event_type_config" ("team_id");
CREATE INDEX IF NOT EXISTS "team_activity_type_subtypes_team_activity_type_id_idx" ON "team_activity_type_subtypes" ("team_activity_type_id");
CREATE INDEX IF NOT EXISTS "team_holiday_calendars_calendar_id_idx" ON "team_holiday_calendars" ("calendar_id");
CREATE INDEX IF NOT EXISTS "teams_active_theme_id_idx" ON "teams" ("active_theme_id");
CREATE INDEX IF NOT EXISTS "teams_manager_user_id_idx" ON "teams" ("manager_user_id");
CREATE INDEX IF NOT EXISTS "user_holiday_calendars_calendar_id_idx" ON "user_holiday_calendars" ("calendar_id");
CREATE INDEX IF NOT EXISTS "users_default_subteam_id_idx" ON "users" ("default_subteam_id");
CREATE INDEX IF NOT EXISTS "users_default_team_id_idx" ON "users" ("default_team_id");
CREATE INDEX IF NOT EXISTS "work_week_change_requests_user_id_idx" ON "work_week_change_requests" ("user_id");
