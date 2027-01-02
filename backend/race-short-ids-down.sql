BEGIN;
-- lock_timeout 保持 2s：拿不到锁时快速失败回滚，不长时间阻塞线上读写。
-- statement_timeout 放宽到 300s：回滚需恢复 races 与 9 处引用列（含约 3.2 万行 race_import_evidence）并重建外键，规模与 up 迁移相当；300s 留足余量且仍有上限。
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '300s';

-- 赛事 ID 短位化的回滚：按 public.race_id_redirects 将 9 处引用列与 races.id 恢复为旧 UUID，
-- 重建外键约束，并删除映射表 public.race_id_redirects。
-- 幂等：映射表不存在时直接返回（可重复执行）。
DO $$
DECLARE
  fk record;
  fk_entry text;
  fk_table text;
  fk_name text;
  saved_fks text[] := ARRAY[]::text[];
BEGIN
  IF to_regclass('public.race_id_redirects') IS NULL THEN
    RETURN;
  END IF;

  FOR fk IN
    SELECT c.conname,
           n.nspname || '.' || cl.relname AS table_name,
           pg_get_constraintdef(c.oid) AS definition
    FROM pg_constraint c
    JOIN pg_class cl ON cl.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = cl.relnamespace
    WHERE c.contype = 'f'
      AND c.confrelid = 'public.races'::regclass
      AND c.conrelid IN (
        'public.race_editor'::regclass,
        'public.race_import_identities'::regclass,
        'public.race_import_evidence'::regclass,
        'public.race_reviews'::regclass,
        'public.race_groups'::regclass
      )
    ORDER BY c.conname
  LOOP
    saved_fks := array_append(saved_fks, fk.table_name || E'\n' || fk.conname || E'\n' || fk.definition);
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', fk.table_name, fk.conname);
  END LOOP;

  -- 5 处有外键的引用列
  UPDATE public.race_editor t SET race_id = m.old_id FROM public.race_id_redirects m WHERE t.race_id = m.new_id;
  UPDATE public.race_import_identities t SET race_id = m.old_id FROM public.race_id_redirects m WHERE t.race_id = m.new_id;
  UPDATE public.race_import_evidence t SET race_id = m.old_id FROM public.race_id_redirects m WHERE t.race_id = m.new_id;
  UPDATE public.race_reviews t SET race_id = m.old_id FROM public.race_id_redirects m WHERE t.race_id = m.new_id;
  UPDATE public.race_groups t SET race_id = m.old_id FROM public.race_id_redirects m WHERE t.race_id = m.new_id;

  -- 4 处软引用（text，无外键）
  UPDATE public.race_results t SET race_id = m.old_id FROM public.race_id_redirects m WHERE t.race_id = m.new_id;
  UPDATE public.race_photos t SET race_id = m.old_id FROM public.race_id_redirects m WHERE t.race_id = m.new_id;
  UPDATE public.race_my_races t SET race_id = m.old_id FROM public.race_id_redirects m WHERE t.race_id = m.new_id;
  UPDATE public.race_gear_checklist t SET race_id = m.old_id FROM public.race_id_redirects m WHERE t.race_id = m.new_id;

  UPDATE public.races r SET id = m.old_id FROM public.race_id_redirects m WHERE r.id = m.new_id;

  FOREACH fk_entry IN ARRAY saved_fks LOOP
    fk_table := split_part(fk_entry, E'\n', 1);
    fk_name := split_part(fk_entry, E'\n', 2);
    EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I %s', fk_table, fk_name, split_part(fk_entry, E'\n', 3));
  END LOOP;

  DROP TABLE public.race_id_redirects;
END $$;

COMMIT;
