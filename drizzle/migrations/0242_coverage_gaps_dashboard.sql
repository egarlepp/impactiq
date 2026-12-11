-- Pipeline Coverage Gaps dashboard (v1.601.0): the grant for its page key.
-- Leaders and Team Admins by default, never Contributors.
INSERT INTO role_permissions (role, page_key, has_access) VALUES
  ('contributor', 'dashboard.coverageGaps', false),
  ('leader',      'dashboard.coverageGaps', true),
  ('team_admin',  'dashboard.coverageGaps', true)
ON CONFLICT (role, page_key) DO NOTHING;
