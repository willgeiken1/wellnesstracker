// Clearing a user's photo folder for account deletion.
//
// Storage lists one folder level at a time, and a folder shows up as an entry with no id. The old wipe only read
// the top level, so a file in a nested folder (the upload policy allows progress/<uid>/a/b.jpg) outlived the account.
// This walks every folder, removes placeholder files too so an emptied folder disappears, and throws instead of
// reporting success if it has to give up with files left.
//
// Plain JavaScript with no Deno imports, so the node tests can load it.

const PAGE = 100;
/** 400 listings of up to 100 entries: far above any real photo folder. */
const MAX_LISTINGS = 400;

const missingBucket = (message) => /not found|does not exist|bucket/i.test(message || "");

/**
 * Delete every object under `root` in `bucket` (a Supabase storage bucket: list(prefix, {limit}) and remove(paths)).
 * A missing bucket or folder is success.
 */
export async function wipeFolder(bucket, root) {
  if (typeof root !== "string" || !root) throw new Error("no folder to clear");
  const folders = [root];
  for (let listings = 0; folders.length > 0; listings++) {
    if (listings >= MAX_LISTINGS) throw new Error("photo folder is too large to clear in one call");
    const folder = folders[folders.length - 1];
    const { data, error } = await bucket.list(folder, { limit: PAGE });
    if (error) {
      if (missingBucket(error.message)) return;
      throw new Error(error.message);
    }
    const entries = (data ?? []).filter((f) => f && typeof f.name === "string" && f.name);
    const files = entries.filter((f) => f.id).map((f) => `${folder}/${f.name}`);
    const subfolders = entries.filter((f) => !f.id).map((f) => `${folder}/${f.name}`);
    if (files.length) {
      const { error: rm } = await bucket.remove(files);
      if (rm) throw new Error(rm.message);
    }
    // Nested folders go next. A folder is done when a listing shows no files and no folder still to visit.
    const fresh = subfolders.filter((s) => !folders.includes(s));
    if (fresh.length) folders.push(...fresh);
    else if (!files.length) folders.pop();
  }
}
