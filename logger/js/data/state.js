import { app } from "../runtime.js";
import { HOME_WIDGETS, getHomeLayout, setHomeLayout } from "../shared/home-widgets.js";
import { migrateHomeLayout, applyHomeMigration, pickHomeV2 } from "../shared/home-migrate.js";
import { stripProfileClockFields } from "../shared/purge.js";
import { normalizeDailyRoutines } from "../shared/daily-routines-store.js";

/* Storage, exercise catalog, and shared session helpers. */
/* ================= Data ================= */
const KEY = "liftlog-v1";
app.KEY = KEY;

const MUSCLES = {
  chest: "Chest", frontDelts: "Front delts", sideDelts: "Side delts", rearDelts: "Rear delts",
  traps: "Traps", upperBack: "Upper back", lats: "Lats", lowerBack: "Lower back",
  biceps: "Biceps", triceps: "Triceps", forearms: "Forearms", abs: "Abs", obliques: "Obliques",
  glutes: "Glutes", quads: "Quads", hamstrings: "Hamstrings", adductors: "Adductors",
  abductors: "Abductors", calves: "Calves"
};
app.MUSCLES = MUSCLES;

const ex = (name, ...muscles) => ({ name, muscles });
app.ex = ex;

const DEFAULT_WORKOUTS = [
  { id: "push", name: "Push", exercises: [
    app.ex("Pec Fly Machine", "chest"),
    app.ex("Smith Machine Incline Bench Press", "chest", "frontDelts", "triceps"),
    app.ex("Chest Press Machine", "chest", "frontDelts", "triceps"),
    app.ex("Cable Lateral Raise", "sideDelts"),
    app.ex("Shoulder Press Machine", "frontDelts", "sideDelts", "triceps"),
    app.ex("Rear Deltoid Fly Machine", "rearDelts", "upperBack"),
    app.ex("Cable Tricep Pulldown", "triceps"),
    app.ex("Dips", "chest", "triceps", "frontDelts") ] },
  { id: "pull", name: "Pull", exercises: [
    app.ex("Pull Ups", "lats", "upperBack", "biceps"),
    app.ex("Lat Pulldown Machine", "lats", "biceps"),
    app.ex("Seated Row Machine", "upperBack", "lats", "rearDelts", "biceps"),
    app.ex("Plate Loaded Low Row", "upperBack", "lats", "biceps"),
    app.ex("Cable Lat Pullover", "lats"),
    app.ex("Preacher Curl Machine", "biceps"),
    app.ex("Bicep Curl Machine", "biceps"),
    app.ex("Rope Hammer Curl", "biceps", "forearms") ] },
  { id: "legs", name: "Legs", exercises: [
    app.ex("Seated Leg Press Machine", "quads", "glutes"),
    app.ex("Barbell Romanian Deadlift (RDL)", "hamstrings", "glutes", "lowerBack"),
    app.ex("Seated Leg Curl Machine", "hamstrings"),
    app.ex("Seated Leg Extension Machine", "quads"),
    app.ex("Abductor Machine", "abductors"),
    app.ex("Adductor Machine", "adductors"),
    app.ex("Calf Raises", "calves") ] }
];
app.DEFAULT_WORKOUTS = DEFAULT_WORKOUTS;

const $ = (s) => document.querySelector(s);
app.$ = $;

const copy = (o) => JSON.parse(JSON.stringify(o));
app.copy = copy;

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
app.esc = esc;

const iso = (d) => d.toLocaleDateString("en-CA");
app.iso = iso;

let correlationDay = "";
const today = () => {
  const day = app.iso(new Date());
  if (correlationDay && day !== correlationDay) app.correlationRev = (app.correlationRev || 0) + 1;
  correlationDay = day;
  return day;
};
app.today = today;

const parseDay = (s) => new Date(s + "T12:00:00");
app.parseDay = parseDay;

const addDays = (s, n) => { const d = app.parseDay(s); d.setDate(d.getDate() + n); return app.iso(d); };
app.addDays = addDays;

const mondayOf = (s) => { const d = app.parseDay(s); const w = (d.getDay() + 6) % 7; d.setDate(d.getDate() - w); return app.iso(d); };
app.mondayOf = mondayOf;

const fmtNum = (n) => (Math.round(n * 100) / 100).toString();
app.fmtNum = fmtNum;

