-- DRAFT - NOT APPLIED. Applying needs a second review and Will's go (HIGH: health-related data, live database).
-- Daily routines (what a person takes and ticks off), kept with the account only after the person says yes in the app.
-- Runs after 0001 and 0002 and only ADDS objects: eight tables, their functions, and one trigger on public.purges.
-- sync_push, row_sync_guard, sync_purge_range and every existing table stay exactly as they are.
-- Only the columns the iPhone app writes are here, plus two things it is about to: a person's own item types
-- (daily_types; an item points at one as type_<its id>) and the day an item was taken off the list (daily_items.end_day).
-- daily_prefs has no writer in the app, so no table.

BEGIN;

DO $$ BEGIN
  IF pg_catalog.to_regclass('public.purges') IS NULL OR pg_catalog.to_regclass('public.row_sync_seq') IS NULL THEN
    RAISE EXCEPTION 'Apply 0001 and 0002 first';
  END IF;
  IF pg_catalog.to_regclass('public.save_choice') IS NOT NULL THEN
    RAISE EXCEPTION '0003 already applied: public.save_choice exists';
  END IF;
END $$;
-- The one change to an existing table is a new trigger on purges. Give up rather than queue behind a long transaction.
SET LOCAL lock_timeout = '5s';

-- The person's answer, one row per account. No row: never asked. Clients read it and change it only through
-- save_choose. epoch is new each time it is turned on (from the sync sequence, so it never repeats, even after a
-- rollback): a phone that joined an earlier one starts over.
-- Named for more than routines on purpose: later kinds of data can come under the same answer (a new notice version).
-- notice is the version of the question they said yes to.
CREATE TABLE public.save_choice (
  owner_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  is_on boolean NOT NULL,
  epoch bigint NOT NULL CHECK (epoch > 0),
  notice smallint NOT NULL CHECK (notice > 0),
  decided_at timestamptz NOT NULL DEFAULT pg_catalog.now());
ALTER TABLE public.save_choice ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.save_choice FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_access ON public.save_choice FOR SELECT TO authenticated USING (owner_id = (SELECT auth.uid()));
REVOKE ALL ON TABLE public.save_choice FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.save_choice TO authenticated;

