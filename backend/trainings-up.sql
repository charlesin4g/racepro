BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '10s';
-- 训练管理（阶段 03 首版）：仅手动打卡，按账号保存，仅本人可见。
-- 首版字段契约（Q5）：日期、类型（跑/越野/力量/休息）、距离 km、时长 min、爬升 m、RPE 1–10、备注。
CREATE TABLE IF NOT EXISTS public.race_trainings (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  training_date date NOT NULL,
  training_type text NOT NULL CHECK (training_type IN ('run','trail','strength','rest')),
  distance_km numeric(7,2) CHECK (distance_km IS NULL OR (distance_km >= 0 AND distance_km <= 1000)),
  duration_min integer CHECK (duration_min IS NULL OR (duration_min >= 0 AND duration_min <= 10000)),
  elevation_gain_m integer CHECK (elevation_gain_m IS NULL OR (elevation_gain_m >= 0 AND elevation_gain_m <= 50000)),
  rpe integer CHECK (rpe IS NULL OR (rpe >= 1 AND rpe <= 10)),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- 幂等升级：旧库存在同名表时补齐列。
ALTER TABLE public.race_trainings
  ADD COLUMN IF NOT EXISTS distance_km numeric(7,2),
  ADD COLUMN IF NOT EXISTS duration_min integer,
  ADD COLUMN IF NOT EXISTS elevation_gain_m integer,
  ADD COLUMN IF NOT EXISTS rpe integer,
  ADD COLUMN IF NOT EXISTS notes text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX IF NOT EXISTS race_trainings_user_date_idx
  ON public.race_trainings(user_id, training_date DESC, created_at DESC);
COMMIT;
