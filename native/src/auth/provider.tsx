import { ImportPreviewConflict } from '../features/importer/errors';
import { commitPendingAccountImport, type ImportPlan } from '../features/importer/local';
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type Context, type PropsWithChildren } from 'react';
import { Alert, AppState } from 'react-native';
import { t } from '../i18n/en';
import * as Network from 'expo-network';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { getAuthClient, clearLocalSession, sideAuthClient, storedSessionOwner } from './client';
import { openLocalDatabase } from '../data/database';
import type { Repository } from '../data/repository';
import { SyncEngine, syncTriggers, type SyncStatus } from '../data/sync/engine';
import type { SyncState } from '../data/sync-line';
import { SupabaseTransport } from '../data/sync/supabase';
import { ROUTINES_KEY } from '../features/routines/store';
import { readyRoutinesForSync } from '../features/routines/data/sqlite-store';
import { syncBeforeSignOut } from './sign-out-sync';
import { AccountContext, SyncSource } from '@/core/sync-state';
import { beginSignOut, completeSignOut, recoverSignOut, escapeSignOut, noteEraseOwed, clearEraseOwed, finishOwedErases, pendingDeletion, noteDeletionPending, clearDeletionPending, settleDeletion, DELETION_SETTLES_MS, UnreadableSignOutMarker, CorruptSignOutMarker, DepartureFailure, AccountDeletionFailed, AccountDeletionUncertain, AccountDeletionCancelled } from './sign-out';
import { APPLE_REVOKE_CANCELLED, appleRevokeCode, usesAppleSignIn } from './apple-revoke';
import { bootErrorClass } from './boot-diagnostics';
import { signOutStorage } from './sign-out-storage';
import { clearSessionMemory, ownerChanged } from '../core/session-memory';
import { lastOwnerStorage, realOwnerId } from './last-owner-storage';
import { seedDemo } from '../../fixtures/demo';
import { ageOn } from '../features/onboarding/model';
import { assertDemoTransferSafe, promoteDemo } from '../features/onboarding/demo-transfer';
import { loadSettingsPrefs } from '../features/settings/prefs';
import { botCheckProblem, botCheckToken, isBotCheckRefusal } from '../features/onboarding/bot-check';
// Clear the hint for every resumed departure phase, before recovery can wipe/remove its marker.
const bootSignOutStorage: typeof signOutStorage={
  async read(){const marker=await signOutStorage.read();if(marker)await lastOwnerStorage.clear();return marker;},
  write:marker=>signOutStorage.write(marker),remove:()=>signOutStorage.remove(),
};
/** What Continue with Google gives back. Google sign-in needs a Google provider switched on in Supabase first, so until
 * then it is always `notConfigured` and Welcome says so calmly. */
export type GoogleSignInResult = { ok: true } | { ok: false; reason: 'notConfigured' | 'cancelled' | 'failed' };
/** Whether Welcome shows Continue with Google. Off until the backend has a Google provider: a button that can only say
 *  "not set up yet" is not offered. Turn on together with a real `signInWithGoogle`. */
