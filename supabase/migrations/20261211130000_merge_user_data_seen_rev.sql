-- Merge before writing in merge_user_data.
-- The server merges only machine notes, the home layout, Routines, meals and
-- cardio. Everything else in the blob (workouts, measurements, goals,
-- check-ins, weigh-ins, settings) is replaced by the caller's copy, so a
-- phone that hadn't pulled since another phone saved could drop that save.
-- The web app already merges every part of the blob when it pulls
-- (mergeRemote in logger/js/shared/cloud.js). So each write now bumps
-- serverRev, and a caller that sends seenRev (the serverRev it last merged)
-- other than the stored one gets { conflict: true, data: <stored> } back and
-- nothing is written. Other, not just lower: a copy written without a bump
-- (an older path) must not leave the check blind. It merges that copy and pushes again. A caller that
-- sends no seenRev (an older app, or a restored backup that replaces
-- everything) writes as before. seenRev is never stored.
-- Fails until 20261211120000_merge_food_cardio_entries.sql has run, so it is
-- never recorded as applied without taking effect. Safe to run more than once.

do $migrate$
begin
  if to_regprocedure('public.merge_food_cardio(jsonb, jsonb)') is null then
    raise exception '20261211130000 needs 20261211120000_merge_food_cardio_entries.sql first';
  end if;
  execute $migration$
create or replace function public.merge_user_data(p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  existing jsonb;
  incoming jsonb;
  stored jsonb;
  merged jsonb := '{}'::jsonb;
  result jsonb;
  key text;
  val jsonb;
  norm jsonb;
  cur jsonb;
  now_ms numeric;
  picked jsonb;
  incoming_layout jsonb;
  stored_layout jsonb;
  incoming_routines jsonb;
  stored_routines jsonb;
  stored_rev numeric;
  seen jsonb;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'bad data';
  end if;

  insert into public.user_data (user_id, data)
  values (uid, '{}'::jsonb)
  on conflict (user_id) do nothing;

  select data into existing
  from public.user_data
  where user_id = uid
  for update;

  if existing is null or jsonb_typeof(existing) <> 'object' then
    existing := '{}'::jsonb;
  end if;

  -- A caller that says which copy it last saw, and hasn't seen the stored
  -- one, gets the stored copy back to merge first. Nothing is written.
  stored_rev := case when jsonb_typeof(existing->'serverRev') = 'number' then (existing->>'serverRev')::numeric else 0 end;
  seen := p_data->'seenRev';
  if jsonb_typeof(seen) = 'number' and stored_rev <> (seen)::numeric then
    return jsonb_build_object('conflict', true, 'data', existing);
  end if;

  incoming := p_data->'machineNotes';
  stored := existing->'machineNotes';
  if incoming is null or jsonb_typeof(incoming) <> 'object' then
    incoming := '{}'::jsonb;
  end if;
  if stored is null or jsonb_typeof(stored) <> 'object' then
    stored := '{}'::jsonb;
  end if;

  for key, val in select * from jsonb_each(stored)
  loop
    norm := public.machine_note_record(val);
    if norm is not null then
      merged := merged || jsonb_build_object(key, norm);
    end if;
  end loop;

  for key, val in select * from jsonb_each(incoming)
  loop
    norm := public.machine_note_record(val);
    if norm is null then
      continue;
    end if;
    cur := merged->key;
    if cur is null or coalesce((norm->>'at')::numeric, 0) > coalesce((cur->>'at')::numeric, 0) then
      merged := merged || jsonb_build_object(key, norm);
    end if;
  end loop;

  result := jsonb_set(p_data, '{machineNotes}', merged, true);

  now_ms := floor(extract(epoch from clock_timestamp()) * 1000);
  incoming_layout := result->'layout';
  stored_layout := existing->'layout';
  picked := public.home_v2_pick(
    case when jsonb_typeof(stored_layout) = 'object' then stored_layout->'homeV2' else null end,
    case when jsonb_typeof(incoming_layout) = 'object' then incoming_layout->'homeV2' else null end,
    now_ms
  );
  if picked is not null then
    if jsonb_typeof(incoming_layout) = 'object' then
      result := jsonb_set(result, '{layout,homeV2}', picked, true);
    else
      result := jsonb_set(result, '{layout}', jsonb_build_object('homeV2', picked), true);
    end if;
  end if;

  incoming_routines := result->'dailyRoutines';
  stored_routines := existing->'dailyRoutines';
  -- Omitted dailyRoutines keeps the stored object.
  if not (result ? 'dailyRoutines') then
    if jsonb_typeof(stored_routines) = 'object' then
      result := jsonb_set(result, '{dailyRoutines}', stored_routines, true);
    end if;
  -- JSON null dailyRoutines keeps the stored object.
  elsif jsonb_typeof(incoming_routines) = 'null' then
    if jsonb_typeof(stored_routines) = 'object' then
      result := jsonb_set(result, '{dailyRoutines}', stored_routines, true);
    end if;
  elsif jsonb_typeof(incoming_routines) = 'object' then
    result := jsonb_set(result, '{dailyRoutines}', public.daily_routines_merge(
      case when jsonb_typeof(stored_routines) = 'object' then stored_routines else null end,
      incoming_routines,
      now_ms
    ), true);
  -- Any other value (array, string, number, boolean) keeps the stored object.
  elsif jsonb_typeof(stored_routines) = 'object' then
    result := jsonb_set(result, '{dailyRoutines}', stored_routines, true);
  else
    result := result - 'dailyRoutines';
  end if;

  if jsonb_typeof(result->'dailyRoutines') = 'object' then
    result := jsonb_set(
      result,
      '{dailyRoutines}',
      public.daily_routines_apply_purges(result->'dailyRoutines', result->'purges', now_ms),
      true
    );
  end if;

  -- Meals and cardio merge entry by entry: the newer edit of each wins.
  result := public.merge_food_cardio(existing, result);
  result := (result - 'seenRev' - 'conflict') || jsonb_build_object('serverRev', stored_rev + 1);

  update public.user_data
  set data = result,
      updated_at = now()
  where user_id = uid;

  return result;
end;
$$;

revoke all on function public.merge_user_data(jsonb) from public, anon, authenticated;
grant execute on function public.merge_user_data(jsonb) to authenticated;
$migration$;
end
$migrate$;
