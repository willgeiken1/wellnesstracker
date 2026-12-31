-- Read-only check after 0003_daily_routines.sql ran on the hosted project. Changes nothing.
-- Raises an error unless every table is owner-only with its guard, nobody can write the answer or delete rows directly,
-- the functions have the right callers and rights, and the date-range trigger is on.
BEGIN TRANSACTION READ ONLY;
DO $$
DECLARE
  tables text[] := ARRAY['daily_blocks','daily_pauses','daily_items','daily_compounds','daily_placements','daily_types','daily_logs'];
  t text; rel regclass; privilege text; fn record;
BEGIN
  FOREACH t IN ARRAY tables || ARRAY['save_choice'] LOOP
    rel := pg_catalog.to_regclass('public.' || t);
    IF rel IS NULL THEN RAISE EXCEPTION 'Missing routine table %', t; END IF;
    IF NOT (SELECT relrowsecurity AND relforcerowsecurity FROM pg_catalog.pg_class WHERE oid = rel) THEN
      RAISE EXCEPTION 'Row level security is not forced on %', t;
    END IF;
    IF (SELECT pg_catalog.count(*) FROM pg_catalog.pg_policies WHERE schemaname = 'public' AND tablename = t) <> 1 THEN
      RAISE EXCEPTION 'Expected exactly one owner policy on %', t;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint WHERE conrelid = rel AND contype = 'f'
                    AND confrelid = 'auth.users'::regclass AND confdeltype = 'c') THEN
      RAISE EXCEPTION 'Deleting the account would not clear %', t;
    END IF;
    FOREACH privilege IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE'] LOOP
      IF pg_catalog.has_table_privilege('anon', rel, privilege) THEN RAISE EXCEPTION 'anon has % on %', privilege, t; END IF;
      IF pg_catalog.has_table_privilege('authenticated', rel, privilege)
         <> (privilege = 'SELECT' OR (privilege IN ('INSERT','UPDATE') AND t <> 'save_choice')) THEN
        RAISE EXCEPTION 'authenticated has the wrong % right on %', privilege, t;
      END IF;
    END LOOP;
    IF t <> 'save_choice' THEN
      IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger WHERE tgrelid = rel AND tgenabled = 'O' AND NOT tgisinternal
                      AND tgfoid = 'public.routine_sync_guard()'::regprocedure) THEN
        RAISE EXCEPTION 'Guard trigger missing or disabled on %', t;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_indexes WHERE schemaname = 'public' AND tablename = t
                      AND indexdef LIKE '%(owner_id, server_seq)%') THEN
        RAISE EXCEPTION 'Cursor index (owner_id, server_seq) missing on %', t;
      END IF;
    END IF;
  END LOOP;
  FOR fn IN SELECT * FROM (VALUES
      ('public.save_choose(boolean,integer)', true, true), ('public.sync_push_routines(jsonb,bigint)', true, false),
      ('public.routine_log_in_range(text,bigint,text,text,text)', true, false),
      ('public.routine_left(double precision,double precision)', true, false),
      ('public.routine_sync_guard()', false, false), ('public.routine_sync_purge()', false, true)) AS f(name, callable, definer) LOOP
    IF pg_catalog.to_regprocedure(fn.name) IS NULL THEN RAISE EXCEPTION 'Missing function %', fn.name; END IF;
    IF pg_catalog.has_function_privilege('anon', fn.name, 'EXECUTE') THEN RAISE EXCEPTION 'anon can run %', fn.name; END IF;
    IF pg_catalog.has_function_privilege('authenticated', fn.name, 'EXECUTE') <> fn.callable THEN
      RAISE EXCEPTION 'authenticated has the wrong right to run %', fn.name;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_roles r ON r.oid = p.proowner
                    WHERE p.oid = fn.name::regprocedure AND p.prosecdef = fn.definer AND 'search_path=""' = ANY (p.proconfig)
                      AND (NOT fn.definer OR r.rolsuper OR r.rolbypassrls)) THEN
      RAISE EXCEPTION 'Wrong rights, search path or owner on %', fn.name;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger WHERE tgrelid = 'public.purges'::regclass AND tgenabled = 'O'
                  AND tgfoid = 'public.routine_sync_purge()'::regprocedure AND NOT tgisinternal) THEN
    RAISE EXCEPTION 'Deleting a date range would not reach routine check-offs';
  END IF;
  RAISE NOTICE 'Routine sync verify passed.';
END $$;
SELECT 'Routine sync verify passed' AS result;
ROLLBACK;
