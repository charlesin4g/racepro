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

CREATE OR REPLACE FUNCTION public.racepro_mark_daily_search_auto_fetched()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.races AS r
    WHERE r.id = NEW.race_id
      AND r.source_name = '每日赛事检索(补录)'
  ) THEN
    NEW.review_status := 'auto_fetched';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS racepro_daily_search_auto_fetched ON public.race_editor;
CREATE TRIGGER racepro_daily_search_auto_fetched
  BEFORE INSERT ON public.race_editor
  FOR EACH ROW
  EXECUTE FUNCTION public.racepro_mark_daily_search_auto_fetched();

COMMIT;
