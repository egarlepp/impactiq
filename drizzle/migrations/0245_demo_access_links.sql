-- Personal access links to the Demo Data leader account (v1.608.0).
CREATE TABLE IF NOT EXISTS demo_access_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  last_used_at timestamptz,
  use_count integer NOT NULL DEFAULT 0
);

ALTER TABLE sessions ADD COLUMN IF NOT EXISTS demo_access_link_id uuid REFERENCES demo_access_links(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS sessions_demo_access_link_idx ON sessions (demo_access_link_id) WHERE demo_access_link_id IS NOT NULL;

ALTER TABLE login_events ADD COLUMN IF NOT EXISTS demo_access_link_id uuid REFERENCES demo_access_links(id) ON DELETE SET NULL;
ALTER TABLE login_events ADD COLUMN IF NOT EXISTS access_link_label text;
