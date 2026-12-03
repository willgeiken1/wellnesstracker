import { ImportPreviewConflict } from '../features/importer/errors';
import { commitPendingAccountImport, type ImportPlan } from '../features/importer/local';
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type PropsWithChildren } from 'react';
import { Alert, AppState } from 'react-native';
import { t } from '../i18n/en';
import * as Network from 'expo-network';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { getAuthClient, clearLocalSession } from './client';
import { openLocalDatabase } from '../data/database';
import type { Repository } from '../data/repository';
import { SyncEngine, syncTriggers, type SyncStatus } from '../data/sync/engine';
import type { SyncState } from '../data/sync-line';
import { SupabaseTransport } from '../data/sync/supabase';
import { syncBeforeSignOut } from './sign-out-sync';
import { beginSignOut, completeSignOut, recoverSignOut, escapeSignOut, UnreadableSignOutMarker, CorruptSignOutMarker, DepartureFailure, AccountDeletionFailed, AccountDeletionUncertain } from './sign-out';
import { bootErrorClass } from './boot-diagnostics';
import { signOutStorage } from './sign-out-storage';
import { clearSessionMemory, ownerChanged } from '../core/session-memory';
import { lastOwnerStorage, realOwnerId } from './last-owner-storage';
import { seedDemo } from '../../fixtures/demo';
import { ageOn } from '../features/onboarding/model';
import { assertDemoTransferSafe, promoteDemo } from '../features/onboarding/demo-transfer';
import { loadSettingsPrefs } from '../features/settings/prefs';
// Clear the hint for every resumed departure phase, before recovery can wipe/remove its marker.
const bootSignOutStorage: typeof signOutStorage={
  async read(){const marker=await signOutStorage.read();if(marker)await lastOwnerStorage.clear();return marker;},
  write:marker=>signOutStorage.write(marker),remove:()=>signOutStorage.remove(),
};
/** What Continue with Google gives back. Google sign-in needs a Google provider switched on in Supabase first, so until
 * then it is always `notConfigured` and Welcome says so calmly. */
export type GoogleSignInResult = { ok: true } | { ok: false; reason: 'notConfigured' | 'cancelled' | 'failed' };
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
  recovery?: 'corrupt-marker' | 'read-error' | 'unreadable-marker' | 'departure' | 'boot-error'; bootErrorClass?: string; bootRetryNeedsConfirmation?: boolean; retryBoot?(confirmed?: boolean): void; retryMarkerRead?():void; countRecoveryUnsynced?():Promise<number|undefined>; recoveryFailed?: boolean; recoverLocalData?(): Promise<void>;
  lookAround(): void; signIn(email: string,password: string): Promise<string | null>;
  createAccount(email: string,password: string,dob?: string): Promise<string | null>;
  /** Signs in (or creates the account) with the identity token from Sign in with Apple and the raw nonce whose hash Apple
   * signed. Absent where there are no accounts. */
  signInWithApple?(token: string, nonce: string): Promise<string | null>;
  /** Email and password with one path for new and returning people: signs in, or makes the account when there is none. */
  continueWithEmail?(email: string, password: string): Promise<string | null>;
  /** Continue with Google (not set up yet; see `signInWithGoogle`). */
  signInWithGoogle?(): Promise<GoogleSignInResult>;
  /** Using the app without an account (Skip for now, Start as a guest): data stays on this phone in the guest space. */
  guest?: boolean; continueAsGuest?(): void; exitGuest?(): void;
  signOut(discardUnsynced?: boolean): Promise<void>; /** Resolves with where sync stands once this run is over (nothing on a build without sync). */
  syncNow(): Promise<SyncState | void>;
  /** Permanently deletes the signed-in account on the server, then erases this phone's copy. */
  deleteAccount?(): Promise<void>;
}
export const AuthContext = createContext<AuthState | null>(null);

/** The account's repository and sync engine, which change only with the account, for the few screens that show live sync. */
const SyncSource = createContext<{ repo: Repository | null; engine: SyncEngine | null } | null>(null);
const still = () => () => {};
/** Changes waiting to sync and conflicts, worked out once per change to the data however many screens show them. */
const counted = new WeakMap<Repository, { revision: number; pending: number; conflicts: number }>();
function countsOf(repo: Repository) {
  const revision = repo.getRevision?.();
  const known = revision === undefined ? undefined : counted.get(repo);
  if (known && known.revision === revision) return known;
  const next = { revision: revision ?? -1, pending: repo.pendingCount(), conflicts: repo.conflicts().length };
  if (revision !== undefined) counted.set(repo, next);
  return next;
}
export interface LiveSync { pending: number; conflicts: number; syncStatus: SyncStatus }
/**
 * The sync line's live numbers: changes waiting, conflicts and the engine's status. Read here rather than from the account so
 * that only what shows them redraws when they move (they change on every save), not every screen and tile that reads the account.
 */
