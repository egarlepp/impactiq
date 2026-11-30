-- v1.483.0: Demos, phase 1. What a demo needs to know about a product, kept
-- on the product itself so one catalog serves activities and demos
-- (src/shared/demos.ts). Every existing product starts as a demo draft:
-- nothing is offered when planning a demo until an admin publishes it.
ALTER TABLE products ADD COLUMN IF NOT EXISTS tagline text NOT NULL DEFAULT '';
ALTER TABLE products ADD COLUMN IF NOT EXISTS family text;
ALTER TABLE products ADD COLUMN IF NOT EXISTS module_label text;
ALTER TABLE products ADD COLUMN IF NOT EXISTS closing_question text NOT NULL DEFAULT '';
ALTER TABLE products ADD COLUMN IF NOT EXISTS resonated_options jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE products ADD COLUMN IF NOT EXISTS icon text;
ALTER TABLE products ADD COLUMN IF NOT EXISTS icon_color text;
ALTER TABLE products ADD COLUMN IF NOT EXISTS demo_status text NOT NULL DEFAULT 'draft'
  CONSTRAINT products_demo_status_ck CHECK (demo_status IN ('draft', 'published', 'retired'));
ALTER TABLE products ADD COLUMN IF NOT EXISTS demo_reviewed_at timestamptz;
ALTER TABLE products ADD COLUMN IF NOT EXISTS demo_reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL;
