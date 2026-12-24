-- Skill gaps (v1.621.0): Role Management rows for Team Skill Gaps on the AI
-- Assessment Scores dashboard (Leaders and Team Admins) and Across Your Demos
-- on a demo's Coaching tab (everyone: the presenter reads their own).
INSERT INTO role_permissions (role, page_key, has_access) VALUES
  ('contributor', 'assessments.skill_gaps', false),
  ('leader',      'assessments.skill_gaps', true),
  ('team_admin',  'assessments.skill_gaps', true),
  ('contributor', 'demos.coaching_patterns', true),
  ('leader',      'demos.coaching_patterns', true),
  ('team_admin',  'demos.coaching_patterns', true)
ON CONFLICT (role, page_key) DO NOTHING;