export const GOOGLE_SIGN_IN_ENABLED = false;
/** Continue with Google. Not set up yet: there is no Google provider in the backend, so it reports that and does nothing. */
export async function signInWithGoogle(): Promise<GoogleSignInResult> { return { ok: false, reason: 'notConfigured' }; }
export interface AuthState {
  legacyImport?(action:'preview'|'commit', mapping?:Record<string,string>, previewId?:string):Promise<ImportPlan>;
  phoneOnly?: boolean;
  initialPullComplete?: boolean; syncPullRevision?:number;
  demoTransferError?: boolean; retryDemoTransfer?():void;
  blockOnboarding?():void; cancelAuthFlow?():void;
  session: Session | null; demo: boolean; ready: boolean; configured: boolean; configError: string | null;
  repository: Repository | null;
  /** Fixed sync numbers where no sync engine runs (Look around first on the phone-only build, and tests). The account build
   * leaves them out: its live numbers change on every save, so they come from `useSyncState()`, which only the screens that
   * show them read, rather than redrawing everything that reads the account. */
  pending?: number; conflicts?: number; syncStatus?: SyncStatus;
  prepareSignOut?(): Promise<void>;
  bootExportOwner?(): string | null;
  recovery?: 'corrupt-marker' | 'read-error' | 'unreadable-marker' | 'departure' | 'boot-error'; bootErrorClass?: string; bootRetryNeedsConfirmation?: boolean; retryBoot?(confirmed?: boolean): void; retryMarkerRead?():void; recoveryFailed?: boolean; recoverLocalData?(): Promise<void>;
  lookAround(): void; signIn(email: string,password: string): Promise<string | null>;
  createAccount(email: string,password: string,dob?: string): Promise<string | null>;
  /** Signs in (or creates the account) with the identity token from Sign in with Apple and the raw nonce whose hash Apple
   * signed. Absent where there are no accounts. */
  signInWithApple?(token: string, nonce: string): Promise<string | null>;
  /** Email and password with one path for new and returning people: signs in, or makes the account when there is none. */
  continueWithEmail?(email: string, password: string): Promise<string | null>;
  /** Saves a new password for the signed-in account with this phone's own session, so this phone stays signed in
   * (Supabase signs every other session out). Resolves with the sign-in service's error, or null once it is saved. */
  /** A side sign-in client (memory only) for proving who someone is without touching this phone's session: a reset
   * code, or the current password before a change. Null where accounts aren't set up. */
  passwordClient?(): SupabaseClient | null;
  updatePassword?(password: string, userId: string, turn?: number): Promise<{ code?: string; status?: number; message?: string } | null>;
  /** Signs this phone back in as `userId` after its password was saved with a fresh sign-in (which signs this phone's
   * session out on the server). The sign-in is made apart from this phone's session and only takes its place if it is
   * that account and this phone is still signed in as it under the same sign-in (`turn`), so it can never replace a
   * newer sign-in or bring back one that was signed out. Resolves with the problem, or null once signed in again. */
  signInAgainAs?(email: string, password: string, userId: string, turn?: number): Promise<string | null>;
  /** Whether this phone is signed in as that account right now (not leaving it), and, given `turn`, still under the
   * same sign-in as when the step started (see `authTurn`). */
  isSignedInAs?(userId: string, turn?: number): boolean;
  /** Counts sign-ins and sign-outs on this phone. A step that acts for the signed-in account notes it when it starts,
   * so a sign-out, a switch, or signing out and back in as the same account stops it. A token refresh doesn't count. */
  authTurn?(): number;
  /** Continue with Google (not set up yet; see `signInWithGoogle`). */
  signInWithGoogle?(): Promise<GoogleSignInResult>;
  /** Using the app without an account (Skip for now, Start as a guest): data stays on this phone in the guest space. */
  guest?: boolean; continueAsGuest?(): void; exitGuest?(): void;
  /** Signs out of the account on this phone. Nothing is erased: the account's data, including what has not synced yet,
   * stays here under that account and comes back when it signs in again. Leaving the demo erases its sample data. */
  signOut(): Promise<void>; /** Resolves with where sync stands once this run is over (nothing on a build without sync). */
  syncNow(): Promise<SyncState | void>;
  /** Permanently deletes the signed-in account on the server, then erases this phone's copy. */
  deleteAccount?(): Promise<void>;
}
/** The account; made beside the sync line's numbers (sync-state.ts), which fall back to it. */
export const AuthContext = AccountContext as Context<AuthState | null>;

export function useAuth() { const value=useContext(AuthContext);if(!value)throw new Error('AuthProvider is required.');return value; }
/** Saves a password with exactly this access token (Supabase PUT /user), so the request can't go out with another
 * account's session. Resolves with the server's error, or null once saved for `userId`. */
async function savePassword(client:SupabaseClient,token:string,password:string,userId:string):Promise<{code?:string;status?:number;message?:string}|null>{
  const auth=client.auth as unknown as {url?:string;headers?:Record<string,string>};
  if(!auth.url)return {code:'no_session'};
  try {
    const response=await fetch(`${auth.url}/user`,{method:'PUT',headers:{...auth.headers,'Content-Type':'application/json','X-Supabase-Api-Version':'2024-01-01',Authorization:`Bearer ${token}`},body:JSON.stringify({password})});
    const body=await response.json().catch(()=>null) as {id?:string;code?:unknown;error_code?:string;msg?:string;message?:string}|null;
    if(!response.ok)return {code:typeof body?.code==='string'?body.code:body?.error_code,status:response.status,message:body?.message??body?.msg};
    return body?.id===userId?null:{code:'wrong_account'};
  } catch {return {code:'network'};}
}

