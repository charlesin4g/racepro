BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '10s';
LOCK TABLE public.race_import_evidence, public.race_import_identities IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.race_import_evidence)
    OR EXISTS (SELECT 1 FROM public.race_import_identities)
    OR EXISTS (SELECT 1 FROM public.race_editor WHERE review_status='needs_review') THEN
    RAISE EXCEPTION 'Refusing rollback while AI import evidence, identities, or unresolved reviews exist';
  END IF;
END $$;
DROP TABLE public.race_import_evidence;
DROP TABLE public.race_import_identities;
ALTER TABLE public.race_editor DROP CONSTRAINT IF EXISTS race_editor_review_status_check;
ALTER TABLE public.race_editor ADD CONSTRAINT race_editor_review_status_check
  CHECK (review_status IN ('auto_fetched', 'reviewed', 'unreviewed'));
COMMIT;
