-- Demos, phase 5 (v1.509.0): Playbooks → Documentation Sources. A source is a
-- GitHub repository of product documentation; its markdown pages are copied
-- into doc_pages, cut into sections (doc_chunks) and searched with Postgres
-- full-text search. A source is for every product or for the ones linked in
-- doc_source_products. The access token is stored encrypted.
CREATE TABLE IF NOT EXISTS "doc_sources" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "kind" text NOT NULL DEFAULT 'github',
  "name" text NOT NULL,
  "enabled" boolean NOT NULL DEFAULT true,
  "all_products" boolean NOT NULL DEFAULT true,
  "location" text NOT NULL,
  "branch" text NOT NULL DEFAULT '',
  "include_paths" text[] NOT NULL DEFAULT '{}',
  "exclude_patterns" text[] NOT NULL DEFAULT '{}',
  "max_pages" integer NOT NULL DEFAULT 2000,
  "token_encrypted" text,
  "sync_interval_hours" integer NOT NULL DEFAULT 24,
  "is_sample" boolean NOT NULL DEFAULT false,
  "last_sync_status" text NOT NULL DEFAULT 'never',
  "last_sync_error" text,
  "last_sync_started_at" timestamptz,
  "last_sync_heartbeat_at" timestamptz,
  "last_sync_finished_at" timestamptz,
  "last_sync_stats" jsonb NOT NULL DEFAULT '{}',
  "last_revision" text,
  "page_count" integer NOT NULL DEFAULT 0,
  "updated_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "doc_source_products" (
  "source_id" uuid NOT NULL REFERENCES "doc_sources"("id") ON DELETE CASCADE,
  "product_id" uuid NOT NULL REFERENCES "products"("id") ON DELETE CASCADE,
  PRIMARY KEY ("source_id", "product_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "doc_pages" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "source_id" uuid NOT NULL REFERENCES "doc_sources"("id") ON DELETE CASCADE,
  "path" text NOT NULL,
  "url" text NOT NULL,
  "title" text NOT NULL,
  "revision" text NOT NULL,
  "bytes" integer NOT NULL DEFAULT 0,
  "fetched_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "doc_pages_source_path_idx" ON "doc_pages" ("source_id", "path");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "doc_chunks" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "page_id" uuid NOT NULL REFERENCES "doc_pages"("id") ON DELETE CASCADE,
  "source_id" uuid NOT NULL REFERENCES "doc_sources"("id") ON DELETE CASCADE,
  "position" integer NOT NULL,
  "heading" text NOT NULL DEFAULT '',
  "body" text NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "doc_chunks_page_idx" ON "doc_chunks" ("page_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "doc_chunks_source_idx" ON "doc_chunks" ("source_id");
--> statement-breakpoint
-- The search reads this exact expression (services/docSources/search.ts): headings weigh more than body text.
CREATE INDEX IF NOT EXISTS "doc_chunks_search_idx" ON "doc_chunks" USING gin ((setweight(to_tsvector('english', "heading"), 'A') || setweight(to_tsvector('english', "body"), 'B')));
