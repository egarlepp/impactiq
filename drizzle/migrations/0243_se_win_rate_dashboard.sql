-- SE Engagement and Win Rate dashboard (v1.602.0): the grant for its page key.
-- Leaders and Team Admins by default, never Contributors.
INSERT INTO role_permissions (role, page_key, has_access) VALUES
  ('contributor', 'dashboard.seWinRate', false),
  ('leader',      'dashboard.seWinRate', true),
  ('team_admin',  'dashboard.seWinRate', true)
ON CONFLICT (role, page_key) DO NOTHING;
