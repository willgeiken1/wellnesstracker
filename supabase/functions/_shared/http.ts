// Shared auth boilerplate for privacy edge functions.
// Deploy those functions with JWT verification OFF; they check the sign-in themselves.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { wipeFolder } from "./storage-wipe.js";

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

/** An error whose message was written for the person using the app. Any other error's text stays in the log. */
export class Friendly extends Error {}

/** The words to show for a caught error: a Friendly message as written, anything else as `fallback`. */
export function shownError(e: unknown, fallback: string): string {
  if (e instanceof Friendly) return e.message;
  console.error("edge function error:", e instanceof Error ? e.name : typeof e);
  return fallback;
}

export function serverKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    if (keys.default) return keys.default;
    const first = Object.values(keys)[0];
    if (typeof first === "string") return first;
  } catch { /* fall back to the legacy key */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}

export const admin: SupabaseClient = createClient(Deno.env.get("SUPABASE_URL")!, serverKey(), { auth: { persistSession: false } });

// Called only after requireUser has verified the original Authorization header.
// Never substitute the admin key: auth.uid() must remain the requesting user.
export function userClient(req: Request): SupabaseClient {
  const key = Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY");
  const authorization = req.headers.get("Authorization");
  if (!key || !authorization) throw new Error("User client configuration unavailable.");
  return createClient(Deno.env.get("SUPABASE_URL")!, key, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function requireUser(req: Request) {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data: { user } } = await admin.auth.getUser(token);
  return user;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function validDay(s: unknown): s is string {
  if (typeof s !== "string" || !ISO.test(s)) return false;
  const t = Date.parse(s + "T00:00:00Z");
  if (!Number.isFinite(t)) return false;
  return new Date(t).toISOString().slice(0, 10) === s;
}

export async function userStillExists(id: string): Promise<boolean> {
  const { data, error } = await admin.auth.admin.getUserById(id);
  if (data?.user) return true;
  if (error && /not found/i.test(error.message || "")) return false;
  if (error) throw new Error(error.message);
  return false;
}

/** Delete every object under progress/{userId}/, nested folders included. Empty is success (see storage-wipe.js). */
export async function wipeStoragePrefix(userId: string) {
  await wipeFolder(admin.storage.from("progress"), userId);
}
