BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '10s';
DROP TABLE IF EXISTS public.admin_audit_log;
DROP TABLE IF EXISTS public.auth_attempts;
DROP TABLE IF EXISTS public.user_sessions;
ALTER TABLE public.users DROP COLUMN IF EXISTS must_change_password;
ALTER TABLE public.users DROP COLUMN IF EXISTS created_at;
COMMIT;
