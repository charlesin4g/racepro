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
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  active_key_hash bytea;
BEGIN
  IF TG_OP = 'DELETE' AND OLD.id = NEW.id THEN
    RETURN NULL;
  END IF;
  SELECT key_hash INTO active_key_hash FROM public.ai_import_keys_v2
  WHERE scope='ai-import' AND revoked_at IS NULL
  ORDER BY created_at DESC, id DESC LIMIT 1;
  IF active_key_hash IS NULL THEN
    DELETE FROM public.ai_import_keys WHERE id=true;
  ELSE
    UPDATE public.ai_import_keys SET digest=active_key_hash
    WHERE id=true AND digest IS DISTINCT FROM active_key_hash;
  END IF;
  IF active_key_hash IS NOT NULL THEN
    INSERT INTO public.ai_import_keys(id,digest,created_at) VALUES(true,active_key_hash,now())
    ON CONFLICT (id) DO UPDATE SET digest=excluded.digest;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS racepro_ai_import_keys_v2_sync ON public.ai_import_keys_v2;
CREATE TRIGGER racepro_ai_import_keys_v2_sync
AFTER INSERT OR UPDATE OF key_hash, revoked_at, scope OR DELETE ON public.ai_import_keys_v2
FOR EACH ROW EXECUTE FUNCTION public.racepro_sync_legacy_ai_import_key();
COMMIT;
