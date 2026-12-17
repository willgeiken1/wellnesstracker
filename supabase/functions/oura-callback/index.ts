// oura-callback: Oura sends the browser here after you approve access (or cancel).
// It checks the login was started here in the last 15 minutes, then hands Oura's one-time code back to where the
// login started: the iPhone app (insight://oura) or the web logger. It swaps nothing and saves nothing. The app,
// signed in, asks oura-connect to finish, which saves the login only for the account that started it
// (see _shared/oura-login.js for why).
// Deploy with JWT verification OFF (Oura can't sign in to Supabase).
import { createClient } from "npm:@supabase/supabase-js@2";
import { callbackTarget, returnBase, returnTo } from "../_shared/oura-login.js";

const APP_URL = Deno.env.get("APP_URL") ?? "https://willgeiken1.github.io/wellnesstracker/logger/";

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
const go = (location: string) => new Response(null, { status: 302, headers: { Location: location, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });

Deno.serve(async (req) => {
  let params = new URLSearchParams();
  try {
    params = new URL(req.url).searchParams;
    // Read only: the state is used up when the app finishes, not here.
    const findState = async (state: string) => {
      const { data, error } = await admin.from("oura_oauth_states").select("created_at").eq("state", state).maybeSingle();
      if (error) throw new Error("state lookup failed");
      return data;
    };
    return go(await callbackTarget(params, findState, APP_URL));
  } catch {
    console.error("Oura callback failed");
    return go(returnTo(returnBase(params.get("state"), APP_URL), "error"));
  }
});
