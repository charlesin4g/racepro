BEGIN;
CREATE TABLE public.race_editor (
  race_id text PRIMARY KEY REFERENCES public.races(id) ON DELETE CASCADE,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  hidden boolean NOT NULL DEFAULT false,
  organizer text,
  register_start date,
  method text,
  fee text,
  official_url text,
  source_url text,
  note text
);
COMMIT;
