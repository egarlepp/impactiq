-- 1:1 Prep page (v1.628.0): the grant for the dashboard's page key. Leaders and
-- Team Admins by default, never Contributors. Whose page a leader can open is
-- decided per person (services/oneToOne/page.ts), whatever is granted here.
INSERT INTO role_permissions (role, page_key, has_access) VALUES
  ('contributor', 'dashboard.oneToOne', false),
  ('leader',      'dashboard.oneToOne', true),
  ('team_admin',  'dashboard.oneToOne', true)
ON CONFLICT (role, page_key) DO NOTHING;
