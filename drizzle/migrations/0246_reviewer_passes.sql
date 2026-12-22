-- Reviewer passes (v1.609.0): a website reviewer list opens the demo leader
-- account with a signed, single-use pass. A reviewer is a demo_access_links row
-- with no token of its own, found by the id the website gives them.
ALTER TABLE demo_access_links ALTER COLUMN token_hash DROP NOT NULL;
ALTER TABLE demo_access_links ADD COLUMN IF NOT EXISTS reviewer_id text UNIQUE;

-- Passes already used, kept only until they would have expired anyway.
CREATE TABLE IF NOT EXISTS demo_access_used_passes (
  pass_id text PRIMARY KEY,
  expires_at timestamptz NOT NULL
);
