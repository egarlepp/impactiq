-- Demo Follow-Through dashboard (v1.598.0): the grant for its page key.
-- Leaders and Team Admins by default, never Contributors.
INSERT INTO role_permissions (role, page_key, has_access) VALUES
  ('contributor', 'dashboard.demoFollowThrough', false),
  ('leader',      'dashboard.demoFollowThrough', true),
  ('team_admin',  'dashboard.demoFollowThrough', true)
ON CONFLICT (role, page_key) DO NOTHING;
