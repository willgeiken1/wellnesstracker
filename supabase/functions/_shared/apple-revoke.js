// Sign in with Apple: take back Insight's access when an account is deleted (App Store Review Guideline 5.1.1(v)).
//
// Apple revokes only with a token, and a token only comes from an authorization code. Supabase never sees Apple's
// tokens when the app signs in with an ID token, so the app asks Apple for a fresh code just before it deletes the
// account and sends it with the request. Here that code becomes a token, the token is revoked, and both are dropped:
// nothing is stored and nothing Apple returns is logged.
//
// The result never blocks a deletion. A missing key, an Apple outage or a bad code still lets the account and its data
// go; the person can also remove Insight in iOS Settings under Sign in with Apple.
//
// Plain JavaScript with no Deno imports, so the node tests can load it.

const APPLE = "https://appleid.apple.com";
/** The iPhone app's bundle ID (native/app.json). A native app's authorization codes belong to it. */
export const APPLE_CLIENT_ID = "com.insightwellness.app";
const TIMEOUT_MS = 5000;
/** Apple's codes are short dot- and dash-separated strings; anything else is not sent on. */
const CODE = /^[A-Za-z0-9._-]{1,512}$/;

/** The Apple account (Apple's `sub`) linked to this Supabase user, or null when the user never used Sign in with Apple. */
export function appleSubject(user) {
  const identity = Array.isArray(user?.identities) ? user.identities.find((i) => i?.provider === "apple") : null;
  const sub = identity?.identity_data?.sub ?? identity?.id;
  return typeof sub === "string" && sub ? sub : null;
}

const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64urlText = (text) => b64url(new TextEncoder().encode(text));

function pkcs8(pem) {
  const body = pem.replace(/\\n/g, "\n").replace(/-----(BEGIN|END) PRIVATE KEY-----/g, "").replace(/\s+/g, "");
  return Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
}

/** The short-lived ES256 client secret Apple asks for: signed with the Sign in with Apple key, valid five minutes. */
export async function clientSecret({ teamId, keyId, privateKey, clientId = APPLE_CLIENT_ID, now = Date.now() }) {
  const key = await crypto.subtle.importKey("pkcs8", pkcs8(privateKey), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const iat = Math.floor(now / 1000);
  const head = b64urlText(JSON.stringify({ alg: "ES256", kid: keyId }));
  const claims = b64urlText(JSON.stringify({ iss: teamId, iat, exp: iat + 300, aud: APPLE, sub: clientId }));
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(`${head}.${claims}`));
  return `${head}.${claims}.${b64url(new Uint8Array(signature))}`;
}

/** The claims of a token Apple handed back over TLS in the same exchange. Only its subject and audience are read. */
function claimsOf(idToken) {
  try {
    const part = String(idToken).split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(part + "=".repeat((4 - (part.length % 4)) % 4)));
  } catch { return null; }
}

/**
 * Revoke Insight's Sign in with Apple access for `user` with the authorization `code` the app sent.
 * Returns what happened, never throws, and never returns or logs a token, a code or a key:
 * "revoked", "not_apple" (no Apple sign-in on this account), "no_code" (the app sent none, as on Android),
 * "not_set_up" (the key isn't in the function's secrets yet) or "failed" (Apple refused, timed out, or the code
 * belongs to another Apple account).
 */
export async function revokeAppleSignIn(user, code, { env, fetch: send = fetch, now = Date.now } = {}) {
  const subject = appleSubject(user);
  if (!subject) return "not_apple";
  if (typeof code !== "string" || !CODE.test(code)) return "no_code";
  const teamId = env?.("APPLE_TEAM_ID"), keyId = env?.("APPLE_SIGN_IN_KEY_ID"), privateKey = env?.("APPLE_SIGN_IN_PRIVATE_KEY");
  if (!teamId || !keyId || !privateKey) return "not_set_up";
  try {
    const secret = await clientSecret({ teamId, keyId, privateKey, now: now() });
    const post = (path, fields) => send(`${APPLE}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: APPLE_CLIENT_ID, client_secret: secret, ...fields }).toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const exchanged = await post("/auth/token", { code, grant_type: "authorization_code" });
    if (!exchanged.ok) return "failed";
    const tokens = await exchanged.json();
    // Only this account's own Apple authorization is ever revoked.
    const claims = claimsOf(tokens?.id_token);
    if (!claims || claims.iss !== "https://appleid.apple.com" || claims.sub !== subject || claims.aud !== APPLE_CLIENT_ID) return "failed";
    const [token, hint] = typeof tokens.refresh_token === "string" && tokens.refresh_token
      ? [tokens.refresh_token, "refresh_token"] : [tokens.access_token, "access_token"];
    if (typeof token !== "string" || !token) return "failed";
    const revoked = await post("/auth/revoke", { token, token_type_hint: hint });
    return revoked.ok ? "revoked" : "failed";
  } catch {
    return "failed";
  }
}