const fmtSide = (x) => `${x.w == null ? "BW" : app.fmtNum(x.w)} × ${x.r}`;
app.fmtSide = fmtSide;

const fmtSet = (s) => s.uni ? `L ${app.fmtSide(s.uni.l)} · R ${app.fmtSide(s.uni.r)}` : app.fmtSide(s);
app.fmtSet = fmtSet;

const BW_RE = /\b(pull[- ]?ups?|chin[- ]?ups?|chest to bar|dips?|push[- ]?ups?|muscle[- ]?ups?|inverted rows?|ring rows?|bodyweight|body weight|air squats?|pistol|nordic|planks?|sit[- ]?ups?|crunch(es)?|leg raises?|knee raises?|hanging|l-sit|dragon flag|hollow|dead bug|mountain climbers?|burpees?|lunges?|step[- ]?ups?|glute bridges?|back extensions?|superman|handstand|wall walk|bar hang|windshield wipers?|jumps?|bounds?|copenhagen|scap pull)\b/i;
app.BW_RE = BW_RE;

const LOADED_RE = /\b(barbell|dumbbell|smith|machine|cable|kettlebell|ez|trap bar|landmine|plate|band(ed)?|weighted|sled|medicine ball)\b/i;
app.LOADED_RE = LOADED_RE;

// "BW" (bodyweight) only makes sense for movements you can do without a load.
function canBW(name) {
  if (app.state.sessions.some((s) => s.entries.some((e) => e.exercise === name && e.sets.some((x) => x.w == null)))) return true;
  return app.BW_RE.test(name) && !app.LOADED_RE.test(name);
}
app.canBW = canBW;

const isUni = (name) => !!(app.state.uniEx && app.state.uniEx[name]);
app.isUni = isUni;

// A unilateral set is represented by its weaker side, so PRs and progression need both sides to improve.
function uniSet(l, r) {
  const e1 = (x) => (x.w == null ? 0 : x.w) * (1 + x.r / 30) + (x.w == null ? x.r : 0);
  const weak = e1(l) <= e1(r) ? l : r;
  return { w: weak.w, r: weak.r, uni: { l: { w: l.w, r: l.r }, r: { w: r.w, r: r.r } } };
}
app.uniSet = uniSet;

const setVolume = (x) => x.uni ? [x.uni.l, x.uni.r].reduce((a, y) => a + (y.w != null ? y.w * y.r : 0), 0) : (x.w != null ? x.w * x.r : 0);
app.setVolume = setVolume;

const fmtTime = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
app.fmtTime = fmtTime;

const fmtDate = (s, o) => app.parseDay(s).toLocaleDateString(undefined, o || { weekday: "short", month: "short", day: "numeric" });
app.fmtDate = fmtDate;

const fmtDur = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
app.fmtDur = fmtDur;

const uid = () => "s_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
app.uid = uid;

const pl = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
app.pl = pl;

const setCount = (s) => s.entries.reduce((n, e) => n + e.sets.length, 0);
app.setCount = setCount;

function lookupMuscles(name, workouts) {
  const n = String(name).toLowerCase();
  for (const w of [...(workouts || []), ...app.DEFAULT_WORKOUTS]) {
    const e = (w.exercises || []).find((x) => x.name && x.name.toLowerCase() === n);
    if (e) return [...e.muscles];
  }
  return [];
}
app.lookupMuscles = lookupMuscles;

/* A note is { text, at }. Older saves stored a plain string; at 0 lets a real edit win without inventing a time from settingsAt. */
function normalizeMachineNotes(raw) {
  const out = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  Object.entries(raw).forEach(([k, v]) => {
    if (typeof v === "string") {
      const text = v.trim();
      if (text) out[k] = { text, at: 0 };
    } else if (v && typeof v === "object") {
      const at = typeof v.at === "number" && v.at > 0 ? v.at : 0;
      if (v.gone) out[k] = { text: "", at, gone: true };
      else if (typeof v.text === "string" && v.text.trim()) out[k] = { text: v.text.trim(), at };
    }
  });
  return out;
}
app.normalizeMachineNotes = normalizeMachineNotes;

/* Per note, the newer edit wins. A missing key never deletes the other side's note.
   An equal `at`, including 0, adopts the other copy. merge_user_data uses a strict
   `>`: the note stored in the row wins a tie, and the reply is that stored note.
   Legacy strings normalize to at 0. Keeping the local copy there made two phones
   diverge, so the client follows the stored note on every equal at. */
