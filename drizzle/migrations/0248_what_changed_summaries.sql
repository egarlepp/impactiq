-- The saved AI summary of a team's What Changed findings (v1.617.0), one per
-- completed week. findings_hash tells whether the findings moved on since.
CREATE TABLE IF NOT EXISTS what_changed_summaries (
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  week_start date NOT NULL,
  sentences jsonb NOT NULL,
  findings_hash text NOT NULL,
  model text,
  written_by uuid REFERENCES users(id) ON DELETE SET NULL,
  written_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (team_id, week_start)
);
