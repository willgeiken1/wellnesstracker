/** Whether the Face ID lock is over the app now, for the few things that must wait until Insight is open. */
let covered = false;
const heard = new Set<() => void>();
export const isCovered = () => covered;
export function setCovered(next: boolean) {
  if (covered === next) return;
  covered = next;
  heard.forEach(f => f());
}
export function subscribeCovered(f: () => void) { heard.add(f); return () => { heard.delete(f); }; }
