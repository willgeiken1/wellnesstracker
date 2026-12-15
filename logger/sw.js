// Insight service worker.
// Network-first for same-origin files so a deploy is never stuck behind a stale cache.
// The cache is only the offline fallback. CACHE name changes drop old copies on activate.
// Cross-origin requests (the Sentry CDN, Sentry and PostHog ingest, Supabase, fonts) are not intercepted.
// The shell still starts if either script cannot be downloaded.
// v91 brings the Routines batch onto main: sync fixes for a token refresh and the batch's database changes after main's. v90 ignores a push reply from an old session and keeps a date-range delete's rollover window. v89 picks up the backup status line and the keyboard follow from main. v88 takes the server's renamed routine log back after a push. v87 bundles the Routines follow-ups: settings and FAQ, Discover coming soon, day rollover, the day view, Started lines, history, log all, a whole-day rest, the calculator, Home tiles, injection sites, supply, and the two-phone server check. v85 pauses the streak on a whole-day rest. v83 adds Log all and a 3-second undo toast. v80 polishes the Routines day view with the next item and overdue rows. v76 is the routine details page: a long press opens amount, day, time, and an optional note, and the page stays open until X. v75 turns Routines on for signed-in web users. The privacy policy describes routine layouts and dose logs. v74 settles routine row collisions when reading. The flag stays off. v73 keeps a moved dose log newer than a tombstone on the destination day, and a log edit follows the saved log rather than the item's current kind. Dose rows, backdated logs, and a reconstitution calculator show only what was entered. The flag stays off. v72 is dose rows, backdated logs, and a reconstitution calculator that shows only what was entered. The flag stays off. v72 teaches the server merge to keep a newer orderAt. The flag stays off. v71 is routine editing: reorder, add, rename, delete with restore, and duplicate. The flag stays off. v71 also keeps a check-off for an item id that would otherwise push the log id past 80 characters. The flag stays off. v70 is routine check-off: tap to log, undo through tombstoneLog, collapse, a streak, and a dose count of distinct items. The flag stays off, so the live tab bar is still five tabs. v69 adds the routines tab shell and gives the default routine blocks fixed ids so two phones cannot seed duplicates and a deleted default stays deleted. The flag stays off. v68 fills in a blank note on a workout draft restored by an update reload, so Log Set does not throw. v57 cuts routine names on whole characters, keeps every synced routine string well formed, adds the routines tab shell, and gives the default routine blocks fixed ids so two phones cannot seed duplicates and a deleted default stays deleted. The flag stays off. v56 strips dose fields off a purged routine log. v55 stores daily routines in the account blob. Dose fields stay out of Sentry and PostHog. v54 caches ./js/shared/routines-flag.js. The flag stays off. v53 ranks exercise search: equipment words, punctuation, and small typos still find a name. v52 echoes a describe-it estimate as what was heard and what was guessed, and adds a local mood check-in. Crisis wording is matched on the phone. Mood and stress values are not sent to Sentry or PostHog. v51 is the food-estimate guard: only the meal text or the meal photo can leave. v50 stores a range delete as { id, at } so the 200-marker cap does not drop it first. A phone still on v45 keeps showing that workout until it updates; the update then removes it. v49 is the update banner. A new worker stays waiting until the page posts SKIP_WAITING. A tap during a workout reloads once, then reopens that workout with its half-typed sets. The banner sits below the workout header so Cancel stays tappable. v48 anchors a lapsed membership to (403), covers an expired login in the reconnect copy, and uses logged days when a pattern snapshot has no line. v47 is freestyle workouts and a stable exercise-bank search. A misspelled equipment word stays equipment, and an abandoned empty freestyle is dropped on this phone only. v45 fixes lapsed-membership detection, folded finding labels, quiet pattern copy, and chart unit ticks. v44 is the insights and brief copy release. v43 hides stale Oura Home tiles when a membership is inactive. v42 is the parked accuracy batch. v41 is the set-entry release (stable weight and reps typing, empty next set). v40 is the barcode servings dropdown (#44). v39 is the store readiness release (AI consent sheet, RepDB credit). v38 is the insight accuracy release (#41)
// v82 serves the Supabase client, the barcode scanner and PostHog as pinned copies from js/lib and adds a content security policy, so the page runs no script from another host except the pinned Sentry build. 
// v37 is the privacy-filter release (#38). v36 is the exercise bank release (#35). v35 is the JM Press release (#33). v34 is the touch QoL release (#30). v33 is the Home edit UX release (#29). v32 is the home QA release (#22). v30 is the home editor release (#20). v31 is #14. v26–v28 are reserved.
// v27 is the correlation release on main. v29 is the weigh-in delete follow-up.
// On a slow network (captive portal, lie-fi) a navigation may fall back to the cached page.
// That page and every file it loads come from the same generation. A cached page does not
// pull new scripts, and a fresh page does not fill a slow script from the previous cache.
// A network document that matches index.html is served as one generation. The new shell
// is used only when every shell file has arrived. If any file is still out at the asset
// timeout, the page gets the live cache, which is one complete generation, and boots
// that version. A fast module is never paired with a slow module from the other copy.
// The fetch handler never writes the live cache. A refresh is staged in a second cache
// and copied over only after every shell file is there. The copy overwrites live entries
// before it drops stale ones, so the live cache is never emptied.
const CACHE = "insight-shell-v91";
const STAGE = CACHE + "-next";
const SHELL = ["./", "./apple-touch-icon.png", "./css/appearance.css", "./css/base.css", "./css/brief.css", "./css/home-widgets.css", "./css/weekly.css", "./css/cardio.css", "./css/food.css", "./css/goals.css", "./css/platform.css", "./css/polish.css", "./css/privacy.css", "./css/routines.css", "./css/progress.css", "./css/session.css", "./css/theme.css", "./icon-192.png", "./icon-512.png", "./icon-maskable-512.png", "./index.html", "./js/data/body.js", "./js/data/state.js", "./js/main.js", "./js/pages/cardio.js", "./js/pages/checkin.js", "./js/pages/daily-routines.js", "./js/pages/daily-routines-edit.js", "./js/pages/daily-routines-dose.js", "./js/pages/daily-routines-details.js", "./js/pages/daily-routines-setup.js", "./js/pages/reconstitution.js", "./js/pages/food.js", "./js/pages/goals.js", "./js/pages/home.js", "./js/pages/insights.js", "./js/pages/insight-widgets.js", "./js/pages/privacy.js", "./js/pages/progress.js", "./js/pages/session.js", "./js/pages/settings.js", "./js/pages/workouts.js", "./js/runtime.js", "./js/lib/supabase-js-2.117.2.js", "./js/sentry.js", "./js/sentry-scrub.js", "./js/usage.js", "./js/usage-events.js", "./js/usage-pref.js", "./js/shared/analyze.js", "./js/shared/brief.js", "./js/shared/checkin.js", "./js/shared/weekly.js", "./js/shared/cloud.js", "./js/shared/correlate.js", "./js/shared/heard.js", "./js/shared/home-defaults.js", "./js/shared/home-drag.js", "./js/shared/home-edit.js", "./js/shared/home-migrate.js", "./js/shared/home-widgets.js", "./js/shared/oura-gate.js", "./js/shared/icons.js", "./js/shared/muscles.js", "./js/shared/platform.js", "./js/shared/profile.js", "./js/shared/routines-flag.js", "./js/shared/daily-routines-store.js", "./js/shared/routine-dose.js", "./js/shared/routine-setup.js", "./js/shared/purge.js", "./js/shared/widgets.js", "./js/shell/actions.js", "./js/shell/pager.js", "./js/shell/timer.js", "./js/shell/workout.js", "./manifest.json", "./js/pages/daily-routines-history.js", "./js/shared/routine-chart-lines.js", "./js/shared/routine-history.js", "./js/shared/routine-home-tiles.js", "./js/shared/routine-supply.js"];

