BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '10s';
-- 赛事照片（个人相册）：仅登录用户为「我的赛事」里的某场比赛上传，本人可见、本人可删。
-- race_id 来自浏览器本地「我的赛事」记录，可能是任意文本，不做存在性校验、不建外键（与 race_results.race_id 同口径）。
CREATE TABLE IF NOT EXISTS public.race_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  race_id text NOT NULL CHECK (char_length(race_id) <= 200),
  object_key text NOT NULL CHECK (object_key ~ '^photos/[0-9a-f-]+/[0-9a-f-]+\.(png|jpg|webp|gif)$'),
  content_type text NOT NULL CHECK (content_type IN ('image/png','image/jpeg','image/webp','image/gif')),
  byte_size integer NOT NULL CHECK (byte_size > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS race_photos_user_race_idx
  ON public.race_photos(user_id, race_id, created_at DESC);
COMMIT;