CREATE TABLE public.daily_blocks (owner_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  id uuid NOT NULL,
  updated_at bigint NOT NULL CHECK(updated_at >= 0 AND updated_at <= 9007199254740991),
  deleted_at bigint CHECK(deleted_at >= 0 AND deleted_at <= 9007199254740991),
  device_id text COLLATE "C" NOT NULL CHECK(device_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  server_seq bigint NOT NULL,
  app_id text,
  name text,
  color text,
  position bigint,
  start_min bigint,
  end_min bigint,
  days_mask bigint,
  hidden bigint,
  hidden_sub text,
  remind bigint,
  CONSTRAINT daily_blocks_start_min_range CHECK (start_min BETWEEN 0 AND 1439),
  CONSTRAINT daily_blocks_end_min_range CHECK (end_min BETWEEN 1 AND 2879),
  CONSTRAINT daily_blocks_days_mask_range CHECK (days_mask BETWEEN 1 AND 126),
  CONSTRAINT daily_blocks_hidden_range CHECK (hidden BETWEEN 0 AND 1),
  CONSTRAINT daily_blocks_remind_range CHECK (remind BETWEEN 0 AND 1),
  PRIMARY KEY(owner_id,id));
CREATE INDEX daily_blocks_owner_sequence ON public.daily_blocks(owner_id,server_seq);
ALTER TABLE public.daily_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_blocks FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_access ON public.daily_blocks FOR ALL TO authenticated USING (owner_id = (SELECT auth.uid())) WITH CHECK (owner_id = (SELECT auth.uid()));
REVOKE ALL ON TABLE public.daily_blocks FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.daily_blocks TO authenticated;

CREATE TABLE public.daily_pauses (owner_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  id uuid NOT NULL,
  updated_at bigint NOT NULL CHECK(updated_at >= 0 AND updated_at <= 9007199254740991),
  deleted_at bigint CHECK(deleted_at >= 0 AND deleted_at <= 9007199254740991),
  device_id text COLLATE "C" NOT NULL CHECK(device_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  server_seq bigint NOT NULL,
  block_id text,
  from_day text,
  until_day text,
  why text,
  position bigint,
  CONSTRAINT daily_pauses_from_day_iso CHECK (from_day ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  CONSTRAINT daily_pauses_until_day_iso CHECK (until_day ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  PRIMARY KEY(owner_id,id));
CREATE INDEX daily_pauses_owner_sequence ON public.daily_pauses(owner_id,server_seq);
ALTER TABLE public.daily_pauses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_pauses FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_access ON public.daily_pauses FOR ALL TO authenticated USING (owner_id = (SELECT auth.uid())) WITH CHECK (owner_id = (SELECT auth.uid()));
REVOKE ALL ON TABLE public.daily_pauses FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.daily_pauses TO authenticated;

CREATE TABLE public.daily_items (owner_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  id uuid NOT NULL,
  updated_at bigint NOT NULL CHECK(updated_at >= 0 AND updated_at <= 9007199254740991),
  deleted_at bigint CHECK(deleted_at >= 0 AND deleted_at <= 9007199254740991),
  device_id text COLLATE "C" NOT NULL CHECK(device_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  server_seq bigint NOT NULL,
  app_id text,
  name text,
  kind text,
  type text,
  compound_id text,
  note text,
  dose text,
  time_min bigint,
  start_day text,
  end_day text,
  days_mask bigint,
  position bigint,
  on_hand_total double precision,
  per_day double precision,
  vial double precision,
  supply_word text,
  site text,
  mixed text,
  CONSTRAINT daily_items_start_day_iso CHECK (start_day ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  CONSTRAINT daily_items_end_day_iso CHECK (end_day ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  CONSTRAINT daily_items_time_min_range CHECK (time_min BETWEEN 0 AND 1439),
  CONSTRAINT daily_items_days_mask_range CHECK (days_mask BETWEEN 0 AND 127),
  CONSTRAINT daily_items_on_hand_total_range CHECK (on_hand_total BETWEEN 0 AND 999999999),
  PRIMARY KEY(owner_id,id));
CREATE INDEX daily_items_owner_sequence ON public.daily_items(owner_id,server_seq);
ALTER TABLE public.daily_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_items FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_access ON public.daily_items FOR ALL TO authenticated USING (owner_id = (SELECT auth.uid())) WITH CHECK (owner_id = (SELECT auth.uid()));
REVOKE ALL ON TABLE public.daily_items FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.daily_items TO authenticated;

CREATE TABLE public.daily_compounds (owner_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  id uuid NOT NULL,
  updated_at bigint NOT NULL CHECK(updated_at >= 0 AND updated_at <= 9007199254740991),
  deleted_at bigint CHECK(deleted_at >= 0 AND deleted_at <= 9007199254740991),
  device_id text COLLATE "C" NOT NULL CHECK(device_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  server_seq bigint NOT NULL,
  name text,
  amount double precision,
  unit text,
  start_day text,
  CONSTRAINT daily_compounds_start_day_iso CHECK (start_day ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  PRIMARY KEY(owner_id,id));
CREATE INDEX daily_compounds_owner_sequence ON public.daily_compounds(owner_id,server_seq);
ALTER TABLE public.daily_compounds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_compounds FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_access ON public.daily_compounds FOR ALL TO authenticated USING (owner_id = (SELECT auth.uid())) WITH CHECK (owner_id = (SELECT auth.uid()));
REVOKE ALL ON TABLE public.daily_compounds FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.daily_compounds TO authenticated;

CREATE TABLE public.daily_placements (owner_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  id uuid NOT NULL,
  updated_at bigint NOT NULL CHECK(updated_at >= 0 AND updated_at <= 9007199254740991),
  deleted_at bigint CHECK(deleted_at >= 0 AND deleted_at <= 9007199254740991),
  device_id text COLLATE "C" NOT NULL CHECK(device_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  server_seq bigint NOT NULL,
  block_id text,
  item_id text,
  position bigint,
  item_rank bigint,
  PRIMARY KEY(owner_id,id));
CREATE INDEX daily_placements_owner_sequence ON public.daily_placements(owner_id,server_seq);
ALTER TABLE public.daily_placements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_placements FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_access ON public.daily_placements FOR ALL TO authenticated USING (owner_id = (SELECT auth.uid())) WITH CHECK (owner_id = (SELECT auth.uid()));
REVOKE ALL ON TABLE public.daily_placements FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.daily_placements TO authenticated;

CREATE TABLE public.daily_types (owner_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  id uuid NOT NULL,
  updated_at bigint NOT NULL CHECK(updated_at >= 0 AND updated_at <= 9007199254740991),
  deleted_at bigint CHECK(deleted_at >= 0 AND deleted_at <= 9007199254740991),
  device_id text COLLATE "C" NOT NULL CHECK(device_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  server_seq bigint NOT NULL,
  name text,
  position bigint,
  PRIMARY KEY(owner_id,id));
CREATE INDEX daily_types_owner_sequence ON public.daily_types(owner_id,server_seq);
ALTER TABLE public.daily_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_types FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_access ON public.daily_types FOR ALL TO authenticated USING (owner_id = (SELECT auth.uid())) WITH CHECK (owner_id = (SELECT auth.uid()));
REVOKE ALL ON TABLE public.daily_types FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.daily_types TO authenticated;

CREATE TABLE public.daily_logs (owner_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  id uuid NOT NULL,
  updated_at bigint NOT NULL CHECK(updated_at >= 0 AND updated_at <= 9007199254740991),
  deleted_at bigint CHECK(deleted_at >= 0 AND deleted_at <= 9007199254740991),
  device_id text COLLATE "C" NOT NULL CHECK(device_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  server_seq bigint NOT NULL,
  item_id text,
  day text,
  status text,
  at bigint,
  undone bigint,
  on_hand_used double precision,
  CONSTRAINT daily_logs_day_iso CHECK (day ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  CONSTRAINT daily_logs_at_range CHECK (at BETWEEN -62135596800000 AND 253402300799999),
  CONSTRAINT daily_logs_undone_range CHECK (undone BETWEEN 0 AND 1),
  CONSTRAINT daily_logs_on_hand_used_range CHECK (on_hand_used BETWEEN 0 AND 999999),
  PRIMARY KEY(owner_id,id));
CREATE INDEX daily_logs_owner_sequence ON public.daily_logs(owner_id,server_seq);
ALTER TABLE public.daily_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_logs FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_access ON public.daily_logs FOR ALL TO authenticated USING (owner_id = (SELECT auth.uid())) WITH CHECK (owner_id = (SELECT auth.uid()));
REVOKE ALL ON TABLE public.daily_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.daily_logs TO authenticated;

-- Whether a check-off falls in a deleted date range. A routine day can roll over after midnight, so a dose taken in the
-- early morning of the first deleted day is stored on the day before: that one goes too. Same rule as src/data/purges.ts.
CREATE FUNCTION public.routine_log_in_range(p_day text, p_at bigint, p_from text, p_to text, p_tz text) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT COALESCE(CASE
    WHEN p_day BETWEEN p_from AND p_to THEN true
    WHEN p_at BETWEEN -62135596800000 AND 253402300799999 AND p_day = pg_catalog.to_char(p_from::date - 1, 'YYYY-MM-DD') THEN
      pg_catalog.to_char((pg_catalog.to_timestamp(p_at::double precision / 1000) AT TIME ZONE p_tz)::date, 'YYYY-MM-DD') = p_from
    ELSE false END, false)
$$;

-- An item's total less what a removed check-off had used, never below nothing, rounded as the app does.
CREATE FUNCTION public.routine_left(p_total double precision, p_used double precision) RETURNS double precision
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT greatest(0, pg_catalog.round((p_total - p_used)::numeric, 6))::double precision
$$;

-- The row rules of row_sync_guard (0002), for these tables: owner, one writer per account at a time, clock clamp, deleted
-- date ranges, empty tombstones, newest change wins. Plus one of its own: nothing is stored unless the person said yes.
CREATE FUNCTION public.routine_sync_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  payload jsonb;
  field text;
  marker public.purges%ROWTYPE;
  write_now bigint := floor(extract(epoch FROM pg_catalog.now()) * 1000)::bigint;
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- The account's own deletion, or the copy going after save_choose(false) turned saving off.
    -- Clients have no DELETE grant, so nobody else gets here.
    IF pg_catalog.pg_trigger_depth() > 1 AND NOT EXISTS (SELECT 1 FROM auth.users WHERE id=OLD.owner_id) THEN RETURN OLD; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.save_choice c WHERE c.owner_id=OLD.owner_id AND c.is_on) THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'Use a row tombstone';
  END IF;
  IF NEW.owner_id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Row owner mismatch'; END IF;
  -- The same lock as every other synced table, so cursors stay in commit order and a choice can't change half way.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(NEW.owner_id::text, 0));
  IF NOT EXISTS (SELECT 1 FROM public.save_choice c WHERE c.owner_id=NEW.owner_id AND c.is_on) THEN
    RAISE EXCEPTION USING ERRCODE = 'P2002', MESSAGE = 'Routines are not saved to this account';
  END IF;
  IF NEW.updated_at > write_now + 300000 THEN
    NEW.updated_at := write_now;
    IF NEW.deleted_at IS NOT NULL THEN NEW.deleted_at := NEW.updated_at; END IF;
  END IF;
  IF NEW.deleted_at > write_now + 300000 THEN NEW.deleted_at := NEW.updated_at; END IF;

  IF NEW.deleted_at IS NULL AND TG_TABLE_NAME = 'daily_logs' THEN
    payload := pg_catalog.to_jsonb(NEW);
    SELECT p.* INTO marker FROM public.purges p
     WHERE p.owner_id=NEW.owner_id AND p.deleted_at IS NULL AND NEW.updated_at<=p.cutoff_ms
       AND public.routine_log_in_range(payload->>'day', (payload->>'at')::bigint, p.from_day, p.to_day, p.tz)
     ORDER BY p.updated_at DESC, p.device_id COLLATE "C" DESC LIMIT 1;
    IF marker.id IS NOT NULL THEN
      -- What it took stays taken, once: the count on hand must not grow back when the check-off goes.
      IF TG_OP = 'INSERT' AND NOT EXISTS (SELECT 1 FROM public.daily_logs l WHERE l.owner_id=NEW.owner_id AND l.id=NEW.id) THEN
        UPDATE public.daily_items i SET on_hand_total = public.routine_left(i.on_hand_total, (payload->>'on_hand_used')::double precision),
            updated_at = greatest(i.updated_at + 1, write_now), device_id = marker.device_id
         WHERE i.owner_id = NEW.owner_id AND i.id::text = payload->>'item_id' AND i.deleted_at IS NULL AND i.on_hand_total IS NOT NULL
           AND payload->>'status' = 'done' AND COALESCE(payload->>'undone', '0') <> '1' AND (payload->>'on_hand_used')::double precision > 0;
      END IF;
      NEW.deleted_at := marker.updated_at;
      NEW.updated_at := marker.updated_at;
      NEW.device_id := marker.device_id;
    END IF;
  END IF;

  IF NEW.deleted_at IS NOT NULL THEN
    payload := pg_catalog.to_jsonb(NEW);
    FOR field IN SELECT pg_catalog.jsonb_object_keys(payload) LOOP
      IF field NOT IN ('id','owner_id','deleted_at','updated_at','device_id','server_seq') THEN
        payload := pg_catalog.jsonb_set(payload, ARRAY[field], 'null'::jsonb);
      END IF;
    END LOOP;
    NEW := pg_catalog.jsonb_populate_record(NEW, payload);
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.owner_id <> OLD.owner_id OR NEW.id <> OLD.id THEN RAISE EXCEPTION 'Row identity is immutable'; END IF;
    IF (NEW.updated_at, NEW.device_id COLLATE "C") <= (OLD.updated_at, OLD.device_id COLLATE "C") THEN RETURN NULL; END IF;
  END IF;
  NEW.server_seq := pg_catalog.nextval('public.row_sync_seq');
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.routine_sync_guard() FROM PUBLIC, anon, authenticated;
-- The guard runs as the caller, so the caller needs this one. It only compares the values it is given.
REVOKE ALL ON FUNCTION public.routine_log_in_range(text,bigint,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.routine_log_in_range(text,bigint,text,text,text) TO authenticated;
REVOKE ALL ON FUNCTION public.routine_left(double precision,double precision) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.routine_left(double precision,double precision) TO authenticated;

CREATE TRIGGER daily_blocks_guard BEFORE INSERT OR UPDATE OR DELETE ON public.daily_blocks FOR EACH ROW EXECUTE FUNCTION public.routine_sync_guard();
CREATE TRIGGER daily_pauses_guard BEFORE INSERT OR UPDATE OR DELETE ON public.daily_pauses FOR EACH ROW EXECUTE FUNCTION public.routine_sync_guard();
CREATE TRIGGER daily_items_guard BEFORE INSERT OR UPDATE OR DELETE ON public.daily_items FOR EACH ROW EXECUTE FUNCTION public.routine_sync_guard();
CREATE TRIGGER daily_compounds_guard BEFORE INSERT OR UPDATE OR DELETE ON public.daily_compounds FOR EACH ROW EXECUTE FUNCTION public.routine_sync_guard();
CREATE TRIGGER daily_placements_guard BEFORE INSERT OR UPDATE OR DELETE ON public.daily_placements FOR EACH ROW EXECUTE FUNCTION public.routine_sync_guard();
CREATE TRIGGER daily_types_guard BEFORE INSERT OR UPDATE OR DELETE ON public.daily_types FOR EACH ROW EXECUTE FUNCTION public.routine_sync_guard();
CREATE TRIGGER daily_logs_guard BEFORE INSERT OR UPDATE OR DELETE ON public.daily_logs FOR EACH ROW EXECUTE FUNCTION public.routine_sync_guard();

-- Sends up to 100 routine rows, all or none, and returns each as stored. Safe to repeat: an equal or older version changes
-- nothing. Its own function, so the one every other table uses is untouched and a routines problem can't stop it.
-- p_epoch is the yes the phone joined under. Turned off and on again since, what an older yes would send is refused: that
-- phone asks its person first.
CREATE FUNCTION public.sync_push_routines(rows jsonb, p_epoch bigint) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE item jsonb; payload jsonb; stored jsonb; accepted jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF jsonb_typeof(rows) <> 'array' OR jsonb_array_length(rows) > 100 THEN RAISE EXCEPTION 'Invalid batch'; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(auth.uid()::text, 0));
  IF NOT EXISTS (SELECT 1 FROM public.save_choice c WHERE c.owner_id = auth.uid() AND c.is_on AND c.epoch = p_epoch) THEN
    RAISE EXCEPTION USING ERRCODE = 'P2002', MESSAGE = 'Routines are not saved to this account';
  END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(rows) LOOP
    IF (item->>'owner_id')::uuid IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Row owner mismatch'; END IF;
    IF jsonb_typeof(item->'data') IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid row'; END IF;
    payload := (item - 'table' - 'data') || (item->'data');
    CASE item->>'table'

    WHEN 'daily_blocks' THEN
      IF EXISTS (SELECT 1 FROM jsonb_object_keys(payload) k WHERE NOT k = ANY(ARRAY['owner_id','id','updated_at','deleted_at','device_id','app_id','name','color','position','start_min','end_min','days_mask','hidden','hidden_sub','remind'])) OR EXISTS (SELECT 1 FROM jsonb_object_keys(item->'data') k WHERE NOT k = ANY(ARRAY['app_id','name','color','position','start_min','end_min','days_mask','hidden','hidden_sub','remind'])) THEN RAISE EXCEPTION 'Invalid row fields'; END IF;
      INSERT INTO public.daily_blocks (owner_id, id, updated_at, deleted_at, device_id, app_id, name, color, position, start_min, end_min, days_mask, hidden, hidden_sub, remind) SELECT owner_id, id, updated_at, deleted_at, device_id, app_id, name, color, position, start_min, end_min, days_mask, hidden, hidden_sub, remind FROM jsonb_populate_record(NULL::public.daily_blocks, payload)
      ON CONFLICT (owner_id,id) DO UPDATE SET updated_at = EXCLUDED.updated_at, deleted_at = EXCLUDED.deleted_at, device_id = EXCLUDED.device_id, app_id = CASE WHEN payload ? 'app_id' THEN EXCLUDED.app_id ELSE daily_blocks.app_id END, name = CASE WHEN payload ? 'name' THEN EXCLUDED.name ELSE daily_blocks.name END, color = CASE WHEN payload ? 'color' THEN EXCLUDED.color ELSE daily_blocks.color END, position = CASE WHEN payload ? 'position' THEN EXCLUDED.position ELSE daily_blocks.position END, start_min = CASE WHEN payload ? 'start_min' THEN EXCLUDED.start_min ELSE daily_blocks.start_min END, end_min = CASE WHEN payload ? 'end_min' THEN EXCLUDED.end_min ELSE daily_blocks.end_min END, days_mask = CASE WHEN payload ? 'days_mask' THEN EXCLUDED.days_mask ELSE daily_blocks.days_mask END, hidden = CASE WHEN payload ? 'hidden' THEN EXCLUDED.hidden ELSE daily_blocks.hidden END, hidden_sub = CASE WHEN payload ? 'hidden_sub' THEN EXCLUDED.hidden_sub ELSE daily_blocks.hidden_sub END, remind = CASE WHEN payload ? 'remind' THEN EXCLUDED.remind ELSE daily_blocks.remind END;
      SELECT pg_catalog.jsonb_build_object('table','daily_blocks',
        'owner_id',t.owner_id,'id',t.id,'updated_at',t.updated_at,
        'deleted_at',t.deleted_at,'device_id',t.device_id,
        'data',pg_catalog.to_jsonb(t)-ARRAY['owner_id','id','updated_at','deleted_at','device_id','server_seq'])
      INTO stored FROM public.daily_blocks t WHERE t.owner_id=auth.uid() AND t.id=(item->>'id')::uuid;

    WHEN 'daily_pauses' THEN
      IF EXISTS (SELECT 1 FROM jsonb_object_keys(payload) k WHERE NOT k = ANY(ARRAY['owner_id','id','updated_at','deleted_at','device_id','block_id','from_day','until_day','why','position'])) OR EXISTS (SELECT 1 FROM jsonb_object_keys(item->'data') k WHERE NOT k = ANY(ARRAY['block_id','from_day','until_day','why','position'])) THEN RAISE EXCEPTION 'Invalid row fields'; END IF;
      INSERT INTO public.daily_pauses (owner_id, id, updated_at, deleted_at, device_id, block_id, from_day, until_day, why, position) SELECT owner_id, id, updated_at, deleted_at, device_id, block_id, from_day, until_day, why, position FROM jsonb_populate_record(NULL::public.daily_pauses, payload)
      ON CONFLICT (owner_id,id) DO UPDATE SET updated_at = EXCLUDED.updated_at, deleted_at = EXCLUDED.deleted_at, device_id = EXCLUDED.device_id, block_id = CASE WHEN payload ? 'block_id' THEN EXCLUDED.block_id ELSE daily_pauses.block_id END, from_day = CASE WHEN payload ? 'from_day' THEN EXCLUDED.from_day ELSE daily_pauses.from_day END, until_day = CASE WHEN payload ? 'until_day' THEN EXCLUDED.until_day ELSE daily_pauses.until_day END, why = CASE WHEN payload ? 'why' THEN EXCLUDED.why ELSE daily_pauses.why END, position = CASE WHEN payload ? 'position' THEN EXCLUDED.position ELSE daily_pauses.position END;
      SELECT pg_catalog.jsonb_build_object('table','daily_pauses',
        'owner_id',t.owner_id,'id',t.id,'updated_at',t.updated_at,
        'deleted_at',t.deleted_at,'device_id',t.device_id,
        'data',pg_catalog.to_jsonb(t)-ARRAY['owner_id','id','updated_at','deleted_at','device_id','server_seq'])
      INTO stored FROM public.daily_pauses t WHERE t.owner_id=auth.uid() AND t.id=(item->>'id')::uuid;

    WHEN 'daily_items' THEN
      IF EXISTS (SELECT 1 FROM jsonb_object_keys(payload) k WHERE NOT k = ANY(ARRAY['owner_id','id','updated_at','deleted_at','device_id','app_id','name','kind','type','compound_id','note','dose','time_min','start_day','end_day','days_mask','position','on_hand_total','per_day','vial','supply_word','site','mixed'])) OR EXISTS (SELECT 1 FROM jsonb_object_keys(item->'data') k WHERE NOT k = ANY(ARRAY['app_id','name','kind','type','compound_id','note','dose','time_min','start_day','end_day','days_mask','position','on_hand_total','per_day','vial','supply_word','site','mixed'])) THEN RAISE EXCEPTION 'Invalid row fields'; END IF;
      INSERT INTO public.daily_items (owner_id, id, updated_at, deleted_at, device_id, app_id, name, kind, type, compound_id, note, dose, time_min, start_day, end_day, days_mask, position, on_hand_total, per_day, vial, supply_word, site, mixed) SELECT owner_id, id, updated_at, deleted_at, device_id, app_id, name, kind, type, compound_id, note, dose, time_min, start_day, end_day, days_mask, position, on_hand_total, per_day, vial, supply_word, site, mixed FROM jsonb_populate_record(NULL::public.daily_items, payload)
      ON CONFLICT (owner_id,id) DO UPDATE SET updated_at = EXCLUDED.updated_at, deleted_at = EXCLUDED.deleted_at, device_id = EXCLUDED.device_id, app_id = CASE WHEN payload ? 'app_id' THEN EXCLUDED.app_id ELSE daily_items.app_id END, name = CASE WHEN payload ? 'name' THEN EXCLUDED.name ELSE daily_items.name END, kind = CASE WHEN payload ? 'kind' THEN EXCLUDED.kind ELSE daily_items.kind END, type = CASE WHEN payload ? 'type' THEN EXCLUDED.type ELSE daily_items.type END, compound_id = CASE WHEN payload ? 'compound_id' THEN EXCLUDED.compound_id ELSE daily_items.compound_id END, note = CASE WHEN payload ? 'note' THEN EXCLUDED.note ELSE daily_items.note END, dose = CASE WHEN payload ? 'dose' THEN EXCLUDED.dose ELSE daily_items.dose END, time_min = CASE WHEN payload ? 'time_min' THEN EXCLUDED.time_min ELSE daily_items.time_min END, start_day = CASE WHEN payload ? 'start_day' THEN EXCLUDED.start_day ELSE daily_items.start_day END, end_day = CASE WHEN payload ? 'end_day' THEN EXCLUDED.end_day ELSE daily_items.end_day END, days_mask = CASE WHEN payload ? 'days_mask' THEN EXCLUDED.days_mask ELSE daily_items.days_mask END, position = CASE WHEN payload ? 'position' THEN EXCLUDED.position ELSE daily_items.position END, on_hand_total = CASE WHEN payload ? 'on_hand_total' THEN EXCLUDED.on_hand_total ELSE daily_items.on_hand_total END, per_day = CASE WHEN payload ? 'per_day' THEN EXCLUDED.per_day ELSE daily_items.per_day END, vial = CASE WHEN payload ? 'vial' THEN EXCLUDED.vial ELSE daily_items.vial END, supply_word = CASE WHEN payload ? 'supply_word' THEN EXCLUDED.supply_word ELSE daily_items.supply_word END, site = CASE WHEN payload ? 'site' THEN EXCLUDED.site ELSE daily_items.site END, mixed = CASE WHEN payload ? 'mixed' THEN EXCLUDED.mixed ELSE daily_items.mixed END;
      SELECT pg_catalog.jsonb_build_object('table','daily_items',
        'owner_id',t.owner_id,'id',t.id,'updated_at',t.updated_at,
        'deleted_at',t.deleted_at,'device_id',t.device_id,
        'data',pg_catalog.to_jsonb(t)-ARRAY['owner_id','id','updated_at','deleted_at','device_id','server_seq'])
      INTO stored FROM public.daily_items t WHERE t.owner_id=auth.uid() AND t.id=(item->>'id')::uuid;

    WHEN 'daily_compounds' THEN
      IF EXISTS (SELECT 1 FROM jsonb_object_keys(payload) k WHERE NOT k = ANY(ARRAY['owner_id','id','updated_at','deleted_at','device_id','name','amount','unit','start_day'])) OR EXISTS (SELECT 1 FROM jsonb_object_keys(item->'data') k WHERE NOT k = ANY(ARRAY['name','amount','unit','start_day'])) THEN RAISE EXCEPTION 'Invalid row fields'; END IF;
      INSERT INTO public.daily_compounds (owner_id, id, updated_at, deleted_at, device_id, name, amount, unit, start_day) SELECT owner_id, id, updated_at, deleted_at, device_id, name, amount, unit, start_day FROM jsonb_populate_record(NULL::public.daily_compounds, payload)
      ON CONFLICT (owner_id,id) DO UPDATE SET updated_at = EXCLUDED.updated_at, deleted_at = EXCLUDED.deleted_at, device_id = EXCLUDED.device_id, name = CASE WHEN payload ? 'name' THEN EXCLUDED.name ELSE daily_compounds.name END, amount = CASE WHEN payload ? 'amount' THEN EXCLUDED.amount ELSE daily_compounds.amount END, unit = CASE WHEN payload ? 'unit' THEN EXCLUDED.unit ELSE daily_compounds.unit END, start_day = CASE WHEN payload ? 'start_day' THEN EXCLUDED.start_day ELSE daily_compounds.start_day END;
      SELECT pg_catalog.jsonb_build_object('table','daily_compounds',
        'owner_id',t.owner_id,'id',t.id,'updated_at',t.updated_at,
        'deleted_at',t.deleted_at,'device_id',t.device_id,
        'data',pg_catalog.to_jsonb(t)-ARRAY['owner_id','id','updated_at','deleted_at','device_id','server_seq'])
      INTO stored FROM public.daily_compounds t WHERE t.owner_id=auth.uid() AND t.id=(item->>'id')::uuid;

    WHEN 'daily_placements' THEN
      IF EXISTS (SELECT 1 FROM jsonb_object_keys(payload) k WHERE NOT k = ANY(ARRAY['owner_id','id','updated_at','deleted_at','device_id','block_id','item_id','position','item_rank'])) OR EXISTS (SELECT 1 FROM jsonb_object_keys(item->'data') k WHERE NOT k = ANY(ARRAY['block_id','item_id','position','item_rank'])) THEN RAISE EXCEPTION 'Invalid row fields'; END IF;
      INSERT INTO public.daily_placements (owner_id, id, updated_at, deleted_at, device_id, block_id, item_id, position, item_rank) SELECT owner_id, id, updated_at, deleted_at, device_id, block_id, item_id, position, item_rank FROM jsonb_populate_record(NULL::public.daily_placements, payload)
      ON CONFLICT (owner_id,id) DO UPDATE SET updated_at = EXCLUDED.updated_at, deleted_at = EXCLUDED.deleted_at, device_id = EXCLUDED.device_id, block_id = CASE WHEN payload ? 'block_id' THEN EXCLUDED.block_id ELSE daily_placements.block_id END, item_id = CASE WHEN payload ? 'item_id' THEN EXCLUDED.item_id ELSE daily_placements.item_id END, position = CASE WHEN payload ? 'position' THEN EXCLUDED.position ELSE daily_placements.position END, item_rank = CASE WHEN payload ? 'item_rank' THEN EXCLUDED.item_rank ELSE daily_placements.item_rank END;
      SELECT pg_catalog.jsonb_build_object('table','daily_placements',
        'owner_id',t.owner_id,'id',t.id,'updated_at',t.updated_at,
        'deleted_at',t.deleted_at,'device_id',t.device_id,
        'data',pg_catalog.to_jsonb(t)-ARRAY['owner_id','id','updated_at','deleted_at','device_id','server_seq'])
      INTO stored FROM public.daily_placements t WHERE t.owner_id=auth.uid() AND t.id=(item->>'id')::uuid;

    WHEN 'daily_types' THEN
      IF EXISTS (SELECT 1 FROM jsonb_object_keys(payload) k WHERE NOT k = ANY(ARRAY['owner_id','id','updated_at','deleted_at','device_id','name','position'])) OR EXISTS (SELECT 1 FROM jsonb_object_keys(item->'data') k WHERE NOT k = ANY(ARRAY['name','position'])) THEN RAISE EXCEPTION 'Invalid row fields'; END IF;
      INSERT INTO public.daily_types (owner_id, id, updated_at, deleted_at, device_id, name, position) SELECT owner_id, id, updated_at, deleted_at, device_id, name, position FROM jsonb_populate_record(NULL::public.daily_types, payload)
      ON CONFLICT (owner_id,id) DO UPDATE SET updated_at = EXCLUDED.updated_at, deleted_at = EXCLUDED.deleted_at, device_id = EXCLUDED.device_id, name = CASE WHEN payload ? 'name' THEN EXCLUDED.name ELSE daily_types.name END, position = CASE WHEN payload ? 'position' THEN EXCLUDED.position ELSE daily_types.position END;
      SELECT pg_catalog.jsonb_build_object('table','daily_types',
        'owner_id',t.owner_id,'id',t.id,'updated_at',t.updated_at,
        'deleted_at',t.deleted_at,'device_id',t.device_id,
        'data',pg_catalog.to_jsonb(t)-ARRAY['owner_id','id','updated_at','deleted_at','device_id','server_seq'])
      INTO stored FROM public.daily_types t WHERE t.owner_id=auth.uid() AND t.id=(item->>'id')::uuid;

    WHEN 'daily_logs' THEN
      IF EXISTS (SELECT 1 FROM jsonb_object_keys(payload) k WHERE NOT k = ANY(ARRAY['owner_id','id','updated_at','deleted_at','device_id','item_id','day','status','at','undone','on_hand_used'])) OR EXISTS (SELECT 1 FROM jsonb_object_keys(item->'data') k WHERE NOT k = ANY(ARRAY['item_id','day','status','at','undone','on_hand_used'])) THEN RAISE EXCEPTION 'Invalid row fields'; END IF;
      INSERT INTO public.daily_logs (owner_id, id, updated_at, deleted_at, device_id, item_id, day, status, at, undone, on_hand_used) SELECT owner_id, id, updated_at, deleted_at, device_id, item_id, day, status, at, undone, on_hand_used FROM jsonb_populate_record(NULL::public.daily_logs, payload)
      ON CONFLICT (owner_id,id) DO UPDATE SET updated_at = EXCLUDED.updated_at, deleted_at = EXCLUDED.deleted_at, device_id = EXCLUDED.device_id, item_id = CASE WHEN payload ? 'item_id' THEN EXCLUDED.item_id ELSE daily_logs.item_id END, day = CASE WHEN payload ? 'day' THEN EXCLUDED.day ELSE daily_logs.day END, status = CASE WHEN payload ? 'status' THEN EXCLUDED.status ELSE daily_logs.status END, at = CASE WHEN payload ? 'at' THEN EXCLUDED.at ELSE daily_logs.at END, undone = CASE WHEN payload ? 'undone' THEN EXCLUDED.undone ELSE daily_logs.undone END, on_hand_used = CASE WHEN payload ? 'on_hand_used' THEN EXCLUDED.on_hand_used ELSE daily_logs.on_hand_used END;
      SELECT pg_catalog.jsonb_build_object('table','daily_logs',
        'owner_id',t.owner_id,'id',t.id,'updated_at',t.updated_at,
        'deleted_at',t.deleted_at,'device_id',t.device_id,
        'data',pg_catalog.to_jsonb(t)-ARRAY['owner_id','id','updated_at','deleted_at','device_id','server_seq'])
      INTO stored FROM public.daily_logs t WHERE t.owner_id=auth.uid() AND t.id=(item->>'id')::uuid;

    ELSE RAISE EXCEPTION 'Unsupported sync table';
    END CASE;
    accepted := accepted || pg_catalog.jsonb_build_array(stored);
  END LOOP;
  RETURN accepted;
EXCEPTION WHEN OTHERS THEN
  -- Postgres puts the refused row or value into its own error text and the database log. A name or a dose must not end up
  -- there, so a refusal goes out in fixed words. Passing trouble (locks, limits, shutdown) and P2002 keep their own code.
  IF SQLSTATE = 'P2002' OR pg_catalog.left(SQLSTATE, 2) IN ('40','53','54','55','57','58') THEN RAISE; END IF;
  RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid routine rows';
END $$;
REVOKE ALL ON FUNCTION public.sync_push_routines(jsonb,bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_push_routines(jsonb,bigint) TO authenticated;

-- The answer to the app's question. Yes starts keeping routines with the account. No stops, and erases the account's copy
-- outright: no tombstones, so every phone keeps what it holds. Repeating either answer changes nothing,
-- except that a yes to a newer question is noted as one to that (the phones that joined stay joined).
CREATE FUNCTION public.save_choose(p_on boolean, p_notice integer) RETURNS jsonb
-- Definer rights: clients may not write the answer or delete rows themselves. Every statement names auth.uid().
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE me uuid := auth.uid(); answer public.save_choice%ROWTYPE;
BEGIN
  IF me IS NULL OR p_on IS NULL OR p_notice IS NULL OR p_notice NOT BETWEEN 1 AND 32767 THEN RAISE EXCEPTION 'bad choice'; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(me::text, 0));
  IF p_on THEN
    INSERT INTO public.save_choice AS c (owner_id, is_on, epoch, notice) VALUES (me, true, pg_catalog.nextval('public.row_sync_seq'), p_notice)
    ON CONFLICT (owner_id) DO UPDATE SET is_on = true, epoch = CASE WHEN c.is_on THEN c.epoch ELSE EXCLUDED.epoch END, notice = EXCLUDED.notice, decided_at = pg_catalog.now()
      WHERE NOT c.is_on OR c.notice < EXCLUDED.notice;
  ELSE
    UPDATE public.save_choice SET is_on = false, decided_at = pg_catalog.now() WHERE owner_id = me AND is_on;
    DELETE FROM public.daily_blocks WHERE owner_id = me;
    DELETE FROM public.daily_pauses WHERE owner_id = me;
    DELETE FROM public.daily_items WHERE owner_id = me;
    DELETE FROM public.daily_compounds WHERE owner_id = me;
    DELETE FROM public.daily_placements WHERE owner_id = me;
    DELETE FROM public.daily_types WHERE owner_id = me;
    DELETE FROM public.daily_logs WHERE owner_id = me;
  END IF;
  SELECT * INTO answer FROM public.save_choice WHERE owner_id = me;
  RETURN pg_catalog.jsonb_build_object('is_on', COALESCE(answer.is_on, false), 'epoch', COALESCE(answer.epoch, 0), 'notice', COALESCE(answer.notice, 0));
END $$;
REVOKE ALL ON FUNCTION public.save_choose(boolean,integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_choose(boolean,integer) TO authenticated;

-- Delete a date range: the marker that sync_purge_range writes also clears the account's check-offs in that range.
-- Late copies from another phone are caught by the guard above.
CREATE FUNCTION public.routine_sync_purge() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.deleted_at IS NULL AND NEW.cutoff_ms IS NOT NULL THEN
    -- First what they used, while they still say so: it stays used (the app does the same, deleteRoutineCheckIns).
    -- Stamped now, not as the marker is: a marker sits at the far edge of what the guard accepts, and a later change could not beat it.
    UPDATE public.daily_items i SET on_hand_total = public.routine_left(i.on_hand_total, gone.used), device_id = NEW.device_id,
        updated_at = greatest(i.updated_at + 1, floor(extract(epoch FROM pg_catalog.now()) * 1000)::bigint)
      FROM (SELECT l.item_id, sum(l.on_hand_used) AS used FROM public.daily_logs l
             WHERE l.owner_id = NEW.owner_id AND l.deleted_at IS NULL AND l.updated_at <= NEW.cutoff_ms AND l.status = 'done' AND COALESCE(l.undone, 0) <> 1 AND l.on_hand_used > 0
               AND public.routine_log_in_range(l.day, l.at, NEW.from_day, NEW.to_day, NEW.tz) GROUP BY l.item_id) gone
     WHERE i.owner_id = NEW.owner_id AND i.id::text = gone.item_id AND i.deleted_at IS NULL AND i.on_hand_total IS NOT NULL;
    UPDATE public.daily_logs l SET deleted_at = NEW.updated_at, updated_at = NEW.updated_at, device_id = NEW.device_id
     WHERE l.owner_id = NEW.owner_id AND l.deleted_at IS NULL AND l.updated_at <= NEW.cutoff_ms
       AND public.routine_log_in_range(l.day, l.at, NEW.from_day, NEW.to_day, NEW.tz);
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.routine_sync_purge() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER routine_sync_purge AFTER INSERT ON public.purges FOR EACH ROW EXECUTE FUNCTION public.routine_sync_purge();

-- As in 0002 (F5): the service key must not get round the guards.
REVOKE TRUNCATE, TRIGGER, REFERENCES ON TABLE public.save_choice FROM service_role;
REVOKE TRUNCATE, TRIGGER, REFERENCES ON TABLE public.daily_blocks FROM service_role;
REVOKE TRUNCATE, TRIGGER, REFERENCES ON TABLE public.daily_pauses FROM service_role;
REVOKE TRUNCATE, TRIGGER, REFERENCES ON TABLE public.daily_items FROM service_role;
REVOKE TRUNCATE, TRIGGER, REFERENCES ON TABLE public.daily_compounds FROM service_role;
REVOKE TRUNCATE, TRIGGER, REFERENCES ON TABLE public.daily_placements FROM service_role;
REVOKE TRUNCATE, TRIGGER, REFERENCES ON TABLE public.daily_types FROM service_role;
REVOKE TRUNCATE, TRIGGER, REFERENCES ON TABLE public.daily_logs FROM service_role;

COMMIT;