function mergeMachineNotes(local, remote) {
  const out = app.normalizeMachineNotes(local);
  Object.entries(app.normalizeMachineNotes(remote)).forEach(([k, b]) => {
    const a = out[k];
    const atB = b.at || 0;
    const atA = a ? (a.at || 0) : -1;
    if (!a || atB > atA || atB === atA) out[k] = b;
  });
  return out;
}
app.mergeMachineNotes = mergeMachineNotes;

/* Session ids removed on purpose. A string is a legacy marker with no time.
   A real delete is { id, at }. The list is capped, and timed markers expire.
   Untimed strings are dropped first at the cap, so a purge stores { id, at }.

   Phones on insight-shell-v45 read this list as a Set of id strings. An
   { id, at } entry does not match, so a workout deleted by a newer phone or
   by a range purge stays visible there until that phone updates. A string
   copy beside the timed entry would be the first thing the cap removes, and
   the time the newer client needs would go with it. migrate applies markers
   already stored on the phone, so the update removes that workout without
   waiting for another sync. A live freestyle that has sets still ignores an
   untimed string. A timed delete wins only when it is at least as new as
   the session. */
const DELETED_CAP = 200;
const DELETED_TTL_MS = 180 * 24 * 60 * 60 * 1000;
const EMPTY_FREESTYLE_STALE_MS = 12 * 60 * 60 * 1000;
app.DELETED_CAP = DELETED_CAP;
app.DELETED_TTL_MS = DELETED_TTL_MS;
app.EMPTY_FREESTYLE_STALE_MS = EMPTY_FREESTYLE_STALE_MS;

function deletedId(mark) {
  if (typeof mark === "string") return mark;
  if (mark && typeof mark === "object" && typeof mark.id === "string") return mark.id;
  return "";
}
app.deletedId = deletedId;

function deletedAt(mark) {
  if (mark && typeof mark === "object" && typeof mark.at === "number" && Number.isFinite(mark.at) && mark.at > 0) return mark.at;
  return 0;
}
app.deletedAt = deletedAt;

/* Untimed strings stay untimed, so they are the first to go when the cap is hit.
   A later timed copy of the same id replaces the string. */
function pruneDeleted(list, now) {
  const t = typeof now === "number" && Number.isFinite(now) ? now : Date.now();
  const byId = new Map();
  for (const mark of Array.isArray(list) ? list : []) {
    const id = deletedId(mark);
    if (!id) continue;
    const at = deletedAt(mark);
    if (at && t - at > DELETED_TTL_MS) continue;
    const prev = byId.get(id);
    if (prev && deletedAt(prev) >= at) continue;
    byId.set(id, at ? { id, at } : id);
  }
  let items = [...byId.values()];
  if (items.length > DELETED_CAP) {
    items.sort((a, b) => deletedAt(b) - deletedAt(a));
    items = items.slice(0, DELETED_CAP);
  }
  return items;
}
app.pruneDeleted = pruneDeleted;

function noteDeleted(id) {
  if (!id) return;
  const list = (app.state.deleted || []).filter((m) => deletedId(m) !== id);
  list.push({ id, at: Date.now() });
  app.state.deleted = pruneDeleted(list);
}
app.noteDeleted = noteDeleted;

/* Same rule as a sync merge. An untimed string does not drop a live freestyle
   that has sets. A timed marker does, when the session has not moved since. */
function sessionDroppedByDeleted(s, marks) {
  const id = s && s.id;
  if (!id) return false;
  const hits = [];
  for (const m of Array.isArray(marks) ? marks : []) if (deletedId(m) === id) hits.push(m);
  if (!hits.length) return false;
  const live = !s.finishedAt && s.origin === "freestyle" && freestyleSetCount(s) > 0;
  if (!live) return true;
  const mod = s.mod || 0;
  return hits.some((m) => {
    const at = deletedAt(m);
    return at > 0 && mod <= at;
  });
}
app.sessionDroppedByDeleted = sessionDroppedByDeleted;

/* The session outlived the marker, so the marker must not delete it later. */
function freestyleBeatsDeleted(s, marks) {
  if (!s || s.finishedAt || s.origin !== "freestyle" || freestyleSetCount(s) === 0) return false;
  if (!(Array.isArray(marks) ? marks : []).some((m) => deletedId(m) === s.id)) return false;
  return !sessionDroppedByDeleted(s, marks);
}
app.freestyleBeatsDeleted = freestyleBeatsDeleted;

