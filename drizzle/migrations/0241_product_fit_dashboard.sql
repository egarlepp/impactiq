-- Product Fit and Revenue dashboard (v1.600.0): the grant for its page key.
-- Leaders and Team Admins by default, never Contributors.
INSERT INTO role_permissions (role, page_key, has_access) VALUES
  ('contributor', 'dashboard.productFit', false),
  ('leader',      'dashboard.productFit', true),
  ('team_admin',  'dashboard.productFit', true)
ON CONFLICT (role, page_key) DO NOTHING;
