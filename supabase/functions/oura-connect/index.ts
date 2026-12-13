// oura-connect: starts the Oura login for the signed-in user, finishes it once Oura has answered, or disconnects Oura.
// Deploy with JWT verification OFF; this function checks the user's sign-in itself.
import { createClient } from "npm:@supabase/supabase-js@2";
import { disconnect, saveLogin } from "../_shared/oura-store.js";
import { APP_STATE_PREFIX, finishLogin } from "../_shared/oura-login.js";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

function serverKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    if (keys.default) return keys.default;
    const first = Object.values(keys)[0];
    if (typeof first === "string") return first;
  } catch { /* fall back to the legacy key */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const admin = createClient(SUPABASE_URL, serverKey(), { auth: { persistSession: false } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: { user } } = await admin.auth.getUser(token);
    if (!user) return json({ error: "Not signed in" }, 401);

    const body = await req.json().catch(() => ({}));
    if (body.action === "disconnect") {
      // The login goes first and its removal is recorded, then the days and the connection (see oura-store).
      try {
        await disconnect(admin, user.id);
      } catch (e) {
        // The store's or the database's own words stay in the log; the app gets a fixed message.
        console.error("oura disconnect failed:", e instanceof Error ? e.name : "unknown");
        return json({ error: "Couldn't disconnect Oura. Try again." }, 500);
      }
      return json({ ok: true });
    }

    if (body.action === "finish") {
      // Oura's one-time code, handed back to the app by oura-callback. Saved only for the account that started the
      // login (_shared/oura-login.js). The answer is a status word; nothing from Oura is passed on or logged.
      const status = await finishLogin({ userId: user.id, code: body.code, state: body.state }, {
        takeState: async (state: string) => {
          const { data, error } = await admin.from("oura_oauth_states").delete().eq("state", state).select("user_id, created_at").maybeSingle();
          if (error) throw new Error("state lookup failed");
          return data;
        },
        exchange: async (code: string) => {
          const res = await fetch("https://api.ouraring.com/oauth/token", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
              grant_type: "authorization_code",
              code,
              redirect_uri: `${SUPABASE_URL}/functions/v1/oura-callback`,
              client_id: Deno.env.get("OURA_CLIENT_ID") ?? "",
              client_secret: Deno.env.get("OURA_CLIENT_SECRET") ?? "",
            }),
          });
          if (!res.ok) {
            // Status only: Oura's answer body is never logged.
            console.error("Oura token exchange failed", res.status);
            return null;
          }
          return await res.json();
        },
        save: (userId: string, login: { access_token: string; refresh_token: string; expires_at: string }) => saveLogin(admin, userId, login),
      });
      if (status === "other-account") console.error("Oura finish refused: login started by another account");
      return json({ status });
    }

    const clientId = Deno.env.get("OURA_CLIENT_ID");
    if (!clientId) return json({ error: "OURA_CLIENT_ID secret is missing" }, 500);

    // Clear out abandoned logins older than an hour, then start a new one.
    await admin.from("oura_oauth_states").delete().lt("created_at", new Date(Date.now() - 3600_000).toISOString());
    // A login started from the iPhone app is marked, so oura-callback sends it back into the app
    // (insight://oura) instead of the web logger. The rest of the state is still a fresh random id.
    const state = (body.return === "app" ? APP_STATE_PREFIX : "") + crypto.randomUUID();
    const { error } = await admin.from("oura_oauth_states").insert({ state, user_id: user.id });
    if (error) {
      console.error("oura state insert failed:", error.code ?? "unknown");
      return json({ error: "Couldn't start the Oura connection. Try again." }, 500);
    }

    const params = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: `${SUPABASE_URL}/functions/v1/oura-callback`,
      scope: "daily personal heartrate workout",
      state,
    });
    return json({ url: `https://cloud.ouraring.com/oauth/authorize?${params}` });
  } catch (e) {
    // Oura's or the database's own words can carry more than the app should see, so they stay in the log.
    console.error("oura-connect failed:", e instanceof Error ? e.name : "unknown");
    return json({ error: "Oura request failed." }, 500);
  }
});
