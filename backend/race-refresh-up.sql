BEGIN;
-- lock_timeout 保持 2s：拿不到锁时快速失败回滚，不长时间阻塞线上读写。
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '10s';

-- 赛事详情「用 AI 重新抓取」刷新请求：
-- 管理端创建请求 → 外部抓取执行器（AI 导入 key）回填候选 → 管理员确认覆盖（apply）或取消（dismiss）。
-- 幂等：可重复执行（表与索引均使用 IF NOT EXISTS）。
CREATE TABLE IF NOT EXISTS public.race_refresh_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  race_id text NOT NULL REFERENCES public.races(id) ON DELETE CASCADE,
  requested_by text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending',
  payload jsonb,
  source_name text NOT NULL DEFAULT '',
  source_url text NOT NULL DEFAULT '',
  error text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  applied_at timestamptz,
  CONSTRAINT race_refresh_requests_status_check
    CHECK (status IN ('pending','ready','applied','dismissed','failed'))
);

CREATE INDEX IF NOT EXISTS race_refresh_requests_race_status_idx
  ON public.race_refresh_requests (race_id, status);

-- 同一赛事同时最多只有一个进行中（pending）或待确认（ready）请求；
-- applied / dismissed / failed 后释放唯一槽位，允许再次发起刷新。
CREATE UNIQUE INDEX IF NOT EXISTS race_refresh_requests_active_idx
  ON public.race_refresh_requests (race_id) WHERE status IN ('pending','ready');

COMMIT;
