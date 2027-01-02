BEGIN;
-- lock_timeout 保持 2s：拿不到锁时快速失败回滚，不长时间阻塞线上读写。
-- statement_timeout 放宽到 300s：DO 块是单条语句，需迁移 races 与 9 处引用列（生产 race_import_evidence 约 3.2 万行）并重建外键，总耗时可能超过 10s；300s 留足余量且仍有上限。
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '300s';

-- 赛事 ID 短位化：将存量 UUID 形态的 public.races.id 迁移为 8 位随机短码，
-- 并在 public.race_id_redirects 保留 旧 id → 新 id 映射，供页面/API 永久重定向（301）与写请求解析。
-- 短码字符集与 shared/race-id.mjs 一致：abcdefghjkmnpqrstuvwxyz23456789（去 0/o/1/l/i）。
-- 幂等：可重复执行；已迁移的行不再匹配 UUID 形态，映射表已有行不覆盖。
CREATE TABLE IF NOT EXISTS public.race_id_redirects (
  old_id text PRIMARY KEY,
  new_id text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 逐行迁移仍为小写 UUID 形态的赛事 id：一个 uuid 提供 16 字节随机数，
-- 每字节 0..255 拒绝 >=248 的 8 个值后对 31 取模（248 为 31 的整数倍，分布均匀），
-- 依次映射到 31 字符字母表，累计 8 个字符作为候选。
-- 候选与现有 races.id、映射表 old_id/new_id 均查重，冲突时换随机值重试；最多 100 次，防止死循环。
DO $$
DECLARE
  alphabet CONSTANT text := 'abcdefghjkmnpqrstuvwxyz23456789';
  race_row record;
  candidate text;
  hex text;
  byte_index integer;
  attempts integer;
BEGIN
  FOR race_row IN
    SELECT id FROM public.races
    WHERE id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    ORDER BY id
    FOR UPDATE
  LOOP
    IF EXISTS (SELECT 1 FROM public.race_id_redirects WHERE old_id = race_row.id) THEN
      CONTINUE;
    END IF;
    attempts := 0;
    LOOP
      attempts := attempts + 1;
      IF attempts > 100 THEN
        RAISE EXCEPTION '生成赛事短码失败：% 在 100 次尝试后仍无可用短码', race_row.id;
      END IF;
      hex := replace(gen_random_uuid()::text, '-', '');
      candidate := '';
      FOR byte_index IN 0..15 LOOP
        IF get_byte(decode(substr(hex, byte_index * 2 + 1, 2), 'hex'), 0) < 248 THEN
          candidate := candidate || substr(
            alphabet,
            (get_byte(decode(substr(hex, byte_index * 2 + 1, 2), 'hex'), 0) % 31) + 1,
            1
          );
          EXIT WHEN length(candidate) = 8;
        END IF;
      END LOOP;
      IF length(candidate) <> 8 OR candidate !~ '^[abcdefghjkmnpqrstuvwxyz2-9]{8}$' THEN
        CONTINUE;
      END IF;
      IF EXISTS (SELECT 1 FROM public.races WHERE id = candidate)
         OR EXISTS (SELECT 1 FROM public.race_id_redirects WHERE old_id = candidate OR new_id = candidate) THEN
        CONTINUE;
      END IF;
      INSERT INTO public.race_id_redirects(old_id, new_id) VALUES (race_row.id, candidate);
      EXIT;
    END LOOP;
  END LOOP;
END $$;

-- 外键未声明 ON UPDATE CASCADE：先按 pg_constraint 取真实约束名与定义并删除，
-- 再更新 5 处 FK 引用列、4 处软引用列与 races.id，最后按原名/原定义重建外键。
DO $$
DECLARE
  fk record;
  fk_entry text;
  fk_table text;
  fk_name text;
  saved_fks text[] := ARRAY[]::text[];
BEGIN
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
  UPDATE public.race_editor t SET race_id = m.new_id FROM public.race_id_redirects m WHERE t.race_id = m.old_id;
  UPDATE public.race_import_identities t SET race_id = m.new_id FROM public.race_id_redirects m WHERE t.race_id = m.old_id;
  UPDATE public.race_import_evidence t SET race_id = m.new_id FROM public.race_id_redirects m WHERE t.race_id = m.old_id;
  UPDATE public.race_reviews t SET race_id = m.new_id FROM public.race_id_redirects m WHERE t.race_id = m.old_id;
  UPDATE public.race_groups t SET race_id = m.new_id FROM public.race_id_redirects m WHERE t.race_id = m.old_id;

  -- 4 处软引用（text，无外键）
  UPDATE public.race_results t SET race_id = m.new_id FROM public.race_id_redirects m WHERE t.race_id = m.old_id;
  UPDATE public.race_photos t SET race_id = m.new_id FROM public.race_id_redirects m WHERE t.race_id = m.old_id;
  UPDATE public.race_my_races t SET race_id = m.new_id FROM public.race_id_redirects m WHERE t.race_id = m.old_id;
  UPDATE public.race_gear_checklist t SET race_id = m.new_id FROM public.race_id_redirects m WHERE t.race_id = m.old_id;

  UPDATE public.races r SET id = m.new_id FROM public.race_id_redirects m WHERE r.id = m.old_id;

  FOREACH fk_entry IN ARRAY saved_fks LOOP
    fk_table := split_part(fk_entry, E'\n', 1);
    fk_name := split_part(fk_entry, E'\n', 2);
    EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I %s', fk_table, fk_name, split_part(fk_entry, E'\n', 3));
  END LOOP;
END $$;

COMMIT;
