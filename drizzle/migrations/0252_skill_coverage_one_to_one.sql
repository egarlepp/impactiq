-- Skill Coverage and 1:1 Prep (v1.622.0): Role Management rows for the card
-- under Demo Readiness on Playbooks, Products, and the 1:1 Prep drawer on the
-- AI Assessment Scores dashboard. Both also need access to the scores.
INSERT INTO role_permissions (role, page_key, has_access) VALUES
  ('contributor', 'playbooks.skill_coverage', false),
  ('leader',      'playbooks.skill_coverage', true),
  ('team_admin',  'playbooks.skill_coverage', true),
  ('contributor', 'assessments.one_to_one', false),
  ('leader',      'assessments.one_to_one', true),
  ('team_admin',  'assessments.one_to_one', true)
ON CONFLICT (role, page_key) DO NOTHING;
