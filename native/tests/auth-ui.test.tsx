import { act, render, screen, fireEvent } from '@testing-library/react-native';
import { AuthContext, type AuthState } from '../src/auth/provider';
import { ThemeProvider } from '../src/design/theme-provider';
import { AuthForm, Welcome, Account, LocalDataRecovery } from '../src/auth/screens';
import { Alert } from 'react-native';
import { DepartureFailure } from '../src/auth/sign-out';
import { t } from '../src/i18n/en';
import { SIGN_OUT_SYNC_TIMEOUT_MS } from '../src/auth/sign-out-sync';
jest.mock('expo-router',()=>({router:{push:jest.fn(),replace:jest.fn()}}));
jest.mock('../src/auth/client',()=>({getAuthClient:()=>null}));
jest.mock('../src/data/database',()=>({openLocalDatabase:jest.fn()}));
const state=(): AuthState=>({session:null,demo:false,ready:true,configured:true,configError:null,repository:null,pending:0,conflicts:0,syncStatus:'idle',lookAround:jest.fn(),signIn:jest.fn(async()=>null),createAccount:jest.fn(async()=>null),signOut:jest.fn(async()=>{}),syncNow:jest.fn(async()=>{})});
function wrap(ui: React.ReactNode,auth=state()){return render(<AuthContext.Provider value={auth}><ThemeProvider>{ui}</ThemeProvider></AuthContext.Provider>);}
test('unset config offers demo and explains disabled authentication',async()=>{
 const auth={...state(),configured:false};await wrap(<Welcome/>,auth);
 expect(screen.getByText("Sign-in isn't set up in this build")).toBeTruthy();
 await fireEvent.press(screen.getByRole('button',{name:'Look around first'}));expect(auth.lookAround).toHaveBeenCalled();
});
test('create validates email, minimum password length and confirmation inline before client calls',async()=>{
 const auth=state();await wrap(<AuthForm create dob="2000-01-01"/>,auth);
 await fireEvent.press(screen.getByRole('button',{name:'Create account'}));expect(auth.createAccount).not.toHaveBeenCalled();
 await fireEvent.changeText(screen.getByLabelText('Email'),'fixture@example.test');
 await fireEvent.changeText(screen.getByLabelText('Password'),'short');
 await fireEvent.press(screen.getByRole('button',{name:'Create account'}));expect(screen.getByRole('alert')).toHaveTextContent('Use at least 8 characters for your password.');
 await fireEvent.changeText(screen.getByLabelText('Password'),'fixture-password');
 await fireEvent.changeText(screen.getByLabelText('Confirm password'),'different');
 await fireEvent.press(screen.getByRole('button',{name:'Create account'}));expect(screen.getByRole('alert')).toHaveTextContent('Passwords must match.');
 await fireEvent.changeText(screen.getByLabelText('Confirm password'),'fixture-password');
 await fireEvent.press(screen.getByRole('button',{name:'Create account'}));expect(auth.createAccount).toHaveBeenCalledWith('fixture@example.test','fixture-password','2000-01-01');
});
test('sign-in maps raw client failure to generic safe error',async()=>{
 const auth={...state(),signIn:jest.fn(async()=> 'authFailed')};await wrap(<AuthForm/>,auth);
 await fireEvent.changeText(screen.getByLabelText('Email'),'fixture@example.test');await fireEvent.changeText(screen.getByLabelText('Password'),'fixture-password');
 await fireEvent.press(screen.getByRole('button',{name:'Sign in'}));expect(screen.getByRole('alert')).toHaveTextContent('Unable to sign in or create an account. Check your details and try again.');
 expect(screen.queryByText('fixture-password')).toBeNull();
});
test('Account displays pending status and manual sync, and Sign out with changes still pending signs out without a loss warning',async()=>{
 const auth={...state(),session:{user:{id:'fixture',email:'fixture@example.test'}} as AuthState['session'],pending:3};
 const alert=jest.spyOn(Alert,'alert').mockImplementation(()=>{});await wrap(<Account/>,auth);
 expect(screen.getByText('3 pending')).toBeTruthy();await fireEvent.press(screen.getByRole('button',{name:'Sync now'}));expect(auth.syncNow).toHaveBeenCalled();
 await fireEvent.press(screen.getByRole('button',{name:'Sign out'}));
 // Nothing is erased by signing out, so pending changes are kept, not warned about.
 expect(auth.signOut).toHaveBeenCalledTimes(1);expect(auth.signOut).toHaveBeenCalledWith();
 expect(screen.queryByText(/will be lost/)).toBeNull();expect(alert).not.toHaveBeenCalled();
});
test('sign-in accepts an existing account password shorter than the new-account minimum',async()=>{
 const auth=state();await wrap(<AuthForm/>,auth);
 await fireEvent.changeText(screen.getByLabelText('Email'),'fixture@example.test');await fireEvent.changeText(screen.getByLabelText('Password'),'short');
 await fireEvent.press(screen.getByRole('button',{name:'Sign in'}));expect(auth.signIn).toHaveBeenCalledWith('fixture@example.test','short');
});

