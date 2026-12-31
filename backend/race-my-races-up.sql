BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '10s';
-- 阶段 01：个人赛事（我的赛事）服务端化，按跑者账号保存，仅本人可见，替代浏览器 localStorage。
-- 生产库已存在空的 public.race_my_races 表；这里全部使用 IF NOT EXISTS，不 DROP/重建，也不改动已有列。
-- race_id 直接取自赛事广场的赛事 id，不做存在性校验、不建外键（与 race_results / race_photos 同口径）。
-- selected_groups 保存为 JSON 字符串数组（实际参加组别名称），由服务端校验、去空白、去重、保序。
CREATE TABLE IF NOT EXISTS public.race_my_races (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  race_id text NOT NULL CHECK (char_length(race_id) > 0 AND char_length(race_id) <= 200),
  selected_groups jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(selected_groups) = 'array'),
  added_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS race_my_races_user_race_idx
  ON public.race_my_races(user_id, race_id);
CREATE INDEX IF NOT EXISTS race_my_races_user_idx
  ON public.race_my_races(user_id, added_at DESC);
-- 本地数据迁移完成标记：账号维度，桌面端与移动端共用同一标记，仅用于「不再重复提示迁移」。
CREATE TABLE IF NOT EXISTS public.race_user_migrations (
  user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  migrated_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;
