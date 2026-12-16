BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '10s';
ALTER TABLE public.race_editor ADD COLUMN IF NOT EXISTS organizations jsonb;
ALTER TABLE public.race_editor ADD COLUMN IF NOT EXISTS register_start_at timestamp without time zone;
ALTER TABLE public.race_groups ADD COLUMN IF NOT EXISTS early_bird_fee text;
ALTER TABLE public.race_groups ADD COLUMN IF NOT EXISTS editor_options jsonb;
CREATE TABLE IF NOT EXISTS public.ai_import_keys (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  digest bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;
