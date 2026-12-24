BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '10s';
-- Role-based accounts: usernames are globally unique case-insensitively across
-- admin and runners. The admin account remains provisioned only from this host.
CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower_key ON public.users (lower(username));
COMMIT;
