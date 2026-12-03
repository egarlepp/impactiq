-- v1.519.0 (Call Transcripts, Microsoft Teams). A Teams meeting's join link
-- on the cached calendar event, when its transcripts were last looked for,
-- and what a provider needs to fetch an indexed call's transcript again.
ALTER TABLE "outlook_events" ADD COLUMN IF NOT EXISTS "online_meeting_url" text;--> statement-breakpoint
ALTER TABLE "outlook_events" ADD COLUMN IF NOT EXISTS "teams_checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "gong_calls" ADD COLUMN IF NOT EXISTS "source_ref" jsonb;