test('Account shows flagged sync conflicts separately from pending uploads',async()=>{
 await wrap(<Account/>,{...state(),conflicts:2});
 expect(screen.getByText('2 sync conflicts · review needed')).toBeTruthy();
 expect(screen.queryByText('2 pending')).toBeNull();
 expect(screen.queryByText('Up to date')).toBeNull();
});

afterEach(()=>{jest.useRealTimers();jest.restoreAllMocks();});
test.each([0,1,3])('sign-out goes through with %s changes still unsynced after the sync, and never warns of a loss',async count=>{
 const auth={...state(),pending:9,repository:{unsyncedCount:()=>count} as AuthState['repository']};
 const alert=jest.spyOn(Alert,'alert').mockImplementation(()=>{});await wrap(<Account/>,auth);
 await fireEvent.press(screen.getByRole('button',{name:'Sign out'}));
 expect(alert).not.toHaveBeenCalled();expect(auth.signOut).toHaveBeenCalledWith();
 expect(screen.queryByText(/will be lost/)).toBeNull();
});
test('screen waits for sync, prevents double submit, and clears its timeout on early completion',async()=>{
 jest.useFakeTimers();let finish!:()=>void;
 const schedule=jest.spyOn(global,'setTimeout'),cancel=jest.spyOn(global,'clearTimeout');
 const auth={...state(),syncNow:jest.fn(()=>new Promise<void>(resolve=>{finish=resolve;}))};
 const alert=jest.spyOn(Alert,'alert').mockImplementation(()=>{});await wrap(<Account/>,auth);
 await fireEvent.press(screen.getByRole('button',{name:'Sign out'}));
 const button=screen.getByRole('button',{name:'Sign out'});
 expect(button.props.accessibilityState).toMatchObject({disabled:true,busy:true});
 expect(button.children.some(child=>typeof child!=='string'&&child.type==='ActivityIndicator')).toBe(true);
 await fireEvent.press(screen.getByRole('button',{name:'Sign out'}));expect(auth.syncNow).toHaveBeenCalledTimes(1);
 expect(auth.signOut).not.toHaveBeenCalled();expect(alert).not.toHaveBeenCalled();
 await act(async()=>{finish();});
 expect(auth.signOut).toHaveBeenCalledTimes(1);
 expect(SIGN_OUT_SYNC_TIMEOUT_MS).toBe(10_000);
 const index=schedule.mock.calls.findIndex(call=>call[1]===SIGN_OUT_SYNC_TIMEOUT_MS);
 expect(index).toBeGreaterThanOrEqual(0);expect(cancel).toHaveBeenCalledWith(schedule.mock.results[index].value);
});
test('a sync that hangs stops waiting at 10 seconds and signs out, keeping the unsynced changes',async()=>{
 jest.useFakeTimers();const auth={...state(),pending:3,syncNow:jest.fn(()=>new Promise<void>(()=>{}))};
 const alert=jest.spyOn(Alert,'alert').mockImplementation(()=>{});await wrap(<Account/>,auth);
 await fireEvent.press(screen.getByRole('button',{name:'Sign out'}));
 await act(async()=>{jest.advanceTimersByTime(9999);});expect(auth.signOut).not.toHaveBeenCalled();
 await act(async()=>{jest.advanceTimersByTime(1);});
 expect(auth.signOut).toHaveBeenCalledTimes(1);expect(alert).not.toHaveBeenCalled();
 expect(screen.queryByText(/will be lost/)).toBeNull();
});

test('a double tap on Sign out starts only one sign-out while it is in flight',async()=>{
 let finish!:()=>void;const auth={...state(),pending:1,signOut:jest.fn(()=>new Promise<void>(r=>{finish=r;}))};
 await wrap(<Account/>,auth);
 await fireEvent.press(screen.getByRole('button',{name:'Sign out'}));await fireEvent.press(screen.getByRole('button',{name:'Sign out'}));
 expect(auth.signOut).toHaveBeenCalledTimes(1);await act(async()=>{finish();});
});
test('failed departure asks to try again, and does not claim anything was erased',async()=>{
 const auth={...state(),signOut:jest.fn(async()=>{throw new DepartureFailure();})};await wrap(<Account/>,auth);
 await fireEvent.press(screen.getByRole('button',{name:'Sign out'}));
 expect(screen.getByRole('alert')).toHaveTextContent('Sign-out did not finish. Try again now to finish signing out.');
 expect(screen.queryByText(/erased/)).toBeNull();
});

