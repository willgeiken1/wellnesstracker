// delete-account: permanently deletes the signed-in user.
// Body: { "confirm": "DELETE", "expectedUserId": string, "appleAuthorizationCode"?: string }
// expectedUserId is the account the app confirmed. It must be the signed-in user, or nothing is erased (409). An app
// too old to send it is refused (426) and asked to update. Every answer carries x-insight-delete-contract: 2, so the
// deployed version can be read back with a request that has no sign-in and changes nothing. With the
// DELETE_ACCOUNT_PAUSED secret set to "true" every delete is refused (503) before anything is read or changed.
// An account that signs in with Apple sends a fresh authorization code, and Insight's Sign in with Apple access is
// revoked first (_shared/apple-revoke.js). That step never blocks the deletion; its outcome comes back as appleRevoke.
// owner_id row-sync tables are removed only by auth.users ON DELETE CASCADE
// during a hard GoTrue delete; delete_user_rows intentionally skips them.
// Removes storage files, every public table row with their user_id
// (user_data, oura_days, oura_connections, oura_tokens, oura_oauth_states,
// progress_photos, ai_usage), and every social row (social_settings,
// friendships, friend_invites, shared_items, comments, reactions, reports,
// blocks), then the auth user. Friendships, invites, shares, comments,
// reports, and blocks are keyed by the columns in OWNED_BY. Comments,
// reactions, and reports on the person's shares are removed by foreign keys
// and by delete_user_rows. Safe to retry: deleting something that is already
// gone succeeds. Deploy with JWT verification OFF. No extra secrets; uses
// the service key.
import { admin, cors, json, requireUser, userStillExists, wipeStoragePrefix } from "../_shared/http.ts";

import { routineSyncTables, rowSyncNotSetUp, rowSyncTables } from "../_shared/row-sync.ts";
import { revokeAppleSignIn } from "../_shared/apple-revoke.js";

const KNOWN = [
  "user_data",
  "oura_days",
  "oura_connections",
  "oura_tokens",
  "oura_oauth_states",
  "progress_photos",
  "ai_usage",
  "reports",
  "reactions",
  "comments",
  "shared_items",
  "friend_invites",
  "friendships",
  "blocks",
  "social_settings",
];

// Party columns. Tables omitted here are deleted by user_id.
const OWNED_BY: Record<string, string[]> = {
  friendships: ["requester_id", "addressee_id"],
  friend_invites: ["owner_id"],
  shared_items: ["owner_id"],
  comments: ["author_id"],
  reports: ["reporter_id"],
  blocks: ["blocker_id", "blocked_id"],
};

async function deleteKnown(userId: string) {
  let errors = 0;
  for (const table of KNOWN) {
    const columns = OWNED_BY[table] ?? ["user_id"];
    for (const column of columns) {
      // Best effort compatibility sweep; delete_user_rows remains the required path.
      // Never log raw deletion errors or user identifiers.
      const { error } = await admin.from(table).delete().eq(column, userId);
      if (error) errors++;
    }
  }
  return errors;
}

/** Every answer says which contract this deployment follows (see the top of this file). */
const CONTRACT = "2";
function contract(response: Response): Response {
  response.headers.set("x-insight-delete-contract", CONTRACT);
  return response;
}

Deno.serve(async (req) => contract(await handle(req)));

async function handle(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only." }, 405);
  try {
    // The off switch: the DELETE_ACCOUNT_PAUSED secret set to "true" refuses every delete (503) before anything is
    // read or changed, with no code deploy. For pausing deletion if something is wrong; never revert to an older
    // version of this function, which would drop the account check below.
    if (Deno.env.get("DELETE_ACCOUNT_PAUSED") === "true") return json({ error: "deletion_paused" }, 503);
    const user = await requireUser(req);
    if (!user) return json({ error: "Sign in to delete your account." }, 401);

    const body = await req.json().catch(() => ({}));
    if (!body || typeof body !== "object" || body.confirm !== "DELETE") return json({ error: "Type DELETE to confirm." }, 400);
    // The app names the account it confirmed. The request's sign-in is whatever the app held when it went out, so if
    // that is any other account, nothing is erased. An app too old to name it is refused and asked to update.
    if (typeof body.expectedUserId !== "string" || !body.expectedUserId) return json({ error: "update_app" }, 426);
    if (body.expectedUserId !== user.id) return json({ error: "wrong_account" }, 409);

    // While the sign-in still exists and the code is minutes old. Whatever Apple answers, the deletion goes on.
    const appleRevoke = await revokeAppleSignIn(user, body.appleAuthorizationCode, { env: (name: string) => Deno.env.get(name) });
    // Only the outcome word: never the code, a token or the user id. A wrong key or a missing secret shows up here.
    if (appleRevoke === "failed" || appleRevoke === "not_set_up") console.warn("apple_revoke", appleRevoke);

    // Storage first so a retry can still find the folder if the auth user lingers.
    await wipeStoragePrefix(user.id);
    let cleanupErrors = await deleteKnown(user.id);

    const { error: rpcErr } = await admin.rpc("delete_user_rows", { p_user: user.id });
    if (rpcErr && !/could not find the function|does not exist/i.test(rpcErr.message || "")) {
      return json({ error: "Couldn't finish deleting stored data. Try again." }, 500);
    }

    await wipeStoragePrefix(user.id);

    const { error: delErr } = await admin.auth.admin.deleteUser(user.id);
    if (delErr && !/not found/i.test(delErr.message || "")) {
      if (await userStillExists(user.id)) return json({ error: "Couldn't delete the sign-in. Try again." }, 500);
    }

    // One more pass in case a row was written between the deletes and the auth removal.
    cleanupErrors += await deleteKnown(user.id);
    await wipeStoragePrefix(user.id);
    if (await userStillExists(user.id)) return json({ error: "Account deletion didn't finish. Try again." }, 500);

    // ROW_SYNC_ENABLED is opt-in until the row-sync schema is deployed.
    // Admin exact counts are required: a user-scoped client would hide leftovers.
    // This also runs on already-deleted retries; never repair with a direct DELETE.
    let rowSync = "disabled";
    if (Deno.env.get("ROW_SYNC_ENABLED") === "true") {
      rowSync = "complete";
      for (const table of rowSyncTables) {
        const { count, error } = await admin.from(table)
          .select("id", { count: "exact", head: true }).eq("owner_id", user.id);
        if (rowSyncNotSetUp(error)) {
          rowSync = "not_set_up";
          continue;
        }
        if (error || count !== 0) return json({ error: "Account deletion verification failed." }, 500);
      }
      // Routines, once their tables exist (server/row-sync/0003). Until then there is nothing to check, and rowSync says
      // only how the tables above are. owner_id, because save_choice has no id column. Not a `head` request: its reply has no
      // body, so the client takes a table that isn't there for no error and no count, and this would fail an account already gone.
      for (const table of routineSyncTables) {
        const { count, error } = await admin.from(table)
          .select("owner_id", { count: "exact" }).eq("owner_id", user.id).limit(1);
        if (rowSyncNotSetUp(error)) continue;
        if (error || count !== 0) return json({ error: "Account deletion verification failed." }, 500);
      }
    }
    return json({ ok: true, rowSync, cleanupErrors, appleRevoke });
  } catch {
    return json({ error: "Couldn't delete the account. Try again." }, 500);
  }
}
