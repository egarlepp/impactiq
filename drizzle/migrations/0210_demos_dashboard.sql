-- Demos dashboard (v1.525.0): Leaders and Team Admins by default, never
-- Contributors. The route also needs Demos on, and lists people and leader
-- scores only for the teams the caller leads.
INSERT INTO role_permissions (role, page_key, has_access) VALUES
  ('contributor', 'dashboard.demos', false),
  ('leader',      'dashboard.demos', true),
  ('team_admin',  'dashboard.demos', true)
ON CONFLICT (role, page_key) DO NOTHING;
