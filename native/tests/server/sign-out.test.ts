import { rmSync } from 'node:fs';
import { localDatabase } from './sqlite';
import { routineTables, syncedTables } from '../../src/data/rows';
import { routineFixtureRows } from '../../fixtures/routines';
import { Repository } from '../../src/data/repository';
import { OWNER_A, OWNER_B, DEVICE_A, syntheticRow } from '../../fixtures/sync';
import { beginSignOut, completeSignOut, recoverSignOut, escapeSignOut, noteEraseOwed, finishOwedErases, noteDeletionPending, clearDeletionPending, pendingDeletion, settleDeletion, DELETION_SETTLES_MS, type SignOutMarker, type SignOutStorage } from '../../src/auth/sign-out';

// A small file system for the photo files kept outside the database: addresses of files that exist.
// A file in mockStuck can't be deleted, nor can a folder holding one.
const mockFiles=new Set<string>(),mockStuck=new Set<string>();
jest.mock('expo-file-system',()=>{
 class Directory{uri:string;constructor(base:{uri:string},name:string){this.uri=`${base.uri}${name}/`;}get exists(){return [...mockFiles].some(f=>f.startsWith(this.uri));}delete(){if([...mockStuck].some(f=>f.startsWith(this.uri)))throw new Error('synthetic delete failure');for(const f of [...mockFiles])if(f.startsWith(this.uri))mockFiles.delete(f);}}
 class File{uri:string;constructor(a:string|Directory,b?:string){this.uri=typeof a==='string'?a:a.uri+b;}get exists(){return mockFiles.has(this.uri);}delete(){if(mockStuck.has(this.uri))throw new Error('synthetic delete failure');mockFiles.delete(this.uri);}}
 return {Directory,File,Paths:{document:{uri:'file:///docs/'}}};
});
beforeEach(()=>{mockFiles.clear();mockStuck.clear();});
function journal() {
 let value:SignOutMarker|null=null;
 const storage:SignOutStorage={read:async()=>value,write:async marker=>{value={...marker};},remove:async()=>{value=null;}};
 return storage;
}
test.each(['pending','wiped','session-cleared'] as const)('deleting the account: restart recovers a crash at %s with real SQLite and leaves the owner signed out',async phase=>{
 const path=`/tmp/insight-signout-${phase}-${process.pid}.db`,storage=journal();
 const first=await localDatabase(path);first.repo.putLocal(syntheticRow());
 const other=new Repository(first.db,OWNER_B,DEVICE_A,()=>syntheticRow().id);other.putLocal({...syntheticRow(),owner_id:OWNER_B});
 let storedSession:string|null=OWNER_A;
 const marker=await beginSignOut(OWNER_A,storage,1234,true);
 if(phase!=='pending'){first.repo.wipe();await storage.write({...marker,phase:'wiped'});}
 if(phase==='session-cleared'){storedSession=null;await storage.write({...marker,phase:'session-cleared'});}
 first.sqlite.close();
 const next=await localDatabase(path),wipe=jest.spyOn(next.repo,'wipe');
 const clear=jest.fn(async()=>{storedSession=null;});
 try {
  expect(await recoverSignOut({forOwner:owner=>owner===OWNER_A?next.repo:new Repository(next.db,owner,DEVICE_A,()=>syntheticRow().id)},storage,clear)).toBe(OWNER_A);
  expect(next.repo.list('sessions',true)).toEqual([]);expect(next.repo.unsyncedCount()).toBe(0);expect(storedSession).toBeNull();expect(await storage.read()).toBeNull();
  expect(wipe).toHaveBeenCalledTimes(phase==='pending'?1:0);expect(clear).toHaveBeenCalledTimes(phase==='session-cleared'?0:1);
  expect(new Repository(next.db,OWNER_B,DEVICE_A,()=>syntheticRow().id).list('sessions')).toHaveLength(1);
  expect(await recoverSignOut({forOwner:()=>next.repo},storage,clear)).toBeNull();
 } finally {next.sqlite.close();for(const suffix of ['', '-wal', '-shm'])rmSync(path+suffix,{force:true});}
});
test.each([OWNER_A,'demo'])('an erasing departure for %s writes marker before wipe and removes it after session clear',async owner=>{
 const local=await localDatabase(),storage=journal(),repo=new Repository(local.db,owner,DEVICE_A,()=>syntheticRow().id);
 repo.putLocal({...syntheticRow(),owner_id:owner});const wipe=jest.spyOn(repo,'wipe');
 const clear=jest.fn(async()=>{expect(repo.list('sessions',true)).toEqual([]);expect(await storage.read()).toMatchObject({owner,startedAt:1234,phase:'wiped',erase:true});});
 try {
  const marker=await beginSignOut(owner,storage,1234,true);expect(wipe).not.toHaveBeenCalled();expect(await storage.read()).toEqual({owner,startedAt:1234,phase:'pending',erase:true});
  await completeSignOut(marker,repo,storage,clear);expect(clear).toHaveBeenCalledTimes(1);expect(await storage.read()).toBeNull();
 } finally {local.sqlite.close();}
});
test('failed session clear leaves a recoverable marker after wipe commit',async()=>{
 const local=await localDatabase(),storage=journal();local.repo.putLocal(syntheticRow());
 try {
  const marker=await beginSignOut(OWNER_A,storage,1234,true);
  await expect(completeSignOut(marker,local.repo,storage,async()=>{throw new Error('synthetic crash');})).rejects.toThrow('synthetic crash');
  expect(local.repo.list('sessions',true)).toEqual([]);expect(await storage.read()).toMatchObject({owner:OWNER_A,phase:'wiped'});
  await recoverSignOut({forOwner:()=>local.repo},storage,async()=>{});expect(await storage.read()).toBeNull();
 } finally {local.sqlite.close();}
});
test('failed marker deletion resumes without repeating wipe or session clear',async()=>{
 const local=await localDatabase(),storage=journal(),remove=storage.remove;
 try {
  const marker=await beginSignOut(OWNER_A,storage,1234);storage.remove=async()=>{throw new Error('synthetic crash');};
  await expect(completeSignOut(marker,local.repo,storage,async()=>{})).rejects.toThrow('synthetic crash');
  expect(await storage.read()).toMatchObject({phase:'session-cleared'});
  storage.remove=remove;const wipe=jest.spyOn(local.repo,'wipe'),clear=jest.fn(async()=>{});
  await recoverSignOut({forOwner:()=>local.repo},storage,clear);expect(wipe).not.toHaveBeenCalled();expect(clear).not.toHaveBeenCalled();expect(await storage.read()).toBeNull();
 } finally {local.sqlite.close();}
});
test('a failed marker write prevents the wipe',async()=>{
 const local=await localDatabase(),storage=journal(),wipe=jest.spyOn(local.repo,'wipe');
 storage.write=async()=>{throw new Error('synthetic unavailable');};
 try {await expect(beginSignOut(OWNER_A,storage,1234,true).then(marker=>completeSignOut(marker,local.repo,storage,async()=>{}))).rejects.toThrow();expect(wipe).not.toHaveBeenCalled();}
 finally {local.sqlite.close();}
});

