BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '10s';
CREATE TABLE IF NOT EXISTS public.racepro_profiles (
  user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  nickname text NOT NULL DEFAULT '' CHECK (char_length(nickname) <= 32),
  avatar text NOT NULL DEFAULT '' CHECK (char_length(avatar) <= 400000),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;