test.each(['guard','pre-sync'])('failure before sign-out starts (%s) says nothing was erased',async kind=>{
 const auth:AuthState={...state(),signOut:jest.fn(async()=>{throw new Error('synthetic guard');})};
 if(kind==='pre-sync')auth.prepareSignOut=async()=>{throw new Error('synthetic pre-sync');};
 await wrap(<Account/>,auth);await fireEvent.press(screen.getByRole('button',{name:'Sign out'}));
 expect(screen.getByRole('alert')).toHaveTextContent('Sign-out did not finish. Nothing was erased. Try again.');
});

test('read-error recovery offers retry without a sign-out action',async()=>{
 const auth:AuthState={...state(),ready:false,recovery:'read-error',retryMarkerRead:jest.fn(),recoverLocalData:jest.fn()};
 await wrap(<LocalDataRecovery/>,auth);
 expect(screen.queryByRole('button',{name:'Sign out'})).toBeNull();
 expect(screen.getByText("The app couldn't check whether sign-out finished. It's still locked. Try again.")).toBeTruthy();
 await fireEvent.press(screen.getByRole('button',{name:'Try again'}));
 expect(auth.retryMarkerRead).toHaveBeenCalledTimes(1);
 expect(auth.recoverLocalData).not.toHaveBeenCalled();
});


test.each([false,true])('Account selects failure copy by error type after confirmed sign-out (departure=%s)',async departure=>{
 const auth={...state(),pending:1,signOut:jest.fn(async()=>{throw departure?new DepartureFailure():new Error('synthetic');})};
 await wrap(<Account/>,auth);
 await fireEvent.press(screen.getByRole('button',{name:'Sign out'}));
 expect(auth.signOut).toHaveBeenCalledWith();
 expect(screen.getByRole('alert')).toHaveTextContent(t(departure?'signOutFailed':'signOutNotStarted'));
 expect(screen.queryByText(t(departure?'signOutNotStarted':'signOutFailed'))).toBeNull();
});

test.each(['corrupt-marker','unreadable-marker'] as const)('%s recovery signs out in one tap, says nothing is erased, and asks no erase question',async recovery=>{
 const auth:AuthState={...state(),ready:false,recovery,retryMarkerRead:jest.fn(),recoverLocalData:jest.fn(async()=>{})};
 const alert=jest.spyOn(Alert,'alert').mockImplementation(()=>{});await wrap(<LocalDataRecovery/>,auth);
 expect(screen.getByText(t('recoverySignOutBody'))).toBeTruthy();expect(t('recoverySignOutBody')).toContain('Nothing on this phone is erased');
 expect(screen.queryByRole('button',{name:/Erase/})).toBeNull();
 await fireEvent.press(screen.getByRole('button',{name:'Sign out'}));
 expect(alert).not.toHaveBeenCalled();expect(auth.recoverLocalData).toHaveBeenCalledTimes(1);
});

test('later sign-in preserves an earlier device analytics opt-in when preferences are untouched',async()=>{
 const {memoryRepository}=require('./workout-repository') as typeof import('./workout-repository');
 const {openLocalDatabase}=require('../src/data/database') as typeof import('../src/data/database');
 const device=memoryRepository();device.localSave('devicePreferences',{crashReports:false,analytics:true});
 jest.mocked(openLocalDatabase).mockResolvedValue({forOwner:()=>device,wipeAll:jest.fn()});
 await wrap(<AuthForm/>);
 await fireEvent.changeText(screen.getByLabelText('Email'),'fixture@example.test');await fireEvent.changeText(screen.getByLabelText('Password'),'synthetic');
 await fireEvent.press(screen.getByRole('button',{name:'Sign in'}));
 expect(device.localGet('devicePreferences')).toEqual({crashReports:false,analytics:true});
});


test('offline with changes pending, Sign out still signs out and shows no loss sheet',async()=>{
 const auth={...state(),pending:2,syncStatus:'offline' as const};await wrap(<Account/>,auth);
 await fireEvent.press(screen.getByRole('button',{name:'Sign out'}));
 expect(screen.queryByText(/will be lost/)).toBeNull();expect(screen.queryByRole('button',{name:'Wait'})).toBeNull();
 expect(auth.signOut).toHaveBeenCalledTimes(1);
});
test.each([['attention','syncAttention','syncOffline'],['offline','syncOffline','syncAttention']] as const)('sync status %s reads as its own line: one a reconnect will not fix is not called offline (review of #70)',async(status,shown,hidden)=>{
 const signedIn={...state(),session:{user:{id:'fixture',email:'fixture@example.test'}} as never,repository:{owner:'fixture'} as never};
 await wrap(<Account/>,{...signedIn,syncStatus:status});
 expect(screen.getByText(t(shown))).toBeTruthy();expect(screen.queryByText(t(hidden))).toBeNull();
});
