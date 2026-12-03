import { AppState } from 'react-native';

/** The minute of the clock, shared: one timer for every page that redraws when a minute passes, read again when the app comes back. */
let minute = Math.floor(Date.now() / 60_000);
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;
let foreground: { remove(): void } | null = null;
function check() {
  const m = Math.floor(Date.now() / 60_000);
  if (m !== minute) { minute = m; listeners.forEach(l => l()); }
}
export function subscribeMinute(listener: () => void) {
  listeners.add(listener);
  // Read now too: the clock may have moved while nothing listened (a page resting behind another tab).
  check();
  if (!timer) timer = setInterval(check, 5000);
  if (!foreground) foreground = AppState.addEventListener('change', s => { if (s === 'active') check(); });
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    if (timer) clearInterval(timer);
    foreground?.remove();
    timer = null; foreground = null;
  };
}
export const currentMinute = () => minute;
