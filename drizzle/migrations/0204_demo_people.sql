-- Demos (v1.508.0): who is on the call, by name. customer_people holds the
-- named people for the roles a demo lists ({ name, role }); internal_people
-- holds the people the presenter added to our side ({ name, role }). The
-- presenter and the Rep are not stored: they come from the demo's owner and
-- the Opportunity owner on the linked activity.
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "customer_people" jsonb NOT NULL DEFAULT '[]';
ALTER TABLE "demos" ADD COLUMN IF NOT EXISTS "internal_people" jsonb NOT NULL DEFAULT '[]';
