/** The workouts whose logger is open, the topmost last, also under a sheet or a page opened from it. */
const open: string[] = [];
/** The logger reports the workout it shows; the return value takes it back. */
export function loggerShows(sessionId: string) {
  open.push(sessionId);
  return () => { const i = open.lastIndexOf(sessionId); if (i >= 0) open.splice(i, 1); };
}
export const loggerOpen = (sessionId: string) => open.includes(sessionId);
export const loggerOnTop = (sessionId: string) => open.at(-1) === sessionId;
