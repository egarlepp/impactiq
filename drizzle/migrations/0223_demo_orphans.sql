-- Orphaned Demos (v1.545.0): the nightly deleted-record check also checks the
-- CRM record a demo keeps as its own snapshot (a demo with no activity, or one
-- whose activity was deleted), and the Orphaned Demos dashboard lists them.
ALTER TABLE demos ADD COLUMN IF NOT EXISTS crm_what_deleted boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE demos ADD COLUMN IF NOT EXISTS crm_disconnect_checked_at timestamptz;
--> statement-breakpoint
-- Leaders and Team Admins by default, never Contributors, like the Demos dashboard.
INSERT INTO role_permissions (role, page_key, has_access) VALUES
  ('contributor', 'dashboard.demosOrphaned', false),
  ('leader',      'dashboard.demosOrphaned', true),
  ('team_admin',  'dashboard.demosOrphaned', true)
ON CONFLICT (role, page_key) DO NOTHING;
