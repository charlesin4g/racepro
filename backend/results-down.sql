BEGIN;
LOCK TABLE public.race_results IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT FROM public.race_results) THEN
    RAISE EXCEPTION 'Refusing rollback of nonempty race_results';
  END IF;
END $$;
DROP INDEX IF EXISTS public.race_results_user_race_unique_idx;
DROP TABLE public.race_results;
COMMIT;
