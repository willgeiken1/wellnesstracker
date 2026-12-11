import * as SecureStore from 'expo-secure-store';
import { finishParams } from './oura';

// Android can close the app while Oura's sign-in page is open. The return to insight://oura then starts the app
// afresh, and the connect press that was waiting for it is gone. So the phone writes down which login it started,
// and a fresh start that comes back with that same login finishes it. Any other return is dropped.
const key = 'insight.oura-pending-login.v1';
/** How long a started login can still be finished; the server keeps the login open for the same 15 minutes. */
export const PENDING_FOR = 15 * 60_000;
let held: { code: string; state: string } | null = null;

/** Notes the login this phone is about to open. A failure to save only means a fresh start can't finish it. */
export async function rememberOuraLogin(state: string | null, now = Date.now()): Promise<void> {
  if (!state) return;
  await SecureStore.setItemAsync(key, JSON.stringify({ state, at: now }), { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }).catch(() => undefined);
}
export async function forgetOuraLogin(): Promise<void> {
  await SecureStore.deleteItemAsync(key).catch(() => undefined);
}
/** Keeps a return that started the app, in memory only, for the Oura connection to pick up. Never passed to the router. */
export function holdOuraReturn(url: unknown): void {
  held = finishParams(url);
}
/** The held return, once, and only when it is for the login this phone started in the last 15 minutes. */
export async function takeOuraReturn(now = Date.now()): Promise<{ code: string; state: string } | null> {
  const back = held;
  held = null;
  if (!back) return null;
  let started: unknown = null;
  try { started = JSON.parse((await SecureStore.getItemAsync(key)) ?? 'null'); } catch { started = null; }
  await forgetOuraLogin();
  if (!started || typeof started !== 'object') return null;
  const { state, at } = started as { state?: unknown; at?: unknown };
  if (state !== back.state || typeof at !== 'number' || now - at < 0 || now - at > PENDING_FOR) return null;
  return back;
}
