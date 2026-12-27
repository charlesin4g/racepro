BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '10s';
CREATE TABLE IF NOT EXISTS public.racepro_profiles (
  user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  nickname text NOT NULL DEFAULT '' CHECK (char_length(nickname) <= 32),
  avatar text NOT NULL DEFAULT '' CHECK (char_length(avatar) <= 400000),
  real_name text NOT NULL DEFAULT '' CHECK (char_length(real_name) <= 50),
  phone text NOT NULL DEFAULT '' CHECK (char_length(phone) <= 20),
  gender text NOT NULL DEFAULT '' CHECK (gender IN ('', 'male', 'female', 'other')),
  age smallint CHECK (age IS NULL OR (age BETWEEN 1 AND 120)),
  height smallint CHECK (height IS NULL OR (height BETWEEN 100 AND 250)),
  id_card text NOT NULL DEFAULT '' CHECK (char_length(id_card) <= 18),
  address text NOT NULL DEFAULT '' CHECK (char_length(address) <= 200),
  emergency_contact_name text NOT NULL DEFAULT '' CHECK (char_length(emergency_contact_name) <= 50),
  emergency_contact_phone text NOT NULL DEFAULT '' CHECK (char_length(emergency_contact_phone) <= 20),
  itra_id text NOT NULL DEFAULT '' CHECK (itra_id = '' OR itra_id ~ '^[A-Za-z0-9-]{1,50}$'),
  itra_index smallint CHECK (itra_index IS NULL OR (itra_index BETWEEN 0 AND 1000)),
  itra_performance_score numeric(6,2) CHECK (itra_performance_score IS NULL OR (itra_performance_score BETWEEN 0 AND 1000)),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.racepro_profiles
  ADD COLUMN IF NOT EXISTS real_name text NOT NULL DEFAULT '' CHECK (char_length(real_name) <= 50),
  ADD COLUMN IF NOT EXISTS phone text NOT NULL DEFAULT '' CHECK (char_length(phone) <= 20),
  ADD COLUMN IF NOT EXISTS gender text NOT NULL DEFAULT '' CHECK (gender IN ('', 'male', 'female', 'other')),
  ADD COLUMN IF NOT EXISTS age smallint CHECK (age IS NULL OR (age BETWEEN 1 AND 120)),
  ADD COLUMN IF NOT EXISTS height smallint CHECK (height IS NULL OR (height BETWEEN 100 AND 250)),
  ADD COLUMN IF NOT EXISTS id_card text NOT NULL DEFAULT '' CHECK (char_length(id_card) <= 18),
  ADD COLUMN IF NOT EXISTS address text NOT NULL DEFAULT '' CHECK (char_length(address) <= 200),
  ADD COLUMN IF NOT EXISTS emergency_contact_name text NOT NULL DEFAULT '' CHECK (char_length(emergency_contact_name) <= 50),
  ADD COLUMN IF NOT EXISTS emergency_contact_phone text NOT NULL DEFAULT '' CHECK (char_length(emergency_contact_phone) <= 20),
  ADD COLUMN IF NOT EXISTS itra_id text NOT NULL DEFAULT '' CHECK (itra_id = '' OR itra_id ~ '^[A-Za-z0-9-]{1,50}$'),
  ADD COLUMN IF NOT EXISTS itra_index smallint CHECK (itra_index IS NULL OR (itra_index BETWEEN 0 AND 1000)),
  ADD COLUMN IF NOT EXISTS itra_performance_score numeric(6,2) CHECK (itra_performance_score IS NULL OR (itra_performance_score BETWEEN 0 AND 1000));
-- 幂等放宽线上旧表 itra_id 的检查约束（不改动已有数据）。
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.racepro_profiles'::regclass
      AND conname = 'racepro_profiles_itra_id_check'
      AND pg_get_constraintdef(oid) NOT LIKE '%[A-Za-z0-9-]%'
  ) THEN
    ALTER TABLE public.racepro_profiles DROP CONSTRAINT racepro_profiles_itra_id_check;
    ALTER TABLE public.racepro_profiles ADD CONSTRAINT racepro_profiles_itra_id_check
      CHECK (itra_id = '' OR itra_id ~ '^[A-Za-z0-9-]{1,50}$');
  END IF;
END $$;
COMMIT;