function settleDeleted(sessions, marks) {
  const deleted = Array.isArray(marks) ? marks : [];
  const beat = new Set();
  const kept = [];
  for (const s of Array.isArray(sessions) ? sessions : []) {
    if (!s || sessionDroppedByDeleted(s, deleted)) continue;
    kept.push(s);
    if (freestyleBeatsDeleted(s, deleted)) beat.add(s.id);
  }
  return { sessions: kept, deleted: beat.size ? deleted.filter((m) => !beat.has(deletedId(m))) : deleted };
}
app.settleDeleted = settleDeleted;

/* Accepts the original v1 format and the current one */
function migrate(d) {
  if (!d || !Array.isArray(d.sessions)) return null;
  let workouts;
  if (Array.isArray(d.workouts)) workouts = d.workouts;
  else if (d.templates) workouts = Object.keys(d.templates).map((k) => ({
    id: k.toLowerCase(), name: k,
    exercises: d.templates[k].map((n) => typeof n === "string" ? { name: n, muscles: app.lookupMuscles(n) } : n)
  }));
  else workouts = app.copy(app.DEFAULT_WORKOUTS);
  const v2 = d.version === 2;
  const sessions = d.sessions.map((s) => {
    const entries = (s.entries || []).map((e) => ({ exercise: e.exercise, muscles: e.muscles || app.lookupMuscles(e.exercise, workouts), sets: e.sets || [] }));
    const lastAt = entries.flatMap((e) => e.sets.map((x) => x.at)).filter(Boolean).sort().pop();
    return {
      ...(v2 ? s : {}),
      id: v2 ? s.id : app.uid() + Math.random().toString(36).slice(2, 4),
      date: s.date,
      workoutId: s.workoutId || String(s.day || "").toLowerCase(),
      name: s.name || s.day || "Workout",
      startedAt: s.startedAt || entries.flatMap((e) => e.sets.map((x) => x.at)).filter(Boolean).sort()[0] || null,
      finishedAt: v2 ? (s.finishedAt || null) : (lastAt || s.date + "T12:00:00"),
      entries
    };
  });
  const profile = d.profile && typeof d.profile === "object" ? d.profile : null;
  if (profile) stripProfileClockFields(profile);
  const settled = settleDeleted(sessions, pruneDeleted(d.deleted || []));
  return { version: 2, workouts, sessions: settled.sessions, plan: d.plan || {}, planAt: d.planAt && typeof d.planAt === "object" && !Array.isArray(d.planAt) ? d.planAt : {}, restSeconds: d.restSeconds || 120, lastExport: d.lastExport || null,
    oura: d.oura || { connected: false, lastSync: null, days: {} }, demo: !!d.demo,
    deleted: settled.deleted, updatedAt: d.updatedAt || 0, lastCloud: d.lastCloud || null,
    profile, ownerId: d.ownerId || null,
    theme: d.theme || { mode: "dark", accent: "citrus" },
    goals: d.goals || { sessionsPerWeek: null, lifts: {}, weightDir: null, updatedAt: 0 },
    food: d.food || { days: {}, saved: [], targets: { auto: true }, deleted: [], updatedAt: 0 },
    muscleMode: d.muscleMode === "advanced" ? "advanced" : "basic", showProgression: d.showProgression !== false, settingsAt: d.settingsAt || 0, layout: d.layout || {}, uniEx: d.uniEx || {}, machineNotes: app.normalizeMachineNotes(d.machineNotes), measurements: d.measurements || {},
    cardio: d.cardio || { sessions: [], saved: [], goalMin: 150, deleted: [], live: null, updatedAt: 0 },
    brief: d.brief && typeof d.brief === "object" && !Array.isArray(d.brief) ? d.brief : null,
    weeklyReports: d.weeklyReports && typeof d.weeklyReports === "object" && !Array.isArray(d.weeklyReports) ? d.weeklyReports : null,
    appLock: d.appLock && typeof d.appLock === "object" ? d.appLock : { enabled: false, updatedAt: 0 },
    purges: Array.isArray(d.purges) ? d.purges : [],
    checkins: d.checkins || null,
    checkinDeleted: Array.isArray(d.checkinDeleted) ? d.checkinDeleted : [],
    dailyRoutines: normalizeDailyRoutines(d.dailyRoutines),
    restoreId: typeof d.restoreId === "string" ? d.restoreId : null, restoreSent: typeof d.restoreSent === "string" ? d.restoreSent : null,
    cloudRev: +d.cloudRev || 0 };
}
app.migrate = migrate;