const NAV_TIMEOUT_MS = (self.__SW_TEST_TIMEOUTS && self.__SW_TEST_TIMEOUTS.nav) || 4000;
const ASSET_TIMEOUT_MS = (self.__SW_TEST_TIMEOUTS && self.__SW_TEST_TIMEOUTS.asset) || 6000;
const PAGE_CAP = 24;

// resultingClientId → "cache" | "network" | "same".
// "same" is a network document whose index.html matches the live cache. Its assets
// wait for one shell generation: the new files if they all arrive in time, otherwise
// the live cache. They do not wait on a single module that never resolves.
const pageSource = new Map();
// clientId → Promise<{ gen: "old" | "new", bodies: Map<path, Response> }>
const shellChoice = new Map();
// Resolves while the live cache is between generations. Readers snapshot after it.
let swapGate = Promise.resolve();

function rememberPage(id, source) {
  if (!id) return;
  if (pageSource.has(id)) pageSource.delete(id);
  pageSource.set(id, source);
  while (pageSource.size > PAGE_CAP) pageSource.delete(pageSource.keys().next().value);
}

function shellPath(input) {
  const raw = typeof input === "string" ? input : (input && input.url) || "";
  let path = raw;
  try {
    path = new URL(raw, (self.location && self.location.origin) || "https://app.test").pathname;
  } catch (e) {
    path = String(raw).split("?")[0];
  }
  if (!path || path === "/" || path === "/index.html") return "/";
  return path;
}

