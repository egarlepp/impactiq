ALTER TABLE "ai_classification_cache" ADD COLUMN IF NOT EXISTS "activity_type_subtype_id" uuid REFERENCES "team_activity_type_subtypes"("id") ON DELETE SET NULL;
