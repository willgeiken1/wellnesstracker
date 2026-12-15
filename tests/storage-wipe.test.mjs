// Account deletion clears the whole photo folder, nested folders included, and never reports success with files left.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { wipeFolder } from "../supabase/functions/_shared/storage-wipe.js";

/** A fake bucket over a set of object paths, listing one folder level at a time like Supabase storage. */
function fakeBucket(paths, { failRemove = false, stuckFolder = null } = {}) {
  const objects = new Set(paths);
  const calls = { list: 0, remove: 0 };
  return {
    objects, calls,
    async list(prefix, { limit }) {
      calls.list++;
      const seen = new Map();
      for (const path of objects) {
        if (!path.startsWith(prefix + "/")) continue;
        const rest = path.slice(prefix.length + 1);
        const slash = rest.indexOf("/");
        if (slash === -1) seen.set(rest, { name: rest, id: "id-" + rest });
        else seen.set(rest.slice(0, slash), { name: rest.slice(0, slash), id: null });
      }
      if (stuckFolder && prefix === stuckFolder.parent) seen.set(stuckFolder.name, { name: stuckFolder.name, id: null });
      return { data: [...seen.values()].slice(0, limit), error: null };
    },
    async remove(list) {
      calls.remove++;
      if (failRemove) return { error: { message: "remove failed" } };
      for (const p of list) objects.delete(p);
      return { error: null };
    },
  };
}

const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

test("removes top-level, nested and placeholder files and leaves other users alone", async () => {
  const bucket = fakeBucket([
    `${ME}/a.jpg`, `${ME}/b.jpg`, `${ME}/nested/c.jpg`, `${ME}/nested/deeper/d.jpg`,
    `${ME}/empty/.emptyFolderPlaceholder`, `${OTHER}/keep.jpg`, `${OTHER}/nested/keep.jpg`,
  ]);
  await wipeFolder(bucket, ME);
  assert.deepEqual([...bucket.objects].sort(), [`${OTHER}/keep.jpg`, `${OTHER}/nested/keep.jpg`]);
});

test("pages through a folder with more than one listing of files", async () => {
  const many = Array.from({ length: 250 }, (_, i) => `${ME}/p${i}.jpg`);
  const bucket = fakeBucket([...many, `${ME}/x/y.jpg`]);
  await wipeFolder(bucket, ME);
  assert.equal(bucket.objects.size, 0);
});

test("an empty or missing folder is success", async () => {
  await wipeFolder(fakeBucket([]), ME);
  await wipeFolder({ list: async () => ({ data: null, error: { message: "Bucket not found" } }), remove: async () => ({ error: null }) }, ME);
});

test("a failed remove or a folder that never empties throws instead of reporting success", async () => {
  await assert.rejects(wipeFolder(fakeBucket([`${ME}/a.jpg`], { failRemove: true }), ME), /remove failed/);
  await assert.rejects(wipeFolder(fakeBucket([], { stuckFolder: { parent: ME, name: "ghost" } }), ME), /too large/);
  await assert.rejects(wipeFolder(fakeBucket([]), ""), /no folder/);
});

test("delete-account still clears storage through this walk", () => {
  const http = readFileSync(new URL("../supabase/functions/_shared/http.ts", import.meta.url), "utf8");
  assert.match(http, /import \{ wipeFolder \} from "\.\/storage-wipe\.js"/);
  assert.match(http, /wipeFolder\(admin\.storage\.from\("progress"\), userId\)/);
});
