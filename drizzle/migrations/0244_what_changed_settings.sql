-- What Changed settings (v1.603.0). App-wide settings live in system_settings
-- ('what_changed_settings'); a team's own copy lives here. No row = the team
-- uses the app-wide settings.
CREATE TABLE IF NOT EXISTS team_what_changed_settings (
  team_id uuid PRIMARY KEY REFERENCES teams(id) ON DELETE CASCADE,
  settings jsonb NOT NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Admin → Activities & Rules → What Changed: Team Admins by default.
INSERT INTO role_permissions (role, page_key, has_access) VALUES
  ('contributor', 'admin.what_changed', false),
  ('leader',      'admin.what_changed', false),
  ('team_admin',  'admin.what_changed', true)
ON CONFLICT (role, page_key) DO NOTHING;
