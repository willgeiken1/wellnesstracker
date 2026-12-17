import { app } from "../runtime.js";
import { applyHomeMigration, homeV2Migrated, pickHomeV2 } from "./home-migrate.js";
import { noteOuraConnected, ouraReturnDialog } from "./oura-gate.js";
import { DEFAULT_ROUTINE_BLOCKS, mergeDailyRoutines, wellFormedDeep } from "./daily-routines-store.js";

/* Supabase account, backup, and Oura sync. */
/* ================= Cloud: account, backup, Oura ================= */
const SB_URL = "https://pvodxxmfgflvgvbdotlv.supabase.co";
app.SB_URL = SB_URL;

const SB_KEY = "sb_publishable_V8kPahG0KFWgaRVhEHuHrA_iQmEGOpZ";
app.SB_KEY = SB_KEY;

   // publishable key: designed to be public
let sb = null, session = null, pushTimer = null, ouraBusy = false;
app.sb = sb;
app.session = session;
app.pushTimer = pushTimer;
app.ouraBusy = ouraBusy;
app.cloudPullOk = false;
app.authEpoch = app.authEpoch || 0;

/* Which sign-in a request belongs to. A token refresh keeps the same account and the same
   count, so its reply still lands; a sign-out or a sign-in moves the count on. */
function ownsLocal() {
  const s = app.session;
  return !!s && !!s.user && (!app.state.ownerId || app.state.ownerId === s.user.id);
}
/* Another tab can sign in as someone else. This page then holds one account's data under the
   other's sign-in, so nothing syncs or deletes until the page reloads and claims its own data. */
function authStamp() {
  const s = app.session;
  return ownsLocal() ? { uid: s.user.id, epoch: app.authEpoch, token: s.access_token } : null;
}
function authStill(stamp) {
  return !!stamp && ownsLocal() && app.session.user.id === stamp.uid && app.authEpoch === stamp.epoch;
}
/* A function call carries this sign-in's own token. Left to itself the client reads the newest
   stored token, which another tab may already have switched to another account. Same sign-in:
   its current token, so one refreshed since the stamp still works. */
function authHeaders(stamp) {
  const token = authStill(stamp) ? app.session.access_token : stamp && stamp.token;
  return token ? { Authorization: `Bearer ${token}` } : undefined;
}
const OTHER_ACCOUNT = "Another window signed in to a different account. Reload this page first.";
app.OTHER_ACCOUNT = OTHER_ACCOUNT;
app.ownsLocal = ownsLocal; app.authStamp = authStamp;
app.authStill = authStill;
app.authHeaders = authHeaders;

try {
  if (window.supabase && window.supabase.createClient) {
    app.sb = window.supabase.createClient(app.SB_URL, app.SB_KEY, { auth: { persistSession: true, autoRefreshToken: true, storageKey: "liftlog-auth" } });
  }
} catch (e) { app.sb = null; }

   // offline or blocked: the app keeps working locally

function schedulePush() {
  if (!app.sb || !app.session) return;
  clearTimeout(app.pushTimer);
  app.pushTimer = setTimeout(app.cloudPush, 1500);
}
app.schedulePush = schedulePush;

/* Only these app lock fields sync. A Face ID credential belongs to one phone and stays in its localStorage. */
function syncedAppLock(lock) {
  if (!lock || typeof lock !== "object" || Array.isArray(lock)) return { enabled: false, updatedAt: 0 };
  const out = { enabled: !!lock.enabled, updatedAt: typeof lock.updatedAt === "number" && Number.isFinite(lock.updatedAt) ? lock.updatedAt : 0 };
  if (lock.method === "platform" || lock.method === "passcode") out.method = lock.method;
  if (typeof lock.passcodeHash === "string" && lock.passcodeHash) out.passcodeHash = lock.passcodeHash;
  return out;
}
app.syncedAppLock = syncedAppLock;

function userDataBlob() {
  return { machineNotes: app.state.machineNotes || {}, measurements: app.state.measurements || {}, uniEx: app.state.uniEx || {}, layout: app.state.layout || {}, brief: app.state.brief || null, weeklyReports: app.state.weeklyReports || null, muscleMode: app.state.muscleMode, showProgression: app.state.showProgression !== false, settingsAt: app.state.settingsAt || 0, cardio: app.state.cardio ? { ...app.state.cardio, live: null } : null, food: app.state.food, goals: app.state.goals, theme: app.state.theme, profile: app.state.profile, workouts: app.state.workouts, sessions: app.state.sessions, plan: app.state.plan, restSeconds: app.state.restSeconds,
           deleted: app.state.deleted || [], updatedAt: app.state.updatedAt || Date.now(), planAt: app.state.planAt || {},
           appLock: syncedAppLock(app.state.appLock), purges: app.state.purges || [], checkins: app.state.checkins || null, checkinDeleted: app.state.checkinDeleted || [],
           dailyRoutines: app.state.dailyRoutines ? wellFormedDeep(app.state.dailyRoutines) : null,
           // The cloud copy this phone last merged. Another one comes back to merge first, so a
           // save from another phone isn't replaced. A restored backup replaces it on purpose.
           ...(app.restorePending && app.restorePending() ? { restoreId: app.state.restoreId } : { seenRev: +app.state.cloudRev || 0 }) };
}
app.userDataBlob = userDataBlob;

/* PostgREST says this when the migration has not been applied yet. */
function mergeRpcMissing(error) {
  if (!error) return false;
  const code = String(error.code || "");
  const msg = `${error.message || ""} ${error.details || ""} ${error.hint || ""}`;
  return code === "PGRST202" || code === "42883" || /could not find the function/i.test(msg) || /merge_user_data/i.test(msg) && /does not exist|schema cache/i.test(msg);
}

/* A failed backup used to pass in silence. Say so once in a while, and only when the phone
   thinks it is online, since offline saves are expected and retried. */
const CLOUD_FAIL_TOAST_MS = 30 * 60 * 1000;
let lastCloudFailToast = 0;
function noteCloudFail() {
  app.cloudFailAt = Date.now();
  refreshCloudStatus();
  const online = typeof navigator === "undefined" || navigator.onLine !== false;
  if (!online || app.cloudFailAt - lastCloudFailToast < CLOUD_FAIL_TOAST_MS) return;
  // A live Undo (like a deleted food) keeps its toast; the Settings line still shows the failure.
  if (app.toastUndo) return;
  lastCloudFailToast = app.cloudFailAt;
  if (typeof app.toast === "function") app.toast("Couldn't back up just now. Everything is still saved on this phone, and it will try again.");
}
app.noteCloudFail = noteCloudFail;
app.resetCloudFailToast = () => { lastCloudFailToast = 0; };

