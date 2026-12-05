-- Plan a Demo (v1.534.0): partners on the call, and who presents each product.
-- presenters stays null until the owner chooses: null means the owner presents every product.
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "partner_people" jsonb DEFAULT '[]'::jsonb NOT NULL;
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "presenters" jsonb;