test('concurrent boot consumers share recovery and never clear a newly restored session twice',async()=>{
 const local=await localDatabase(),storage=journal();await beginSignOut(OWNER_A,storage,1234);
 let finish!:()=>void;const flight=new Promise<void>(resolve=>{finish=resolve;});const clear=jest.fn(()=>flight);
 try {
  const database={forOwner:()=>local.repo};
  const first=recoverSignOut(database,storage,clear),second=recoverSignOut(database,storage,clear);
  await new Promise<void>(resolve=>setImmediate(resolve));expect(clear).toHaveBeenCalledTimes(1);
  finish();expect(await first).toBe(OWNER_A);expect(await second).toBe(OWNER_A);expect(await storage.read()).toBeNull();
 } finally {local.sqlite.close();}
});

test('departure closes the engine before wipe; late pull cannot repopulate SQLite',async()=>{
 const {SyncEngine}=await import('../../src/data/sync/engine');
 const local=await localDatabase();local.repo.putLocal(syntheticRow());
 let resolve!: (rows: import('../../src/data/rows').ServerRow[])=>void;
 const pull=jest.fn(()=>new Promise<import('../../src/data/rows').ServerRow[]>(r=>{resolve=r;}));
 const engine=new SyncEngine(local.repo,{owner:OWNER_A,push:async()=>{},pull});
 try {
  const flight=engine.sync();await new Promise<void>(r=>setImmediate(r));expect(pull).toHaveBeenCalledTimes(1);
  engine.close();local.repo.wipe();const upsert=jest.spyOn(local.repo,'applyPage');
  resolve([{row:syntheticRow('profile'),server_seq:'1'}]);await flight;
  expect(upsert).not.toHaveBeenCalled();expect(local.repo.list('profile',true)).toEqual([]);expect(local.repo.list('sessions',true)).toEqual([]);
 } finally {engine.close();local.sqlite.close();}
});


