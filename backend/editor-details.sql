BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '10s';
ALTER TABLE public.race_editor ADD COLUMN IF NOT EXISTS organizations jsonb;
ALTER TABLE public.race_editor ADD COLUMN IF NOT EXISTS register_start_at timestamp without time zone;
ALTER TABLE public.race_groups ADD COLUMN IF NOT EXISTS early_bird_fee text;
ALTER TABLE public.race_groups ADD COLUMN IF NOT EXISTS editor_options jsonb;
-- Keep the 0.1.13 single-key table untouched for rollback compatibility.
-- New releases use ai_import_keys_v2; a trigger mirrors the active global key
-- into the legacy table so 0.1.13 can still verify it.
CREATE TABLE IF NOT EXISTS public.ai_import_keys_v2 (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key_hash bytea NOT NULL,
  label text NOT NULL,
  scope text NOT NULL DEFAULT 'ai-import',
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL,
  last_used_at timestamptz,
  revoked_at timestamptz,
  CONSTRAINT ai_import_keys_v2_key_hash_check CHECK (octet_length(key_hash) = 32),
  CONSTRAINT ai_import_keys_v2_scope_check CHECK (scope = 'ai-import'),
  CONSTRAINT ai_import_keys_v2_label_check CHECK (length(btrim(label)) > 0 AND length(label) <= 64)
);
INSERT INTO public.ai_import_keys_v2(key_hash,label,scope,created_by)
  SELECT digest,'legacy','ai-import','legacy' FROM public.ai_import_keys
  WHERE id=true AND NOT EXISTS (
    SELECT 1 FROM public.ai_import_keys_v2 WHERE key_hash=public.ai_import_keys.digest)
  ON CONFLICT DO NOTHING;
CREATE UNIQUE INDEX IF NOT EXISTS ai_import_keys_v2_key_hash_uidx
  ON public.ai_import_keys_v2 (key_hash);
CREATE UNIQUE INDEX IF NOT EXISTS ai_import_keys_v2_active_label_uidx
  ON public.ai_import_keys_v2 (lower(label)) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS ai_import_keys_v2_active_idx
  ON public.ai_import_keys_v2 (scope) WHERE revoked_at IS NULL;

CREATE OR REPLACE FUNCTION public.racepro_sync_legacy_ai_import_key()
RETURNS void LANGUAGE plpgsql VOLATILE AS $$
DECLARE
  active_key_hash bytea;
BEGIN
  SELECT key_hash INTO active_key_hash FROM public.ai_import_keys_v2
  WHERE scope='ai-import' AND revoked_at IS NULL
  ORDER BY created_at DESC, id DESC LIMIT 1;
  IF active_key_hash IS NULL THEN
    DELETE FROM public.ai_import_keys WHERE id=true;
  ELSE
    INSERT INTO public.ai_import_keys(id,digest,created_at) VALUES(true,active_key_hash,now())
    ON CONFLICT (id) DO UPDATE SET digest=excluded.digest;
  END IF;
  RETURN;
END $$;

CREATE OR REPLACE FUNCTION public.racepro_create_ai_import_key(
  key_hash bytea, label text, scope text, created_by text)
RETURNS TABLE(id uuid, label_name text, scope_name text, created_at timestamptz)
LANGUAGE plpgsql VOLATILE AS $$
BEGIN
  LOCK TABLE public.ai_import_keys IN EXCLUSIVE MODE;
  RETURN QUERY
  INSERT INTO public.ai_import_keys_v2(key_hash,label,scope,created_by)
  VALUES($1,$2,$3,$4)
  RETURNING ai_import_keys_v2.id, ai_import_keys_v2.label,
    ai_import_keys_v2.scope, ai_import_keys_v2.created_at;
  PERFORM public.racepro_sync_legacy_ai_import_key();
END $$;

CREATE OR REPLACE FUNCTION public.racepro_revoke_ai_import_key(key_id uuid)
RETURNS TABLE(id uuid, label_name text, scope_name text, created_at timestamptz,
  last_used_at timestamptz, revoked_at timestamptz)
LANGUAGE plpgsql VOLATILE AS $$
BEGIN
  LOCK TABLE public.ai_import_keys IN EXCLUSIVE MODE;
  RETURN QUERY
  UPDATE public.ai_import_keys_v2 SET revoked_at=now()
  WHERE ai_import_keys_v2.id=$1 AND ai_import_keys_v2.revoked_at IS NULL
  RETURNING ai_import_keys_v2.id, ai_import_keys_v2.label,
    ai_import_keys_v2.scope, ai_import_keys_v2.created_at,
    ai_import_keys_v2.last_used_at, ai_import_keys_v2.revoked_at;
  PERFORM public.racepro_sync_legacy_ai_import_key();
END $$;

DO $$
BEGIN
  PERFORM public.racepro_sync_legacy_ai_import_key();
END $$;
COMMIT;
