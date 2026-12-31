-- Read-only check before 0003_daily_routines.sql runs on the hosted project. Changes nothing.
-- Raises an error, which stops the apply workflow, if one of its names is taken, if 0001 and 0002 are not in place, or if
-- the role that would own its two definer functions could not do their work under forced row level security.
BEGIN TRANSACTION READ ONLY;
DO $$
DECLARE
  reserved text[] := ARRAY['save_choice','daily_blocks','daily_pauses','daily_items','daily_compounds','daily_placements','daily_types','daily_logs'];
  taken text;
BEGIN
  SELECT pg_catalog.string_agg(c.relname, ', ' ORDER BY c.relname) INTO taken
    FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relname = ANY (reserved);
  IF taken IS NOT NULL THEN RAISE EXCEPTION 'Routine sync names already exist in public: %', taken; END IF;
  SELECT pg_catalog.string_agg(p.proname, ', ' ORDER BY p.proname) INTO taken
    FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname IN ('save_choose','sync_push_routines','routine_sync_guard','routine_sync_purge','routine_log_in_range','routine_left');
  IF taken IS NOT NULL THEN RAISE EXCEPTION 'Routine sync functions already exist in public: %', taken; END IF;
  IF pg_catalog.to_regclass('public.purges') IS NULL OR pg_catalog.to_regclass('public.row_sync_seq') IS NULL
     OR pg_catalog.to_regprocedure('public.sync_purge_range(uuid,date,date,bigint,text)') IS NULL THEN
    RAISE EXCEPTION 'Row-sync 0001 and 0002 are not in place';
  END IF;
  IF NOT (SELECT rolsuper OR rolbypassrls FROM pg_catalog.pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'The applying role needs BYPASSRLS: turning saving off and deleting a date range run with its rights';
  END IF;
  RAISE NOTICE 'Routine sync pre-check passed.';
END $$;
ROLLBACK;
