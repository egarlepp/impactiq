-- The weak skills with nothing in Playbooks are part of Skill Gaps on the AI
-- Assessment Scores dashboard (v1.624.0), under that card's own grant.
DELETE FROM role_permissions WHERE page_key = 'playbooks.skill_coverage';
