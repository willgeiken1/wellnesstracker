// Connecting Oura, in two halves, so an Oura login can only ever land on the account that started it.
//
// oura-connect starts a login: it saves a fresh random state with the signed-in user's id and sends the person to
// Oura. Oura sends the browser to oura-callback with a one-time code. The callback no longer swaps that code for
// tokens. It only hands the code back to the app (or the web logger), and the app, signed in, asks oura-connect to
// finish. Finishing checks that the state was started by that same signed-in account, and only then swaps the code.
//
// Why: before, the callback saved the tokens for whichever account had started the state. Someone could start a
// connection on their own Insight account, send the Oura link to another person, and if that person approved it,
// the other person's Oura data would flow into the first account. Now the code goes back to the device that
// opened the link, and only the account that started the login can redeem it there.
//
// Plain JavaScript with no Deno imports, so the node tests can load it.

/** A login started from the iPhone app is marked, so the callback sends it back into the app. Must match the app. */
export const APP_STATE_PREFIX = "app.";
export const PHONE_RETURN = "insight://oura";
/** How long a started login can wait for Oura's answer and for the app to finish it. */
export const LOGIN_WINDOW_MS = 15 * 60_000;
/** States are a short prefix and a UUID; anything far longer is not one of ours. */
const MAX_STATE = 64;
/** Oura's codes are short; this only refuses something absurd before it is sent anywhere. */
const MAX_CODE = 512;

const text = (value, max) => typeof value === "string" && value.length > 0 && value.length <= max ? value : null;

/** Where a login goes back to: the app for a state the app started, otherwise the web logger. */
export function returnBase(state, appUrl) {
  return typeof state === "string" && state.startsWith(APP_STATE_PREFIX) ? PHONE_RETURN : appUrl;
}

/** The address to send the browser to, with `oura=<status>` and, to finish, the code and state. */
export function returnTo(base, status, extra) {
  const params = new URLSearchParams({ oura: status, ...(extra ?? {}) });
  return `${base}?${params}`;
}

/**
 * oura-callback's decision. `findState(state)` reads the saved login ({ created_at } or null) without using it up.
 * Returns the address to send the browser to. Nothing is saved and no code is swapped here.
 */
export async function callbackTarget(params, findState, appUrl, now = Date.now()) {
  const state = text(params.get("state"), MAX_STATE);
  const base = returnBase(state, appUrl);
  const code = text(params.get("code"), MAX_CODE);
  if (params.get("error") || !code || !state) return returnTo(base, "cancelled");
  const row = await findState(state);
  if (!row || now - new Date(row.created_at).getTime() > LOGIN_WINDOW_MS) return returnTo(base, "expired");
  return returnTo(base, "finish", { code, state });
}

/**
 * oura-connect's `finish`: the signed-in `userId` redeems `code` for the login `state`.
 * `takeState(state)` deletes the saved login and returns what it held ({ user_id, created_at } or null), so a state
 * is used once even when two finishes race. `exchange(code)` swaps the code with Oura and returns the token answer
 * or null. `save(userId, login)` stores it and returns "connected" or "error" (oura-store's saveLogin).
 * Returns "connected", "expired", "other-account", "cancelled" or "error". Fails closed: anything unexpected saves nothing.
 */
export async function finishLogin({ userId, code, state }, { takeState, exchange, save }, now = Date.now()) {
  const c = text(code, MAX_CODE), s = text(state, MAX_STATE);
  if (!userId || !c || !s) return "cancelled";
  const row = await takeState(s);
  if (!row || now - new Date(row.created_at).getTime() > LOGIN_WINDOW_MS) return "expired";
  // The whole point: a login started by one account is never saved for another, even with a valid code.
  if (row.user_id !== userId) return "other-account";
  const t = await exchange(c);
  if (!t || typeof t.access_token !== "string" || !t.access_token) return "error";
  const life = typeof t.expires_in === "number" && Number.isFinite(t.expires_in) && t.expires_in > 0 ? t.expires_in : 86400;
  return save(userId, {
    access_token: t.access_token,
    refresh_token: t.refresh_token,
    expires_at: new Date(now + life * 1000).toISOString(),
  });
}
