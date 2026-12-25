BEGIN;
LOCK TABLE public.race_photos IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT FROM public.race_photos) THEN
    RAISE EXCEPTION 'Refusing rollback of nonempty race_photos';
  END IF;
END $$;
DROP TABLE public.race_photos;
COMMIT;
