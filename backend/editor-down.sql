BEGIN;
LOCK TABLE public.race_editor IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT FROM public.race_editor) THEN
    RAISE EXCEPTION 'Refusing rollback of nonempty race_editor';
  END IF;
END $$;
DROP TABLE public.race_editor;
COMMIT;
