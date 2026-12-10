-- v1.583.0: a demo's call transcript, uploaded or pasted by the demo's owner, one per demo,
-- kept with no time limit. App Health watches the table's size. A call from the transcript
-- provider is linked to the demo's activity instead and never copied here.
CREATE TABLE IF NOT EXISTS "demo_transcripts" (
  "demo_id" uuid PRIMARY KEY REFERENCES "demos"("id") ON DELETE CASCADE,
  "kind" text NOT NULL CHECK ("kind" IN ('upload', 'paste')),
  "file_name" text,
  "body" text NOT NULL,
  "chars" integer NOT NULL,
  "attached_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "attached_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "demo_transcripts_attached_at_idx" ON "demo_transcripts" ("attached_at");
