-- Removes everything 0003 added, in one transaction, and touches nothing else. This ERASES every account's routines on the
-- server; phones keep their own copies. Turn the app's switch off first. No CASCADE: an unexpected dependency stops it.
-- It is for undoing 0003 before anybody uses it. Once somebody has said yes it stops, because the account may hold the only
-- copy (a lost phone): then turn the app's switch off instead, which loses nothing, and fix forward. To erase all the same,
-- with Will's yes for exactly that, run SET row_sync.erase_routines = 'yes' first in the same session.
BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE public.save_choice IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.save_choice WHERE is_on) AND COALESCE(pg_catalog.current_setting('row_sync.erase_routines', true), '') <> 'yes' THEN
    RAISE EXCEPTION 'Somebody keeps routines in their account: rolling back would erase them';
  END IF;
END $$;
DROP TRIGGER routine_sync_purge ON public.purges;
DROP FUNCTION public.routine_sync_purge();
DROP FUNCTION public.save_choose(boolean,integer);
DROP FUNCTION public.sync_push_routines(jsonb,bigint);
DROP TABLE public.daily_blocks, public.daily_pauses, public.daily_items, public.daily_compounds, public.daily_placements, public.daily_types, public.daily_logs;
DROP FUNCTION public.routine_sync_guard();
DROP FUNCTION public.routine_log_in_range(text,bigint,text,text,text);
DROP FUNCTION public.routine_left(double precision,double precision);
DROP TABLE public.save_choice;
COMMIT;
