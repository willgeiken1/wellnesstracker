/**
 * Ridgeline's walk is drawn by Skia on the UI thread, which a check off the phone can't run. If it ever stops the app at launch,
 * the next launch has to open, so the walk keeps a mark on this phone (in the same local settings as the map's choices, written
 * at once):
 *
 * - the first time a launch draws the walk, the mark says it is starting, for this copy of the app's code (the update it runs);
 * - once the walk has run a few seconds, or the app goes to the background with it, the mark says it is fine;
 * - a launch that finds the walk still starting for the same code knows the last one never got there, so it marks the walk off
 *   and shows Ridgeline's still picture of the day instead, and so does any error the walk reports;
 * - a new update is new code, so the walk gets a fresh try.
 *
 * Decided once per launch, so leaving Home and coming back keeps the same choice. Aurora's Shift keeps its own mark the same way
 * (aurora-map.tsx), and a launch it stops opens on Ridgeline.
 */
export const WALK_KEY = 'insightMapWalk';
/** How long the walk runs before its launch counts as fine. */
export const WALK_SETTLE_MS = 6000;
export type WalkState = 'starting' | 'ok' | 'off';
export interface WalkMark { run: string; state: WalkState }
export interface WalkStore { localGet<T>(key: string): T | undefined; localSave(key: string, value: unknown): void }

/** The launch-mark rules above, kept under one key: Ridgeline's walk and Aurora's Shift each have their own. */
export interface LaunchGuard {
  /** Whether this launch draws it. Only reads, so Home can ask while it renders; `start` keeps the mark. */
  allowed(store: WalkStore, run: string): boolean;
  /**
   * Keeps this launch's mark, before anything draws: starting, or off after a launch that never settled. False when it must not
   * draw: only a mark that was kept can catch a failed launch, so without one the still picture shows.
   */
  start(store: WalkStore, run: string): boolean;
  /** It has run long enough on this launch: later launches may draw it too. */
  settled(store: WalkStore, run: string): void;
  /** It reported an error: the still picture for the rest of this launch and for later launches of the same code. */
  failed(store: WalkStore, run: string): void;
  /** Test hook: forget this launch's choice. */
  reset(): void;
}

export function launchGuard(key: string): LaunchGuard {
  let session: { run: string; on: boolean; settled: boolean; write: WalkState | null } | null = null;
  const read = (store: WalkStore): WalkMark | null => {
    try {
      const m = store.localGet<WalkMark>(key);
      return m && typeof m === 'object' && typeof m.run === 'string' ? m : null;
    } catch { return null; }
  };
  const save = (store: WalkStore, mark: WalkMark) => { try { store.localSave(key, mark); return true; } catch { return false; } };
  const g: LaunchGuard = {
    allowed(store, run) {
      if (session && session.run === run) return session.on;
      const mark = read(store);
      if (mark && mark.run === run && mark.state !== 'ok') session = { run, on: false, settled: true, write: mark.state === 'starting' ? 'off' : null };
      else session = { run, on: true, settled: false, write: 'starting' };
      return session.on;
    },
    start(store, run) {
      if (!session || session.run !== run) g.allowed(store, run);
      const s = session!;
      if (s.write) {
        const kept = save(store, { run, state: s.write });
        if (s.write === 'starting' && !kept) { s.on = false; s.settled = true; }
        s.write = null;
      }
      return s.on;
    },
    settled(store, run) {
      if (!session || session.run !== run || !session.on || session.settled) return;
      session.settled = true;
      save(store, { run, state: 'ok' });
    },
    failed(store, run) {
      session = { run, on: false, settled: true, write: null };
      save(store, { run, state: 'off' });
    },
    reset() { session = null; },
  };
  return g;
}

/** Ridgeline's walk. */
export const walkGuard = launchGuard(WALK_KEY);
export const walkAllowed = walkGuard.allowed, walkStart = walkGuard.start, walkSettled = walkGuard.settled, walkFailed = walkGuard.failed;
export const resetWalkSession = walkGuard.reset;

/** Aurora's Shift: the same catch, under its own mark, so a launch it stops opens on Ridgeline instead. */
export const AURORA_KEY = 'insightMapAurora';
export const auroraGuard = launchGuard(AURORA_KEY);

/** The update this launch runs ('embedded' for the code the build shipped with). */
export function currentRun(): string {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded only where the app runs, as Settings does
    const u = require('expo-updates') as { updateId?: string | null };
    return u.updateId || 'embedded';
  } catch { return 'embedded'; }
}
