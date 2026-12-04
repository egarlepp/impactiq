-- Dashboard navigation (v1.527.0): each person's pinned dashboard tabs (up to
-- five), favorites and recently opened dashboards. Values are dashboard keys.
CREATE TABLE IF NOT EXISTS "dashboard_nav_prefs" (
  "user_id" uuid PRIMARY KEY NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "pinned" text[] DEFAULT '{}' NOT NULL,
  "favorites" text[] DEFAULT '{}' NOT NULL,
  "recent" text[] DEFAULT '{}' NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