/* A restored backup replaces meals and cardio everywhere, deletions included, until its first
   backup to the cloud lands. Until then a pull or a joined copy doesn't merge them back in. */
function restorePending(st = app.state) {
  return !!st && typeof st.restoreId === "string" && !!st.restoreId && st.restoreId !== st.restoreSent;
}
app.restorePending = restorePending;

function load() {
  try {
    const raw = localStorage.getItem(app.KEY);
    if (raw) { const m = app.migrate(JSON.parse(raw)); if (m) return applyHomeMigration(m); }
  } catch (e) { /* start fresh */ }
  return applyHomeMigration({ version: 2, workouts: app.copy(app.DEFAULT_WORKOUTS), sessions: [], plan: {}, restSeconds: 120, lastExport: null,
    oura: { connected: false, lastSync: null, days: {} }, demo: false, appLock: { enabled: false, updatedAt: 0 }, purges: [], checkins: null, checkinDeleted: [], dailyRoutines: null });
}
app.load = load;
app.HOME_WIDGETS = HOME_WIDGETS;
app.getHomeLayout = getHomeLayout;
app.setHomeLayout = setHomeLayout;
app.migrateHomeLayout = migrateHomeLayout;
app.applyHomeMigration = applyHomeMigration;
app.pickHomeV2 = pickHomeV2;

function bumpCorrelationRev() {
  app.correlationRev = (app.correlationRev || 0) + 1;
}

/* The only assignment of app.state. A new object is invisible to the cache's
   identity check until the revision moves. */
function replaceState(next) {
  app.state = next;
  bumpCorrelationRev();
  noteEntries();
}
app.replaceState = replaceState;

/* Meal and cardio entries carry when they were last changed (mod), so a merge keeps the newer
   edit of the same entry instead of whichever copy it starts from. A change is found at save by
   comparing each entry with how it was last saved, loaded or merged in, so no edit path has to
   remember to stamp it. */
let seenEntries = new Map();
function eachEntry(st, fn) {
  const f = st && st.food, c = st && st.cardio;
  if (f && f.days && typeof f.days === "object") {
    Object.values(f.days).forEach((list) => { if (Array.isArray(list)) list.forEach((e) => e && e.id && fn(`fd:${e.id}`, e)); });
  }
  if (f && Array.isArray(f.saved)) f.saved.forEach((e) => e && e.id && fn(`fs:${e.id}`, e));
  if (c && Array.isArray(c.sessions)) c.sessions.forEach((e) => e && e.id && fn(`cs:${e.id}`, e));
  if (c && Array.isArray(c.saved)) c.saved.forEach((e) => e && e.id && fn(`cv:${e.id}`, e));
}
function entrySig(e) {
  const { mod, ...rest } = e;
  return JSON.stringify(rest);
}
function noteEntries() {
  const seen = new Map();
  eachEntry(app.state, (k, e) => seen.set(k, entrySig(e)));
  seenEntries = seen;
}
/* When an entry was last changed: the latest of its edit time (mod) and the times entries
   already carry, a food edit's updatedAt and a cardio session's loggedAt. An app version from
   before edit times still sets updatedAt on a food edit and keeps the old mod, so neither time
   alone is enough. */
function entryEditTime(e) {
  if (!e) return 0;
  const n = (v) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
  const iso = typeof e.updatedAt === "string" ? Date.parse(e.updatedAt) : NaN;
  return Math.max(n(e.mod), n(e.updatedAt), Number.isFinite(iso) && iso > 0 ? iso : 0, n(e.loggedAt));
}
/* An edit is always newer than the copy it was made from, even when another device's clock ran
   ahead when that copy was stamped. all: stamp every entry, as when a backup replaces them. */
function stampEntryEdits(all) {
  const now = Date.now(), seen = new Map();
  eachEntry(app.state, (k, e) => {
    const sig = entrySig(e);
    if (all || seenEntries.get(k) !== sig) e.mod = Math.max(now, entryEditTime(e) + 1);
    seen.set(k, sig);
  });
  seenEntries = seen;
}
app.noteEntries = noteEntries;
app.entryEditTime = entryEditTime;