/* The Settings line: when the last try failed, say so, with the day if it isn't today. */
export function cloudStatusText(lastCloud, failAt, now = Date.now()) {
  const when = (t) => {
    const d = new Date(t), today = new Date(now);
    const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    return d.toDateString() === today.toDateString() ? time : d.toLocaleDateString([], { month: "short", day: "numeric" }) + ", " + time;
  };
  if (failAt && failAt > (lastCloud || 0)) return lastCloud ? "Couldn't back up · last saved " + when(lastCloud) : "Couldn't back up yet";
  return lastCloud ? "On · saved " + when(lastCloud) : "On";
}
app.cloudStatusText = cloudStatusText;

/* Settings may be open when a backup finishes or fails, so update its line in place. */
function refreshCloudStatus() {
  if (typeof document === "undefined" || typeof document.querySelector !== "function") return;
  const el = document.querySelector("[data-cloud-status]");
  if (el) el.textContent = cloudStatusText(app.state.lastCloud, app.cloudFailAt);
}
app.refreshCloudStatus = refreshCloudStatus;

function rememberCloudPush() {
  app.cloudFailAt = 0;
  app.state.lastCloud = Date.now();
  // Another tab may have put another account in the main copy meanwhile: this page's goes to its own.
  if (app.writeLocal) app.writeLocal(); else { try { localStorage.setItem(app.KEY, JSON.stringify(app.state)); } catch (e) { /* the next save retries */ } }
  refreshCloudStatus();
}

function layoutObject(layout) {
  return layout && typeof layout === "object" && !Array.isArray(layout) ? layout : null;
}

/* The last pulled real edit. A seed compares against this instead of the clock. */
function rememberPulledHome(remoteLayout) {
  const home = remoteLayout && remoteLayout.homeV2;
  if (!home || typeof home !== "object" || Array.isArray(home) || homeV2Migrated(home)) return;
  if (typeof home.updatedAt === "number" && Number.isFinite(home.updatedAt)) app.homeV2PulledAt = home.updatedAt;
}

function keepHomeV2(remoteLayout) {
  rememberPulledHome(layoutObject(remoteLayout));
  const picked = pickHomeV2(app.state.layout, layoutObject(remoteLayout));
  if (!picked) return;
  if (!layoutObject(app.state.layout)) app.state.layout = {};
  app.state.layout.homeV2 = picked;
}

/* Used only when merge_user_data is not deployed yet. The function itself merges homeV2. */
async function cloudPushFallback(blob, stamp) {
  try {
    const { data, error } = await app.sb.from("user_data").select("data").eq("user_id", stamp.uid).maybeSingle();
    if (!authStill(stamp)) return;
    if (!error && data && data.data) {
      app.state.machineNotes = app.mergeMachineNotes(app.state.machineNotes, data.data.machineNotes);
      keepHomeV2(data.data.layout);
    }
  } catch (e) { /* offline: send this phone's copy; the next pull merges */ }
  if (!authStill(stamp)) return;
  blob.machineNotes = app.state.machineNotes || {};
  blob.layout = app.state.layout || {};
  try {
    const { error } = await app.sb.from("user_data").upsert({ user_id: stamp.uid, data: blob, updated_at: new Date().toISOString() });
    if (!authStill(stamp)) return;   // signed out or switched account meanwhile: the reply isn't this page's
    if (!error) {
      if (blob.restoreId && blob.restoreId === app.state.restoreId) app.state.restoreSent = blob.restoreId;   // the whole copy went up
      rememberCloudPush();
    } else noteCloudFail();
  } catch (e) {   // offline: the next save or app open retries
    if (!authStill(stamp)) return;
    noteCloudFail();
  }
}

