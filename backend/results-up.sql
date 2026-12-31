BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '10s';
CREATE TABLE IF NOT EXISTS public.race_results (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  race_id text,  -- 可选关联赛事 id，不做存在性校验，不建外键（前端暂无赛事选择入口，允许任意文本）
  race_name text NOT NULL CHECK (char_length(race_name) <= 100),
  event_date date,
  group_name text NOT NULL DEFAULT '' CHECK (char_length(group_name) <= 50),
  bib_no text NOT NULL DEFAULT '' CHECK (char_length(bib_no) <= 20),
  finish_time interval,  -- 历史遗留字段：保留兼容，写入时与 net_time 同步
  gun_time interval,     -- 枪声成绩
  net_time interval,     -- 净成绩（历史 finish_time 回填至此）
  race_type text CHECK (race_type IS NULL OR race_type IN ('trail','marathon')),
  standard_group text CHECK (standard_group IS NULL OR standard_group IN ('5','10','半马','全马','50','100','其他')),
  net_distance_km numeric(8,2) CHECK (net_distance_km IS NULL OR (net_distance_km > 0 AND net_distance_km <= 1000)),
  elevation_gain_m numeric(8,1) CHECK (elevation_gain_m IS NULL OR (elevation_gain_m >= 0 AND elevation_gain_m <= 50000)),
  elevation_loss_m numeric(8,1) CHECK (elevation_loss_m IS NULL OR (elevation_loss_m >= 0 AND elevation_loss_m <= 50000)),
  track_key text CHECK (track_key IS NULL OR track_key ~ '^tracks/[0-9a-f-]+/[0-9a-f-]+\.gpx$'),
  track_name text NOT NULL DEFAULT '' CHECK (char_length(track_name) <= 200),
  itra_score integer CHECK (itra_score IS NULL OR itra_score >= 0),
  rank_overall integer CHECK (rank_overall IS NULL OR rank_overall > 0),
  rank_gender integer CHECK (rank_gender IS NULL OR rank_gender > 0),
  rank_group integer CHECK (rank_group IS NULL OR rank_group > 0),
  status text NOT NULL DEFAULT 'finished' CHECK (status IN ('finished','dnf','dns','dq')),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 1000),
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','ai_import','web_import')),
  source_note text NOT NULL DEFAULT '' CHECK (char_length(source_note) <= 200),
  source_url text NOT NULL DEFAULT '' CHECK (char_length(source_url) <= 500),
  verified boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- 幂等升级：线上旧表会被 CREATE TABLE IF NOT EXISTS 跳过，逐列补齐并回填历史完赛时间。
ALTER TABLE public.race_results
  ADD COLUMN IF NOT EXISTS race_id text,
  ADD COLUMN IF NOT EXISTS gun_time interval,
  ADD COLUMN IF NOT EXISTS net_time interval,
  ADD COLUMN IF NOT EXISTS race_type text,
  ADD COLUMN IF NOT EXISTS standard_group text,
  ADD COLUMN IF NOT EXISTS net_distance_km numeric(8,2),
  ADD COLUMN IF NOT EXISTS elevation_gain_m numeric(8,1),
  ADD COLUMN IF NOT EXISTS elevation_loss_m numeric(8,1),
  ADD COLUMN IF NOT EXISTS track_key text,
  ADD COLUMN IF NOT EXISTS track_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS itra_score integer,
  ADD COLUMN IF NOT EXISTS rank_overall_gun integer,
  ADD COLUMN IF NOT EXISTS rank_overall_net integer,
  ADD COLUMN IF NOT EXISTS rank_gender_gun integer,
  ADD COLUMN IF NOT EXISTS rank_gender_net integer,
  ADD COLUMN IF NOT EXISTS total_overall integer,
  ADD COLUMN IF NOT EXISTS total_gender integer,
  ADD COLUMN IF NOT EXISTS total_group integer,
  ADD COLUMN IF NOT EXISTS source_url text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS verified boolean NOT NULL DEFAULT false;
DO $$
DECLARE
  old_source_check record;