test('an erasing departure deletes the owner\'s photo files before the wipe clears their addresses, and no one else\'s',async()=>{
 const local=await localDatabase(),storage=journal(),other=new Repository(local.db,OWNER_B,DEVICE_A,()=>syntheticRow().id);
 const mine=['file:///docs/profile-photo/a-1.jpg','file:///docs/progress-photos/p-1.jpg','file:///docs/progress-photos/p-2.jpg'];
 const theirs=['file:///docs/profile-photo/b-1.jpg','file:///docs/progress-photos/b-2.jpg'];
 for(const f of [...mine,...theirs])mockFiles.add(f);
 local.repo.localSave('profilePhoto',mine[0]);
 local.repo.localSave('progressPhotos',[{id:'p-1',day:'2026-11-01',kg:null,pose:'Front',uri:mine[1]},{id:'p-2',day:'2026-11-02',kg:null,pose:'Side',uri:mine[2]}]);
 other.localSave('profilePhoto',theirs[0]);other.localSave('progressPhotos',[{id:'b-2',day:'2026-11-01',kg:null,pose:'Front',uri:theirs[1]}]);
 const wipe=jest.spyOn(local.repo,'wipe').mockImplementation(function(this:Repository){
  // The files are gone while the addresses can still be read.
  expect(mine.filter(f=>mockFiles.has(f))).toEqual([]);expect(local.repo.localGet('profilePhoto')).toBe(mine[0]);
  wipe.mockRestore();local.repo.wipe();
 });
 try {
  await completeSignOut(await beginSignOut(OWNER_A,storage,1234,true),local.repo,storage,async()=>{});
  expect(local.repo.localGet('profilePhoto')).toBeUndefined();expect(local.repo.localGet('progressPhotos')).toBeUndefined();
  expect([...mockFiles].sort()).toEqual([...theirs].sort());
  expect(other.localGet('profilePhoto')).toBe(theirs[0]);
 } finally {local.sqlite.close();}
});
test('an erasing departure finds a kept file by name after a restore moved the app folder, and never reaches outside the photo folders',async()=>{
 const local=await localDatabase(),storage=journal();
 mockFiles.add('file:///docs/profile-photo/a-1.jpg');mockFiles.add('file:///docs/notes.jpg');mockFiles.add('file:///docs/progress-photos/keep.txt');
 local.repo.localSave('profilePhoto','file:///old-container/Documents/profile-photo/a-1.jpg');
 local.repo.localSave('progressPhotos',[{id:'x',day:'2026-11-01',kg:null,pose:'Front',uri:'file:///docs/notes.jpg/..'},{id:'y',day:'2026-11-01',kg:null,pose:'Front',uri:'file:///docs/progress-photos/keep.txt'}]);
 try {
  await completeSignOut(await beginSignOut(OWNER_A,storage,1234,true),local.repo,storage,async()=>{});
  expect([...mockFiles].sort()).toEqual(['file:///docs/notes.jpg','file:///docs/progress-photos/keep.txt']);
 } finally {local.sqlite.close();}
});
test('a photo that cannot be deleted stops an erasing departure before the wipe, keeping every address and the marker, and a retry finishes it',async()=>{
 const local=await localDatabase(),storage=journal();
 const photos=['file:///docs/profile-photo/a-1.jpg','file:///docs/progress-photos/p-1.jpg','file:///docs/progress-photos/p-2.jpg'];
 for(const f of photos)mockFiles.add(f);mockStuck.add(photos[1]);
 local.repo.localSave('profilePhoto',photos[0]);
 const progress=[{id:'p-1',day:'2026-11-01',kg:null,pose:'Front',uri:photos[1]},{id:'p-2',day:'2026-11-02',kg:null,pose:'Side',uri:photos[2]}];
 local.repo.localSave('progressPhotos',progress);local.repo.putLocal(syntheticRow());
 const wipe=jest.spyOn(local.repo,'wipe'),clear=jest.fn(async()=>{});
 try {
  await expect(completeSignOut(await beginSignOut(OWNER_A,storage,1234,true),local.repo,storage,clear)).rejects.toThrow();
  expect(wipe).not.toHaveBeenCalled();expect(clear).not.toHaveBeenCalled();
  expect(local.repo.localGet('progressPhotos')).toEqual(progress);expect(local.repo.unsyncedCount()).toBeGreaterThan(0);
  expect(await storage.read()).toMatchObject({owner:OWNER_A,phase:'pending'});
  // The other files went; the stuck one and its address stay for the retry.
  expect([...mockFiles]).toEqual([photos[1]]);
  mockStuck.clear();
  expect(await recoverSignOut({forOwner:()=>local.repo},storage,clear)).toBe(OWNER_A);
  expect(wipe).toHaveBeenCalledTimes(1);expect(clear).toHaveBeenCalledTimes(1);expect([...mockFiles]).toEqual([]);
  expect(local.repo.localGet('progressPhotos')).toBeUndefined();expect(await storage.read()).toBeNull();
 } finally {local.sqlite.close();}
});

