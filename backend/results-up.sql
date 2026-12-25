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
  finish_time interval,
  rank_overall integer CHECK (rank_overall IS NULL OR rank_overall > 0),
  rank_gender integer CHECK (rank_gender IS NULL OR rank_gender > 0),
  rank_group integer CHECK (rank_group IS NULL OR rank_group > 0),
  status text NOT NULL DEFAULT 'finished' CHECK (status IN ('finished','dnf','dns','dq')),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 1000),
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','ai_import')),
  source_note text NOT NULL DEFAULT '' CHECK (char_length(source_note) <= 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS race_results_user_idx
  ON public.race_results(user_id, event_date DESC NULLS LAST, created_at DESC);
COMMIT;
