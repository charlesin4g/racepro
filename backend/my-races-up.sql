BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '10s';
-- 阶段 01：个人赛事（我的赛事）服务端化，按跑者账号保存，仅本人可见，替代浏览器 localStorage。
-- race_id 直接取自赛事广场的赛事 id，不做存在性校验、不建外键（与 race_results / race_photos 同口径）。
-- 组别保存为 JSON 字符串数组（实际参加组别 code），由服务端校验为字符串数组并去重。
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
COMMIT;