/* A plain sign-out (Will, Dec 3 2026): nothing on the phone is erased, the session goes, and the same account finds
   everything again, unsynced changes still queued, when it signs back in. */
test.each(['pending','wiped','session-cleared'] as const)('a plain sign-out keeps everything through a crash at %s and a restart',async phase=>{
 const path=`/tmp/insight-keep-${phase}-${process.pid}.db`,storage=journal();
 const first=await localDatabase(path);first.repo.putLocal(syntheticRow());first.repo.localSave('progressPhotos',[{id:'p-1',day:'2026-11-01',kg:null,pose:'Front',uri:'file:///docs/progress-photos/p-1.jpg'}]);
 mockFiles.add('file:///docs/progress-photos/p-1.jpg');
 const before=first.repo.unsyncedCount();expect(before).toBeGreaterThan(0);
 const marker=await beginSignOut(OWNER_A,storage,1234);
 expect(await storage.read()).toEqual({owner:OWNER_A,startedAt:1234,phase:'pending',erase:false});
 if(phase!=='pending')await storage.write({...marker,phase:'wiped'});
 if(phase==='session-cleared')await storage.write({...marker,phase:'session-cleared'});
 first.sqlite.close();
 const next=await localDatabase(path),wipe=jest.spyOn(next.repo,'wipe'),clear=jest.fn(async()=>{});
 try {
  expect(await recoverSignOut({forOwner:()=>next.repo},storage,clear)).toBe(OWNER_A);
  expect(wipe).not.toHaveBeenCalled();expect(clear).toHaveBeenCalledTimes(phase==='session-cleared'?0:1);expect(await storage.read()).toBeNull();
  // Signing back in as the same account opens the same rows, photo and queued changes.
  const again=new Repository(next.db,OWNER_A,DEVICE_A,()=>syntheticRow().id);
  expect(again.list('sessions')).toHaveLength(1);expect(again.unsyncedCount()).toBe(before);expect(again.pending().length).toBeGreaterThan(0);
  expect(again.localGet('progressPhotos')).toHaveLength(1);expect(mockFiles.has('file:///docs/progress-photos/p-1.jpg')).toBe(true);
 } finally {next.sqlite.close();for(const suffix of ['', '-wal', '-shm'])rmSync(path+suffix,{force:true});}
});
test('Routines live only on this phone, so a plain sign-out keeps every one of them and the same account gets them all back',async()=>{
 const local=await localDatabase(),storage=journal();
 for(const row of routineFixtureRows())local.repo.save(row.table,row.data,row.id,1000);
 const before=routineTables.map(table=>JSON.stringify(local.repo.list(table,true)));
 expect(before.some(rows=>rows!=='[]')).toBe(true);
 try {
  await completeSignOut(await beginSignOut(OWNER_A,storage,1234),local.repo,storage,async()=>{});
  const other=new Repository(local.db,OWNER_B,DEVICE_A,()=>syntheticRow().id);
  for(const table of routineTables)expect(other.list(table,true)).toEqual([]);
  const again=new Repository(local.db,OWNER_A,DEVICE_A,()=>syntheticRow().id);
  expect(routineTables.map(table=>JSON.stringify(again.list(table,true)))).toEqual(before);
 } finally {local.sqlite.close();}
});
test('a plain sign-out erases nothing and only clears the session, and another account on the phone sees none of it',async()=>{
 const local=await localDatabase(),storage=journal(),wipe=jest.spyOn(local.repo,'wipe');
 local.repo.putLocal(syntheticRow());local.repo.localSave('profilePhoto','file:///docs/profile-photo/a-1.jpg');mockFiles.add('file:///docs/profile-photo/a-1.jpg');
 const clear=jest.fn(async()=>{expect(local.repo.list('sessions')).toHaveLength(1);expect(await storage.read()).toMatchObject({owner:OWNER_A,phase:'wiped'});});
 try {
  await completeSignOut(await beginSignOut(OWNER_A,storage,1234),local.repo,storage,clear);
  expect(wipe).not.toHaveBeenCalled();expect(clear).toHaveBeenCalledTimes(1);expect(await storage.read()).toBeNull();
  expect(local.repo.list('sessions')).toHaveLength(1);expect(local.repo.unsyncedCount()).toBeGreaterThan(0);
  expect(local.repo.localGet('profilePhoto')).toBe('file:///docs/profile-photo/a-1.jpg');expect(mockFiles.size).toBe(1);
  const other=new Repository(local.db,OWNER_B,DEVICE_A,()=>syntheticRow().id);
  expect(other.list('sessions',true)).toEqual([]);expect(other.unsyncedCount()).toBe(0);expect(other.pending()).toEqual([]);expect(other.localGet('profilePhoto')).toBeUndefined();
 } finally {local.sqlite.close();}
});
test('an unfinished departure an earlier build left (no erase field) still erases, since it may be an account deletion that crashed',async()=>{
 const local=await localDatabase(),storage=journal(),wipe=jest.spyOn(local.repo,'wipe');local.repo.putLocal(syntheticRow());
 local.repo.localSave('profilePhoto','file:///docs/profile-photo/old.jpg');mockFiles.add('file:///docs/profile-photo/old.jpg');
 await storage.write({owner:OWNER_A,startedAt:1,phase:'pending'});
 try {
  const before=jest.fn();
  expect(await recoverSignOut({forOwner:()=>local.repo},storage,async()=>{},before)).toBe(OWNER_A);
  expect(before).toHaveBeenCalledTimes(1);expect(wipe).toHaveBeenCalledTimes(1);
  expect(local.repo.list('sessions',true)).toEqual([]);expect(mockFiles.has('file:///docs/profile-photo/old.jpg')).toBe(false);
  expect(await storage.read()).toBeNull();
  // Asked to sign out or delete again, an earlier build's marker is not turned into a keep-everything one.
  await storage.write({owner:OWNER_A,startedAt:2,phase:'pending'});
  expect(await beginSignOut(OWNER_A,storage,3)).toEqual({owner:OWNER_A,startedAt:2,phase:'pending'});
  expect(await beginSignOut(OWNER_A,storage,3,true)).toEqual({owner:OWNER_A,startedAt:2,phase:'pending'});
 } finally {local.sqlite.close();}
});
test('an unfinished plain sign-out that is then asked to erase (account deleted) starts over with the erase',async()=>{
 const local=await localDatabase(),storage=journal();local.repo.putLocal(syntheticRow());
 try {
  await storage.write({owner:OWNER_A,startedAt:1,phase:'wiped',erase:false});
  const marker=await beginSignOut(OWNER_A,storage,2,true);
  expect(marker).toEqual({owner:OWNER_A,startedAt:1,phase:'pending',erase:true});expect(await storage.read()).toEqual(marker);
  await completeSignOut(marker,local.repo,storage,async()=>{});expect(local.repo.list('sessions',true)).toEqual([]);
  // A plain sign-out never downgrades an erasing marker.
  await storage.write({owner:OWNER_A,startedAt:3,phase:'pending',erase:true});
  expect(await beginSignOut(OWNER_A,storage,4)).toEqual({owner:OWNER_A,startedAt:3,phase:'pending',erase:true});
 } finally {local.sqlite.close();}
});
test.each([false,true])('the escape for an unreadable marker erases nothing: it clears the session, then the marker (failure=%s)',async fail=>{
 const local=await localDatabase();
 try {
  for(const owner of [OWNER_A,OWNER_B])new Repository(local.db,owner,DEVICE_A,()=>syntheticRow().id).putLocal({...syntheticRow(),owner_id:owner});
  mockFiles.add('file:///docs/progress-photos/b.jpg');
  let marker=true,session=true;
  const storage={read:async()=>{throw new Error('synthetic corrupt marker');},write:async()=>{},remove:async()=>{expect(session).toBe(false);marker=false;}};
  const clear=jest.fn(async()=>{if(fail)throw new Error('synthetic');session=false;});
  const database={forOwner:(owner:string)=>new Repository(local.db,owner,DEVICE_A,()=>syntheticRow().id)};
  if(fail){await expect(escapeSignOut(database,storage,clear)).rejects.toThrow();expect(marker).toBe(true);}
  else {await escapeSignOut(database,storage,clear);expect(marker).toBe(false);expect(session).toBe(false);}
  expect((local.sqlite.prepare('SELECT * FROM sessions').all() as unknown[]).length).toBe(2);
  expect((local.sqlite.prepare('SELECT * FROM sync_outbox').all() as unknown[]).length).toBeGreaterThan(0);
  expect(mockFiles.has('file:///docs/progress-photos/b.jpg')).toBe(true);
 } finally {local.sqlite.close();}
});
/* Codex on #282: an account deleted on the server whose phone erase then failed leaves an erasing marker. If that marker
   later can't be read, the escape must still finish the erase, so the erase is also noted apart from the marker. */
