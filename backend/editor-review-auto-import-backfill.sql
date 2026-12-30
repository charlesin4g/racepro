-- One-time backfill for records created before editor-review-auto-import.sql's
-- trigger existed. Do NOT add this file to the automatic deployment migration
-- list: it changes business rows and should only be run as a reviewed,
-- one-time maintenance task.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '10s';

UPDATE public.race_editor AS e
SET review_status = 'auto_fetched',
    version = version + 1
FROM public.races AS r
WHERE r.id = e.race_id
  AND r.source_name = '每日赛事检索(补录)'
  AND e.review_status = 'unreviewed';

COMMIT;
