BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '10s';
-- 装备管理（装备库）：每个账号维护自己的装备；训练/成绩可选关联装备（删除装备只解除关联）。
CREATE TABLE IF NOT EXISTS public.race_gear (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  brand text NOT NULL DEFAULT '' CHECK (char_length(brand) <= 60),
  model text NOT NULL DEFAULT '' CHECK (char_length(model) <= 60),
  category text NOT NULL CHECK (category IN ('running_shoe','trail_shoe','pack','headlamp','poles','apparel','other')),
  purchase_date date,
  price_cny numeric(10,2) CHECK (price_cny IS NULL OR price_cny >= 0),
  lifespan_km numeric(8,2) CHECK (lifespan_km IS NULL OR lifespan_km > 0),
  lifespan_elevation_m integer CHECK (lifespan_elevation_m IS NULL OR lifespan_elevation_m > 0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','retired')),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 500),
  photo_key text NOT NULL DEFAULT '' CHECK (photo_key = '' OR photo_key ~* '^photos/[0-9a-f-]+/[0-9a-f-]+\.(png|jpg|webp|gif)$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.race_gear ADD COLUMN IF NOT EXISTS photo_key text NOT NULL DEFAULT ''
  CHECK (photo_key = '' OR photo_key ~* '^photos/[0-9a-f-]+/[0-9a-f-]+\.(png|jpg|webp|gif)$');
CREATE INDEX IF NOT EXISTS race_gear_user_status_idx ON public.race_gear (user_id, status, created_at DESC);
-- 训练与成绩的装备关联：可空（选填），删除装备时靠 ON DELETE SET NULL 只解除关联。
ALTER TABLE public.race_trainings ADD COLUMN IF NOT EXISTS gear_id bigint REFERENCES public.race_gear(id) ON DELETE SET NULL;
ALTER TABLE public.race_results ADD COLUMN IF NOT EXISTS gear_id bigint REFERENCES public.race_gear(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS race_trainings_gear_idx ON public.race_trainings (gear_id) WHERE gear_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS race_results_gear_idx ON public.race_results (gear_id) WHERE gear_id IS NOT NULL;
-- 赛事强制装备清单勾选状态（二期）：来自公开详情文本解析，仅本人可见。
CREATE TABLE IF NOT EXISTS public.race_gear_checklist (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  race_id text NOT NULL,
  group_name text NOT NULL DEFAULT '',
  item text NOT NULL,
  checked boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS race_gear_checklist_unique_idx ON public.race_gear_checklist (user_id, race_id, group_name, item);
COMMIT;