test.each([false,true])('the escape finishes an erase owed to a deleted account, and keeps every other account (wipe fails=%s)',async fail=>{
 const local=await localDatabase();
 try {
  const repoFor=(owner:string)=>new Repository(local.db,owner,DEVICE_A,()=>syntheticRow().id);
  for(const owner of [OWNER_A,OWNER_B])repoFor(owner).putLocal({...syntheticRow(),owner_id:owner});
  const deleted=repoFor(OWNER_B);deleted.localSave('profilePhoto','file:///docs/profile-photo/b.jpg');mockFiles.add('file:///docs/profile-photo/b.jpg');
  noteEraseOwed(repoFor('device'),OWNER_B);
  if(fail)mockStuck.add('file:///docs/profile-photo/b.jpg');
  let marker=true;const clear=jest.fn(async()=>{});
  const storage={read:async()=>{throw new Error('synthetic corrupt marker');},write:async()=>{},remove:async()=>{marker=false;}};
  const database={forOwner:repoFor};
  if(fail) {
   // Nothing is signed out or forgotten until the erase is done: the marker, the note and the photo all stay for a retry.
   await expect(escapeSignOut(database,storage,clear)).rejects.toThrow();
   expect(clear).not.toHaveBeenCalled();expect(marker).toBe(true);expect(repoFor('device').localGet('eraseOwed')).toEqual([OWNER_B]);
   expect(repoFor(OWNER_B).localGet('profilePhoto')).toBe('file:///docs/profile-photo/b.jpg');
  } else {
   await escapeSignOut(database,storage,clear);
   expect(repoFor(OWNER_B).list('sessions',true)).toEqual([]);expect(mockFiles.has('file:///docs/profile-photo/b.jpg')).toBe(false);
   expect(repoFor('device').localGet('eraseOwed')).toEqual([]);
   expect(repoFor(OWNER_A).list('sessions')).toHaveLength(1);expect(repoFor(OWNER_A).unsyncedCount()).toBeGreaterThan(0);
   expect(clear).toHaveBeenCalledTimes(1);expect(marker).toBe(false);
  }
 } finally {local.sqlite.close();}
});
/* Cole on Dec 3: a kill between the server confirming a deletion and the sign-out marker left the account's copy on the
   phone. The erase is now noted the moment the server confirms, and every launch finishes it, signing that account's session
   out between the erase and forgetting the note, so a kill at any point repeats the whole step on the next launch. */
