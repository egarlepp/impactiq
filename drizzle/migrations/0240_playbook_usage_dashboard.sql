-- Playbook Usage dashboard (v1.599.0): the grant for its page key.
-- Leaders and Team Admins by default, never Contributors.
INSERT INTO role_permissions (role, page_key, has_access) VALUES
  ('contributor', 'dashboard.playbookUsage', false),
  ('leader',      'dashboard.playbookUsage', true),
  ('team_admin',  'dashboard.playbookUsage', true)
ON CONFLICT (role, page_key) DO NOTHING;