/* In-place wipes keep the same object, so the identity check would serve the
   old rows. apply mutates app.state. Callers that delete logs go through here. */
function wipeLogs(apply) {
  if (typeof apply === "function") apply(app.state);
  bumpCorrelationRev();
}
app.wipeLogs = wipeLogs;

/* Where this page's data is saved. When another tab has put a different account's data in the main
   copy, this page's account saves to its own kept copy, so neither overwrites the other. */
function mainKey(forRestore = false) {
  try {
    const owner = localStorage.getItem(`${app.KEY}:owner`);
    const mine = app.state && app.state.ownerId;
    let key = app.KEY;
    if (owner && mine !== owner) {
      if (!mine) key = `${app.KEY}:guest`;
      else if (app.accountKey) key = app.accountKey(mine);
      else if (forRestore) return null;
    }
    if (forRestore) {
      // The copy and its owner marker are separate writes. Never replace on disagreement.
      if (mine && !owner) return null;
      const main = readRestoreCopy(app.KEY);
      if (main && (main.ownerId || null) !== (owner || null)) return null;
      // Another tab may have changed the lock while the file picker or dialog was open.
      const target = key === app.KEY ? main : readRestoreCopy(key);
      if (target !== null) {
        if ((target.ownerId || null) !== (mine || null)) return null;
        const stored = target.appLock, local = app.state.appLock;
        if ((stored?.updatedAt || 0) > (local?.updatedAt || 0)) return null;
        if (stored?.enabled && (!local?.enabled || stored.method !== local.method)) return null;
      }
    }
    return key;
  } catch (e) {
    if (forRestore) return null;
  }
  return app.KEY;
}
app.mainKey = mainKey;

// Only a missing key means there is no previous owner or lock to check.
function readRestoreCopy(key) {
  const raw = localStorage.getItem(key);
  if (raw === null) return null;
  const copy = JSON.parse(raw);
  if (!copy || typeof copy !== "object" || Array.isArray(copy)) throw new Error("Invalid local copy");
  return copy;
}

/* Bumps correlationRev before writing. Replacing app.state or wiping logs without
   replaceState or wipeLogs serves the previous rows. */
function save(opts) {
  if (app.state && Array.isArray(app.state.deleted)) app.state.deleted = pruneDeleted(app.state.deleted);
  stampEntryEdits(!!(opts && opts.replace === true));   // a restored backup is the newest copy of every entry
  app.state.updatedAt = Date.now();
  bumpCorrelationRev();
  // A restore must be durable before it can replace a cloud copy.
  const replacing = opts?.replace === true;
  if (replacing && !writeLocal(opts)) {
    app.toast("Couldn't save the backup on this phone. Restore cancelled.");
    return false;
  }
  try { app.schedulePush(); } catch (e) { /* cloud not ready yet */ }
  if (!replacing && !writeLocal(opts)) app.toast("Couldn't save on this phone. Export a backup from Settings now.");
  if (replacing) return true;
}

/* Writes this page's data where it belongs. A kept or guest copy may hold another tab's saves too,
   so it's joined, not replaced, unless { replace: true } (a restored backup replaces the account's
   data on purpose). False when the write failed. */
const WRITE_MARK = () => `${app.KEY}:written`;
let lastMark = null;   // the mark this page left with its last write of the main copy
function writeLocal(opts) {
  const replace = !!(opts && opts.replace === true);
  const key = mainKey(replace);
  if (key === null) return false;
  let join = !replace && key !== app.KEY;
  if (!replace && key === app.KEY) {
    // Another tab of this account saved the main copy since this page last did: join its saves too.
    try { const mark = localStorage.getItem(WRITE_MARK()); join = !!mark && mark !== lastMark; } catch (e) { join = false; }
  }
  if (join && app.joinInto) {
    try {
      const other = JSON.parse(localStorage.getItem(key) || "null");
      if (other && (other.ownerId || null) === (app.state.ownerId || null)) { app.joinInto(other); bumpCorrelationRev(); }
    } catch (e) { /* write ours */ }
  }
  try {
    localStorage.setItem(key, JSON.stringify(app.state));
    if (key === app.KEY) markMainWrite();
    return true;
  } catch (e) { return false; }
}
/* Called after any write of the main copy, so other tabs of the account join it on their next save. */
function markMainWrite() {
  lastMark = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  try { localStorage.setItem(WRITE_MARK(), lastMark); } catch (e) { lastMark = null; }
}
app.markMainWrite = markMainWrite;
app.writeLocal = writeLocal;
save.confirmsRestore = true;
app.save = save;

