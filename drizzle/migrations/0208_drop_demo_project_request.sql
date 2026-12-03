-- v1.518.0: ImpactIQ no longer files CriteriaIQ project requests from demos
-- (added in v1.514.0, migration 0207). It only reads CriteriaIQ. Drop the two
-- columns that recorded a request.
ALTER TABLE "demos" DROP COLUMN IF EXISTS "criteriaiq_request_id";
ALTER TABLE "demos" DROP COLUMN IF EXISTS "criteriaiq_requested_at";