const SHELL_KEYS = [...new Set(SHELL.map((url) => shellPath(url)))];

function rememberChoice(id, choice) {
  if (!id) return;
  if (shellChoice.has(id)) shellChoice.delete(id);
  shellChoice.set(id, choice);
  while (shellChoice.size > PAGE_CAP) shellChoice.delete(shellChoice.keys().next().value);
}

async function shellSnap(live) {
  const snap = new Map();
  await Promise.all(SHELL.map(async (url) => {
    const hit = await live.match(url);
    if (hit) snap.set(shellPath(url), typeof hit.clone === "function" ? hit.clone() : hit);
  }));
  return snap;
}

// index.html can stay byte-for-byte identical across a JS-only deploy. Hold this
// page's assets until the new shell is complete, or until the asset timeout, and
// then answer every one of them from that single generation.
function chooseShell(clientId) {
  if (shellChoice.has(clientId)) return shellChoice.get(clientId);
  let settled = false;
  let resolveChoice;
  const choice = new Promise((resolve) => { resolveChoice = resolve; });
  rememberChoice(clientId, choice);
  const finish = (value) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    resolveChoice(value);
  };
  let oldBodies = new Map();
  const prepare = (async () => {
    const live = await caches.open(CACHE);
    await swapGate;
    oldBodies = await shellSnap(live);
  })().catch(() => {});
  const timer = setTimeout(() => {
    prepare.then(() => finish({ gen: "old", bodies: oldBodies }), () => finish({ gen: "old", bodies: oldBodies }));
  }, ASSET_TIMEOUT_MS);
  (async () => {
    await prepare;
    const freshBodies = new Map();
    let incomplete = false;
    await Promise.all(SHELL.map(async (url) => {
      let net;
      try { net = await fetch(new Request(url, { cache: "reload" })); }
      catch (e) { incomplete = true; return; }
      if (!net || !net.ok || (net.type !== "basic" && net.type !== "default")) {
        incomplete = true;
        return;
      }
      const forPage = typeof net.clone === "function" ? net.clone() : net;
      freshBodies.set(shellPath(url), forPage);
    }));
    if (settled) return;
    if (incomplete || freshBodies.size !== SHELL_KEYS.length) finish({ gen: "old", bodies: oldBodies });
    else finish({ gen: "new", bodies: freshBodies });
  })().catch(() => finish({ gen: "old", bodies: oldBodies }));
  return choice;
}

function bodyFrom(decision, req) {
  const picked = decision.bodies && decision.bodies.get(shellPath(req.url));
  if (!picked) return null;
  return typeof picked.clone === "function" ? picked.clone() : picked;
}

function shellRefreshOn() {
  if (self.__SW_SHELL_REFRESH === false) return false;
  if (self.__SW_TEST_TIMEOUTS && self.__SW_SHELL_REFRESH !== true) return false;
  return true;
}

self.addEventListener("install", (event) => {
  // cache:"reload" bypasses the HTTP cache so a new release never precaches stale copies.
  // addAll is all-or-nothing: a slow file does not publish a half-written shell.
  // The first install takes control so the shell works offline. An update stays
  // waiting until the page posts SKIP_WAITING.
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL.map((u) => new Request(u, { cache: "reload" })))).then(() => {
    if (!self.registration || !self.registration.active) return self.skipWaiting();
  }));
});

