BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '10s';

ALTER TABLE public.race_editor
  ADD COLUMN IF NOT EXISTS review_status text NOT NULL DEFAULT 'unreviewed'
    CHECK (review_status IN ('auto_fetched', 'reviewed', 'unreviewed'));

ALTER TABLE public.race_editor
  ADD COLUMN IF NOT EXISTS recommendation_stars smallint
    CHECK (recommendation_stars IS NULL OR recommendation_stars BETWEEN 1 AND 5);

COMMIT;