let state = app.load();
try { lastMark = localStorage.getItem(WRITE_MARK()); } catch (e) { lastMark = null; }   // what this page just loaded
app.replaceState(state);

function freestyleSetCount(s) {
  if (!s || !Array.isArray(s.entries)) return 0;
  return s.entries.reduce((c, e) => c + ((e && e.sets && e.sets.length) || 0), 0);
}

function sessionClock(s) {
  const times = [];
  if (s && typeof s.mod === "number" && Number.isFinite(s.mod) && s.mod > 0) times.push(s.mod);
  const started = Date.parse(s && s.startedAt);
  if (Number.isFinite(started) && started > 0) times.push(started);
  return times.length ? Math.max(...times) : 0;
}

/* Only a freestyle that was clearly left behind: nothing logged, nothing queued,
   and either a previous day or a clock that has not moved for hours.
   The drop stays on this phone. A synced deletion marker would erase sets the
   other phone logged after the empty copy was synced. */
function abandonedEmptyFreestyle(s, now) {
  if (!s || s.finishedAt || s.origin !== "freestyle") return false;
  if (freestyleSetCount(s) > 0) return false;
  if ((Array.isArray(s.order) && s.order.length) || (Array.isArray(s.extra) && s.extra.length)) return false;
  if (s.date && s.date < app.today()) return true;
  const clock = sessionClock(s);
  const t = typeof now === "number" && Number.isFinite(now) ? now : Date.now();
  return !clock || t - clock >= EMPTY_FREESTYLE_STALE_MS;
}
app.abandonedEmptyFreestyle = abandonedEmptyFreestyle;

function discardEmptyFreestyle() {
  const before = (app.state.sessions || []).length;
  app.state.sessions = (app.state.sessions || []).filter((s) => !abandonedEmptyFreestyle(s));
  return app.state.sessions.length !== before;
}
app.discardEmptyFreestyle = discardEmptyFreestyle;

/* A workout left open from a previous day gets closed automatically.
   A freestyle workout with logged sets stays in progress so reopening the app can resume it.
   An abandoned empty one is dropped on this phone instead of reopening on every launch. */
function closeStaleSessions() {
  discardEmptyFreestyle();
  app.state.sessions.forEach((s) => {
    if (!s.finishedAt && s.date < app.today() && s.origin !== "freestyle") s.finishedAt = s.date + "T23:59:00";
  });
}
app.closeStaleSessions = closeStaleSessions;
closeStaleSessions();

app.save();

const ui = { edit: null, cardioOpen: false, fseg: "day", qMeal: null, rq: "", fcMonth: null, iseg: "trends", prevTab: "home", foodDay: null, onboard: false, pf: {}, tab: "home", wseg: "routines", range: 14, detail: null, weekOffset: 0, open: null, drafts: {}, sheet: null, sd: {}, workoutOpen: false };
app.ui = ui;

const workoutById = (id) => app.state.workouts.find((w) => w.id === id);
app.workoutById = workoutById;

const activeSession = () => app.state.sessions.find((s) => !s.finishedAt);
app.activeSession = activeSession;

/* An unfinished freestyle workout with logged sets opens itself. An empty one is dropped first. */
function resumeOpenWorkout() {
  const dropped = discardEmptyFreestyle();
  const s = app.activeSession();
  if (s && s.origin === "freestyle") app.ui.workoutOpen = true;
  if (dropped) app.save();
}
app.resumeOpenWorkout = resumeOpenWorkout;
resumeOpenWorkout();

const finished = () => app.state.sessions.filter((s) => s.finishedAt)
  .sort((a, b) => (a.date === b.date ? String(b.startedAt).localeCompare(String(a.startedAt)) : a.date < b.date ? 1 : -1));
app.finished = finished;

const sessionsOn = (d) => app.state.sessions.filter((s) => s.date === d && app.setCount(s) > 0);
app.sessionsOn = sessionsOn;

function musclesBetween(from, to) {
  const m = new Map();
  app.state.sessions.forEach((s) => {
    if (s.date < from || s.date > to) return;
    s.entries.forEach((e) => { const n = e.sets.filter((x) => x.tag !== "warmup").length; if (n) e.muscles.forEach((k) => m.set(k, (m.get(k) || 0) + n)); });
  });
  return m;
}
app.musclesBetween = musclesBetween;

