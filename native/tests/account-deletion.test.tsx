import { act, render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import * as SecureStore from 'expo-secure-store';
import { AppState } from 'react-native';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { AuthContext, AuthProvider, useAuth, type AuthState } from '../src/auth/provider';
import { Account } from '../src/auth/screens';
import { ThemeProvider } from '../src/design/theme-provider';
import { AccountDeletionCancelled, AccountDeletionFailed, AccountDeletionUncertain, DELETION_SETTLES_MS, DepartureFailure } from '../src/auth/sign-out';
import { appleRevokeCode } from '../src/auth/apple-revoke';
import { clearLocalSession, storedSessionOwner } from '../src/auth/client';
import { OWNER_A, syntheticRow } from '../fixtures/sync';
import { openLocalDatabase } from '../src/data/database';
import { signOutStorage } from '../src/auth/sign-out-storage';
import { syncTables } from '../src/data/sync/flags';
import type { Repository } from '../src/data/repository';
import { createAccountBackup } from '../src/phone-only/backup';
import { exportAccountBackup } from '../src/phone-only/export';
import { t } from '../src/i18n/en';
jest.mock('expo-router',()=>({router:{push:jest.fn(),replace:jest.fn()}}));
jest.mock('expo-secure-store',()=>({getItemAsync:jest.fn(async()=>null),setItemAsync:jest.fn(async()=>{}),deleteItemAsync:jest.fn(async()=>{}),WHEN_UNLOCKED_THIS_DEVICE_ONLY:6}));
jest.mock('../src/auth/client',()=>({getAuthClient:jest.fn(()=>null),clearLocalSession:jest.fn(async()=>{}),storedSessionOwner:jest.fn(async()=>null)}));
jest.mock('../src/auth/sign-out-storage',()=>({signOutStorage:{read:jest.fn(async()=>null),write:jest.fn(async()=>{}),remove:jest.fn(async()=>{})}}));
jest.mock('../src/data/database',()=>({openLocalDatabase:jest.fn()}));
jest.mock('../fixtures/demo',()=>({seedDemo:jest.fn()}));
jest.mock('../src/features/onboarding/demo-transfer',()=>({assertDemoTransferSafe:jest.fn(),promoteDemo:jest.fn()}));
jest.mock('../src/data/sync/supabase',()=>({SupabaseTransport:class {
  owner:string;constructor(_client:unknown,owner:string){this.owner=owner;}
  async pull(){return [];} async push(){throw new Error('offline fixture');}
}}));
jest.mock('../src/auth/apple-revoke',()=>({...jest.requireActual('../src/auth/apple-revoke'),appleRevokeCode:jest.fn(async()=>null)}));
jest.mock('expo-network',()=>({addNetworkStateListener:jest.fn(()=>({remove:jest.fn()}))}));
jest.mock('../src/phone-only/export',()=>({exportAccountBackup:jest.fn(async()=>{}),exportPhoneBackup:jest.fn(async()=>{})}));

// Photo files kept outside the database (src/core/owner-files.ts): addresses of files that exist.
const mockFiles=new Set<string>(),mockStuck=new Set<string>();
jest.mock('expo-file-system',()=>{
  class Directory{uri:string;constructor(base:{uri:string},name:string){this.uri=`${base.uri}${name}/`;}get exists(){return false;}delete(){}}
  class File{uri:string;constructor(a:string|Directory,b?:string){this.uri=typeof a==='string'?a:a.uri+b;}get exists(){return mockFiles.has(this.uri);}delete(){if(mockStuck.has(this.uri))throw new Error('synthetic delete failure');mockFiles.delete(this.uri);}}
  return {Directory,File,Paths:{document:{uri:'file:///docs/'},cache:{uri:'file:///caches/'}}};
});
const PHOTO='file:///docs/profile-photo/fixture-1.jpg';
let mockApple=false;
function session(owner:string){return {access_token:`token-${owner}`,refresh_token:`refresh-${owner}`,user:{id:owner,email:'fixture@example.test',...(mockApple?{app_metadata:{provider:'apple',providers:['apple']},identities:[{provider:'apple',id:'apple-fixture'}]}:{})}} as Session;}
function fixtureRepo(owner:string){
  // One unsynced row: deletion must not be blocked by it.
  let pending=owner===OWNER_A?[{row:syntheticRow(),revision:'100:fixture'}]:[];
  const local=new Map<string,unknown>(owner===OWNER_A?[['profilePhoto',PHOTO]]:[]);
  return {owner,localGet:(key:string)=>local.get(key),localSave:(key:string,value:unknown)=>{local.set(key,value);},syncFlags:{syncedV1Columns:false},syncTables:()=>syncTables(),pending:()=>pending,pendingCount:()=>pending.length,conflicts:()=>[],
    subscribe:()=>()=>{},ack:jest.fn(),wipe:jest.fn(()=>{pending=[];local.clear();}),hasUnsynced:()=>pending.length>0,unsyncedCount:()=>pending.length,
    cursor:()=>'0',applyPage:jest.fn()} as unknown as Repository;
}
function clientFixture(invoke:jest.Mock,getUser:jest.Mock=jest.fn(async()=>{throw new Error('offline fixture');})){
  const auth={getUser,getSession:jest.fn(async():Promise<{data:{session:Session|null};error:null}>=>({data:{session:session(OWNER_A)},error:null})),
    onAuthStateChange:jest.fn((listener:(event:string,next:Session|null)=>void)=>{emitAuth=listener;return {data:{subscription:{unsubscribe:jest.fn()}}};}),
    url:'https://fixture.supabase.test/auth/v1',headers:{apikey:'fixture-public'},setSession:jest.fn(async({access_token}:{access_token:string})=>{emitAuth('SIGNED_IN',session(access_token.slice(6)));return {data:{},error:null};}),signInWithPassword:jest.fn(),
    startAutoRefresh:jest.fn(),stopAutoRefresh:jest.fn(),signOut:jest.fn(async()=>({error:null}))};
  return {client:{auth,functions:{invoke}} as unknown as SupabaseClient,auth};
}
let observed:AuthState;
let emitAuth:(event:string,next:Session|null)=>void=()=>{};
function Probe(){observed=useAuth();return null;}
beforeEach(()=>{mockApple=false;mockFiles.clear();mockStuck.clear();mockFiles.add(PHOTO);jest.clearAllMocks();jest.spyOn(AppState,'addEventListener').mockImplementation(()=>({remove:jest.fn()}));jest.mocked(SecureStore.getItemAsync).mockResolvedValue(null);});
async function mountProvider(invoke:jest.Mock,getUser?:jest.Mock,sideClient?:()=>SupabaseClient|null){
  const a=fixtureRepo(OWNER_A),guest=fixtureRepo('guest');
  jest.mocked(openLocalDatabase).mockResolvedValue({wipeAll:jest.fn(),forOwner:(owner:string)=>owner===OWNER_A?a:owner==='guest'?guest:fixtureRepo(owner)} as never);
  const fixture=clientFixture(invoke,getUser);
  const view=await render(<AuthProvider client={fixture.client} sideClient={sideClient}><Probe/></AuthProvider>);
  await waitFor(()=>expect(observed.repository).toBe(a));
  return {a,guest,fixture,view};
}

test('deleteAccount calls the server with the DELETE confirmation, then erases this phone even with unsynced rows',async()=>{
  const invoke=jest.fn(async()=>({data:{ok:true},error:null})) as jest.Mock;
  const {a,guest,fixture,view}=await mountProvider(invoke);
  await act(async()=>{await observed.deleteAccount!();});
  expect(invoke).toHaveBeenCalledWith('delete-account',{body:{confirm:'DELETE',expectedUserId:OWNER_A}});
  expect(invoke).toHaveBeenCalledTimes(1);
  await waitFor(()=>expect(observed.repository).toBe(guest));
  expect(a.wipe).toHaveBeenCalledTimes(1);expect(observed.session).toBeNull();
  expect(fixture.auth.signOut).toHaveBeenCalledWith({scope:'local'});
  expect(signOutStorage.remove).toHaveBeenCalled();
  // The profile photo file goes with the account, not only its address.
  expect(mockFiles.has(PHOTO)).toBe(false);
  await view.unmount();
});
test('a photo that cannot be deleted stops departure before the wipe, keeping its address, and Try again finishes it',async()=>{
  const invoke=jest.fn(async()=>({data:{ok:true},error:null})) as jest.Mock;
  const {a,guest,view}=await mountProvider(invoke);
  mockStuck.add(PHOTO);
  await act(async()=>{await expect(observed.deleteAccount!()).rejects.toBeInstanceOf(DepartureFailure);});
  // Nothing was wiped and the departure marker stays, so the photo's address can still be read and deleted later.
  expect(a.wipe).not.toHaveBeenCalled();expect(a.localGet('profilePhoto')).toBe(PHOTO);expect(mockFiles.has(PHOTO)).toBe(true);
  expect(signOutStorage.write).toHaveBeenCalled();expect(signOutStorage.remove).not.toHaveBeenCalled();
  expect(observed.recovery).toBe('departure');
  mockStuck.clear();
  await act(async()=>{await observed.signOut();});
  await waitFor(()=>expect(observed.repository).toBe(guest));
  expect(a.wipe).toHaveBeenCalledTimes(1);expect(mockFiles.has(PHOTO)).toBe(false);expect(signOutStorage.remove).toHaveBeenCalled();
  await view.unmount();
});
test.each([
  ['a returned error',async()=>({data:null,error:new Error('private fixture')})],
  ['a rejected request',async()=>{throw new Error('private fixture');}],
  ['a reply without ok',async()=>({data:{ok:false},error:null})],
] as [string,()=>Promise<unknown>][])('deleteAccount keeps everything on this phone after %s',async(_name,impl)=>{
  const invoke=jest.fn(impl) as jest.Mock;
  const {a,fixture,view}=await mountProvider(invoke);
  await act(async()=>{await expect(observed.deleteAccount!()).rejects.toBeInstanceOf(AccountDeletionFailed);});
  expect(a.wipe).not.toHaveBeenCalled();expect(fixture.auth.signOut).not.toHaveBeenCalled();
  expect(observed.session?.user.id).toBe(OWNER_A);expect(observed.repository).toBe(a);
  expect(mockFiles.has(PHOTO)).toBe(true);
  await view.unmount();
});

test('an account that signs in with Apple sends a fresh Apple code with the delete, and an email account never asks Apple',async()=>{
  const invoke=jest.fn(async()=>({data:{ok:true,appleRevoke:'revoked'},error:null})) as jest.Mock;
  mockApple=true;jest.mocked(appleRevokeCode).mockResolvedValueOnce('c.fixture');
  const {a,guest,view}=await mountProvider(invoke);
  await act(async()=>{await observed.deleteAccount!();});
  expect(appleRevokeCode).toHaveBeenCalledTimes(1);
  expect(invoke).toHaveBeenCalledWith('delete-account',{body:{confirm:'DELETE',appleAuthorizationCode:'c.fixture',expectedUserId:OWNER_A}});
  await waitFor(()=>expect(observed.repository).toBe(guest));expect(a.wipe).toHaveBeenCalledTimes(1);
  await view.unmount();
  mockApple=false;jest.mocked(appleRevokeCode).mockClear();
  const plain=jest.fn(async()=>({data:{ok:true},error:null})) as jest.Mock;
  const second=await mountProvider(plain);
  await act(async()=>{await observed.deleteAccount!();});
  expect(appleRevokeCode).not.toHaveBeenCalled();expect(plain).toHaveBeenCalledWith('delete-account',{body:{confirm:'DELETE',expectedUserId:OWNER_A}});
  await second.view.unmount();
});
test('without an Apple code the account is still deleted',async()=>{
  const invoke=jest.fn(async()=>({data:{ok:true,appleRevoke:'no_code'},error:null})) as jest.Mock;
  mockApple=true;jest.mocked(appleRevokeCode).mockResolvedValueOnce(null);
  const {a,guest,view}=await mountProvider(invoke);
  await act(async()=>{await observed.deleteAccount!();});
  expect(invoke).toHaveBeenCalledWith('delete-account',{body:{confirm:'DELETE',expectedUserId:OWNER_A}});
  await waitFor(()=>expect(observed.repository).toBe(guest));expect(a.wipe).toHaveBeenCalledTimes(1);
  await view.unmount();
});
test('closing Apple\'s sheet stops the delete with nothing sent and nothing erased',async()=>{
  const invoke=jest.fn(async()=>({data:{ok:true},error:null})) as jest.Mock;
  mockApple=true;jest.mocked(appleRevokeCode).mockResolvedValueOnce('cancelled');
  const {a,fixture,view}=await mountProvider(invoke);
  await act(async()=>{await expect(observed.deleteAccount!()).rejects.toBeInstanceOf(AccountDeletionCancelled);});
  expect(invoke).not.toHaveBeenCalled();expect(a.wipe).not.toHaveBeenCalled();expect(fixture.auth.signOut).not.toHaveBeenCalled();
  expect(observed.session?.user.id).toBe(OWNER_A);expect(observed.repository).toBe(a);expect(mockFiles.has(PHOTO)).toBe(true);
  await view.unmount();
});
const state=():AuthState=>({session:{user:{id:'fixture',email:'fixture@example.test'}} as Session,demo:false,ready:true,configured:true,configError:null,
  repository:{owner:'fixture'} as unknown as Repository,pending:0,conflicts:0,syncStatus:'idle',lookAround:jest.fn(),signIn:jest.fn(async()=>null),
  createAccount:jest.fn(async()=>null),signOut:jest.fn(async()=>{}),syncNow:jest.fn(async()=>{}),deleteAccount:jest.fn(async()=>{})});
function wrap(auth:AuthState){return render(<AuthContext.Provider value={auth}><ThemeProvider><Account/></ThemeProvider></AuthContext.Provider>);}

test('Account offers deletion only after typing DELETE, with a backup offered first',async()=>{
  const auth=state();await wrap(auth);
  await fireEvent.press(screen.getByRole('button',{name:t('deleteAccount')}));
  expect(screen.getByText(t('deleteAccountTitle'))).toBeTruthy();
  const confirm=screen.getByTestId('account-delete-confirm');
  await fireEvent.press(confirm);expect(auth.deleteAccount).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button',{name:t('deleteAccountBackup')}));
  expect(exportAccountBackup).toHaveBeenCalledWith(auth.repository);
  await waitFor(()=>expect(screen.getByText(t('deleteAccountBackupDone'))).toBeTruthy());
  await fireEvent.changeText(screen.getByLabelText(t('deleteAccountTypeLabel')),'delete');
  await fireEvent.press(screen.getByTestId('account-delete-confirm'));expect(auth.deleteAccount).not.toHaveBeenCalled();
  await fireEvent.changeText(screen.getByLabelText(t('deleteAccountTypeLabel')),'DELETE');
  await fireEvent.press(screen.getByTestId('account-delete-confirm'));
  await waitFor(()=>expect(auth.deleteAccount).toHaveBeenCalledTimes(1));
});
test('a failed deletion says nothing was deleted and keeps the sheet open',async()=>{
  const auth={...state(),deleteAccount:jest.fn(async()=>{throw new AccountDeletionFailed();})};await wrap(auth);
  await fireEvent.press(screen.getByRole('button',{name:t('deleteAccount')}));
  await fireEvent.changeText(screen.getByLabelText(t('deleteAccountTypeLabel')),'DELETE');
  await fireEvent.press(screen.getByTestId('account-delete-confirm'));
  await waitFor(()=>expect(screen.getByRole('alert')).toHaveTextContent(t('deleteAccountFailed')));
  expect(screen.getByText(t('deleteAccountTitle'))).toBeTruthy();
});
test('an unconfirmed deletion says it could not be confirmed, not that nothing was deleted',async()=>{
  const auth={...state(),deleteAccount:jest.fn(async()=>{throw new AccountDeletionUncertain();})};await wrap(auth);
  await fireEvent.press(screen.getByRole('button',{name:t('deleteAccount')}));
  await fireEvent.changeText(screen.getByLabelText(t('deleteAccountTypeLabel')),'DELETE');
  await fireEvent.press(screen.getByTestId('account-delete-confirm'));
  await waitFor(()=>expect(screen.getByRole('alert')).toHaveTextContent(t('deleteAccountUncertain')));
  expect(screen.getByText(t('deleteAccountTitle'))).toBeTruthy();
});
test('the example data has no delete-account button',async()=>{
  await wrap({...state(),demo:true,session:null});
  expect(screen.queryByRole('button',{name:t('deleteAccount')})).toBeNull();
});
test('the account backup refuses example and phone-only data',()=>{
  for(const owner of ['demo','guest','device'])expect(()=>createAccountBackup({owner} as unknown as Repository)).toThrow();
});

test('a lost reply after the server deleted the account: a retry that is refused finds the account gone and erases this phone',async()=>{
  // The server deleted everything but the reply never arrived; the retry is refused because the sign-in no longer exists.
  const invoke=jest.fn(async()=>({data:null,error:new Error('private fixture')})) as jest.Mock;
  const getUser=jest.fn(async()=>({data:{user:null},error:Object.assign(new Error('private fixture'),{code:'user_not_found',status:403})})) as jest.Mock;
  const {a,guest,fixture,view}=await mountProvider(invoke,getUser);
  await act(async()=>{await observed.deleteAccount!();});
  await waitFor(()=>expect(observed.repository).toBe(guest));
  expect(a.wipe).toHaveBeenCalledTimes(1);expect(fixture.auth.signOut).toHaveBeenCalledWith({scope:'local'});
  await view.unmount();
});
test('when the account is still there, the failure says it was not deleted; when nothing can be checked, it says unconfirmed',async()=>{
  const invoke=jest.fn(async()=>{throw new Error('private fixture');}) as jest.Mock;
  const still=jest.fn(async()=>({data:{user:{id:OWNER_A}},error:null})) as jest.Mock;
  let mounted=await mountProvider(invoke,still);
  await act(async()=>{await observed.deleteAccount!().then(()=>{throw new Error('should fail');},cause=>{expect(cause).toBeInstanceOf(AccountDeletionFailed);expect(cause).not.toBeInstanceOf(AccountDeletionUncertain);});});
  expect(mounted.a.wipe).not.toHaveBeenCalled();
  await mounted.view.unmount();
  const other=jest.fn(async()=>({data:{user:null},error:Object.assign(new Error('private fixture'),{code:'refresh_token_not_found',status:400})})) as jest.Mock;
  mounted=await mountProvider(invoke,other);
  await act(async()=>{await expect(observed.deleteAccount!()).rejects.toBeInstanceOf(AccountDeletionUncertain);});
  expect(mounted.a.wipe).not.toHaveBeenCalled();expect(observed.repository).toBe(mounted.a);
  await mounted.view.unmount();
});

/* Cole's review of Dec 3 2026: the app killed between the server confirming the deletion and the phone erasing its copy
   left that copy on the phone for good. A kill is a provider that stops at an await that never returns and is unmounted;
   the next launch is a new provider over the same stored data (a database whose repositories outlive the provider) and
   the same stored session. */
function relaunchable(){
  const repos=new Map<string,Repository>();
  const forOwner=(owner:string)=>{let repo=repos.get(owner);if(!repo){repo=fixtureRepo(owner);repos.set(owner,repo);}return repo;};
  let stored:string|null=OWNER_A,hang=false;
  jest.mocked(openLocalDatabase).mockImplementation(()=>hang?new Promise(()=>{}):Promise.resolve({wipeAll:jest.fn(),forOwner} as never));
  jest.mocked(storedSessionOwner).mockImplementation(async()=>stored);
  jest.mocked(clearLocalSession).mockImplementation(async()=>{stored=null;});
  const launch=async(invoke:jest.Mock,getUser?:jest.Mock)=>{
    const fixture=clientFixture(invoke,getUser);
    fixture.auth.getSession.mockImplementation(async()=>({data:{session:stored?session(stored):null},error:null}));
    const view=await render(<AuthProvider client={fixture.client}><Probe/></AuthProvider>);
    return {fixture,view};
  };
  return {forOwner,launch,kill:()=>{hang=true;},revive:()=>{hang=false;},stored:()=>stored};
}
test('killed right after the server confirms the deletion: the next launch erases the account from this phone and signs it out',async()=>{
  const phone=relaunchable(),a=phone.forOwner(OWNER_A);
  // The server confirms; the app dies at the very next wait (the phone erase had not started).
  const invoke=jest.fn(async()=>{phone.kill();return {data:{ok:true},error:null};}) as jest.Mock;
  const first=await phone.launch(invoke);
  await waitFor(()=>expect(observed.repository).toBe(a));
  void observed.deleteAccount!().catch(()=>{});
  await waitFor(()=>expect(invoke).toHaveBeenCalledTimes(1));
  await act(async()=>{await Promise.resolve();});
  expect(a.wipe).not.toHaveBeenCalled();expect(phone.stored()).toBe(OWNER_A);
  await first.view.unmount();
  phone.revive();
  const next=await phone.launch(jest.fn());
  await waitFor(()=>expect(observed.repository).toBe(phone.forOwner('guest')));
  expect(a.wipe).toHaveBeenCalledTimes(1);expect(mockFiles.has(PHOTO)).toBe(false);
  expect(phone.stored()).toBeNull();expect(observed.session).toBeNull();
  expect(phone.forOwner('device').localGet('eraseOwed')).toEqual([]);
  // Nothing is asked of the server again: the erase was already owed.
  expect(next.fixture.auth.getUser).not.toHaveBeenCalled();
  await next.view.unmount();
});
const waiting=(device:Repository)=>(device.localGet<{owner:string}[]>('deletionPending')??[]).map(entry=>entry.owner);
const userAnswer=(answer:'gone'|'there'|'unknown')=>jest.fn(async()=>answer==='gone'?{data:{user:null},error:Object.assign(new Error('private fixture'),{code:'user_not_found',status:403})}
  :answer==='there'?{data:{user:{id:OWNER_A}},error:null}:Promise.reject(new Error('offline fixture'))) as jest.Mock;
async function killMidRequest(phone:ReturnType<typeof relaunchable>){
  const first=await phone.launch(jest.fn(()=>new Promise(()=>{})) as jest.Mock);
  await waitFor(()=>expect(observed.repository).toBe(phone.forOwner(OWNER_A)));
  void observed.deleteAccount!().catch(()=>{});
  await waitFor(()=>expect(waiting(phone.forOwner('device'))).toEqual([OWNER_A]));
  await first.view.unmount();
}
test.each([
  ['the account is gone','gone'],['the account is still there','there'],['the server cannot be reached','unknown'],
] as const)('killed while the deletion request was out, then %s on the next launch',async(_name,answer)=>{
  const phone=relaunchable(),a=phone.forOwner(OWNER_A);
  await killMidRequest(phone);
  const getUser=userAnswer(answer);
  const next=await phone.launch(jest.fn(),getUser);
  await waitFor(()=>expect(getUser).toHaveBeenCalledTimes(1));
  if(answer==='gone') {
    await waitFor(()=>expect(observed.repository).toBe(phone.forOwner('guest')));
    expect(a.wipe).toHaveBeenCalledTimes(1);expect(mockFiles.has(PHOTO)).toBe(false);expect(phone.stored()).toBeNull();
    expect(next.fixture.auth.signOut).toHaveBeenCalledWith({scope:'local'});
    expect(waiting(phone.forOwner('device'))).toEqual([]);expect(phone.forOwner('device').localGet('eraseOwed')).toEqual([]);
  } else {
    // Never erased on a guess: the account's data and its session stay, and so does the note, since the server may still
    // be deleting (Codex on #284).
    await act(async()=>{await Promise.resolve();});
    expect(a.wipe).not.toHaveBeenCalled();expect(mockFiles.has(PHOTO)).toBe(true);
    expect(observed.repository).toBe(a);expect(phone.stored()).toBe(OWNER_A);expect(next.fixture.auth.signOut).not.toHaveBeenCalled();
    expect(waiting(phone.forOwner('device'))).toEqual([OWNER_A]);
  }
  await next.view.unmount();
});
test('the server finishes the deletion after a launch found the account still there: a later launch still erases it',async()=>{
  const phone=relaunchable(),a=phone.forOwner(OWNER_A);
  await killMidRequest(phone);
  const early=await phone.launch(jest.fn(),userAnswer('there'));
  await waitFor(()=>expect(observed.repository).toBe(a));
  await act(async()=>{await Promise.resolve();});
  expect(waiting(phone.forOwner('device'))).toEqual([OWNER_A]);
  await early.view.unmount();
  const later=await phone.launch(jest.fn(),userAnswer('gone'));
  await waitFor(()=>expect(observed.repository).toBe(phone.forOwner('guest')));
  expect(a.wipe).toHaveBeenCalledTimes(1);expect(phone.stored()).toBeNull();expect(waiting(phone.forOwner('device'))).toEqual([]);
  await later.view.unmount();
});
test('an account still there after the server\'s longest run forgets its note, and nothing is erased',async()=>{
  const phone=relaunchable(),a=phone.forOwner(OWNER_A);
  await killMidRequest(phone);
  const now=Date.now();jest.spyOn(Date,'now').mockReturnValue(now+DELETION_SETTLES_MS+1);
  try {
    const getUser=userAnswer('there');
    const next=await phone.launch(jest.fn(),getUser);
    await waitFor(()=>expect(getUser).toHaveBeenCalledTimes(1));
    await waitFor(()=>expect(waiting(phone.forOwner('device'))).toEqual([]));
    expect(a.wipe).not.toHaveBeenCalled();expect(observed.repository).toBe(a);expect(phone.stored()).toBe(OWNER_A);
    await next.view.unmount();
  } finally {jest.mocked(Date.now).mockRestore();}
});
test('a deletion the server says it refused, or that cannot be confirmed, keeps its note until it is settled',async()=>{
  const phone=relaunchable();
  const refused=await phone.launch(jest.fn(async()=>{throw new Error('private fixture');}) as jest.Mock,userAnswer('there'));
  await waitFor(()=>expect(observed.repository).toBe(phone.forOwner(OWNER_A)));
  await act(async()=>{await expect(observed.deleteAccount!()).rejects.toBeInstanceOf(AccountDeletionFailed);});
  expect(waiting(phone.forOwner('device'))).toEqual([OWNER_A]);
  await refused.view.unmount();
  const unsure=await phone.launch(jest.fn(async()=>{throw new Error('private fixture');}) as jest.Mock);
  await waitFor(()=>expect(observed.repository).toBe(phone.forOwner(OWNER_A)));
  await act(async()=>{await expect(observed.deleteAccount!()).rejects.toBeInstanceOf(AccountDeletionUncertain);});
  expect(waiting(phone.forOwner('device'))).toEqual([OWNER_A]);
  expect(phone.forOwner(OWNER_A).wipe).not.toHaveBeenCalled();
  await unsure.view.unmount();
});

describe('a sign-in step stays with the sign-in it started under (Cole, Dec 27)',()=>{
  test('signing out and back in as the same account ends a step started before, and a token refresh does not',async()=>{
    await mountProvider(jest.fn() as jest.Mock);
    const before=observed.authTurn!();
    expect(observed.isSignedInAs!(OWNER_A,before)).toBe(true);
    await act(async()=>{emitAuth('TOKEN_REFRESHED',session(OWNER_A));});
    expect(observed.isSignedInAs!(OWNER_A,before)).toBe(true);
    await act(async()=>{emitAuth('SIGNED_OUT',null);});
    await act(async()=>{emitAuth('SIGNED_IN',session(OWNER_A));});
    expect(observed.isSignedInAs!(OWNER_A)).toBe(true);
    expect(observed.isSignedInAs!(OWNER_A,before)).toBe(false);
    expect(observed.isSignedInAs!(OWNER_A,observed.authTurn!())).toBe(true);
  });
  test('a password save started before a sign-out and back in is refused before anything goes to the server',async()=>{
    const save=jest.spyOn(globalThis,'fetch').mockResolvedValue(new Response(JSON.stringify({id:OWNER_A}),{status:200}));
    await mountProvider(jest.fn() as jest.Mock);
    const before=observed.authTurn!();
    await act(async()=>{emitAuth('SIGNED_OUT',null);});
    await act(async()=>{emitAuth('SIGNED_IN',session(OWNER_A));});
    expect(await observed.updatePassword!('newpass123',OWNER_A,before)).toEqual({code:'no_session'});
    expect(save).not.toHaveBeenCalled();save.mockRestore();
  });
  test('a password save goes out with the token of the account checked, and an answer for another account is never called saved',async()=>{
    const save=jest.spyOn(globalThis,'fetch').mockResolvedValue(new Response(JSON.stringify({id:OWNER_A}),{status:200}));
    await mountProvider(jest.fn() as jest.Mock);
    expect(await observed.updatePassword!('newpass123',OWNER_A,observed.authTurn!())).toBeNull();
    const [url,init]=save.mock.calls[0] as [string,RequestInit];
    expect(url).toBe('https://fixture.supabase.test/auth/v1/user');expect(init.method).toBe('PUT');
    expect((init.headers as Record<string,string>).Authorization).toBe(`Bearer token-${OWNER_A}`);
    save.mockResolvedValueOnce(new Response(JSON.stringify({id:'someone-else'}),{status:200}));
    expect(await observed.updatePassword!('newpass123',OWNER_A,observed.authTurn!())).toEqual({code:'wrong_account'});
    save.mockResolvedValueOnce(new Response(JSON.stringify({code:'reauthentication_needed',message:'synthetic'}),{status:400}));
    expect(await observed.updatePassword!('newpass123',OWNER_A,observed.authTurn!())).toEqual({code:'reauthentication_needed',status:400,message:'synthetic'});
    save.mockRestore();
  });
  test('signing back in after a password change never replaces a newer sign-in',async()=>{
    const apart={auth:{signInWithPassword:jest.fn(async()=>({data:{session:session(OWNER_A)},error:null})),signOut:jest.fn()}};
    const {fixture}=await mountProvider(jest.fn() as jest.Mock,undefined,()=>apart as unknown as SupabaseClient);
    const auth=fixture.auth as unknown as {setSession:jest.Mock};
    const before=observed.authTurn!();
    // Another account signs in on this phone while the password was being saved.
    await act(async()=>{emitAuth('SIGNED_IN',session('00000000-0000-4000-8000-0000000000bb'));});
    expect(await observed.signInAgainAs!('fixture@example.test','newpass123',OWNER_A,before)).toBe('authFailed');
    expect(auth.setSession).not.toHaveBeenCalled();expect(observed.session?.user.id).toBe('00000000-0000-4000-8000-0000000000bb');
  });
  test('signing back in takes this phone\'s place only for the same account, without ending the new session',async()=>{
    const apart={auth:{signInWithPassword:jest.fn(async()=>({data:{session:session(OWNER_A)},error:null})),signOut:jest.fn()}};
    const {fixture}=await mountProvider(jest.fn() as jest.Mock,undefined,()=>apart as unknown as SupabaseClient);
    const auth=fixture.auth as unknown as {setSession:jest.Mock};
    expect(await observed.signInAgainAs!('fixture@example.test','newpass123',OWNER_A,observed.authTurn!())).toBeNull();
    expect(auth.setSession).toHaveBeenCalledWith({access_token:`token-${OWNER_A}`,refresh_token:`refresh-${OWNER_A}`});
    expect(apart.auth.signOut).not.toHaveBeenCalled();
    apart.auth.signInWithPassword.mockResolvedValueOnce({data:{session:session('00000000-0000-4000-8000-0000000000bb')},error:null});
    auth.setSession.mockClear();
    expect(await observed.signInAgainAs!('fixture@example.test','newpass123',OWNER_A,observed.authTurn!())).toBe('authFailed');
    expect(auth.setSession).not.toHaveBeenCalled();
  });
  test('a sign-in whose answer comes back after a sign-out leaves no session behind',async()=>{
    const {fixture}=await mountProvider(jest.fn() as jest.Mock);
    const auth=fixture.auth as unknown as {signInWithPassword:jest.Mock;signOut:jest.Mock};
    let answer:(value:unknown)=>void=()=>{};
    auth.signInWithPassword.mockImplementationOnce(()=>new Promise(resolve=>{answer=resolve;}));
    let signedIn:Promise<string|null>=Promise.resolve(null);
    await act(async()=>{signedIn=observed.signIn!('fixture@example.test','newpass123');});
    await act(async()=>{await observed.signOut!();});
    auth.signOut.mockClear();
    await act(async()=>{answer({data:{session:session(OWNER_A),user:session(OWNER_A).user},error:null});await signedIn;});
    expect(await signedIn).toBe('authFailed');
    expect(auth.signOut).toHaveBeenCalledWith({scope:'local'});
  });
  test('the delete request names the account that was confirmed, so the server can refuse any other',async()=>{
    const invoke=jest.fn(async()=>({data:{ok:true},error:null})) as jest.Mock;
    await mountProvider(invoke);
    await act(async()=>{await observed.deleteAccount!();});
    expect(invoke.mock.calls[0][1].body.expectedUserId).toBe(OWNER_A);
  });
});

describe('sign-ins taken in one at a time, newest wins (Cole, C-20261227-021)',()=>{
  const B='00000000-0000-4000-8000-0000000000bb',C='00000000-0000-4000-8000-0000000000cc';
  function deferred<T>(){let resolve!:(value:T)=>void;const promise=new Promise<T>(r=>{resolve=r;});return {promise,resolve};}
  // Each sign-in signs in on its own memory-only client; `answers` holds what each one's sign-in returns, in order.
  function apartClients(answers:(()=>Promise<unknown>)[]){
    const made:{auth:{signInWithPassword:jest.Mock;signOut:jest.Mock}}[]=[];
    const factory=()=>{const answer=answers.shift()??(async()=>({data:{session:null},error:{status:400}}));const c={auth:{signInWithPassword:jest.fn(answer),signOut:jest.fn()}};made.push(c);return c as unknown as SupabaseClient;};
    return {factory,made};
  }
  const signedInAs=(owner:string)=>async()=>({data:{session:session(owner),user:session(owner).user},error:null});
  test('a newer sign-in that finishes while an older one is being taken in waits, then is the one that stays',async()=>{
    const {factory,made}=apartClients([signedInAs(B),signedInAs(C)]);
    const {fixture}=await mountProvider(jest.fn() as jest.Mock,undefined,factory);
    const auth=fixture.auth as unknown as {setSession:jest.Mock;signOut:jest.Mock};
    const held=deferred<void>();const order:string[]=[];
    auth.setSession.mockImplementation(async({access_token}:{access_token:string})=>{const owner=access_token.slice(6);order.push(`start ${owner}`);if(owner===B)await held.promise;emitAuth('SIGNED_IN',session(owner));order.push(`end ${owner}`);return {data:{},error:null};});
    auth.signOut.mockImplementation(async()=>{order.push('signOut');emitAuth('SIGNED_OUT',null);return {error:null};});
    let older:Promise<string|null>=Promise.resolve(null),newer:Promise<string|null>=Promise.resolve(null);
    await act(async()=>{older=observed.signIn!('b@example.test','synthetic-b');});
    await waitFor(()=>expect(order).toEqual([`start ${B}`]));
    // The newer sign-in finishes on its own client while the older one is still being set: it must wait its turn.
    await act(async()=>{newer=observed.signIn!('c@example.test','synthetic-c');});
    await waitFor(()=>expect(made[1].auth.signInWithPassword).toHaveBeenCalled());
    expect(order).toEqual([`start ${B}`]);
    await act(async()=>{held.resolve();await older;await newer;});
    // The older one ends itself before the newer one, which waited, is set: nothing ever signs the newer one out.
    expect(order).toEqual([`start ${B}`,`end ${B}`,'signOut',`start ${C}`,`end ${C}`]);
    expect(await older).toBe('authFailed');expect(await newer).toBeNull();expect(observed.session?.user.id).toBe(C);
    expect(auth.signOut).toHaveBeenCalledTimes(1);
    expect(made.every(c=>c.auth.signOut.mock.calls.length===0)).toBe(true);
  });
  test('an older sign-in that comes back after a newer one finished is dropped, never stored',async()=>{
    const slow=deferred<unknown>();
    const {factory}=apartClients([()=>slow.promise,signedInAs(C)]);
    const {fixture}=await mountProvider(jest.fn() as jest.Mock,undefined,factory);
    const auth=fixture.auth as unknown as {setSession:jest.Mock};
    let older:Promise<string|null>=Promise.resolve(null);
    await act(async()=>{older=observed.signIn!('b@example.test','synthetic-b');});
    await act(async()=>{expect(await observed.signIn!('c@example.test','synthetic-c')).toBeNull();});
    await act(async()=>{slow.resolve({data:{session:session(B),user:session(B).user},error:null});await older;});
    expect(await older).toBe('authFailed');
    expect(auth.setSession).toHaveBeenCalledTimes(1);expect(auth.setSession.mock.calls[0][0].access_token).toBe(`token-${C}`);
    expect(observed.session?.user.id).toBe(C);
  });
  test('a sign-in from before a sign-out is never taken in after it',async()=>{
    const slow=deferred<unknown>();
    const {factory}=apartClients([()=>slow.promise]);
    const {fixture}=await mountProvider(jest.fn() as jest.Mock,undefined,factory);
    const auth=fixture.auth as unknown as {setSession:jest.Mock};
    let older:Promise<string|null>=Promise.resolve(null);
    await act(async()=>{older=observed.signIn!('b@example.test','synthetic-b');});
    await act(async()=>{await observed.signOut!();});
    await act(async()=>{slow.resolve({data:{session:session(B),user:session(B).user},error:null});await older;});
    expect(await older).toBe('authFailed');expect(auth.setSession).not.toHaveBeenCalled();expect(observed.session).toBeNull();
  });
  test('a sign-out pressed while a sign-in is being taken in signs out after it, so nothing outlasts the sign-out',async()=>{
    const {factory}=apartClients([signedInAs(B)]);
    const {fixture}=await mountProvider(jest.fn() as jest.Mock,undefined,factory);
    const auth=fixture.auth as unknown as {setSession:jest.Mock;signOut:jest.Mock};
    const held=deferred<void>();const order:string[]=[];
    auth.setSession.mockImplementation(async()=>{await held.promise;emitAuth('SIGNED_IN',session(B));order.push('set');return {data:{},error:null};});
    auth.signOut.mockImplementation(async()=>{order.push('signOut');emitAuth('SIGNED_OUT',null);return {error:null};});
    let signingIn:Promise<string|null>=Promise.resolve(null),signingOut:Promise<void>=Promise.resolve();
    await act(async()=>{signingIn=observed.signIn!('b@example.test','synthetic-b');});
    await waitFor(()=>expect(auth.setSession).toHaveBeenCalled());
    await act(async()=>{signingOut=observed.signOut!();});
    await act(async()=>{held.resolve();await signingIn;await signingOut.catch(()=>{});});
    expect(order[0]).toBe('set');expect(order).toContain('signOut');expect(order.indexOf('signOut')).toBeGreaterThan(0);
    expect(await signingIn).toBe('authFailed');expect(observed.session).toBeNull();
  });
  test('a sign-in that can\'t be taken in is reported as failed',async()=>{
    const {factory}=apartClients([signedInAs(B)]);
    const {fixture}=await mountProvider(jest.fn() as jest.Mock,undefined,factory);
    (fixture.auth as unknown as {setSession:jest.Mock}).setSession.mockResolvedValueOnce({data:{},error:{status:500}});
    await act(async()=>{expect(await observed.signIn!('b@example.test','synthetic-b')).toBe('authFailed');});
    expect(observed.session?.user.id).toBe(OWNER_A);
  });
  test('a new sign-in as the same account ends a step started before it',async()=>{
    await mountProvider(jest.fn() as jest.Mock);
    const before=observed.authTurn!();
    await act(async()=>{emitAuth('SIGNED_IN',session(OWNER_A));});
    expect(observed.isSignedInAs!(OWNER_A,before)).toBe(false);
  });
});