export function AuthProvider({children, client: supplied, sideClient}: PropsWithChildren<{client?: SupabaseClient | null; sideClient?: () => SupabaseClient | null}>) {
  const makeSide=()=>sideClient?sideClient():supplied===undefined?sideAuthClient():null;
  const [clientState,setClientState]=useState<{client:SupabaseClient|null;error:string|null}>({client:null,error:null});
  const [bootReady,setBootReady]=useState(false),[departurePending,setDeparturePending]=useState(false);
  const [recovery,setRecovery]=useState<AuthState['recovery']>(),[recoveryFailed,setRecoveryFailed]=useState(false);
  const [bootAttempt,setBootAttempt]=useState(0);
  const [bootClass,setBootClass]=useState('Error');
  const [bootRetryNeedsConfirmation,setBootRetryNeedsConfirmation]=useState(false);
  const retryWipeConfirmed=useRef(false), recoveringBoot=useRef(false), bootInFlight=useRef(true);
  const readFailures=useRef(0);
  const escapeAllowed=useRef(false);
  const retryDeparture=useRef<(()=>Promise<void>)|null>(null);
  const preparedSync=useRef<{engine:SyncEngine|null;flight:Promise<void>}|null>(null);
  const departureLocked=useRef(false);
  const escapeInFlight=useRef(false);
  const departingOwner=useRef<string|null>(null);
  const client=clientState.client;
  // Takes a session signed in apart (memory only) as this phone's, only if no newer sign-in or sign-out began since
  // `request` and `guard` still holds, checked inside the lock so nothing can change in between. A stale request is
  // simply dropped: it never stored anything, so there is nothing to undo or sign out.
  const adopt=(fresh:Session,request:number,guard:()=>boolean=()=>true)=>exclusive(async()=>{
    if(!client||request!==authRequest.current||departingOwner.current||departureLocked.current||!guard())return false;
    const {error}=await client.auth.setSession({access_token:fresh.access_token,refresh_token:fresh.refresh_token});
    if(error)return false;
    // A newer sign-in or a sign-out began while it was being set: it is stale, so it goes again before the newer one,
    // which waits for this lock, can take its place. Nothing newer has been stored yet, so only this session ends.
    if(request!==authRequest.current){await client.auth.signOut({scope:'local'}).catch(()=>{});return false;}
    return true;
  });
  const [session,setSession]=useState<Session|null>(null), [demo,setDemo]=useState(false), [authReady,setAuthReady]=useState(false);
  // Guest use is remembered on this phone (the device space), so a guest reopens straight into the app.
  const [guest,setGuest]=useState(false);
  const [repository,setRepository]=useState<Repository|null>(null),[dataError,setDataError]=useState(false);
  const ageBlocked=useRef(false),authRequest=useRef(0),authInFlight=useRef(false);
  const [demoTarget,setDemoTarget]=useState<string|null>(null),[demoTransferError,setDemoTransferError]=useState(false);
  const [transferAttempt,setTransferAttempt]=useState(0);
  const activeSession=useRef<Session|null>(null);
  // Moves on every sign-in, sign-out and switch (never on a token refresh), so a step can tell it is still under the
  // sign-in it started with: see authTurn.
  const sessionTurn=useRef(0);
  const signOutRequest=useRef(-1);
  // A sign-in or sign-out event moves it even for the same account (a new session); a token refresh or user update doesn't.
  const setActive=(next:Session|null,event?:string)=>{if(event==='SIGNED_IN'||event==='SIGNED_OUT'||(activeSession.current?.user.id??null)!==(next?.user.id??null))sessionTurn.current++;activeSession.current=next;};
  // Every change to this phone's stored session (taking a new sign-in, signing out) runs one at a time, in order.
  const sessionLock=useRef<Promise<unknown>>(Promise.resolve());
  const exclusive=<T,>(work:()=>Promise<T>):Promise<T>=>{const run=sessionLock.current.then(work,work);sessionLock.current=run.then(()=>undefined,()=>undefined);return run;};
  // Bumped to ask the sign-in service again about a deletion that is not settled yet.
  const [deletionCheck,setDeletionCheck]=useState(0);
  const bootOwner=useRef<string|null>(null);
  useEffect(()=>{
    let active=true;
    escapeAllowed.current=false;
    bootOwner.current=null;
    void (async()=>{
      try {
        const database=await openLocalDatabase();
        await recoverSignOut(database,bootSignOutStorage,owner=>owner==='demo'?clearLocalSession():clearLocalSession(true),()=>{
          setBootRetryNeedsConfirmation(true);
          // The first boot resumes an already requested sign-out. New recovery retries need consent.
          if(recoveringBoot.current&&!retryWipeConfirmed.current)throw new Error('Sign-out confirmation required.');
        });
        // A deleted account whose erase a kill cut short (before the marker was written, or after it was removed) is
        // finished here, with its session if that is the one still stored. Other accounts' data and sessions stay.
        await finishOwedErases(database,async owner=>{
          if(await storedSessionOwner()===owner)await clearLocalSession(true);
          if(await lastOwnerStorage.read()===owner)await lastOwnerStorage.clear();
        });
        readFailures.current=0;
        if(!active)return;
        setDataError(false);setRecovery(undefined);
        // createClient may restore/refresh immediately: it must come AFTER recovery.
        let next:SupabaseClient|null=null,error:string|null=null;
        try {next=supplied===undefined?getAuthClient():supplied;}
        catch {error='Invalid sign-in configuration.';}
        setClientState({client:next,error});setBootReady(true);if(!next)setAuthReady(true);
      } catch(error) {
        if(!(error instanceof CorruptSignOutMarker)&&!(error instanceof UnreadableSignOutMarker)) {
          // Do not restore auth to scope a backup. A missing/unreadable marker check fails closed.
          try {
            const stored=await lastOwnerStorage.read();
            if(stored && !(await signOutStorage.read()) && active)bootOwner.current=stored;
          } catch {bootOwner.current=null;}
        }
        if(active){setDataError(true);if(error instanceof CorruptSignOutMarker){readFailures.current=0;escapeAllowed.current=true;setRecovery('corrupt-marker');}else if(error instanceof UnreadableSignOutMarker){readFailures.current++;escapeAllowed.current=readFailures.current>=3;setRecovery(escapeAllowed.current?'unreadable-marker':'read-error');}else {readFailures.current=0;setBootClass(bootErrorClass(error));setRecovery('boot-error');}}
      }
      finally {if(active)bootInFlight.current=false;}
    })();
    return ()=>{active=false;};
  },[supplied,bootAttempt]);
  useEffect(()=>{
    let active=true, received=false;
    if(!bootReady||!client)return;
    const remember=(next:Session|null)=>{void lastOwnerStorage.write(next?.user.id).catch(()=>{/* Keep authentication available if the optional hint cannot be saved. */});};
    const {data:{subscription}}=client.auth.onAuthStateChange((event,next)=>{received=true;if(next?.user.id===departingOwner.current || (departureLocked.current&&!departingOwner.current))return;if(active){setActive(next,event);remember(next);setSession(next);setAuthReady(true);if(next)setDemo(false);}});
    void client.auth.getSession().then(({data,error})=>{if(active&&!received){setActive(error?null:data.session);remember(activeSession.current);setSession(activeSession.current);setAuthReady(true);}}).catch(()=>{if(active)setAuthReady(true);});
    const refresh=(state:string)=>{if(state==='active'&&!departingOwner.current&&!departureLocked.current)client.auth.startAutoRefresh();else client.auth.stopAutoRefresh();};
    refresh(AppState.currentState ?? 'background');
    const listener=AppState.addEventListener('change',refresh);
    return ()=>{active=false;subscription.unsubscribe();listener.remove();client.auth.stopAutoRefresh();};
  },[client,bootReady]);
  const owner=session?.user.id ?? (demo?'demo':'guest');
  useEffect(()=>{
    let active=true;
    if(!bootReady)return;
    void openLocalDatabase().then(database=>{
      if(!active)return;
      setDemoTarget(target=>target&&target!==owner?null:target);setDemoTransferError(false);
      const device=database.forOwner('device');
      if(device.localGet?.('demoUpgradePending'))device.localSave('demoUpgradePending',false);
      setGuest(owner==='guest'&&device.localGet?.('guestMode')===true);
      const repo=database.forOwner(owner);
      if(owner==='demo')seedDemo(repo);
      setRepository(repo);setDataError(false);
    }).catch(()=>{if(active)setDataError(true);});
    return ()=>{active=false;};
  },[owner,bootReady]);
  // Never expose the previous owner's repository during the render before effect cleanup.
  const currentRepo=repository?.owner===owner?repository:null;
  // What is held in memory outside the owner-keyed values (like the Routines store the tab and the Home tiles share)
  // belongs to one account. Drop it, before the screen is drawn again, whenever the account changes.
  useLayoutEffect(()=>()=>{ownerChanged();},[owner]);
  const userId=session?.user.id;
  // Settings, Sync across devices. Off means no engine at all: no debounced push, no foreground or reconnect sync,
  // no Sync now or pull, and turning it off closes the engine, which cancels its timer and any run in flight.
  // Edits stay in the outbox, so turning it back on makes a new engine whose first sync uploads them.
  const syncOn=useSyncExternalStore(useCallback(listener=>currentRepo?.subscribe(listener)??(()=>{}),[currentRepo]),()=>!currentRepo||loadSettingsPrefs(currentRepo).sync.on);
  const engine=useMemo(()=>syncOn&&!departurePending&&currentRepo&&client&&userId ? new SyncEngine(currentRepo,new SupabaseTransport(client,userId),undefined,()=>readyRoutinesForSync(currentRepo,ROUTINES_KEY)):null,[syncOn,currentRepo,client,userId,departurePending]);
  const initialPullComplete=useSyncExternalStore(useCallback(listener=>engine?.subscribe(listener)??(()=>{}),[engine]),()=>engine?.initialPullComplete??false);
  useEffect(()=>{
    if(!engine)return;
    const triggers=syncTriggers(engine);
    const app=AppState.addEventListener('change',state=>{if(state==='active')void triggers.foreground();});
    let connected=false;
    const network=Network.addNetworkStateListener(state=>{
      const next=state.isConnected===true;if(next&&!connected)void triggers.reconnect();connected=next;
    });
    void triggers.foreground();
    return ()=>{app.remove();network.remove();triggers.stop();};
  },[engine]);
  // Demo rows remain isolated until the destination's first successful pull.
  useEffect(()=>{
    let active=true;
    if(!currentRepo||demoTarget!==owner||!initialPullComplete||demoTransferError)return;
    const request=authRequest.current;
    void openLocalDatabase().then(database=>{
      if(!active||request!==authRequest.current||activeSession.current?.user.id!==owner)return;
      try {
        const result=promoteDemo(database.forOwner('demo'),currentRepo);
        setDemoTarget(null);setDemoTransferError(false);
        if(result?.weighInsSkipped)Alert.alert(t('demoWeighInsSkipped'));
      }
      catch {setDemoTransferError(true);}
    }).catch(()=>{if(active)setDemoTransferError(true);});
    return ()=>{active=false;};
  },[currentRepo,demoTarget,owner,initialPullComplete,demoTransferError,transferAttempt]);
  // A file intentionally opened while signed out follows the first account on this device.
  useEffect(()=>{let active=true;if(!currentRepo||!userId||!initialPullComplete)return;
    void openLocalDatabase().then(database=>{if(!active||activeSession.current?.user.id!==currentRepo.owner)return;commitPendingAccountImport(database.forOwner('guest'),currentRepo);}).catch(()=>{/* File and guest copy remain available for an explicit retry. */});return()=>{active=false;};
  },[currentRepo,userId,initialPullComplete]);
  const authenticate=async(email:string,password:string,dob?:string,create=false,apple?:{token:string;nonce:string},join=false):Promise<string|null>=>{
    // Sign in with Apple and Continue with email may create the account, so a session's under-13 block stops them too.
    if((apple||join)&&ageBlocked.current)return 'invalidProfile';
    if(create){const age=ageOn(dob??'');if(ageBlocked.current||age===null||age<13){if(age!==null&&age<13)ageBlocked.current=true;return 'invalidProfile';}}
    if(!bootReady||departingOwner.current||departurePending||!client)return 'authUnavailable';
    const request=++authRequest.current;authInFlight.current=true;setDemoTarget(null);setDemoTransferError(false);
    try {
      if(demo){const database=await openLocalDatabase();try{assertDemoTransferSafe(database.forOwner('demo'));}catch{return 'demoCarryUnavailable';}}
      // Supabase's bot check covers email sign-up and sign-in, not Sign in with Apple; each request needs its own token.
      let captchaToken:string|undefined;
      if(!apple){try{captchaToken=await botCheckToken();}catch(e){return request===authRequest.current?botCheckProblem(e):'authFailed';}}
      if(request!==authRequest.current)return 'authFailed';
      const options=captchaToken?{options:{captchaToken}}:{};
      // Signed in apart from this phone's session: only the newest request's session is taken in (adopt below), so a
      // sign-in overtaken by a newer one or by a sign-out never stores, replaces or signs out anything here.
      const apart=makeSide(),via=apart??client;
      const {data,error}=apple?await via.auth.signInWithIdToken({provider:'apple',token:apple.token,nonce:apple.nonce}):create||join?await via.auth.signUp({email,password,...options}):await via.auth.signInWithPassword({email,password,...options});
      if(request!==authRequest.current){
        // Signed out while this sign-in was on its way: the session it brought back was already saved, so end it here
        // too, or it outlasts the sign-out. Only after a sign-out, never over a newer sign-in that took this one's place.
        if(!apart&&data?.session&&signOutRequest.current===authRequest.current)await client.auth.signOut({scope:'local'}).catch(()=>{});
        return 'authFailed';
      }
      if(isBotCheckRefusal(error))return 'botCheckFailed';
      if(error)return 'authFailed';
      // Signing up an email that already has an account comes back with no identities: that was a wrong password.
      if(join&&Array.isArray(data?.user?.identities)&&data.user.identities.length===0)return 'authFailed';
      if(apart&&data?.session&&!await adopt(data.session,request))return 'authFailed';
      // A confirmation-only signup has no transfer intent. No durable device-wide flag.
      const target=data?.session?.user;
      // Apple may hide the email behind a relay address, so its carry checks the account Apple's token named instead.
      if(demo&&target&&(!activeSession.current||activeSession.current.user.id===target.id)&&(apple?data?.user?.id===target.id:target.email?.trim().toLowerCase()===email.trim().toLowerCase()))setDemoTarget(target.id);
      if(data?.session)void openLocalDatabase().then(database=>database.forOwner('device').localSave('guestMode',false)).catch(()=>{/* Only a hint. */});
      return (create||join)&&!data?.session?'confirmEmail':null;
    }catch{return 'authFailed';}
    finally {if(request===authRequest.current)authInFlight.current=false;}
  };
  const cancelAuthFlow=useCallback(()=>{
    // Successful auth can unmount the form before the request promise resolves.
    if(authInFlight.current&&!activeSession.current){authRequest.current++;authInFlight.current=false;setDemoTarget(null);}
  },[]);
  const legacyImport=useCallback(async(action:'preview'|'commit',mapping:Record<string,string>={},previewId?:string):Promise<ImportPlan>=>{
    if(!client||!currentRepo||!userId||activeSession.current?.user.id!==currentRepo.owner||departureLocked.current)throw new Error('Import unavailable.');
    const {data,error}=await client.functions.invoke('pwa-import',{body:{action,mapping,expected_preview:previewId,confirmed:action==='commit'}});
    if(error?.context?.status===409)throw new ImportPreviewConflict();
    if(error||!data?.plan||activeSession.current?.user.id!==currentRepo.owner||departureLocked.current)throw new Error('Import unavailable.');
    return data.plan as ImportPlan;
  },[client,currentRepo,userId]);
  const value: AuthState={legacyImport,initialPullComplete,demoTransferError,
    retryDemoTransfer:()=>{if(demoTarget===owner){setDemoTransferError(false);setTransferAttempt(n=>n+1);}},
    blockOnboarding:()=>{ageBlocked.current=true;},
    cancelAuthFlow,
    bootExportOwner:()=>departureLocked.current||departingOwner.current?null:recovery==='boot-error'?bootOwner.current:realOwnerId(activeSession.current?.user.id),prepareSignOut:()=>{
      const flight=syncBeforeSignOut(()=>engine?.sync()??Promise.resolve());
      preparedSync.current={engine,flight};return flight;
    },recovery,bootErrorClass:bootClass,bootRetryNeedsConfirmation,retryBoot:(confirmed=false)=>{
      if(bootReady||bootInFlight.current||escapeInFlight.current||recovery!=='boot-error'||(bootRetryNeedsConfirmation&&!confirmed))return;
      bootInFlight.current=true;recoveringBoot.current=true;retryWipeConfirmed.current=confirmed;setRecovery(undefined);setDataError(false);setBootAttempt(attempt=>attempt+1);
    },recoveryFailed,retryMarkerRead:()=>{if(!bootReady&&!bootInFlight.current&&!escapeInFlight.current&&(recovery==='read-error'||recovery==='unreadable-marker')){bootInFlight.current=true;escapeAllowed.current=false;setRecovery(undefined);setBootAttempt(attempt=>attempt+1);}},recoverLocalData:async()=>{
      if(!escapeAllowed.current||escapeInFlight.current)return;
      escapeInFlight.current=true;setRecoveryFailed(false);
      try {
        const database=await openLocalDatabase();
        await lastOwnerStorage.clear();
        await escapeSignOut(database,signOutStorage,()=>clearLocalSession(true));
        // Boot auth only after the session is cleared and the marker removed. Never restore the pre-escape session.
        setSession(null);setActive(null);setDemo(false);setDataError(false);setRecovery(undefined);escapeAllowed.current=false;
        let next:SupabaseClient|null=null,error:string|null=null;
        try {next=supplied===undefined?getAuthClient():supplied;}catch {error='Invalid sign-in configuration.';}
        setClientState({client:next,error});setBootReady(true);if(!next)setAuthReady(true);
      } catch {setRecoveryFailed(true);throw new Error('Local recovery did not finish.');}
      finally {escapeInFlight.current=false;}
    },session,demo,ready:bootReady&&authReady&&!!currentRepo&&!departurePending,configured:!!client,configError:clientState.error ?? (dataError?'Local data is unavailable.':null),repository:currentRepo,
    lookAround:()=>{if(bootReady&&!departingOwner.current&&!departureLocked.current)setDemo(true);},
    signIn:(email,password)=>authenticate(email,password),
    createAccount:(email,password,dob)=>authenticate(email,password,dob,true),
    signInWithApple:(token,nonce)=>authenticate('','',undefined,false,{token,nonce}),
    continueWithEmail:async(email,password)=>{
      const before=authRequest.current;
      const failure=await authenticate(email,password);
      // No account with that email and password: make one (8 characters or more), which the server refuses for a taken email.
      // Never for a sign-in that was abandoned or overtaken (the sheet closed, or a newer try began): that is no answer.
      if(failure!=='authFailed'||password.length<8||authRequest.current!==before+1)return failure;
      return authenticate(email,password,undefined,false,undefined,true);
    },
    signInWithGoogle,
    passwordClient:makeSide,
    authTurn:()=>sessionTurn.current,
    isSignedInAs:(userId,turn)=>!!userId&&activeSession.current?.user.id===userId&&!departingOwner.current&&!departureLocked.current&&(turn===undefined||turn===sessionTurn.current),
    updatePassword:async(password,userId,turn)=>{
      // Only for the account the screen proved, and only while this phone is still signed in as it, under the same sign-in.
      const still=()=>!!client&&activeSession.current?.user.id===userId&&!departingOwner.current&&!departureLocked.current&&(turn===undefined||turn===sessionTurn.current);
      if(!client||!still())return {code:'no_session'};
      const {data:{session:current}}=await client.auth.getSession();
      // The request goes out with this token, read and checked here, never with whatever the client holds by then.
      if(!current?.access_token||current.user.id!==userId||!still())return {code:'no_session'};
      return savePassword(client,current.access_token,password,userId);
    },
    signInAgainAs:async(email,password,userId,turn)=>{
      const still=()=>!!client&&activeSession.current?.user.id===userId&&!departingOwner.current&&!departureLocked.current&&(turn===undefined||turn===sessionTurn.current);
      const apart=makeSide();
      if(!client||!apart||!still())return 'authFailed';
      const request=++authRequest.current;
      try {
        let captchaToken:string|undefined;
        try {captchaToken=await botCheckToken();} catch(e) {return botCheckProblem(e);}
        const {data,error}=await apart.auth.signInWithPassword({email,password,...(captchaToken?{options:{captchaToken}}:{})});
        if(isBotCheckRefusal(error))return 'botCheckFailed';
        const fresh=data?.session;
        if(error||!fresh||fresh.user.id!==userId)return 'authFailed';
        // Taken in only while this is the newest sign-in request and this phone is still that account under the same
        // sign-in. The side client is dropped without signing out, since that would end the session now in use.
        return await adopt(fresh,request,still)?null:'authFailed';
      } catch {return 'authFailed';}
    },
    guest,
    continueAsGuest:()=>{
      if(!bootReady||departingOwner.current||departureLocked.current)return;
      setGuest(true);void openLocalDatabase().then(database=>database.forOwner('device').localSave('guestMode',true)).catch(()=>{/* Guest for this session only. */});
    },
    exitGuest:()=>{setGuest(false);void openLocalDatabase().then(database=>database.forOwner('device').localSave('guestMode',false)).catch(()=>{/* Only a hint. */});},
    signOut:async()=>{
      signOutRequest.current=++authRequest.current;sessionTurn.current++;authInFlight.current=false;if(demoTarget)setDemoTarget(null);if(demoTransferError)setDemoTransferError(false);
      if(departurePending&&retryDeparture.current)return retryDeparture.current();
      const prepared=preparedSync.current;preparedSync.current=null;
      // A last try to upload. Anything still waiting stays queued on this phone under this account and goes up the
      // next time it signs in, so signing out never asks to give changes up.
      if(!departurePending)await (prepared?.engine===engine?prepared.flight:syncBeforeSignOut(()=>engine?.sync()??Promise.resolve()));
      // Only the demo's sample data is erased when it is left; an account's data stays on this phone.
      await depart(currentRepo?.owner==='demo');
    },
    deleteAccount:async()=>{
      // Only a signed-in owner whose repository is loaded. Demo and guest data never reach the server.
      if(!bootReady||!client||!session||!currentRepo||currentRepo.owner!==session.user.id||activeSession.current?.user.id!==session.user.id||departingOwner.current||departurePending||departureLocked.current)throw new AccountDeletionFailed();
      authRequest.current++;authInFlight.current=false;if(demoTarget)setDemoTarget(null);if(demoTransferError)setDemoTransferError(false);
      const owner=session.user.id;
      // An account that signs in with Apple asks Apple for a fresh code first, so the server can take back Insight's
      // Sign in with Apple access too. Closing Apple's sheet stops here with nothing deleted; no code never stops it.
      let appleAuthorizationCode:string|undefined;
      if(usesAppleSignIn(session.user)){
        const code=await appleRevokeCode();
        if(code===APPLE_REVOKE_CANCELLED)throw new AccountDeletionCancelled();
        if(activeSession.current?.user.id!==owner||departingOwner.current||departureLocked.current)throw new AccountDeletionFailed();
        if(code)appleAuthorizationCode=code;
      }
      // Noted before the request goes out, so a kill before the reply is settled on the next launch (see the launch check below).
      let device:Repository;
      try {device=(await openLocalDatabase()).forOwner('device');}
      catch {throw new AccountDeletionFailed();}
      // The delete request goes out with whoever is signed in when it is sent, so it must still be the account confirmed.
      if(activeSession.current?.user.id!==owner||departingOwner.current||departureLocked.current)throw new AccountDeletionFailed();
      try {noteDeletionPending(device,owner);}
      catch {throw new AccountDeletionFailed();}
      let confirmed=false;
      try {
        // The server deletes stored files, every row and the sign-in, then checks nothing is left. It refuses (409) if the
        // request's sign-in isn't the account confirmed here, before it erases anything.
        const {data,error}=await client.functions.invoke('delete-account',{body:appleAuthorizationCode?{confirm:'DELETE',appleAuthorizationCode,expectedUserId:owner}:{confirm:'DELETE',expectedUserId:owner}});
        confirmed=!error&&data?.ok===true;
      } catch {confirmed=false;}
      // The erase is owed from the moment the server confirms, with nothing awaited in between: a kill after this line
      // leaves the note, and the next launch finishes the erase.
      if(confirmed){noteEraseOwed(device,owner);clearDeletionPending(device,owner);}
      if(!confirmed){
        // The reply can be lost after the server has already deleted the account, and a retry is then refused
        // because the account is gone. So ask the sign-in service who this is: "no such user" confirms the deletion.
        // Anything else that can't be read is reported as unconfirmed, never as "not deleted", and nothing is erased.
        let gone=false,stillThere=false;
        try {
          const {data,error}=await client.auth.getUser();
          if(error)gone=(error as {code?:string}).code==='user_not_found';
          else stillThere=data?.user?.id===session.user.id;
        } catch {/* unknown: reported as unconfirmed below */}
        // Still there only means not deleted yet: the server may still be at it after a lost reply, so the note stays
        // and the check below asks again once the server's longest run has passed.
        settleDeletion(device,owner,gone?'gone':stillThere?'there':'unknown');
        if(stillThere)setDeletionCheck(n=>n+1);
        if(!gone||activeSession.current?.user.id!==session.user.id)throw stillThere?new AccountDeletionFailed():new AccountDeletionUncertain();
      }
      // The account is gone: there is nothing to sync, so erase this phone's copy.
      await depart(true);
    },
    syncNow:()=>engine?engine.sync().then(()=>({status:engine.status,pending:currentRepo?.pending().length??0,conflicts:currentRepo?.conflicts().length??0})):Promise.resolve(),
  };
  async function depart(erase:boolean) {
      if(!bootReady||!currentRepo||departingOwner.current)throw new Error('Sign-out recovery required.');
      // Retain the original repository/session even if auth emits SIGNED_OUT before cleanup fails.
      const leave=async()=>{
        if(departingOwner.current)throw new Error('Sign-out recovery required.');
        departingOwner.current=currentRepo.owner;departureLocked.current=true;sessionTurn.current++;setDeparturePending(true);
        // Anything held in memory for this owner goes first, so it cannot outlast a sign-out that fails part way.
        clearSessionMemory();
        engine?.close();
        client?.auth.stopAutoRefresh();
        let device:Repository|null=null;
        try {
          await lastOwnerStorage.clear();
          // An erase is noted apart from the marker too, so it is still finished if the marker later can't be read.
          if(erase)device=(await openLocalDatabase()).forOwner('device');
          if(device)noteEraseOwed(device,currentRepo.owner);
          const marker=await beginSignOut(currentRepo.owner,signOutStorage,Date.now(),erase);
          await completeSignOut(marker,currentRepo,signOutStorage,()=>exclusive(async()=>{
            if(client && session && (!activeSession.current || activeSession.current.user.id===session.user.id)) {
              client.auth.stopAutoRefresh();
              // Local scope only. A failed network revocation must still erase this device.
              try { await client.auth.signOut({scope:'local'}); } catch { /* device cleanup below */ }
              // A newer auth event owns its own credentials; never erase that session.
              if(!activeSession.current || activeSession.current.user.id===session.user.id)await clearLocalSession(true);
            } else if(!session && !activeSession.current)await clearLocalSession();
          }));
        } catch {retryDeparture.current=leave;departingOwner.current=null;setDataError(true);setRecovery('departure');throw new DepartureFailure();}
        if(device){try {clearEraseOwed(device,currentRepo.owner);} catch {/* A stale note only repeats an erase already done. */}}
        retryDeparture.current=null;departingOwner.current=null;departureLocked.current=false;setDeparturePending(false);setRecovery(undefined);setDataError(false);
        setDemo(false);
        if(activeSession.current?.user.id===session?.user.id)setActive(null);
        setSession(current => current?.user.id === session?.user.id ? null : current);
      };
      await leave();
  }
  // A deletion the app was killed in the middle of, or whose reply was lost: settled once that account's session is back.
  // The sign-in service says the account is gone: erase this phone's copy as the deletion would have. It says the account
  // is still there: the server may still be deleting, so ask again once its longest run has passed, and only then forget
  // the note. No answer: keep the note for the next launch. Nothing is erased on a guess.
  useEffect(()=>{
    let active=true,timer:ReturnType<typeof setTimeout>|undefined;
    if(!client||!userId||currentRepo?.owner!==userId)return;
    void openLocalDatabase().then(async database=>{
      const device=database.forOwner('device');
      if(!active||!device.localGet||!pendingDeletion(device,userId))return;
      let answer:'gone'|'there'|'unknown'='unknown';
      try {
        const {data,error}=await client.auth.getUser();
        if(error)answer=(error as {code?:string}).code==='user_not_found'?'gone':'unknown';
        else if(data?.user?.id===userId)answer='there';
      } catch {/* no answer: kept */}
      if(!active||activeSession.current?.user.id!==userId||departingOwner.current||departureLocked.current)return;
      const outcome=settleDeletion(device,userId,answer);
      if(outcome==='erase'){await depart(true);return;}
      const pending=pendingDeletion(device,userId);
      if(outcome==='waiting'&&answer==='there'&&pending)timer=setTimeout(()=>{if(active)setDeletionCheck(n=>n+1);},Math.max(0,pending.at+DELETION_SETTLES_MS-Date.now())+1000);
    }).catch(()=>{/* A failed erase shows the departure recovery; anything else is tried again on the next launch. */});
    return ()=>{active=false;if(timer)clearTimeout(timer);};
    // depart is remade on every render; this asks the server once per account session (and per re-check), not per render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[client,userId,currentRepo,deletionCheck]);
  const sync=useMemo(()=>({repo:currentRepo,engine}),[currentRepo,engine]);
  return <AuthContext.Provider value={value}><SyncSource.Provider value={sync}>{children}</SyncSource.Provider></AuthContext.Provider>;
}
