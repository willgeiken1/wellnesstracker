-- Removes everything 0003 added, in one transaction, and touches nothing else. This ERASES every account's routines on the
-- server; phones keep their own copies. Turn the app's switch off first. No CASCADE: an unexpected dependency stops it.
BEGIN;
SET LOCAL lock_timeout = '5s';
DROP TRIGGER routine_sync_purge ON public.purges;
DROP FUNCTION public.routine_sync_purge();
DROP FUNCTION public.save_choose(boolean,integer);
DROP FUNCTION public.sync_push_routines(jsonb);
DROP TABLE public.daily_blocks, public.daily_pauses, public.daily_items, public.daily_compounds, public.daily_placements, public.daily_types, public.daily_logs;
DROP FUNCTION public.routine_sync_guard();
DROP FUNCTION public.routine_log_in_range(text,bigint,text,text,text);
DROP TABLE public.save_choice;
COMMIT;
