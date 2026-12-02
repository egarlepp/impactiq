-- Demos (v1.513.0): the prep brief. prep_brief holds what the AI Assistant
-- wrote when the demo's owner asked for it ({ summary, focus, watch,
-- questions }) and prep_brief_at when. It is kept so opening the demo again
-- spends no AI call, and is sent only to the demo's owner.
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "prep_brief" jsonb;
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "prep_brief_at" timestamp with time zone;