BEGIN
  -- 成绩来源（阶段 04-B）：旧约束只允许 manual/ai_import，统一替换为允许 web_import 的版本。
  -- 旧表由行内 CHECK 自动命名为 race_results_source_check；这里按定义识别所有缺少 web_import 的旧来源约束，
  -- 先删除再重建，重复执行保持幂等。
  FOR old_source_check IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.race_results'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%''manual''%'
      AND pg_get_constraintdef(oid) LIKE '%''ai_import''%'
      AND pg_get_constraintdef(oid) NOT LIKE '%''web_import''%'
  LOOP
    EXECUTE format('ALTER TABLE public.race_results DROP CONSTRAINT %I', old_source_check.conname);
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.race_results'::regclass AND conname = 'race_results_source_check') THEN
    ALTER TABLE public.race_results ADD CONSTRAINT race_results_source_check
      CHECK (source IN ('manual','ai_import','web_import'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.race_results'::regclass AND conname = 'race_results_source_url_check') THEN
    ALTER TABLE public.race_results ADD CONSTRAINT race_results_source_url_check
      CHECK (char_length(source_url) <= 500);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.race_results'::regclass AND conname = 'race_results_race_type_check') THEN
    ALTER TABLE public.race_results ADD CONSTRAINT race_results_race_type_check
      CHECK (race_type IS NULL OR race_type IN ('trail','marathon'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.race_results'::regclass AND conname = 'race_results_standard_group_check') THEN
    ALTER TABLE public.race_results ADD CONSTRAINT race_results_standard_group_check
      CHECK (standard_group IS NULL OR standard_group IN ('5','10','半马','全马','50','100','其他'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.race_results'::regclass AND conname = 'race_results_net_distance_km_check') THEN
    ALTER TABLE public.race_results ADD CONSTRAINT race_results_net_distance_km_check
      CHECK (net_distance_km IS NULL OR (net_distance_km > 0 AND net_distance_km <= 1000));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.race_results'::regclass AND conname = 'race_results_elevation_gain_m_check') THEN
    ALTER TABLE public.race_results ADD CONSTRAINT race_results_elevation_gain_m_check
      CHECK (elevation_gain_m IS NULL OR (elevation_gain_m >= 0 AND elevation_gain_m <= 50000));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.race_results'::regclass AND conname = 'race_results_elevation_loss_m_check') THEN
    ALTER TABLE public.race_results ADD CONSTRAINT race_results_elevation_loss_m_check
      CHECK (elevation_loss_m IS NULL OR (elevation_loss_m >= 0 AND elevation_loss_m <= 50000));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.race_results'::regclass AND conname = 'race_results_track_key_check') THEN
    ALTER TABLE public.race_results ADD CONSTRAINT race_results_track_key_check
      CHECK (track_key IS NULL OR track_key ~ '^tracks/[0-9a-f-]+/[0-9a-f-]+\.gpx$');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.race_results'::regclass AND conname = 'race_results_track_name_check') THEN
    ALTER TABLE public.race_results ADD CONSTRAINT race_results_track_name_check
      CHECK (char_length(track_name) <= 200);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.race_results'::regclass AND conname = 'race_results_itra_score_check') THEN
    ALTER TABLE public.race_results ADD CONSTRAINT race_results_itra_score_check
      CHECK (itra_score IS NULL OR itra_score >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.race_results'::regclass AND conname = 'race_results_rank_overall_gun_check') THEN
    ALTER TABLE public.race_results ADD CONSTRAINT race_results_rank_overall_gun_check CHECK (rank_overall_gun IS NULL OR rank_overall_gun > 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.race_results'::regclass AND conname = 'race_results_rank_overall_net_check') THEN
    ALTER TABLE public.race_results ADD CONSTRAINT race_results_rank_overall_net_check CHECK (rank_overall_net IS NULL OR rank_overall_net > 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.race_results'::regclass AND conname = 'race_results_rank_gender_gun_check') THEN
    ALTER TABLE public.race_results ADD CONSTRAINT race_results_rank_gender_gun_check CHECK (rank_gender_gun IS NULL OR rank_gender_gun > 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.race_results'::regclass AND conname = 'race_results_rank_gender_net_check') THEN
    ALTER TABLE public.race_results ADD CONSTRAINT race_results_rank_gender_net_check CHECK (rank_gender_net IS NULL OR rank_gender_net > 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.race_results'::regclass AND conname = 'race_results_total_overall_check') THEN
    ALTER TABLE public.race_results ADD CONSTRAINT race_results_total_overall_check CHECK (total_overall IS NULL OR total_overall > 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.race_results'::regclass AND conname = 'race_results_total_gender_check') THEN
    ALTER TABLE public.race_results ADD CONSTRAINT race_results_total_gender_check CHECK (total_gender IS NULL OR total_gender > 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.race_results'::regclass AND conname = 'race_results_total_group_check') THEN
    ALTER TABLE public.race_results ADD CONSTRAINT race_results_total_group_check CHECK (total_group IS NULL OR total_group > 0);
  END IF;
END $$;
-- 旧名次代表净名次，越野赛仍使用原有字段。
UPDATE public.race_results SET rank_overall_net = rank_overall
  WHERE race_type IS DISTINCT FROM 'trail' AND rank_overall_net IS NULL AND rank_overall IS NOT NULL;
UPDATE public.race_results SET rank_gender_net = rank_gender
  WHERE race_type IS DISTINCT FROM 'trail' AND rank_gender_net IS NULL AND rank_gender IS NOT NULL;
-- 历史 finish_time 归到净成绩 net_time；gun_time 保持空，不凭空编造枪声成绩。
UPDATE public.race_results SET net_time = finish_time
  WHERE net_time IS NULL AND finish_time IS NOT NULL;
CREATE INDEX IF NOT EXISTS race_results_user_idx
  ON public.race_results(user_id, event_date DESC NULLS LAST, created_at DESC);
-- 同一用户在同一赛事下只允许一条个人成绩；race_id 为空（未关联赛事）的记录不受限制。
-- 历史数据若已存在重复的 (user_id, race_id)：不删除、不合并、不跳过重复行，而是在同一
-- 事务中抛异常回滚（唯一索引不会创建，前面的改动也一并回滚），由人工决定处理方式。
DO $$
DECLARE
  duplicate_groups integer;
BEGIN
  IF to_regclass('public.race_results_user_race_unique_idx') IS NULL THEN
    SELECT count(*) INTO duplicate_groups
    FROM (
      SELECT 1
      FROM public.race_results
      WHERE race_id IS NOT NULL AND race_id <> ''
      GROUP BY user_id, race_id
      HAVING count(*) > 1
    ) duplicated;
    IF duplicate_groups > 0 THEN
      RAISE EXCEPTION 'race_results 存在 % 组重复的 (user_id, race_id) 历史成绩；唯一索引 race_results_user_race_unique_idx 未创建，本次迁移已整体回滚且未修改或删除任何数据。请人工确认如何处理这些重复成绩后重新执行迁移。', duplicate_groups;
    END IF;
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS race_results_user_race_unique_idx
  ON public.race_results(user_id, race_id)
  WHERE race_id IS NOT NULL AND race_id <> '';
COMMIT;
