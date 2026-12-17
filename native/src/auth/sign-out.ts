import type { Repository } from '../data/repository';
import { resetHomeWidgetStores } from '../features/home-widgets/storage';
import { eraseOwnerFiles } from './owner-files';
/** `erase` is true only when this phone's copy goes too: deleting the account, or leaving the demo's sample data. A plain
 * sign-out writes `erase: false` and never erases anything (Will, Dec 3 2026): the account's rows, Routines, photos,
 * settings and unsynced changes stay on this phone, hidden under that account, and come back when it signs in again.
 * A marker with no `erase` field was written by an earlier build, where every departure erased (an account deletion
 * among them), so it is finished the way that build would have finished it. */
export interface SignOutMarker { owner: string; startedAt: number; phase: 'pending' | 'wiped' | 'session-cleared'; erase?: boolean }
export interface SignOutStorage {
  read(): Promise<SignOutMarker | null>; write(marker: SignOutMarker): Promise<void>; remove(): Promise<void>;
}
export interface OwnerDatabase { forOwner(owner: string): Repository }
/** Whether finishing this marker erases the owner's copy. Missing means an earlier build's marker, which always erased. */
export function erases(marker: SignOutMarker): boolean { return marker.erase!==false; }
/* Owners whose copy is owed an erase (a deleted account, the demo's sample data), noted in the device's own space in
 * SQLite before the marker is written. It lives apart from the marker, so a marker that later can't be read still leaves
 * the erase it carried, and every launch finishes what is noted here (a kill can land before the marker is written). */
const OWED='eraseOwed';
/* Accounts whose deletion was sent to the server and not yet settled, noted with the time before the request goes out. If
 * the app is killed before the reply, the next launch asks the sign-in service once that account's session is back. Gone
 * means the erase is owed. Still there is not proof the deletion failed: the server keeps deleting after the phone stops
 * listening, so the note is kept until the server's longest run has passed (Codex on #284). No answer keeps it too. */
const DELETING='deletionPending';
/** Longer than the server's delete-account function can run (Supabase stops an edge function well inside this). */
export const DELETION_SETTLES_MS=10*60_000;
export interface PendingDeletion { owner: string; at: number }
function listed(device: Repository, key: string): string[] { const list=device.localGet<unknown>(key);return Array.isArray(list)?list.filter((owner):owner is string=>typeof owner==='string'):[]; }
function add(device: Repository, key: string, owner: string) { const list=listed(device,key);if(!list.includes(owner))device.localSave(key,[...list,owner]); }
function drop(device: Repository, key: string, owner: string) { const list=listed(device,key);if(list.includes(owner))device.localSave(key,list.filter(entry=>entry!==owner)); }
export function noteEraseOwed(device: Repository, owner: string) { add(device,OWED,owner); }
export function clearEraseOwed(device: Repository, owner: string) { drop(device,OWED,owner); }
function pendingDeletions(device: Repository): PendingDeletion[] {
  const list=device.localGet<unknown>(DELETING);
  return Array.isArray(list)?list.filter((entry):entry is PendingDeletion=>!!entry&&typeof entry==='object'&&typeof (entry as PendingDeletion).owner==='string'&&Number.isFinite((entry as PendingDeletion).at)):[];
}
export function pendingDeletion(device: Repository, owner: string): PendingDeletion|undefined { return pendingDeletions(device).find(entry=>entry.owner===owner); }
/** A new request starts the wait over. */
export function noteDeletionPending(device: Repository, owner: string, at=Date.now()) { device.localSave(DELETING,[...pendingDeletions(device).filter(entry=>entry.owner!==owner),{owner,at}]); }
export function clearDeletionPending(device: Repository, owner: string) { const list=pendingDeletions(device);if(list.some(entry=>entry.owner===owner))device.localSave(DELETING,list.filter(entry=>entry.owner!==owner)); }
/** What the sign-in service's answer means for a deletion still noted. `erase`: the account is gone and its erase is now
 * owed. `settled`: the account outlived the server's longest run, so the deletion did not happen. `waiting`: ask again later. */
export function settleDeletion(device: Repository, owner: string, answer:'gone'|'there'|'unknown', now=Date.now()): 'erase'|'settled'|'waiting' {
  const pending=pendingDeletion(device,owner);
  if(answer==='gone'){noteEraseOwed(device,owner);clearDeletionPending(device,owner);return 'erase';}
  if(!pending)return 'settled';
  if(answer==='there'&&now-pending.at>=DELETION_SETTLES_MS){clearDeletionPending(device,owner);return 'settled';}
  return 'waiting';
}
/** Erases every owner noted as owed an erase, then clears each note. `afterErase` runs between the two (at launch it
 * signs that owner's session out), so a kill anywhere repeats the whole step. A failure throws before that owner's note goes. */
