BEGIN;
-- lock_timeout 保持 2s：拿不到锁时快速失败回滚，不长时间阻塞线上读写。
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '10s';

-- 回滚赛事刷新请求：删除请求表（幂等，表不存在时跳过）。
DROP TABLE IF EXISTS public.race_refresh_requests;

COMMIT;