/* Exercises shown in a live workout: the template, plus anything logged that isn't in it.
   s.removed hides a template exercise for this session. s.order is the live order. */
function liveExercises(s) {
  const w = app.workoutById(s.workoutId);
  const sw = s.swaps || {};
  const removed = new Set(s.removed || []);
  const list = [];
  if (w) w.exercises.forEach((e) => {
    if (removed.has(e.name)) return;
    if (sw[e.name]) list.push({ name: sw[e.name].name, muscles: sw[e.name].muscles, adv: sw[e.name].adv, original: e.name });
    else list.push({ name: e.name, muscles: e.muscles, adv: e.adv });
  });
  (s.extra || []).forEach((x) => {
    if (removed.has(x.name) || list.some((y) => y.name === x.name)) return;
    list.push({ ...x, extra: true });
  });
  (s.entries || []).forEach((e) => {
    if (removed.has(e.exercise) || list.some((x) => x.name === e.exercise)) return;
    list.push({ name: e.exercise, muscles: e.muscles, adv: e.adv });
  });
  const order = Array.isArray(s.order) ? s.order : null;
  if (!order || !order.length) return list;
  const rank = new Map(order.map((n, i) => [n, i]));
  return list
    .map((e, i) => ({ e, i, r: rank.has(e.name) ? rank.get(e.name) : order.length + i }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.e);
}
app.liveExercises = liveExercises;

function setsFor(s, name) { const e = s.entries.find((x) => x.exercise === name); return e ? e.sets : []; }
app.setsFor = setsFor;

function lastSets(name, excludeId) {
  for (const s of app.finished()) {
    if (s.id === excludeId) continue;
    const e = s.entries.find((x) => x.exercise === name);
    if (e && e.sets.length) return e.sets;
  }
  return null;
}
app.lastSets = lastSets;

/* A new set starts blank. The last logged value is only a placeholder.
   A shell-update reload keeps only fields the user typed, so a blank note
   is missing. Log Set reads note with trim, and that throw left the button
   dead until the next launch. */
function draftFor(s, name) {
  const cur = app.ui.drafts[name];
  if (!cur || typeof cur !== "object" || Array.isArray(cur)) {
    app.ui.drafts[name] = { w: "", r: "", wR: "", rR: "", note: "", tag: null };
    return app.ui.drafts[name];
  }
  if (cur.w == null) cur.w = "";
  if (cur.r == null) cur.r = "";
  if (cur.wR == null) cur.wR = "";
  if (cur.rR == null) cur.rR = "";
  if (typeof cur.note !== "string") cur.note = "";
  return cur;
}
app.draftFor = draftFor;

function hintSide(side) {
  if (!side) return { w: "", r: "" };
  return { w: side.w != null ? app.fmtNum(side.w) : "", r: side.r != null ? String(side.r) : "" };
}

/* Sets stored on the routine are the targets for the next time this exercise comes up. */
function templateSets(s, name) {
  const w = s && app.workoutById(s.workoutId);
  const ex = w && (w.exercises || []).find((e) => e.name === name);
  if (!ex || !Array.isArray(ex.sets) || !ex.sets.length) return null;
  return ex.sets;
}
app.templateSets = templateSets;

/* A routine target fills the next empty set. Otherwise the last working set in this session, else history.
   Warm-ups are skipped when a working set exists. Does not read the suggestion. */
function setFieldHints(s, name) {
  const pick = (sets) => {
    if (!sets || !sets.length) return null;
    const work = sets.filter((x) => x.tag !== "warmup");
    const list = work.length ? work : sets;
    return list[list.length - 1];
  };
  const targets = app.templateSets(s, name);
  const logged = targets ? app.setsFor(s, name).filter((x) => x.tag !== "warmup").length : 0;
  const src = targets ? targets[Math.min(logged, targets.length - 1)] : (pick(app.setsFor(s, name)) || pick(app.lastSets(name, s.id)));
  if (!src) return null;
  const L = hintSide(src.uni ? src.uni.l : src);
  const R = hintSide(src.uni ? src.uni.r : src);
  return { w: L.w, r: L.r, wR: R.w, rR: R.r };
}
app.setFieldHints = setFieldHints;
