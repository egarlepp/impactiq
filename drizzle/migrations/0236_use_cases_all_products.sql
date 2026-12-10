-- v1.585.0: Use Cases for All products. A use case with no product is told in every demo, whatever
-- products it shows, and its steps carry no product either. Kept as its own list (positions 0..n-1
-- among the rows with no product), like the discovery questions kept for All products.
ALTER TABLE "demo_use_cases" ALTER COLUMN "product_id" DROP NOT NULL;
ALTER TABLE "demo_steps" ALTER COLUMN "product_id" DROP NOT NULL;
