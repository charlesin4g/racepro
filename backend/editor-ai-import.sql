BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '10s';

ALTER TABLE public.race_editor
  DROP CONSTRAINT IF EXISTS race_editor_review_status_check;
ALTER TABLE public.race_editor
  ADD CONSTRAINT race_editor_review_status_check
  CHECK (review_status IN ('auto_fetched', 'needs_review', 'reviewed', 'unreviewed'));

CREATE TABLE IF NOT EXISTS public.race_import_evidence (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  race_id text NOT NULL REFERENCES public.races(id) ON DELETE CASCADE,
  field_name text NOT NULL,
  source_name text NOT NULL,
  source_url text,
  observed_value jsonb NOT NULL,
  observed_at timestamptz NOT NULL DEFAULT now(),
  accepted boolean NOT NULL DEFAULT false,
  protected boolean NOT NULL DEFAULT false
);
ALTER TABLE public.race_import_evidence
  ADD COLUMN IF NOT EXISTS protected boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS public.race_import_identities (
  identity_key text PRIMARY KEY,
  race_id text NOT NULL REFERENCES public.races(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS race_import_evidence_race_field_idx
  ON public.race_import_evidence(race_id, field_name, observed_at DESC);
CREATE INDEX IF NOT EXISTS race_import_evidence_review_idx
  ON public.race_editor(review_status) WHERE review_status = 'needs_review';

COMMIT;