/* JSON with object keys sorted: the server hands objects back in its own key order. */
function sortedJson(v) {
  if (Array.isArray(v)) return `[${v.map(sortedJson).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${sortedJson(v[k])}`).join(",")}}`;
  return JSON.stringify(v) ?? "null";
}
/* Another phone restored a backup, which replaced the cloud's meals and cardio, deletions
   included. A deletion this phone still holds from before that would delete a restored entry
   again, here and then in the cloud, so it gives way, once per restore. This phone's own
   restore, still waiting to go up, comes first. */
function adoptRemoteRestore(r) {
  const id = r && typeof r.restoreId === "string" && r.restoreId ? r.restoreId : null;
  if (!id || id === app.state.restoreId) return false;
  if (app.restorePending && app.restorePending()) return false;
  const idsOf = (...lists) => new Set(lists.flatMap((l) => (Array.isArray(l) ? l : [])).map((e) => e && e.id).filter((x) => typeof x === "string"));
  const keep = (marks, held) => (Array.isArray(marks) ? marks.filter((m) => !held.has(markId(m))) : marks);
  const f = r.food && typeof r.food === "object" ? r.food : null;
  const c = r.cardio && typeof r.cardio === "object" ? r.cardio : null;
  if (f && app.state.food) app.state.food.deleted = keep(app.state.food.deleted, idsOf(...Object.values(f.days && typeof f.days === "object" ? f.days : {}), f.saved));
  if (c && app.state.cardio) app.state.cardio.deleted = keep(app.state.cardio.deleted, idsOf(c.sessions, c.saved));
  app.state.restoreId = id; app.state.restoreSent = id;   // seen, so it isn't sent back up as this phone's restore
  return true;
}
app.adoptRemoteRestore = adoptRemoteRestore;

/* Merge the reply's meals and cardio into this phone's. True when anything changed, so a
   reply that only reorders keys doesn't save and push again. */
function keepEntries(data) {
  if (app.restorePending && app.restorePending()) return false;
  const food = data.food && typeof data.food === "object" && app.mergeFood ? data.food : null;
  const cardio = data.cardio && typeof data.cardio === "object" && app.mergeCardio ? data.cardio : null;
  if (!food && !cardio) return false;
  const before = sortedJson([app.state.food, app.state.cardio]);
  if (food) app.mergeFood(food);
  if (cardio) app.mergeCardio(cardio);
  if (app.applyPurges) app.applyPurges(app.state);   // a deleted date range stays deleted, as on a pull
  if (app.noteEntries) app.noteEntries();   // entries from the reply keep their own edit times
  return sortedJson([app.state.food, app.state.cardio]) !== before;
}
app.keepEntries = keepEntries;

async function cloudPush() {
  if (!app.sb || !app.session || !app.session.user || !app.session.user.id) return;
  const blob = userDataBlob();
  const stamp = authStamp();
  if (!stamp) return;
  const restoreGen = app.state.restoreId || null;
  try {
    const { data, error } = await app.sb.rpc("merge_user_data", { p_data: blob });
    // Signed out or another account signed in while this push was out: its reply isn't this
    // page's. A token refresh keeps the same sign-in, so its reply still lands.
    if (!authStill(stamp)) return;
    if (!error && data && typeof data === "object") {
      if ((app.state.restoreId || null) !== restoreGen) return;   // a backup was restored meanwhile: this reply is the copy from before it
      if (data.conflict === true) {
        // Another phone saved since this one last pulled. Nothing was written: merge its copy, and
        // the save pushes the merged copy again.
        if (data.data && typeof data.data === "object") {
          // This phone is mid-push, so its own workouts, plan and theme are its unsent edits: keep
          // them, as a push did before. Everything with its own edit times merges as on a pull.
          adoptRemoteRestore(data.data);   // another phone's restore first, so an old deletion here doesn't undo it
          app.mergeRemote(data.data, { keepLocalWhole: true });
          applyHomeMigration(app.state, Date.now(), { afterMerge: true });
          app.state.cloudRev = +data.data.serverRev || 0;   // exactly the copy just merged, so the next push matches it
        }
        app.save();
        if (typeof app.render === "function") app.render();
        return;
      }
      if (typeof data.serverRev === "number") app.state.cloudRev = data.serverRev;   // the copy this push just wrote
      // A note edited while this push was in flight is newer than the reply, so merge instead of replacing.
      let notesChanged = false;
      if (data.machineNotes && typeof data.machineNotes === "object") {
        const before = JSON.stringify(app.normalizeMachineNotes(app.state.machineNotes));
        app.state.machineNotes = app.mergeMachineNotes(app.state.machineNotes, data.machineNotes);
        notesChanged = JSON.stringify(app.state.machineNotes) !== before;
      }
      if (data.layout) keepHomeV2(data.layout);
      // The server merges meals and cardio entry by entry, so the reply can hold another phone's
      // newer edit. An edit made here while the push was in flight is newer still and stays.
      // A restore this push carried has now replaced the cloud's meals and cardio.
      if (blob.restoreId && blob.restoreId === app.state.restoreId) app.state.restoreSent = blob.restoreId;
      const adopted = adoptRemoteRestore(data);
      const entriesChanged = keepEntries(data) || adopted;
      // A push can rename the other phone's log. Take that id back, or the next edit writes the old one.
      let routinesChanged = false;
      if (data.dailyRoutines && typeof data.dailyRoutines === "object" && !Array.isArray(data.dailyRoutines)) {
        const beforeRoutines = JSON.stringify(app.state.dailyRoutines || null);
        app.state.dailyRoutines = mergeDailyRoutines(app.state.dailyRoutines, data.dailyRoutines);
        if (app.applyPurges) app.applyPurges(app.state);   // a range deleted while the push was out stays deleted
        routinesChanged = JSON.stringify(app.state.dailyRoutines || null) !== beforeRoutines;
      }
      rememberCloudPush();
      if (notesChanged || entriesChanged || routinesChanged) {
        app.save();
        if (typeof app.render === "function") app.render();
      }
      return;
    }
    if (!(error && mergeRpcMissing(error))) { if (error) noteCloudFail(); return; }
  } catch (e) {   // offline: the next save or app open retries
    if (!authStill(stamp)) return;
    noteCloudFail();
    return;
  }
  if (!authStill(stamp)) return;
  await cloudPushFallback(blob, stamp);
}
app.cloudPush = () => (ownsLocal() ? cloudPush() : Promise.resolve());   // never back up one account into another's
app.mergeRpcMissing = mergeRpcMissing;

function hasOwn(obj, key) {
  return !!obj && Object.prototype.hasOwnProperty.call(obj, key) && obj[key] != null;
}

/* The winner keeps its sets. Fields an older app never stored are copied from the other
   phone when that phone still has them. Order and removals only move when the sets match,
   so a later log is not hidden by a stale removal. */
function withFreestyleMeta(winner, other) {
  if (!winner || !other) return winner;
  const patch = {};
  if (!hasOwn(winner, "origin") && other.origin) patch.origin = other.origin;
  const sameEntries = JSON.stringify(winner.entries || []) === JSON.stringify(other.entries || []);
  if (sameEntries) {
    if (!hasOwn(winner, "order") && Array.isArray(other.order)) patch.order = other.order;
    if (!hasOwn(winner, "extra") && Array.isArray(other.extra)) patch.extra = other.extra;
    if (!hasOwn(winner, "removed") && Array.isArray(other.removed)) patch.removed = other.removed;
    if (!hasOwn(winner, "swaps") && other.swaps && typeof other.swaps === "object") patch.swaps = other.swaps;
  }
  return Object.keys(patch).length ? { ...winner, ...patch } : winner;
}
app.withFreestyleMeta = withFreestyleMeta;

function markId(mark) {
  if (typeof app.deletedId === "function") return app.deletedId(mark);
  if (typeof mark === "string") return mark;
  if (mark && typeof mark === "object" && typeof mark.id === "string") return mark.id;
  return "";
}

function markAt(mark) {
  if (typeof app.deletedAt === "function") return app.deletedAt(mark);
  if (mark && typeof mark === "object" && typeof mark.at === "number" && Number.isFinite(mark.at) && mark.at > 0) return mark.at;
  return 0;
}

function pruneMarks(list) {
  if (typeof app.pruneDeleted === "function") return app.pruneDeleted(list);
  return Array.isArray(list) ? list : [];
}

function loggedSets(s) {
  if (!s || !Array.isArray(s.entries)) return 0;
  return s.entries.reduce((n, e) => n + ((e && Array.isArray(e.sets) && e.sets.length) || 0), 0);
}

/* An untimed marker is what an empty discard used to sync. It must not erase an
   unfinished freestyle that now has sets. A timed delete still wins when the
   session has not been edited since that delete. state.js owns the rule so a
   reload applies the same markers a sync merge does. */
function markerDrops(s, marks) {
  if (typeof app.sessionDroppedByDeleted === "function") return app.sessionDroppedByDeleted(s, marks);
  const id = s && s.id;
  if (!id) return false;
  const hits = [];
  for (const m of marks || []) if (markId(m) === id) hits.push(m);
  if (!hits.length) return false;
  const live = !s.finishedAt && s.origin === "freestyle" && loggedSets(s) > 0;
  if (!live) return true;
  const mod = s.mod || 0;
  return hits.some((m) => {
    const at = markAt(m);
    return at > 0 && mod <= at;
  });
}

function freestyleBeatsMark(s, marks) {
  if (typeof app.freestyleBeatsDeleted === "function") return app.freestyleBeatsDeleted(s, marks);
  return !!(s && !s.finishedAt && s.origin === "freestyle" && loggedSets(s) > 0 && (marks || []).some((m) => markId(m) === s.id));
}

/* Combines the cloud copy with this phone's copy so nothing logged on either side is lost. */
function mergeRemote(r, opts) {
  r = r || {};
  const keepLocalWhole = !!(opts && opts.keepLocalWhole);
  const rev = Math.max(+r.serverRev || 0, +r.cloudRev || 0);   // the cloud copy this one has seen
  if (rev > (+app.state.cloudRev || 0)) app.state.cloudRev = rev;
  if (app.unionPurges) app.state.purges = app.unionPurges(app.state.purges, r.purges);
  if (app.mergeCheckins) {
    const c = app.mergeCheckins(app.state, r);
    app.state.checkins = c.checkins;
    app.state.checkinDeleted = c.checkinDeleted;
  }
  /* Missing or null means this blob has no routines copy. An older app pushes
     the rest of the blob without this key; wiping the phone that has the logs
     would drop them. A real store merges per row. */
  if (r.dailyRoutines && typeof r.dailyRoutines === "object" && !Array.isArray(r.dailyRoutines)) {
    app.state.dailyRoutines = mergeDailyRoutines(app.state.dailyRoutines, r.dailyRoutines);
  }
  // A synced credentialId (from an older build) is ignored. This phone's own credential is never touched here.
  if (r.appLock && (r.appLock.updatedAt || 0) > ((app.state.appLock && app.state.appLock.updatedAt) || 0)) app.state.appLock = syncedAppLock(r.appLock);
  const marks = [...(app.state.deleted || []), ...(r.deleted || [])];
  const byId = new Map();
  // This phone's copy goes first so it wins ties (e.g. right after converting units).
  // An older app drops origin, order, extra, removed, and swaps. Those come back from the
  // other copy when the logged sets are the same, and origin comes back even after a new set.
  // A deletion marker for an empty freestyle loses to a copy that has sets.
  [...app.state.sessions, ...(r.sessions || [])].forEach((s) => {
    if (!s || markerDrops(s, marks)) return;
    const cur = byId.get(s.id);
    const better = (a, b) => (a.mod || 0) !== (b.mod || 0) ? (a.mod || 0) > (b.mod || 0)
      : app.setCount(a) > app.setCount(b) || (a.finishedAt && !b.finishedAt && app.setCount(a) >= app.setCount(b));
    if (!cur) byId.set(s.id, s);
    else if (better(s, cur)) byId.set(s.id, withFreestyleMeta(s, cur));
    else byId.set(s.id, withFreestyleMeta(cur, s));
  });
  app.state.sessions = [...byId.values()];
  const beatMarker = new Set();
  for (const s of byId.values()) {
    if (freestyleBeatsMark(s, marks)) beatMarker.add(s.id);
  }
  if (r.goals && (!app.state.goals || (r.goals.updatedAt || 0) > (app.state.goals.updatedAt || 0))) app.state.goals = r.goals;
  if (r.brief && (r.brief.updatedAt || 0) > ((app.state.brief && app.state.brief.updatedAt) || 0)) app.state.brief = r.brief;
  if (app.mergeWeeklyReports) app.state.weeklyReports = app.mergeWeeklyReports(app.state.weeklyReports, r.weeklyReports);
  const restoring = app.restorePending && app.restorePending();   // a restored backup's meals and cardio stand until they're backed up
  if (r.food && !restoring) app.mergeFood(r.food);
  if (r.cardio && !restoring) app.mergeCardio(r.cardio);
  if (r.measurements) Object.entries(r.measurements).forEach(([d, m]) => { const l = app.meas()[d]; if (!l || (m.at || 0) > (l.at || 0)) app.meas()[d] = m; });
  app.state.machineNotes = app.mergeMachineNotes(app.state.machineNotes, r.machineNotes);
  const layoutBefore = app.state.layout;
  const remoteLayout = layoutObject(r.layout);
  rememberPulledHome(remoteLayout);
  if ((r.settingsAt || 0) > (app.state.settingsAt || 0)) {
    if (r.muscleMode) app.state.muscleMode = r.muscleMode;
    if (typeof r.showProgression === "boolean") app.state.showProgression = r.showProgression;
    if (remoteLayout) app.state.layout = remoteLayout;
    if (r.uniEx) app.state.uniEx = r.uniEx;
    app.state.settingsAt = r.settingsAt;
  }
  const pickedHome = pickHomeV2(layoutBefore, remoteLayout);
  if (pickedHome) {
    if (!layoutObject(app.state.layout)) app.state.layout = {};
    app.state.layout.homeV2 = pickedHome;
  }
  if (r.profile && app.mergeWeighIns) {
    app.state.profile = app.mergeWeighIns(app.state.profile, r.profile, app.state.purges);
  }
  if (!keepLocalWhole && (r.updatedAt || 0) > (app.state.updatedAt || 0)) {
    if (Array.isArray(r.workouts) && r.workouts.length) app.state.workouts = r.workouts;
    if (r.plan) app.state.plan = r.plan;
    if (r.planAt && typeof r.planAt === "object") app.state.planAt = r.planAt;
    if (r.restSeconds) app.state.restSeconds = r.restSeconds;
    if (r.theme) { app.state.theme = r.theme; app.applyTheme(); }
  }
  app.state.deleted = pruneMarks(marks.filter((m) => !beatMarker.has(markId(m))));
  if (app.applyPurges) app.applyPurges(app.state);
  if (Array.isArray(app.state.deleted)) app.state.deleted = pruneMarks(app.state.deleted);
  if (app.state.oura && app.state.oura.days && app.datePurged) {
    Object.keys(app.state.oura.days).forEach((d) => { if (app.datePurged(d)) delete app.state.oura.days[d]; });
  }
  if (app.noteEntries) app.noteEntries();   // entries merged in keep their own edit times
}
app.mergeRemote = mergeRemote;

async function cloudPull() {
  app.cloudPullOk = false;
  if (!app.sb || !app.session) return;
  const stamp = authStamp();
  if (!stamp) return;
  const restoreGen = app.state.restoreId || null;
  const restoreWasPending = !!(app.restorePending && app.restorePending());
  try {
    const { data, error } = await app.sb.from("user_data").select("data").eq("user_id", stamp.uid).maybeSingle();
    if (!authStill(stamp)) return;   // signed out or switched account meanwhile: this copy isn't theirs
    if ((app.state.restoreId || null) !== restoreGen) return;   // a backup was restored meanwhile: this copy is from before it
    if (restoreWasPending && !app.restorePending()) return;   // the restore went up meanwhile: this copy may be from before it
    if (error) return;
    if (data && data.data) {
      adoptRemoteRestore(data.data);
      app.mergeRemote(data.data);
      applyHomeMigration(app.state, Date.now(), { afterMerge: true });
      app.state.cloudRev = +data.data.serverRev || 0;   // exactly the cloud copy just merged
    }
    app.cloudPullOk = true;
    app.save();
    app.render();
  } catch (e) { /* offline */ }
}
app.cloudPull = cloudPull;

async function ouraRefresh(force) {
  if (!app.sb || !app.session || app.ouraBusy) return;
  const stamp = authStamp();
  if (!stamp) return;
  let dropped = false;
  app.ouraBusy = true;
  try {
    const { data: c } = await app.sb.from("oura_connections").select("*").eq("user_id", stamp.uid).maybeSingle();
    if (!authStill(stamp)) { dropped = true; return; }
    noteOuraConnected(app.state, !!c, { seed: !!app.cloudPullOk });
    app.state.oura.lastError = c ? c.last_error : null;
    if (c) {
      const stale = !c.last_sync || Date.now() - new Date(c.last_sync).getTime() > 3 * 3600_000;
      if (force || stale) {
        app.ui.ouraSyncing = true; app.render();
        const { error } = await app.sb.functions.invoke("oura-sync", { body: { days: c.last_sync ? 14 : 120 }, headers: authHeaders(stamp) });
        app.ui.ouraSyncing = false;
        if (!authStill(stamp)) { dropped = true; return; }
        if (error) app.toast("Couldn't sync Oura right now. Try Sync now in Settings.");
      }
      const { data: rows } = await app.sb.from("oura_days").select("day, data").eq("user_id", stamp.uid).gte("day", app.addDays(app.today(), -150));
      if (!authStill(stamp)) { dropped = true; return; }
      if (rows) {
        const days = {};
        rows.forEach((r) => { if (!(app.datePurged && app.datePurged(r.day))) days[r.day] = r.data; });
        app.state.oura.days = days;
        app.state.oura.lastSync = Date.now();
      }
    }
    app.save();
  } catch (e) { /* offline */ }
  finally {
    app.ui.ouraSyncing = false;
    app.ouraBusy = false;
    app.render();
    // The account that is signed in now was turned away while this one was busy: read its own.
    if (dropped && app.session && app.session.user && app.state.ownerId === app.session.user.id) app.ouraRefresh(false);
  }
}
app.ouraRefresh = ouraRefresh;

/* Each account's copy on this device, kept aside while another account is signed in. The owner
   key says whose data the main copy holds, so a page left on another account never writes over it. */
const accountKey = (uid) => `${app.KEY}:account:${uid}`;
const OWNER_KEY = () => `${app.KEY}:owner`;
app.accountKey = accountKey;
app.ownerKey = OWNER_KEY;

const readCopy = (key) => { try { return JSON.parse(localStorage.getItem(key) || "null"); } catch (e) { return null; } };

/* Joins copies of one account's data the way a sync would, so no tab's changes are dropped. The
   newest is the base. app.state is untouched. */
function joinCopies(copies) {
  const list = copies.filter(Boolean).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  if (list.length < 2) return list[0] || null;
  const live = app.state;
  try {
    app.replaceState(app.migrate(JSON.parse(JSON.stringify(list[0]))));
    for (const other of list.slice(1)) app.mergeRemote(other);
    return app.state;
  } finally { app.replaceState(live); }
}
app.joinCopies = joinCopies;
/* Joins another copy of this page's data into it. When the other copy is newer it's the base, so its
   edits to the same entries win; when it isn't, it merges in place as before. */
function joinInto(other) {
  if ((other.updatedAt || 0) <= (app.state.updatedAt || 0)) { app.mergeRemote(other); return; }
  const lastCloud = Math.max(app.state.lastCloud || 0, other.lastCloud || 0);
  app.replaceState(joinCopies([app.state, other]));
  if (lastCloud) app.state.lastCloud = lastCloud;
}
app.joinInto = joinInto;

/* Sets the leaving account's copy aside: this page's, the main copy's (another tab of the account
   may have saved later) and any kept copy already there, joined. Oura days come back from the
   cloud, so they're left out. If there's no room, the main copy makes way (its data is in the
   join, or was kept aside first) and comes back if that still isn't enough. False when the copy
   couldn't be kept. */
function keepAside(st) {
  const key = accountKey(st.ownerId);
  const stored = readCopy(app.KEY);
  const existing = readCopy(key);
  let best;
  try {
    best = joinCopies([st, stored && stored.ownerId === st.ownerId && stored !== st ? stored : null,
      existing && existing.ownerId === st.ownerId ? existing : null]);
  } catch (e) { return false; }   // a copy that can't be joined is never dropped: the switch waits
  const text = JSON.stringify({ ...best, oura: { ...(best.oura || {}), days: {} } });
  try { localStorage.setItem(key, text); return true; } catch (e) { /* full: try once more with room made */ }
  let main = null;
  try {
    main = localStorage.getItem(app.KEY);
    if (!stored || stored.ownerId !== st.ownerId) return false;   // only a copy of this account's data makes way
    localStorage.removeItem(app.KEY); localStorage.setItem(key, text); return true;
  } catch (e) { try { if (main) localStorage.setItem(app.KEY, main); } catch (err) {} return false; }
}

/* Another tab may have put a different account's data, or a guest's, in the main copy since this
   page loaded. It's set aside before this page writes over it. False when it can't be kept. */
function keepOtherMain(uid) {
  let stored = null;
  try { stored = JSON.parse(localStorage.getItem(app.KEY) || "null"); } catch (e) { return true; }   // nothing readable to keep
  if (!stored || stored.ownerId === uid) return true;
  if ((stored.ownerId || null) === (app.state.ownerId || null)) {
    // Another tab of the same guest may have saved since this page loaded: it's the same person's data.
    if (!stored.ownerId && stored.updatedAt) joinInto(stored);
    return true;
  }
  if (stored.ownerId) return keepAside(stored);
  if (!stored.updatedAt) return true;   // an untouched guest copy holds nothing to keep
  try {   // a guest used the device in another tab: their saves wait for the next sign-in
    const saved = readCopy(GUEST_KEY());
    localStorage.setItem(GUEST_KEY(), JSON.stringify(saved && !saved.ownerId ? joinCopies([stored, saved]) : stored));
    return true;
  } catch (e) { return false; }
}

/* What this account last had on this device, if anything, read as load() would read it. */
function keptCopyFor(uid) {
  try {
    const raw = localStorage.getItem(accountKey(uid));
    const kept = raw ? app.migrate(JSON.parse(raw)) : null;
    if (kept && kept.ownerId === uid) return app.applyHomeMigration ? app.applyHomeMigration(kept) : kept;
  } catch (e) { /* unreadable: start from the cloud copy */ }
  return null;
}

/* What a guest logged, for an account to take in. Their defaults, settings, profile and deletes
   never outrank the account's own: only their own logs and weigh-ins join. */
function guestPart(st) {
  if (!st || !st.updatedAt) return null;
  const p = st.profile && typeof st.profile === "object" ? st.profile : {};
  return { ...st, ownerId: null, updatedAt: 0, settingsAt: 0, cloudRev: 0, purges: [], deleted: [], layout: null, appLock: null,
    goals: null, brief: null, checkinDeleted: [], oura: null,
    profile: { weighIns: Array.isArray(p.weighIns) ? p.weighIns : [], updatedAt: 0 },
    food: st.food ? { ...st.food, deleted: [], updatedAt: 0 } : st.food,
    cardio: st.cardio ? { ...st.cardio, live: null, deleted: [], updatedAt: 0 } : st.cardio,
    dailyRoutines: guestRoutines(st.dailyRoutines),
    machineNotes: onlyNew(st.machineNotes, app.state && app.state.machineNotes),
    measurements: onlyNew(st.measurements, app.state && app.state.measurements) };
}
/* The entries the account has none of: a guest's note or measurement never replaces the account's. */
function onlyNew(theirs, mine) {
  const out = {};
  const have = mine && typeof mine === "object" ? mine : {};
  if (theirs && typeof theirs === "object") for (const [k, v] of Object.entries(theirs)) if (!Object.hasOwn(have, k)) out[k] = v;
  return out;
}
/* A guest's routine logs and the routines they made join. Routines the account also has (the
   defaults share ids) stay the account's, with the account's settings. */
function guestRoutines(dr) {
  if (!dr || typeof dr !== "object" || Array.isArray(dr)) return null;
  let mine = app.state && app.state.dailyRoutines;
  if (!mine || typeof mine !== "object") mine = { prefs: null };
  const theirs = (list) => (Array.isArray(list) ? list : []);
  const only = (k) => {
    const have = new Set(theirs(mine[k]).map((x) => x && x.id));
    if (k === "blocks") DEFAULT_ROUTINE_BLOCKS.forEach((b) => have.add(b.id));   // the defaults stay the account's own
    return theirs(dr[k]).filter((x) => x && !have.has(x.id));
  };
  return { updatedAt: 0, blocks: only("blocks"), items: only("items"), placements: only("placements"),
    compounds: only("compounds"), logs: only("logs"), prefs: mine.prefs };
}
/* A guest page left open after another tab signed in saves here, and the next sign-in takes it. */
const GUEST_KEY = () => `${app.KEY}:guest`;
app.guestKey = GUEST_KEY;
function takeGuestSaves() {
  const saved = readCopy(GUEST_KEY());
  if (!saved || saved.ownerId) return false;
  const part = guestPart(saved);
  if (part) app.mergeRemote(part);
  return true;
}

/* Keeps two accounts on one device from mixing. The account leaving keeps what it hasn't backed up
   yet and gets it back on its next sign-in here, where the usual sync merges it with the cloud copy.
   Guest data goes to the account that signs in. False when the leaving account's unsaved changes
   can't be kept: then nothing changes, and the caller signs the new account back out. */
function claimLocalFor(uid) {
  app.authEpoch += 1;   // anything still in flight belongs to the sign-in before this one
  if (app.state.ownerId === uid) {
    let owner = null;
    try { owner = localStorage.getItem(OWNER_KEY()); } catch (e) {}
    const leftover = keptCopyFor(uid);   // saved by a page that was left on this account meanwhile
    const guestSaves = !!readCopy(GUEST_KEY());
    if (leftover || guestSaves || owner !== uid) {   // this page's account takes the main copy back
      let joined = null;   // the newer of the two is the base, so its edits to the same entries win
      try { joined = leftover ? joinCopies([app.state, leftover]) : null; } catch (e) { return false; }
      if (!keepOtherMain(uid)) return false;
      if (joined) app.replaceState(joined);
      const tookGuest = takeGuestSaves();
      try {
        localStorage.setItem(app.KEY, JSON.stringify(app.state));
        if (app.markMainWrite) app.markMainWrite();
        localStorage.setItem(OWNER_KEY(), uid);
        if (leftover) localStorage.removeItem(accountKey(uid));
        if (tookGuest) localStorage.removeItem(GUEST_KEY());
      } catch (e) { /* the kept copies stay until the next switch */ }
    }
    app.correlationRev = (app.correlationRev || 0) + 1;
    return true;
  }
  const leaving = app.state.ownerId;
  let inMain = null;   // another tab already signed this account in here and saved to the main copy
  try {
    const stored = JSON.parse(localStorage.getItem(app.KEY) || "null");
    if (stored && stored.ownerId === uid) { inMain = app.migrate(stored); if (app.applyHomeMigration) inMain = app.applyHomeMigration(inMain); }
  } catch (e) { /* start from the kept copy */ }
  const kept = keptCopyFor(uid);
  let mine;   // the account's own copy: with both here, the newer is the base, so its edits to the same entries win
  try { mine = inMain && kept ? joinCopies([inMain, kept]) : inMain || kept; } catch (e) { return false; }
  if (!keepOtherMain(uid)) return false;
  if (leaving && !keepAside(app.state)) return false;
  const guestSaves = !!readCopy(GUEST_KEY());
  if (leaving || mine || guestSaves) {
    /* A guest page whose account has no copy here keeps its own data as the account's. Otherwise only
       what the guest logged joins the account's copy (see guestPart). */
    const guestPage = !leaving && mine ? app.state : null;
    app.replaceState(mine || (leaving ? app.migrate({ sessions: [] }) : app.state));
    const guest = guestPart(guestPage);   // read against the account's copy, now in place
    if (guest) app.mergeRemote(guest);
    const tookGuest = takeGuestSaves();
    app.state.ownerId = uid;
    try {
      localStorage.setItem(app.KEY, JSON.stringify(app.state));
      if (app.markMainWrite) app.markMainWrite();
      localStorage.setItem(OWNER_KEY(), uid);
      localStorage.removeItem(accountKey(uid));   // it lives in the main copy now
      if (tookGuest) localStorage.removeItem(GUEST_KEY());
    } catch (e) { /* the kept copies stay until the next switch */ }
    app.applyTheme();
    app.ui.drafts = {}; app.ui.open = null; app.ui.detail = null; app.ui.workoutOpen = false;
  }
  app.state.ownerId = uid;
  try {   // anything else that was in the main copy is in this page's data or kept aside by now
    localStorage.setItem(app.KEY, JSON.stringify(app.state));
    if (app.markMainWrite) app.markMainWrite();
    localStorage.setItem(OWNER_KEY(), uid);
  } catch (e) {   // the kept copies stay; the next save retries, and says so if the phone is full
    if (app.toast) app.toast("Couldn't save on this phone. Export a backup from Settings now.");
  }
  app.correlationRev = (app.correlationRev || 0) + 1;
  return true;
}
/* The device is full and the account signed in here has changes not backed up yet: undo the new sign-in. */
async function refuseSwitch() {
  if (app.signOut) await app.signOut({ skipPush: true, quiet: true });
  app.toast("This device is out of space. Sign in to the other account first so its unsaved changes back up.");
}
app.claimLocalFor = claimLocalFor;

async function initCloud() {
  if (!app.sb) { await app.loadPhotos(); app.render(); if (app.pendingOuraFinish) await finishOura(); return; }
  try {
    const { data } = await app.sb.auth.getSession();
    app.session = data.session;
    if (app.syncSentryUser) app.syncSentryUser(app.session);
    if (app.syncUsageUser) app.syncUsageUser(app.session);
    app.sb.auth.onAuthStateChange((_event, s) => {
      const before = app.session && app.session.user ? app.session.user.id : null;
      const after = s && s.user ? s.user.id : null;
      if (before !== after) app.authEpoch += 1;   // a token refresh keeps the account, so it keeps the count
      app.session = s;
      if (app.syncSentryUser) app.syncSentryUser(s);
      if (app.syncUsageUser) app.syncUsageUser(s);
    });
    // Oura's code goes back first, so a slow or failed backup below can't leave the person with no answer.
    if (app.session && app.pendingOuraFinish) await finishOura();
    if (app.session) {
      if (!app.claimLocalFor(app.session.user.id)) { await refuseSwitch(); await app.loadPhotos(); app.render(); return; }
      await app.cloudPull();
      app.checkProfileGate();
      await app.loadPhotos();
      await app.syncPhotos();
      if (app.dropPurgedPhotos) await app.dropPurgedPhotos();
      await app.ouraRefresh(!!app.pendingOuraConnect);
      app.pendingOuraConnect = false;
      if (app.flushPurges) await app.flushPurges();
    }
    else { await app.loadPhotos(); app.render(); }
  } catch (e) { /* offline */ }
  finally {   // signed out or offline, the person who came back from Oura still gets an answer
    if (app.pendingOuraFinish) await finishOura().catch(() => {});
  }
}
app.initCloud = initCloud;

/* Plain words for the sign-in errors people actually hit. Anything else gets a general line
   rather than the server's own wording. */
export function authErrorText(err, mode) {
  const msg = String((err && (err.message || err.error_description)) || "").toLowerCase();
  const status = err && err.status;
  if (/invalid login credentials|invalid_credentials/.test(msg)) return "That email and password don't match. Check them and try again.";
  if (/email not confirmed/.test(msg)) return "Confirm your email first. The link is in your inbox.";
  if (/already registered|already exists|user_already_exists/.test(msg)) return "There's already an account with that email. Sign in instead.";
  if (/rate limit|too many|over_email_send_rate/.test(msg) || status === 429) return "Too many tries. Wait a minute, then try again.";
  if (/password/.test(msg) && /weak|short|at least|characters/.test(msg)) return "Choose a longer password, at least 6 characters.";
  if (/invalid.*email|email.*invalid|unable to validate email/.test(msg)) return "That email address doesn't look right.";
  if (/fetch|network|load failed|timed? ?out|offline/.test(msg) || status === 0) return "Can't reach the server. Check your connection and try again.";
  return mode === "signup" ? "Couldn't create your account just now. Try again in a moment." : "Couldn't sign you in just now. Try again in a moment.";
}
app.authErrorText = authErrorText;

async function signIn(mode) {
  if (!app.sb) { app.toast("Can't reach the server. Check your connection."); return; }
  const email = (app.$("#authEmail") || {}).value?.trim();
  const password = (app.$("#authPw") || {}).value || "";
  if (!email || !email.includes("@")) { app.toast("Enter your email address."); return; }
  if (password.length < 6) { app.toast("Passwords need at least 6 characters."); return; }
  const btn = app.$('[data-action="auth-go"]');
  const restore = () => { if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = mode === "signup" ? "Create account" : "Sign in"; } };
  if (btn) { btn.disabled = true; btn.textContent = "One moment…"; }
  let res;
  try {
    res = mode === "signup" ? await app.sb.auth.signUp({ email, password }) : await app.sb.auth.signInWithPassword({ email, password });
  } catch (e) {
    res = { error: e || new Error("network") };
  }
  if (!res || res.error) {
    restore();
    app.toast(authErrorText(res && res.error, mode));
    return;
  }
  if (!res.data.session) { app.toast("Check your email to confirm your account, then sign in."); app.ui.sheet = null; app.render(); return; }
  app.session = res.data.session;
  if (app.syncSentryUser) app.syncSentryUser(app.session);
  if (app.syncUsageUser) app.syncUsageUser(app.session);
  app.ui.sheet = null;
  if (!app.claimLocalFor(app.session.user.id)) { await refuseSwitch(); return; }
  app.cloudPullOk = false;
  app.toast(mode === "signup" ? "Account created. Your workouts are backing up." : "Signed in.");
  await app.cloudPull();
  app.checkProfileGate();
  await app.loadPhotos(); await app.syncPhotos();
  if (app.dropPurgedPhotos) await app.dropPurgedPhotos();
  await app.ouraRefresh(false);
  if (app.flushPurges) await app.flushPurges();
}
app.signIn = signIn;

async function signOut(opts) {
  const id = app.session && app.session.user && app.session.user.id;
  const skipPush = opts && opts.skipPush;
  clearTimeout(app.pushTimer);
  if (!skipPush) { try { await app.cloudPush(); } catch (e) {} }   // make sure the latest is backed up first
  if (app.sb) { try { await app.sb.auth.signOut(); } catch (e) {} }
  app.session = null;
  app.authEpoch += 1;
  app.cloudFailAt = 0; lastCloudFailToast = 0;   // the next account starts with a clean backup status
  if (app.clearAIConsent) { app.clearAIConsent(id); app.clearAIConsent("local"); }
  app.cloudPullOk = false;
  if (app.syncSentryUser) app.syncSentryUser(null);
  if (app.syncUsageUser) app.syncUsageUser(null);
  app.ui.onboard = false; app.renderOnboard();
  app.state.oura = { connected: false, lastSync: null, days: {} };
  app.save(); app.render();
  if (!(opts && opts.quiet)) app.toast("Signed out. Your workouts are still saved on this phone.");
}
app.signOut = signOut;

async function connectOura() {
  if (!app.sb) { app.toast("Can't reach the server. Check your connection."); return; }
  if (!app.session) { app.ui.sheet = "auth"; app.ui.sd = { mode: "signin", email: "" }; app.renderSheet(); app.toast("Sign in first, then connect Oura."); return; }
  const stamp = authStamp();
  if (!stamp) { app.toast(OTHER_ACCOUNT); return; }
  const { data, error } = await app.sb.functions.invoke("oura-connect", { body: {}, headers: authHeaders(stamp) });
  if (!authStill(stamp)) return;
  if (error || !data || !data.url) { app.toast("Couldn't start the Oura connection. Check that the functions are deployed."); return; }
  app.state.demo = false; app.save();
  window.location.href = data.url;
}
app.connectOura = connectOura;

async function disconnectOura() {
  if (!(await app.ask({ title: "Disconnect Oura?", body: "Your Oura data will be removed from Insight. You can reconnect any time.", ok: "Disconnect", danger: true }))) return;
  const stamp = authStamp();
  if (!stamp) { app.toast(OTHER_ACCOUNT); return; }
  const { error } = await app.sb.functions.invoke("oura-connect", { body: { action: "disconnect" }, headers: authHeaders(stamp) });
  if (!authStill(stamp)) return;   // another account signed in meanwhile: its Oura stays as it is
  if (error) { app.toast("Couldn't disconnect right now."); return; }
  app.state.oura = { connected: false, lastSync: null, days: {} };
  // Leave homeV2 items and hidden alone. Oura widgets hide while the ring is off.
  app.save(); app.render(); app.toast("Oura disconnected.");
}
app.disconnectOura = disconnectOura;

/* Oura's one-time code, handed back by oura-callback. The server saves the login only for the account that
   started it, so a link someone else started can't pull this person's Oura data into their account. Runs once
   the sign-in is back; signed out, nothing is sent and the person is asked to connect again. */
async function finishOura() {
  const pending = app.pendingOuraFinish;
  app.pendingOuraFinish = null;
  const stamp = app.session ? authStamp() : null;
  let status = "cancelled";
  if (pending && stamp) {
    status = "error";
    try {
      const { data, error } = await app.sb.functions.invoke("oura-connect", { body: { action: "finish", code: pending.code, state: pending.state }, headers: authHeaders(stamp) });
      if (!error && data && typeof data.status === "string") status = data.status;
    } catch (e) { /* shown as not connected */ }
    if (!authStill(stamp)) return;
  }
  if (status === "connected") app.pendingOuraConnect = true;
  const dialog = ouraReturnDialog(status);
  setTimeout(() => app.ask({ title: dialog.title, body: dialog.body, ok: "OK", cancel: "Close" }), 300);
}
app.finishOura = finishOura;

/* After Oura's login page sends you back here */
(function handleOuraReturn() {
  if (typeof location === "undefined" || !location.search) return;
  const params = new URLSearchParams(location.search);
  const p = params.get("oura");
  if (!p) return;
  history.replaceState(null, "", location.pathname);
  const code = params.get("code"), state = params.get("state");
  if (p === "finish" && code && state) { app.pendingOuraFinish = { code, state }; return; }
  const dialog = ouraReturnDialog(p);
  if (p === "connected") app.pendingOuraConnect = true;
  setTimeout(() => app.ask({ title: dialog.title, body: dialog.body, ok: "OK", cancel: "Close" }), 300);
})();

function syncedAgo() {
  if (!app.state.oura.lastSync) return "";
  const m = Math.round((Date.now() - app.state.oura.lastSync) / 60000);
  return m < 1 ? "Synced just now" : m < 60 ? `Synced ${m} min ago` : `Synced ${Math.round(m / 60)} h ago`;
}
app.syncedAgo = syncedAgo;
