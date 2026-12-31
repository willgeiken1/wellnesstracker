import { useEffect } from 'react';
import { AppState, Platform, type AppStateStatus } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import Constants from 'expo-constants';
import { useAuth } from '@/auth/provider';
import type { Repository } from '@/data/repository';
import { useTheme } from '@/design/theme-provider';
import type { Palette, ThemeOverride } from '@/design/tokens';
import { savePresses, type WidgetPress } from './presses';
import { buildSnapshot, signedOutSnapshot, type WidgetSnapshot } from './snapshot';

/*
 * Keeps the Home Screen and Lock Screen widgets in step with the app, and saves what their Water buttons did. iOS only,
 * in builds that carry the widgets (their native half is in modules/insight-live-activity). A workout's own buttons go
 * through features/workout/live-activity.ts, the same way the Live Activity's do.
 */

export interface NativeWidgets {
  /** Hands the widgets what to draw, and has iOS draw them again. False when the shared storage isn't there. */
  setWidgets(snapshot: string): boolean;
  /** The taps waiting to be saved, as JSON. They stay until ackWidgetPresses. */
  peekWidgetPresses(): string;
  ackWidgetPresses(ids: string[]): void;
  addListener(event: 'onWidgetPress', listener: () => void): { remove(): void };
}
export interface WidgetLook { palette: Palette; override: ThemeOverride; trueBlack?: boolean }

/** The widgets' native half, or null: another system, Expo Go, a test, the phone-only build, or a build from before widgets. */
export function nativeWidgets(): NativeWidgets | null {
  if (Platform.OS !== 'ios' || Constants.expoConfig?.extra?.phoneOnly === true) return null;
  const native = requireOptionalNativeModule<Partial<NativeWidgets>>('InsightLiveActivity');
  return typeof native?.setWidgets === 'function' && typeof native.peekWidgetPresses === 'function' ? native as NativeWidgets : null;
}

/** While the app is open its widgets are out of sight: a burst of saves is written once it settles, or as the app is left. */
const SETTLE_MS = 1500;

export class WidgetSync {
  private last: string | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private running = false;
  constructor(readonly repo: Repository, public look: WidgetLook, private readonly native: NativeWidgets) {}

  /** Something changed: write it once things settle, or at once with the app in the background (a set logged from a
   * widget), where iOS may pause it at any moment. */
  soon() {
    if (this.stopped || this.running) return;
    if (AppState.currentState === 'background') { this.now(); return; }
    if (this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; this.now(); }, SETTLE_MS);
  }

  /**
   * Saves the waiting taps, writes the snapshot that counts them, and only then lets the taps go. In that order a widget
   * drawn at any moment finds each tap in the snapshot, in the waiting taps, or in both with its id in `saved`; never in
   * neither, and never counted twice.
   */
  now() {
    if (this.stopped || this.running) return;
    this.cancel();
    this.running = true;
    try {
      const done = this.save();
      const snapshot = buildSnapshot(this.repo, this.look);
      if (this.write(snapshot) && done.length) this.native.ackWidgetPresses(done);
    } catch { /* The store is closed or being replaced: the taps stay, and the next change tries again. */ }
    finally { this.running = false; }
  }

  /** The app is being left: write what was still settling. */
  flush() { if (this.timer) this.now(); }

  /** The account is leaving (signing out, or another one): its waiting taps are saved to it first. */
  stop() {
    if (this.stopped) return;
    this.cancel();
    this.stopped = true;
    try { const done = this.save(); if (done.length) this.native.ackWidgetPresses(done); } catch { /* They stay, under this account's name, for when it signs in again. */ }
  }

  private save(): string[] {
    let presses: unknown;
    try { presses = JSON.parse(this.native.peekWidgetPresses()); } catch { return []; }
    if (!Array.isArray(presses) || !presses.length) return [];
    const done: string[] = [];
    try { savePresses(this.repo, presses as WidgetPress[], id => done.push(id)); } catch { /* The rest stay for the next try. */ }
    return done;
  }

  private write(snapshot: WidgetSnapshot): boolean {
    const key = JSON.stringify({ ...snapshot, writtenAt: 0 });
    if (key === this.last) return true;
    if (!this.native.setWidgets(JSON.stringify(snapshot))) return false;
    this.last = key;
    return true;
  }
  private cancel() { if (this.timer) { clearTimeout(this.timer); this.timer = null; } }
}

let current: { sync: WidgetSync; detach: () => void } | null = null;

/** Follows this account from now on; another account, or none, takes over. */
export function watchWidgets(repo: Repository | null, look: WidgetLook, native = nativeWidgets()) {
  if (!native) return null;
  if (repo && current?.sync.repo === repo) {
    current.sync.look = look;
    current.sync.soon();
    return current.sync;
  }
  current?.detach();
  current = null;
  if (!repo) { native.setWidgets(JSON.stringify(signedOutSnapshot())); return null; }
  const sync = new WidgetSync(repo, look, native);
  const unsubscribe = repo.subscribe(() => sync.soon());
  const press = native.addListener('onWidgetPress', () => sync.now());
  // Coming back brings in the taps made meanwhile; leaving writes anything still settling before iOS pauses the app.
  const app = AppState.addEventListener('change', (s: AppStateStatus) => { if (s === 'active') sync.now(); else sync.flush(); });
  current = { sync, detach: () => { unsubscribe(); press.remove(); app.remove(); sync.stop(); } };
  sync.now();
  return sync;
}

/** Mounted once at the app's root. */
export function usePhoneWidgets() {
  const auth = useAuth();
  const { palette, override, trueBlack } = useTheme();
  // On the sign-in screen the store is the empty guest one, so the widgets ask to sign in instead of showing its zeros.
  const open = !!auth.session || auth.demo || auth.guest === true || auth.phoneOnly === true;
  const repository = open ? auth.repository ?? null : null;
  useEffect(() => { watchWidgets(repository, { palette, override, trueBlack }); }, [repository, palette, override, trueBlack]);
}
