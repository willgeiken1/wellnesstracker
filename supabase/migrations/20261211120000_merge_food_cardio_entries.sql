-- Merge meals and cardio entry by entry in merge_user_data.
-- Until now the caller's food and cardio replaced the stored copies whole, so
-- a phone that had not pulled since another phone edited or added a meal or
-- cardio session sent its older copy and the server dropped the other edit.
-- Each entry carries when it was last changed (mod, from the web app's save;
-- see entryEditTime in logger/js/data/state.js). food.days (per day),
-- food.saved, cardio.sessions and cardio.saved now merge by id: the newer edit
-- wins and a tie keeps the caller's, as before. Deleted ids from both sides
-- are joined and their entries dropped. targets and goalMin come from the
-- side whose food or cardio updatedAt is newer (tie: the caller's), the same
-- as mergeFood and mergeCardio in the web app. Everything else in the blob is
-- unchanged. Entries without an id stay as the caller sent them.
-- A restored backup replaces meals and cardio, deletions included: a push
-- that carries a restoreId the row has never applied keeps the caller's food
-- and cardio whole, as before, and records that restoreId (the last 50 are
-- kept in restoreIds), so a retry or a late copy of an earlier restore's push
-- merges as usual. The id is random, so no clock is involved.
-- Fails until 20261121183000_daily_routines_undo_keeps_dose.sql has run, so
-- it is never recorded as applied without taking effect. Safe to run more
-- than once.

do $migrate$
begin
  if to_regprocedure('public.daily_routines_apply_purges(jsonb, jsonb, numeric)') is null then
    raise exception '20261211120000 needs 20261121183000_daily_routines_undo_keeps_dose.sql first';
  end if;
  execute $migration$
-- When an entry was last changed, in ms: the latest of its edit time (mod)
-- and the times entries already carry, a food edit's updatedAt (ISO or ms)
-- and a cardio session's loggedAt. An app version from before edit times
-- still sets updatedAt on a food edit and keeps the old mod, so neither time
-- alone is enough. Matches entryEditTime in logger/js/data/state.js.
create or replace function public.entry_edit_time(p_entry jsonb)
returns numeric
language plpgsql
stable
set search_path = public
as $$
declare
  v jsonb;
  best numeric := 0;
begin
  if p_entry is null or jsonb_typeof(p_entry) <> 'object' then
    return 0;
  end if;
  v := p_entry->'mod';
  if jsonb_typeof(v) = 'number' then
    best := greatest(best, (v)::numeric);
  end if;
  v := p_entry->'updatedAt';
  if jsonb_typeof(v) = 'number' then
    best := greatest(best, (v)::numeric);
  elsif jsonb_typeof(v) = 'string' and (v #>> '{}') ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}' then
    begin
      best := greatest(best, floor(extract(epoch from (v #>> '{}')::timestamptz) * 1000));
    exception when others then
      null;
    end;
  end if;
  v := p_entry->'loggedAt';
  if jsonb_typeof(v) = 'number' then
    best := greatest(best, (v)::numeric);
  end if;
  return best;
end;
$$;

-- One list of entries: the caller's order first, then stored entries the
-- caller doesn't have. The newer edit of a shared id wins; a tie keeps the
-- caller's. Ids in p_deleted (an object whose keys are deleted ids) are
-- dropped. Entries without a string id keep the caller's copy only, as
-- before. Set-based, so long lists stay fast.
create or replace function public.merge_entries_by_id(p_stored jsonb, p_incoming jsonb, p_deleted jsonb)
returns jsonb
language sql
stable
set search_path = public
as $$
  with items as (
    select value as e, 0 as src, ord
    from jsonb_array_elements(case when jsonb_typeof(p_incoming) = 'array' then p_incoming else '[]'::jsonb end) with ordinality as a(value, ord)
    union all
    select value, 1, ord
    from jsonb_array_elements(case when jsonb_typeof(p_stored) = 'array' then p_stored else '[]'::jsonb end) with ordinality as b(value, ord)
  ),
  keyed as (
    select e, src, ord,
           case when jsonb_typeof(e) = 'object' and jsonb_typeof(e->'id') = 'string' then e->>'id' end as id
    from items
  ),
  ranked as (
    select e, src, ord, id,
           row_number() over (partition by id order by public.entry_edit_time(e) desc, src, ord desc) as rn,
           min(src * 1000000000 + ord) over (partition by id) as pos
    from keyed
    where id is not null and not (coalesce(p_deleted, '{}'::jsonb) ? id)
  )
  select coalesce(jsonb_agg(e order by pos), '[]'::jsonb)
  from (
    select e, pos from ranked where rn = 1
    union all
    select e, ord from keyed where id is null and src = 0
  ) kept;
$$;

-- Ids in a deleted list, plain strings or { id } marks, as the keys of one
-- object, so a lookup is a key check.
create or replace function public.entry_deleted_ids(p_list jsonb)
returns jsonb
language sql
immutable
set search_path = public
as $$
  select coalesce(jsonb_object_agg(x, true), '{}'::jsonb)
  from (
    select distinct case
      when jsonb_typeof(value) = 'string' then value #>> '{}'
      when jsonb_typeof(value) = 'object' and jsonb_typeof(value->'id') = 'string' then value->>'id'
    end as x
    from jsonb_array_elements(case when jsonb_typeof(p_list) = 'array' then p_list else '[]'::jsonb end)
  ) ids
  where x is not null;
$$;

-- Both deleted lists, the caller's order first, each mark once.
create or replace function public.entry_join_deleted(p_stored jsonb, p_incoming jsonb)
returns jsonb
language sql
immutable
set search_path = public
as $$
  select coalesce(jsonb_agg(value order by src, ord), '[]'::jsonb)
  from (
    select distinct on (value) value, src, ord
    from (
      select value, 0 as src, ord from jsonb_array_elements(case when jsonb_typeof(p_incoming) = 'array' then p_incoming else '[]'::jsonb end) with ordinality as a(value, ord)
      union all
      select value, 1 as src, ord from jsonb_array_elements(case when jsonb_typeof(p_stored) = 'array' then p_stored else '[]'::jsonb end) with ordinality as b(value, ord)
    ) both_lists
    order by value, src, ord
  ) once;
$$;

-- food and cardio of p_result (the caller's blob) merged with p_existing's.
-- When the caller sends none (missing or null), the stored copy stays.
create or replace function public.merge_food_cardio(p_existing jsonb, p_result jsonb)
returns jsonb
language plpgsql
stable
set search_path = public
as $$
declare
  result jsonb := p_result;
  s jsonb;
  i jsonb;
  m jsonb;
  del jsonb;
  ids jsonb;
  days jsonb;
  newer_stored boolean;
  restore_in text := case when jsonb_typeof(p_result->'restoreId') = 'string' and length(p_result->>'restoreId') between 1 and 64 then p_result->>'restoreId' end;
  restore_stored text := case when jsonb_typeof(p_existing->'restoreId') = 'string' then p_existing->>'restoreId' end;
  restore_seen jsonb := case when jsonb_typeof(p_existing->'restoreIds') = 'array' then p_existing->'restoreIds' else '[]'::jsonb end;
begin
  -- Only the server keeps the list of restores it has applied.
  result := result - 'restoreIds';
  if restore_in is not null and restore_in is distinct from restore_stored and not (restore_seen ? restore_in) then
    restore_seen := restore_seen || to_jsonb(restore_in);
    select coalesce(jsonb_agg(t.value order by t.ord), '[]'::jsonb) into restore_seen
    from jsonb_array_elements(restore_seen) with ordinality t(value, ord)
    where t.ord > jsonb_array_length(restore_seen) - 50;
    return jsonb_set(jsonb_set(result, '{restoreId}', to_jsonb(restore_in), true), '{restoreIds}', restore_seen, true);
  end if;
  result := result - 'restoreId';
  if restore_stored is not null then
    result := jsonb_set(result, '{restoreId}', to_jsonb(restore_stored), true);
  end if;
  if jsonb_array_length(restore_seen) > 0 then
    result := jsonb_set(result, '{restoreIds}', restore_seen, true);
  end if;
  s := p_existing->'food';
  i := p_result->'food';
  if jsonb_typeof(s) = 'object' and jsonb_typeof(i) = 'object' then
    del := public.entry_join_deleted(s->'deleted', i->'deleted');
    ids := public.entry_deleted_ids(del);
    select coalesce(jsonb_object_agg(coalesce(a.key, b.key), public.merge_entries_by_id(b.value, a.value, ids)), '{}'::jsonb)
    into days
    from jsonb_each(case when jsonb_typeof(i->'days') = 'object' then i->'days' else '{}'::jsonb end) a
    full join jsonb_each(case when jsonb_typeof(s->'days') = 'object' then s->'days' else '{}'::jsonb end) b on a.key = b.key;
    newer_stored := coalesce(case when jsonb_typeof(s->'updatedAt') = 'number' then (s->>'updatedAt')::numeric end, 0)
                  > coalesce(case when jsonb_typeof(i->'updatedAt') = 'number' then (i->>'updatedAt')::numeric end, 0);
    m := i || jsonb_build_object(
      'days', days,
      'saved', public.merge_entries_by_id(s->'saved', i->'saved', ids),
      'deleted', del
    );
    if newer_stored then
      if jsonb_typeof(s->'targets') = 'object' then
        m := m || jsonb_build_object('targets', s->'targets');
      end if;
      m := m || jsonb_build_object('updatedAt', s->'updatedAt');
    end if;
    result := jsonb_set(result, '{food}', m, true);
  elsif jsonb_typeof(s) = 'object' and coalesce(jsonb_typeof(i), 'null') = 'null' then
    result := jsonb_set(result, '{food}', s, true);
  end if;

  s := p_existing->'cardio';
  i := p_result->'cardio';
  if jsonb_typeof(s) = 'object' and jsonb_typeof(i) = 'object' then
    del := public.entry_join_deleted(s->'deleted', i->'deleted');
    ids := public.entry_deleted_ids(del);
    newer_stored := coalesce(case when jsonb_typeof(s->'updatedAt') = 'number' then (s->>'updatedAt')::numeric end, 0)
                  > coalesce(case when jsonb_typeof(i->'updatedAt') = 'number' then (i->>'updatedAt')::numeric end, 0);
    m := i || jsonb_build_object(
      'sessions', public.merge_entries_by_id(s->'sessions', i->'sessions', ids),
      'saved', public.merge_entries_by_id(s->'saved', i->'saved', ids),
      'deleted', del
    );
    if newer_stored then
      if jsonb_typeof(s->'goalMin') = 'number' and (s->>'goalMin')::numeric > 0 then
        m := m || jsonb_build_object('goalMin', s->'goalMin');
      end if;
      m := m || jsonb_build_object('updatedAt', s->'updatedAt');
    end if;
    result := jsonb_set(result, '{cardio}', m, true);
  elsif jsonb_typeof(s) = 'object' and coalesce(jsonb_typeof(i), 'null') = 'null' then
    result := jsonb_set(result, '{cardio}', s, true);
  end if;
  return result;
end;
$$;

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

  update public.user_data
  set data = result,
      updated_at = now()
  where user_id = uid;

  return result;
end;
$$;
revoke all on function public.entry_edit_time(jsonb) from public, anon, authenticated;
revoke all on function public.merge_entries_by_id(jsonb, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.entry_deleted_ids(jsonb) from public, anon, authenticated;
revoke all on function public.entry_join_deleted(jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.merge_food_cardio(jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.merge_user_data(jsonb) from public, anon, authenticated;
grant execute on function public.merge_user_data(jsonb) to authenticated;
$migration$;
end
$migrate$;
