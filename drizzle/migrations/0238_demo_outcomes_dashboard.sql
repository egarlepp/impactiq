-- Demo Outcomes dashboard (v1.596.0): the grant a new dashboard needs.
-- Leaders and Team Admins by default, never Contributors.
INSERT INTO role_permissions (role, page_key, has_access) VALUES
  ('contributor', 'dashboard.demoOutcomes', false),
  ('leader',      'dashboard.demoOutcomes', true),
  ('team_admin',  'dashboard.demoOutcomes', true)
ON CONFLICT (role, page_key) DO NOTHING;