test('every launch finishes an owed erase with real SQLite, keeps other accounts, and repeats after a kill part way',async()=>{
 const path=`/tmp/insight-owed-${process.pid}.db`;
 const first=await localDatabase(path);
 const repoFor=(db:typeof first.db)=>(owner:string)=>new Repository(db,owner,DEVICE_A,()=>syntheticRow().id);
 for(const owner of [OWNER_A,OWNER_B])repoFor(first.db)(owner).putLocal({...syntheticRow(),owner_id:owner});
 repoFor(first.db)(OWNER_B).localSave('profilePhoto','file:///docs/profile-photo/b.jpg');mockFiles.add('file:///docs/profile-photo/b.jpg');
 noteEraseOwed(repoFor(first.db)('device'),OWNER_B);
 // The app is killed while signing the session out, after the erase: the note stays.
 await expect(finishOwedErases({forOwner:repoFor(first.db)},async()=>{throw new Error('synthetic kill');})).rejects.toThrow();
 expect(repoFor(first.db)(OWNER_B).list('sessions',true)).toEqual([]);
 first.sqlite.close();
 const next=await localDatabase(path);
 try {
  const after=jest.fn(async()=>{});
  expect(repoFor(next.db)('device').localGet('eraseOwed')).toEqual([OWNER_B]);
  await finishOwedErases({forOwner:repoFor(next.db)},after);
  expect(after).toHaveBeenCalledWith(OWNER_B);expect(after).toHaveBeenCalledTimes(1);
  expect(repoFor(next.db)('device').localGet('eraseOwed')).toEqual([]);
  expect(repoFor(next.db)(OWNER_B).list('sessions',true)).toEqual([]);expect(repoFor(next.db)(OWNER_B).localGet('profilePhoto')).toBeUndefined();
  expect(mockFiles.has('file:///docs/profile-photo/b.jpg')).toBe(false);
  // The other account on this phone keeps everything, unsynced changes included.
  expect(repoFor(next.db)(OWNER_A).list('sessions')).toHaveLength(1);expect(repoFor(next.db)(OWNER_A).unsyncedCount()).toBeGreaterThan(0);
  // A launch with nothing owed erases nothing.
  await finishOwedErases({forOwner:repoFor(next.db)},after);expect(after).toHaveBeenCalledTimes(1);
 } finally {next.sqlite.close();for(const suffix of ['', '-wal', '-shm'])rmSync(path+suffix,{force:true});}
});
test('a deletion sent to the server is noted per account, survives a restart, and settles only on a sure answer (real SQLite)',async()=>{
 const path=`/tmp/insight-deleting-${process.pid}.db`;
 const first=await localDatabase(path);
 const device=new Repository(first.db,'device',DEVICE_A,()=>syntheticRow().id);
 noteDeletionPending(device,OWNER_A,1000);noteDeletionPending(device,OWNER_A,2000);noteDeletionPending(device,OWNER_B,1000);
 first.sqlite.close();
 const next=await localDatabase(path);
 try {
  const again=new Repository(next.db,'device',DEVICE_A,()=>syntheticRow().id);
  // A new request starts the wait over.
  expect(pendingDeletion(again,OWNER_A)).toEqual({owner:OWNER_A,at:2000});expect(pendingDeletion(again,OWNER_B)).toEqual({owner:OWNER_B,at:1000});
  // Still there while the server may still be deleting, or no answer: kept.
  expect(settleDeletion(again,OWNER_A,'there',2000+DELETION_SETTLES_MS-1)).toBe('waiting');
  expect(settleDeletion(again,OWNER_A,'unknown',2000+DELETION_SETTLES_MS*10)).toBe('waiting');
  expect(pendingDeletion(again,OWNER_A)).toBeDefined();
  // Still there after the server's longest run: the deletion did not happen, nothing is owed.
  expect(settleDeletion(again,OWNER_A,'there',2000+DELETION_SETTLES_MS)).toBe('settled');
  expect(pendingDeletion(again,OWNER_A)).toBeUndefined();expect(again.localGet('eraseOwed')).toBeUndefined();
  // Gone: the erase is owed, and the note goes.
  expect(settleDeletion(again,OWNER_B,'gone',1001)).toBe('erase');
  expect(pendingDeletion(again,OWNER_B)).toBeUndefined();expect(again.localGet('eraseOwed')).toEqual([OWNER_B]);
  noteDeletionPending(again,OWNER_A);clearDeletionPending(again,OWNER_A);expect(pendingDeletion(again,OWNER_A)).toBeUndefined();
 } finally {next.sqlite.close();for(const suffix of ['', '-wal', '-shm'])rmSync(path+suffix,{force:true});}
});
