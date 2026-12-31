-- v1.640.0: CriteriaIQ's project, solution and component ids are UUIDs. An id saved as a number
-- names nothing in CriteriaIQ anymore, and there is no way to work out which UUID replaced it.

-- The picks made in the activity drawer are only a cache of a CriteriaIQ id, so they are cleared.
DELETE FROM "criteriaiq_evaluation_links";
--> statement-breakpoint
ALTER TABLE "criteriaiq_evaluation_links" ALTER COLUMN "criteriaiq_project_id" TYPE uuid USING NULL;
--> statement-breakpoint
-- Products forget where they were imported from, so the next import matches them by name
-- instead of adding every one of them again.
UPDATE "products" SET "criteriaiq_ref" = NULL WHERE "criteriaiq_ref" ~ '^(solution|component):[0-9]+(:[0-9]+)?$';
--> statement-breakpoint
-- Activities keep the project's name and hours, and show the link as disconnected.
UPDATE "activities" SET "crm_related_deleted" = true
  WHERE "crm_related_type" = 'CriteriaIQ' AND "crm_related_id" ~ '^[0-9]+$';