export async function finishOwedErases(database: OwnerDatabase, afterErase?:(owner:string)=>Promise<void>) {
  const device=database.forOwner('device');
  for(const owner of listed(device,OWED)) {
    const repo=database.forOwner(owner);
    eraseOwnerFiles(repo);repo.wipe();resetHomeWidgetStores(owner);
    await afterErase?.(owner);
    clearEraseOwed(device,owner);
  }
}
export async function beginSignOut(owner: string, storage: SignOutStorage, startedAt=Date.now(), erase=false): Promise<SignOutMarker> {
  const existing=await storage.read();
  if(existing) {
    if(existing.owner!==owner)throw new Error('Sign-out recovery required.');
    if(!erase||erases(existing))return existing;
    // A sign-out that was left unfinished, now asked to erase as well (the account was deleted): start over with the erase.
    const upgraded:SignOutMarker={...existing,phase:'pending',erase:true};
    await storage.write(upgraded);
    return upgraded;
  }
  const marker:SignOutMarker={owner,startedAt,phase:'pending',erase};
  await storage.write(marker);
  return marker;
}
/** Checkpoints follow each completed step. A crash before a checkpoint safely repeats that step. */
export async function completeSignOut(marker: SignOutMarker, repo: Repository, storage: SignOutStorage, clearSession:(owner:string)=>Promise<void>) {
  if(repo.owner!==marker.owner)throw new Error('Sign-out owner mismatch.');
  if(marker.phase==='pending'&&erases(marker)) {
    // Photo files kept outside the database; their addresses go with the wipe, so this comes first. A file that can't be
    // deleted throws here, before the wipe, so the addresses and this marker stay and a retry finishes the job.
    eraseOwnerFiles(repo);
    repo.wipe(); // All owner data and sync metadata in one SQLite transaction.
    resetHomeWidgetStores(marker.owner); // The cached widget store would otherwise restore the wiped layout.
    marker={...marker,phase:'wiped'};await storage.write(marker);
  } else if(marker.phase==='pending') {
    // A plain sign-out keeps everything.
    marker={...marker,phase:'wiped'};await storage.write(marker);
  }
  if(marker.phase==='wiped') {
    await clearSession(marker.owner);
    marker={...marker,phase:'session-cleared'};await storage.write(marker);
  }
  await storage.remove();
}
export class DepartureFailure extends Error { constructor(){super('Sign-out recovery required.');} }
/** The server did not confirm the deletion. Nothing on this phone was erased. */
export class AccountDeletionFailed extends Error { constructor(){super('Account deletion did not finish.');} }
/** The server's answer was lost or unclear, and the account could not be confirmed either way. Nothing on this
 * phone was erased; trying again finishes the job if the account is already gone. */
export class AccountDeletionUncertain extends AccountDeletionFailed {}
/** The person closed Apple's sheet before the delete went out. Nothing was deleted anywhere. */
export class AccountDeletionCancelled extends Error { constructor(){super('Account deletion was cancelled.');} }
export class CorruptSignOutMarker extends Error { constructor(){super('Sign-out recovery unavailable.');} }
export class UnreadableSignOutMarker extends Error {
  constructor(){super('Sign-out recovery unavailable.');}
}
/** A marker that can't be read: sign out and carry on. A signed-in account's data is not erased; it stays under its own
 * owner, as after any sign-out. An erase that was owed (an account deleted, the demo left) is finished first, since the
 * unreadable marker may have been carrying it. No checkpoints: a retained marker repeats every step safely. */
export async function escapeSignOut(database: OwnerDatabase, storage: SignOutStorage, clearSession:()=>Promise<void>) {
  await finishOwedErases(database);
  await clearSession();
  await storage.remove();
}
// StrictMode/multiple boot consumers must not clear credentials after another consumer starts auth.
const recoveries=new WeakMap<SignOutStorage,Promise<string|null>>();
export function recoverSignOut(database: OwnerDatabase, storage: SignOutStorage, clearSession:(owner:string)=>Promise<void>, beforeWipe?:()=>void): Promise<string|null> {
  const existing=recoveries.get(storage);if(existing)return existing;
  const flight=(async()=>{
    let marker:SignOutMarker|null;
    try {marker=await storage.read();} catch(error) {if(error instanceof CorruptSignOutMarker)throw error;throw new UnreadableSignOutMarker();}
    if(!marker)return null;
    if(marker.phase==='pending'&&erases(marker))beforeWipe?.();
    await completeSignOut(marker,database.forOwner(marker.owner),storage,clearSession);
    return marker.owner;
  })().finally(()=>{recoveries.delete(storage);});
  recoveries.set(storage,flight);return flight;
}
