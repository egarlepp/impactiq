-- v1.484.0: products imported from CriteriaIQ remember the solution or
-- component they came from ("solution:<id>" or "component:<solution id>:<component id>"),
-- so importing again updates the same product instead of adding another.
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "criteriaiq_ref" text;
CREATE UNIQUE INDEX IF NOT EXISTS "products_criteriaiq_ref_uq" ON "products" ("criteriaiq_ref") WHERE "criteriaiq_ref" IS NOT NULL;
