BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '10s';
ALTER TABLE public.race_editor ADD COLUMN IF NOT EXISTS organizations jsonb;
ALTER TABLE public.race_editor ADD COLUMN IF NOT EXISTS register_start_at timestamp without time zone;
ALTER TABLE public.race_groups ADD COLUMN IF NOT EXISTS early_bird_fee text;
ALTER TABLE public.race_groups ADD COLUMN IF NOT EXISTS editor_options jsonb;
CREATE TABLE IF NOT EXISTS public.ai_import_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key_hash bytea NOT NULL,
  label text NOT NULL,
  scope text NOT NULL DEFAULT 'ai-import',
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL,
  last_used_at timestamptz,
  revoked_at timestamptz,
  CONSTRAINT ai_import_keys_key_hash_check CHECK (octet_length(key_hash) = 32),
  CONSTRAINT ai_import_keys_scope_check CHECK (scope = 'ai-import'),
  CONSTRAINT ai_import_keys_label_check CHECK (length(btrim(label)) > 0 AND length(label) <= 64)
);
-- Upgrade the previous single-key table (id boolean, digest bytea) in place.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'ai_import_keys' AND column_name = 'digest'
  ) THEN
    ALTER TABLE public.ai_import_keys RENAME COLUMN digest TO key_hash;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'ai_import_keys'
      AND column_name = 'id' AND data_type = 'boolean'
  ) THEN
    ALTER TABLE public.ai_import_keys DROP CONSTRAINT IF EXISTS ai_import_keys_pkey;
    ALTER TABLE public.ai_import_keys DROP CONSTRAINT IF EXISTS ai_import_keys_id_check;
    ALTER TABLE public.ai_import_keys DROP COLUMN id;
  END IF;
END $$;
ALTER TABLE public.ai_import_keys ADD COLUMN IF NOT EXISTS id uuid DEFAULT gen_random_uuid();
UPDATE public.ai_import_keys SET id = gen_random_uuid() WHERE id IS NULL;
ALTER TABLE public.ai_import_keys ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE public.ai_import_keys ALTER COLUMN id SET NOT NULL;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.ai_import_keys'::regclass AND contype = 'p'
  ) THEN
    ALTER TABLE public.ai_import_keys ADD PRIMARY KEY (id);
  END IF;
END $$;
ALTER TABLE public.ai_import_keys ADD COLUMN IF NOT EXISTS label text NOT NULL DEFAULT 'legacy';
ALTER TABLE public.ai_import_keys ALTER COLUMN label DROP DEFAULT;
ALTER TABLE public.ai_import_keys ADD COLUMN IF NOT EXISTS scope text NOT NULL DEFAULT 'ai-import';
ALTER TABLE public.ai_import_keys ADD COLUMN IF NOT EXISTS created_by text NOT NULL DEFAULT 'legacy';
ALTER TABLE public.ai_import_keys ALTER COLUMN created_by DROP DEFAULT;
ALTER TABLE public.ai_import_keys ADD COLUMN IF NOT EXISTS last_used_at timestamptz;
ALTER TABLE public.ai_import_keys ADD COLUMN IF NOT EXISTS revoked_at timestamptz;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.ai_import_keys'::regclass AND conname = 'ai_import_keys_key_hash_check'
  ) THEN
    ALTER TABLE public.ai_import_keys
      ADD CONSTRAINT ai_import_keys_key_hash_check CHECK (octet_length(key_hash) = 32) NOT VALID;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.ai_import_keys'::regclass AND conname = 'ai_import_keys_scope_check'
  ) THEN
    ALTER TABLE public.ai_import_keys
      ADD CONSTRAINT ai_import_keys_scope_check CHECK (scope = 'ai-import') NOT VALID;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.ai_import_keys'::regclass AND conname = 'ai_import_keys_label_check'
  ) THEN
    ALTER TABLE public.ai_import_keys
      ADD CONSTRAINT ai_import_keys_label_check
      CHECK (length(btrim(label)) > 0 AND length(label) <= 64) NOT VALID;
  END IF;
END $$;
ALTER TABLE public.ai_import_keys VALIDATE CONSTRAINT ai_import_keys_key_hash_check;
ALTER TABLE public.ai_import_keys VALIDATE CONSTRAINT ai_import_keys_scope_check;
ALTER TABLE public.ai_import_keys VALIDATE CONSTRAINT ai_import_keys_label_check;
CREATE UNIQUE INDEX IF NOT EXISTS ai_import_keys_key_hash_uidx
  ON public.ai_import_keys (key_hash);
CREATE UNIQUE INDEX IF NOT EXISTS ai_import_keys_active_label_uidx
  ON public.ai_import_keys (lower(label)) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS ai_import_keys_active_idx
  ON public.ai_import_keys (scope) WHERE revoked_at IS NULL;
COMMIT;
