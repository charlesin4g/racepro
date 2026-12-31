BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '10s';
-- 赛事口碑：跑者完赛后的评分与心得（每人每赛事一条，可改可删），
-- 先发后审，管理端可隐藏/恢复；与管理员推荐星级（race_editor.recommendation_stars）互不影响。
CREATE TABLE IF NOT EXISTS public.race_reviews (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  race_id text NOT NULL REFERENCES public.races(id) ON DELETE CASCADE,
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  content text NOT NULL DEFAULT '' CHECK (char_length(content) <= 1000),
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('published','hidden')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT race_reviews_user_race_key UNIQUE (user_id, race_id)
);
CREATE INDEX IF NOT EXISTS race_reviews_race_status_idx ON public.race_reviews(race_id, status, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS race_reviews_user_idx ON public.race_reviews(user_id, updated_at DESC);
COMMIT;