self.addEventListener("message", (event) => {
  const data = event && event.data;
  if (data === "SKIP_WAITING" || (data && data.type === "SKIP_WAITING")) self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Resolves with the network response. If the network is slower than ms and a cached copy
// exists, resolves with the cached copy instead; with no cached copy it keeps waiting.
// A network error falls back to the cached copy, and rejects only when there is none.
function raceWithTimeout(networkPromise, ms, getCached) {
  let picked = "network";
  const promise = new Promise((resolve, reject) => {
    let done = false;
    let timer = null;
    const finish = (fn, value, source) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      picked = source;
      fn(value);
    };
    timer = setTimeout(() => {
      Promise.resolve().then(getCached).then((cached) => { if (cached) finish(resolve, cached, "cache"); }, () => {});
    }, ms);
    networkPromise.then(
      (res) => finish(resolve, res, "network"),
      (err) => {
        Promise.resolve().then(getCached).then(
          (cached) => (cached ? finish(resolve, cached, "cache") : finish(reject, err, "network")),
          () => finish(reject, err, "network")
        );
      }
    );
  });
  promise.picked = () => picked;
  return promise;
}

function fetchFresh(req) {
  return fetch(new Request(req, { cache: "no-cache" }));
}

async function generationOf(res) {
  if (!res) return "";
  try {
    const src = typeof res.clone === "function" ? res.clone() : res;
    if (typeof src.text === "function") return await src.text();
  } catch (e) { /* compare the tag below */ }
  if (res.tag != null) return String(res.tag);
  return "";
}

// Fills STAGE, then swaps it into the live cache in one pass. A slow or failed file
// leaves the live cache untouched, so usage.js cannot go new while usage-pref.js stays old.
let refreshPromise = null;
function refreshShell() {
  if (!shellRefreshOn()) return Promise.resolve();
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    const stage = await caches.open(STAGE);
    const stale = typeof stage.keys === "function" ? await stage.keys() : [];
    await Promise.all(stale.map((k) => stage.delete(k)));
    for (const url of SHELL) {
      let res;
      try { res = await fetch(new Request(url, { cache: "reload" })); }
      catch (e) { await caches.delete(STAGE); return; }
      if (!res || !res.ok || (res.type !== "basic" && res.type !== "default")) {
        await caches.delete(STAGE);
        return;
      }
      await stage.put(url, typeof res.clone === "function" ? res.clone() : res);
    }
    const ready = [];
    for (const url of SHELL) {
      const hit = await stage.match(url);
      if (!hit) { await caches.delete(STAGE); return; }
      ready.push([url, typeof hit.clone === "function" ? hit.clone() : hit]);
    }
    let releaseSwap;
    const locked = new Promise((resolve) => { releaseSwap = resolve; });
    const previous = swapGate;
    swapGate = previous.then(() => locked);
    await previous;
    try {
      const live = await caches.open(CACHE);
      for (const [url, res] of ready) await live.put(url, res);
      const keep = new Set(SHELL_KEYS);
      const old = typeof live.keys === "function" ? await live.keys() : [];
      for (const key of old) {
        if (!keep.has(shellPath(key))) await live.delete(key);
      }
      await caches.delete(STAGE);
    } finally {
      releaseSwap();
    }
  })().catch(() => caches.delete(STAGE)).finally(() => { refreshPromise = null; });
  return refreshPromise;
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const isNav = req.mode === "navigate";
  const getCached = async () => {
    const live = await caches.open(CACHE);
    const cached = await live.match(req, { ignoreSearch: true });
    if (cached) return cached;
    if (isNav) return (await live.match("./index.html")) || (await live.match("./")) || null;
    return null;
  };
  const known = !isNav && event.clientId ? pageSource.get(event.clientId) : "";

  // Cached page: serve only what is already cached. Do not write those files back.
  if (known === "cache") {
    event.respondWith(getCached().then((cached) => cached || fetchFresh(req)));
    return;
  }

  // One generation for this document: the new shell if it is complete, else the live cache.
  if (known === "same") {
    const choice = shellChoice.get(event.clientId);
    event.respondWith((choice || Promise.resolve({ gen: "old", bodies: new Map() })).then(async (decision) => {
      const picked = bodyFrom(decision, req);
      if (picked) return picked;
      if (decision.gen === "old") {
        const cached = await getCached();
        if (cached) return cached;
      }
      return fetchFresh(req);
    }));
    return;
  }

  // Newer document than the cache. Wait for the network so an old module cannot pair with it.
  if (known === "network") {
    event.respondWith(fetchFresh(req));
    return;
  }

  const timeoutMs = isNav ? NAV_TIMEOUT_MS : ASSET_TIMEOUT_MS;
  const networkPromise = fetchFresh(req);
  const raced = raceWithTimeout(networkPromise, timeoutMs, getCached);
  event.respondWith(raced.then(async (res) => {
    if (!isNav) return res;
    let source = raced.picked();
    if (source === "network") {
      const cached = await getCached();
      const fresh = await generationOf(res);
      const prev = await generationOf(cached);
      const clientId = event.resultingClientId || "";
      if (fresh && prev && fresh === prev && clientId) {
        source = "same";
        event.waitUntil(chooseShell(clientId));
      }
    }
    rememberPage(event.resultingClientId || "", source);
    return res;
  }));
  if (isNav) event.waitUntil(refreshShell());
});