export function useSyncState(): LiveSync {
  const source = useContext(SyncSource), auth = useContext(AuthContext);
  const repo = source?.repo ?? null, engine = source?.engine ?? null;
  const onRepo = useCallback((l: () => void) => repo?.subscribe(l) ?? (() => {}), [repo]);
  const onEngine = useCallback((l: () => void) => engine?.subscribe(l) ?? (() => {}), [engine]);
  const pending = useSyncExternalStore(source ? onRepo : still, () => source ? (repo ? countsOf(repo).pending : 0) : auth?.pending ?? 0);
  const conflicts = useSyncExternalStore(source ? onRepo : still, () => source ? (repo ? countsOf(repo).conflicts : 0) : auth?.conflicts ?? 0);
  const syncStatus = useSyncExternalStore(source ? onEngine : still, () => source ? engine?.status ?? 'idle' : auth?.syncStatus ?? 'idle');
  return { pending, conflicts, syncStatus };
}
/** Counts each finished pull from the server, for what has to look again once new rows have come down. */
export function useSyncPullRevision(): number {
  const engine = useContext(SyncSource)?.engine ?? null;
  const onEngine = useCallback((l: () => void) => engine?.subscribe(l) ?? (() => {}), [engine]);
  return useSyncExternalStore(onEngine, () => engine?.pullRevision ?? 0);
}
export function useAuth() { const value=useContext(AuthContext);if(!value)throw new Error('AuthProvider is required.');return value; }
export function AuthProvider({children, client: supplied}: PropsWithChildren<{client?: SupabaseClient | null}>) {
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
  const [session,setSession]=useState<Session|null>(null), [demo,setDemo]=useState(false), [authReady,setAuthReady]=useState(false);
  // Guest use is remembered on this phone (the device space), so a guest reopens straight into the app.
  const [guest,setGuest]=useState(false);
  const [repository,setRepository]=useState<Repository|null>(null),[dataError,setDataError]=useState(false);
  const ageBlocked=useRef(false),authRequest=useRef(0),authInFlight=useRef(false);
  const [demoTarget,setDemoTarget]=useState<string|null>(null),[demoTransferError,setDemoTransferError]=useState(false);
  const [transferAttempt,setTransferAttempt]=useState(0);
  const activeSession=useRef<Session|null>(null);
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
    const {data:{subscription}}=client.auth.onAuthStateChange((_event,next)=>{received=true;if(next?.user.id===departingOwner.current || (departureLocked.current&&!departingOwner.current))return;if(active){activeSession.current=next;remember(next);setSession(next);setAuthReady(true);if(next)setDemo(false);}});
    void client.auth.getSession().then(({data,error})=>{if(active&&!received){activeSession.current=error?null:data.session;remember(activeSession.current);setSession(activeSession.current);setAuthReady(true);}}).catch(()=>{if(active)setAuthReady(true);});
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
  const engine=useMemo(()=>syncOn&&!departurePending&&currentRepo&&client&&userId ? new SyncEngine(currentRepo,new SupabaseTransport(client,userId)):null,[syncOn,currentRepo,client,userId,departurePending]);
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
      const {data,error}=apple?await client.auth.signInWithIdToken({provider:'apple',token:apple.token,nonce:apple.nonce}):create||join?await client.auth.signUp({email,password}):await client.auth.signInWithPassword({email,password});
      if(request!==authRequest.current)return 'authFailed';
      if(error)return 'authFailed';
      // Signing up an email that already has an account comes back with no identities: that was a wrong password.
      if(join&&Array.isArray(data?.user?.identities)&&data.user.identities.length===0)return 'authFailed';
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
    },recoveryFailed,retryMarkerRead:()=>{if(!bootReady&&!bootInFlight.current&&!escapeInFlight.current&&(recovery==='read-error'||recovery==='unreadable-marker')){bootInFlight.current=true;escapeAllowed.current=false;setRecovery(undefined);setBootAttempt(attempt=>attempt+1);}},countRecoveryUnsynced:async()=>{try{return (await openLocalDatabase()).countAllUnsynced?.();}catch{return undefined;}},recoverLocalData:async()=>{
      if(!escapeAllowed.current||escapeInFlight.current)return;
      escapeInFlight.current=true;setRecoveryFailed(false);
      try {
        const database=await openLocalDatabase();
        await lastOwnerStorage.clear();
        await escapeSignOut(database,signOutStorage,()=>clearLocalSession(true));
        // Boot auth only after erasure and marker removal. Never restore the pre-escape session.
        setSession(null);activeSession.current=null;setDemo(false);setDataError(false);setRecovery(undefined);escapeAllowed.current=false;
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
      const failure=await authenticate(email,password);
      // No account with that email and password: make one (8 characters or more), which the server refuses for a taken email.
      if(failure!=='authFailed'||password.length<8)return failure;
      return authenticate(email,password,undefined,false,undefined,true);
    },
    signInWithGoogle,
    guest,
    continueAsGuest:()=>{
      if(!bootReady||departingOwner.current||departureLocked.current)return;
      setGuest(true);void openLocalDatabase().then(database=>database.forOwner('device').localSave('guestMode',true)).catch(()=>{/* Guest for this session only. */});
    },
    exitGuest:()=>{setGuest(false);void openLocalDatabase().then(database=>database.forOwner('device').localSave('guestMode',false)).catch(()=>{/* Only a hint. */});},
    signOut:async(discardUnsynced=false)=>{
      authRequest.current++;authInFlight.current=false;if(demoTarget)setDemoTarget(null);if(demoTransferError)setDemoTransferError(false);
      if(departurePending&&retryDeparture.current)return retryDeparture.current();
      const prepared=preparedSync.current;preparedSync.current=null;
      if(!departurePending)await (prepared?.engine===engine?prepared.flight:syncBeforeSignOut(()=>engine?.sync()??Promise.resolve()));
      if(currentRepo?.hasUnsynced() && !discardUnsynced)throw new Error('Unsynced changes require confirmation.');
      await depart();
    },
    deleteAccount:async()=>{
      // Only a signed-in owner whose repository is loaded. Demo and guest data never reach the server.
      if(!bootReady||!client||!session||!currentRepo||currentRepo.owner!==session.user.id||activeSession.current?.user.id!==session.user.id||departingOwner.current||departurePending||departureLocked.current)throw new AccountDeletionFailed();
      authRequest.current++;authInFlight.current=false;if(demoTarget)setDemoTarget(null);if(demoTransferError)setDemoTransferError(false);
      let confirmed=false;
      try {
        // The server deletes stored files, every row and the sign-in, then checks nothing is left.
        const {data,error}=await client.functions.invoke('delete-account',{body:{confirm:'DELETE'}});
        confirmed=!error&&data?.ok===true;
      } catch {confirmed=false;}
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
        if(!gone||activeSession.current?.user.id!==session.user.id)throw stillThere?new AccountDeletionFailed():new AccountDeletionUncertain();
      }
      // The account is gone: there is nothing to sync, so erase this phone's copy without the unsynced check.
      await depart();
    },
    syncNow:()=>engine?engine.sync().then(()=>({status:engine.status,pending:currentRepo?.pending().length??0,conflicts:currentRepo?.conflicts().length??0})):Promise.resolve(),
  };
  async function depart() {
      if(!bootReady||!currentRepo||departingOwner.current)throw new Error('Sign-out recovery required.');
      // Retain the original repository/session even if auth emits SIGNED_OUT before cleanup fails.
      const leave=async()=>{
        if(departingOwner.current)throw new Error('Sign-out recovery required.');
        departingOwner.current=currentRepo.owner;departureLocked.current=true;setDeparturePending(true);
        // Anything held in memory for this owner goes first, so it cannot outlast a sign-out that fails part way.
        clearSessionMemory();
        engine?.close();
        client?.auth.stopAutoRefresh();
        try {
          await lastOwnerStorage.clear();
          const marker=await beginSignOut(currentRepo.owner,signOutStorage);
          await completeSignOut(marker,currentRepo,signOutStorage,async()=>{
            if(client && session && (!activeSession.current || activeSession.current.user.id===session.user.id)) {
              client.auth.stopAutoRefresh();
              // Local scope only. A failed network revocation must still erase this device.
              try { await client.auth.signOut({scope:'local'}); } catch { /* device cleanup below */ }
              // A newer auth event owns its own credentials; never erase that session.
              if(!activeSession.current || activeSession.current.user.id===session.user.id)await clearLocalSession(true);
            } else if(!session && !activeSession.current)await clearLocalSession();
          });
        } catch {retryDeparture.current=leave;departingOwner.current=null;setDataError(true);setRecovery('departure');throw new DepartureFailure();}
        retryDeparture.current=null;departingOwner.current=null;departureLocked.current=false;setDeparturePending(false);setRecovery(undefined);setDataError(false);
        setDemo(false);
        if(activeSession.current?.user.id===session?.user.id)activeSession.current=null;
        setSession(current => current?.user.id === session?.user.id ? null : current);
      };
      await leave();
  }
  const sync=useMemo(()=>({repo:currentRepo,engine}),[currentRepo,engine]);
  return <AuthContext.Provider value={value}><SyncSource.Provider value={sync}>{children}</SyncSource.Provider></AuthContext.Provider>;
}
