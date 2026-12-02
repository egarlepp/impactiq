-- Demos (v1.514.0): a CriteriaIQ project request made from a demo.
-- criteriaiq_request_id is CriteriaIQ's id of the request and
-- criteriaiq_requested_at when the demo's owner sent it. One request per demo.
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "criteriaiq_request_id" integer;
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "criteriaiq_requested_at" timestamp with time zone;
