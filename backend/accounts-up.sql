BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '10s';
-- 账号体系补完：会话持久化（只存 sha256(token) 与密码指纹，不存明文）、
-- 限流持久化（登录/注册/评价）与管理员审计日志。
-- 所有语句幂等，可重复执行；生产库已存在部分对象时仅补齐缺失列/索引。
CREATE TABLE IF NOT EXISTS public.user_sessions (
  token_hash bytea PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- password_stamp = sha256(users.password_hash 文本)：校验会话时重算比对，
-- 直接改密或管理员重置后旧会话立即失效（即使未删除会话行）。
ALTER TABLE public.user_sessions ADD COLUMN IF NOT EXISTS password_stamp bytea;
CREATE INDEX IF NOT EXISTS user_sessions_user_idx ON public.user_sessions(user_id);
CREATE INDEX IF NOT EXISTS user_sessions_expires_idx ON public.user_sessions(expires_at);
-- 限流记录：kind ∈ login / register / review（review 供口碑评价按用户限频复用）。
CREATE TABLE IF NOT EXISTS public.auth_attempts (
  kind text NOT NULL CHECK (kind IN ('login','register','review')),
  key text NOT NULL,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS auth_attempts_kind_key_at_idx ON public.auth_attempts(kind, key, at DESC);
-- 强制改密标记：管理员重置跑者密码后置 true，跑者自助改密后置 false。
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
-- 管理操作审计：密码重置、评价隐藏/恢复。
CREATE TABLE IF NOT EXISTS public.admin_audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor text NOT NULL,
  action text NOT NULL,
  target_user_id uuid,
  target_username text,
  detail jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS admin_audit_log_created_idx ON public.admin_audit_log(created_at DESC, id DESC);
COMMIT;
