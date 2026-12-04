-- Dashboard pins last for one sign-in (v1.528.0): the session that set them.
-- Favorites and Recent are kept across sign-ins.
ALTER TABLE "dashboard_nav_prefs" ADD COLUMN IF NOT EXISTS "pinned_session_id" uuid;
