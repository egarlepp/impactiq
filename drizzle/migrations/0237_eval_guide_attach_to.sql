-- v1.592.0: the default "Usually attach to" Guide text for the evaluation activity type now names a CriteriaIQ
-- Project and/or a CRM custom record. Only rows still holding the old default word for word change; text an
-- admin edited is left alone.
UPDATE "team_activity_types"
SET "usually_attach_to" = 'Opportunity + CriteriaIQ Project and/or CRM Custom record'
WHERE "usually_attach_to" = 'Opportunity + Evaluation record';
