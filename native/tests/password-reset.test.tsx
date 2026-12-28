// Password reset and password change (mockup v41, pages/signin.js): the steps, what each step asks the sign-in service,
// and that proving who someone is never touches this phone's own session.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { SupabaseClient } from '@supabase/supabase-js';
import { router } from 'expo-router';
import { AuthContext, type AuthState } from '../src/auth/provider';
import { RESET_CODE_LIFETIME_MS, checkCurrentPassword, saveResetPassword, saveSignedInPassword, signsInWithEmail, verifyResetCode } from '../src/features/onboarding/password';
import { ThemeProvider } from '../src/design/theme-provider';
import { t } from '../src/i18n/en';
import { EmailSheet } from '../src/features/onboarding/auth-form';
import { ResetSheet } from '../src/features/onboarding/password-parts';
import { PasswordPage } from '../src/features/settings/password-page';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismiss: jest.fn(), navigate: jest.fn(), canGoBack: () => true }, useLocalSearchParams: () => ({}) }));
jest.mock('../src/auth/client', () => ({ getAuthClient: () => null, sideAuthClient: () => null }));
jest.mock('../src/data/database', () => ({ openLocalDatabase: jest.fn() }));
const mockToast = jest.fn();
jest.mock('../src/features/shell/toast', () => ({ ...jest.requireActual('../src/features/shell/toast'), showToast: (...a: unknown[]) => mockToast(...a) }));

type Reply = { data?: unknown; error?: { code?: string; status?: number } | null };
/** A side sign-in client whose answers the test sets. */
function sideClient(o: Partial<Record<'reset' | 'verify' | 'update' | 'signIn', Reply>> & { sessionUser?: string | null } = {}) {
  const auth = {
    resetPasswordForEmail: jest.fn(async () => o.reset ?? { data: {}, error: null }),
    verifyOtp: jest.fn(async () => o.verify ?? { data: { session: { user: { id: 'u1' } } }, error: null }),
    updateUser: jest.fn(async () => o.update ?? { data: {}, error: null }),
    signInWithPassword: jest.fn(async () => o.signIn ?? { data: { session: { user: { id: 'u1' } } }, error: null }),
    signOut: jest.fn(async () => ({ error: null })),
    getSession: jest.fn(async () => ({ data: { session: o.sessionUser === null ? null : { user: { id: o.sessionUser ?? 'u1', email: 'maya@example.com' } } }, error: null })),
  };
  return { client: { auth } as unknown as SupabaseClient, auth };
}
const signedIn = { user: { id: 'u1', email: 'maya@example.com', app_metadata: { providers: ['email'] }, identities: [{ provider: 'email' }] } };
const state = (more: Partial<AuthState> = {}): AuthState => ({ initialPullComplete: true, session: null, demo: false, ready: true, configured: true, configError: null,
  repository: null, pending: 0, conflicts: 0, syncStatus: 'idle', lookAround: jest.fn(), signIn: jest.fn(async () => null), createAccount: jest.fn(async () => null),
  signOut: jest.fn(async () => {}), syncNow: jest.fn(async () => {}), ...more });
const wrap = (ui: React.ReactNode, auth: AuthState) => render(<AuthContext.Provider value={auth}><ThemeProvider>{ui}</ThemeProvider></AuthContext.Provider>);
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 0)); });

beforeEach(() => { jest.clearAllMocks(); });

describe('the sign-in service calls', () => {
  test('a refused code is wrong within the hour it lasts and expired after it; no connection is neither', async () => {
    const refused = sideClient({ verify: { data: { session: null }, error: { code: 'otp_expired', status: 403 } } }).client;
    const sent = 1_000_000;
    expect(await verifyResetCode(refused, 'maya@example.com', '123456', sent, sent + 60_000)).toBe('resetCodeWrong');
    expect(await verifyResetCode(refused, 'maya@example.com', '123456', sent, sent + RESET_CODE_LIFETIME_MS)).toBe('resetCodeExpired');
    const offline = sideClient({ verify: { data: { session: null }, error: { status: 0 } } }).client;
    expect(await verifyResetCode(offline, 'maya@example.com', '123456', sent, sent + 60_000)).toBe('resetCheckFailed');
    const fine = sideClient();
    expect(await verifyResetCode(fine.client, ' maya@example.com ', '123456', sent)).toBeNull();
    expect(fine.auth.verifyOtp).toHaveBeenCalledWith({ email: 'maya@example.com', token: '123456', type: 'recovery' });
  });
  test('a reset save names the same or a weak password, and ends the reset session once saved', async () => {
    expect(await saveResetPassword(sideClient({ update: { error: { code: 'same_password', status: 422 } } }).client, 'secret123', 'maya@example.com')).toBe('passwordSame');
    expect(await saveResetPassword(sideClient({ update: { error: { code: 'weak_password', status: 422 } } }).client, 'secret123', 'maya@example.com')).toBe('passwordWeak');
    // A reset session for another account than the email on screen never saves.
    const other = sideClient();
    expect(await saveResetPassword(other.client, 'secret123', 'someone@example.com')).toBe('resetSaveFailed');
    expect(other.auth.updateUser).not.toHaveBeenCalled();
    const ok = sideClient();
    expect(await saveResetPassword(ok.client, 'secret123', 'Maya@example.com ')).toBeNull();
    expect(ok.auth.updateUser).toHaveBeenCalledWith({ password: 'secret123' });
    expect(ok.auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });
  test('a wrong current password says so; the check signs nothing in that stays', async () => {
    expect(await checkCurrentPassword(sideClient({ signIn: { data: { session: null }, error: { code: 'invalid_credentials', status: 400 } } }).client, 'maya@example.com', 'nope')).toBe('passwordCurrentWrong');
    expect(await checkCurrentPassword(sideClient({ signIn: { data: { session: null }, error: { status: 0 } } }).client, 'maya@example.com', 'nope')).toBe('passwordChangeFailed');
    const ok = sideClient();
    expect(await checkCurrentPassword(ok.client, 'maya@example.com', 'secret123')).toBeNull();
    expect(ok.auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });
  test('a signed-in save uses this phone\'s session, and falls back to a fresh side session where the project asks for one', async () => {
    const side = sideClient();
    const update = jest.fn(async () => null), signInAgain = jest.fn(async (): Promise<string | null> => null);
    expect(await saveSignedInPassword({ update, side: side.client, userId: 'u1', email: 'maya@example.com', password: 'newpass123', fresh: async () => null, signInAgain, isSignedInAs: () => true }, 'passwordChangeFailed')).toBeNull();
    expect(update).toHaveBeenCalledWith('newpass123', 'u1');
    expect(side.auth.updateUser).not.toHaveBeenCalled();
    expect(signInAgain).not.toHaveBeenCalled();
    const needsFresh = jest.fn(async () => ({ code: 'reauthentication_needed', status: 400 }));
    expect(await saveSignedInPassword({ update: needsFresh, side: side.client, userId: 'u1', email: 'maya@example.com', password: 'newpass123', fresh: async () => null, signInAgain, isSignedInAs: () => true }, 'passwordChangeFailed')).toBeNull();
    expect(side.auth.updateUser).toHaveBeenCalledWith({ password: 'newpass123' });
    expect(signInAgain).toHaveBeenCalledWith('maya@example.com', 'newpass123');
    // Saved, but this phone couldn't sign in again with it: say so rather than "changed".
    signInAgain.mockResolvedValueOnce('authFailed');
    expect(await saveSignedInPassword({ update: needsFresh, side: side.client, userId: 'u1', email: 'maya@example.com', password: 'newpass123', fresh: async () => null, signInAgain, isSignedInAs: () => true }, 'passwordChangeFailed')).toBe('resetDoneSignIn');
  });
  test('the fallback never saves for a different account than the one signed in here', async () => {
    const other = sideClient({ sessionUser: 'someone-else' });
    const needsFresh = jest.fn(async () => ({ code: 'reauthentication_needed', status: 400 })), signInAgain = jest.fn(async () => null);
    expect(await saveSignedInPassword({ update: needsFresh, side: other.client, userId: 'u1', email: 'maya@example.com', password: 'newpass123', fresh: async () => null, signInAgain, isSignedInAs: () => true }, 'passwordChangeFailed')).toBe('passwordChangeFailed');
    expect(other.auth.updateUser).not.toHaveBeenCalled();
    expect(signInAgain).not.toHaveBeenCalled();
  });
  test('a failed signed-in save keeps the side session for another try', async () => {
    const side = sideClient();
    const same = jest.fn(async () => ({ code: 'same_password', status: 422 }));
    expect(await saveSignedInPassword({ update: same, side: side.client, userId: 'u1', email: 'maya@example.com', password: 'newpass123', fresh: async () => null, signInAgain: async () => null, isSignedInAs: () => true }, 'resetSaveFailed')).toBe('passwordSame');
    expect(side.auth.signOut).not.toHaveBeenCalled();
  });
  test('only an account without Sign in with Apple has a password here', () => {
    expect(signsInWithEmail(signedIn.user)).toBe(true);
    expect(signsInWithEmail({ app_metadata: { providers: ['apple'] }, identities: [{ provider: 'apple' }] })).toBe(false);
    expect(signsInWithEmail(null)).toBe(false);
  });
});

describe('reset from Welcome', () => {
  test('Reset it turns the same sheet into the reset, and Back brings sign-in back with the email kept', async () => {
    await wrap(<EmailSheet />, state({ passwordClient: () => sideClient().client }));
    await fireEvent.changeText(screen.getByLabelText(t('obaEmailLabel')), 'maya@example.com');
    await fireEvent.press(screen.getByTestId('email-sheet-reset'));
    expect(screen.getByTestId('reset-email')).toBeTruthy();
    expect(router.back).not.toHaveBeenCalled();
    expect(screen.getByLabelText(t('obaEmailLabel')).props.value).toBe('maya@example.com');
    await fireEvent.press(screen.getByTestId('reset-head-left'));
    expect(screen.getByTestId('email-sheet')).toBeTruthy();
    expect(screen.getByLabelText(t('obaEmailLabel')).props.value).toBe('maya@example.com');
  });
  test('email, code, new password: saved with the reset session, then this phone signs in with it', async () => {
    const side = sideClient();
    const signIn = jest.fn(async () => null);
    await wrap(<ResetSheet email="maya@example.com" from="welcome" side={side.client} />, state({ signIn }));
    await act(async () => { fireEvent.press(screen.getByTestId('reset-send')); });
    expect(side.auth.resetPasswordForEmail).toHaveBeenCalledWith('maya@example.com');
    expect(screen.getByText(t('resetCodeTitle'))).toBeTruthy();
    expect(screen.getByTestId('reset-again')).toHaveTextContent('Send a new code in 1:00');
    await act(async () => { fireEvent.changeText(screen.getByTestId('reset-code'), '12 34 56'); });
    await settle();
    expect(side.auth.verifyOtp).toHaveBeenCalledWith({ email: 'maya@example.com', token: '123456', type: 'recovery' });
    expect(screen.getByText(t('resetNewTitle'))).toBeTruthy();
    expect(screen.getByTestId('reset-save')).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText(t('resetNewLabel')), 'newpass123');
    await act(async () => { fireEvent.press(screen.getByTestId('reset-save')); });
    await settle();
    expect(side.auth.updateUser).toHaveBeenCalledWith({ password: 'newpass123' });
    expect(signIn).toHaveBeenCalledWith('maya@example.com', 'newpass123');
    expect(mockToast).toHaveBeenCalledWith(t('resetDoneSignedIn'));
  });
  test('a wrong code says so and clears the boxes for another try', async () => {
    const side = sideClient({ verify: { data: { session: null }, error: { code: 'otp_expired', status: 403 } } });
    await wrap(<ResetSheet email="maya@example.com" from="welcome" side={side.client} />, state());
    await act(async () => { fireEvent.press(screen.getByTestId('reset-send')); });
    await act(async () => { fireEvent.changeText(screen.getByTestId('reset-code'), '000000'); });
    await settle();
    expect(screen.getByTestId('auth-error')).toHaveTextContent(t('resetCodeWrong'));
    expect(screen.getByTestId('reset-code').props.value).toBe('');
  });
  test('leaving the code step while a code is checked drops the answer and ends its session', async () => {
    let finish: (v: unknown) => void = () => {};
    const side = sideClient();
    side.auth.verifyOtp.mockImplementationOnce(() => new Promise(r => { finish = r; }) as never);
    await wrap(<ResetSheet email="maya@example.com" from="welcome" side={side.client} />, state());
    await act(async () => { fireEvent.press(screen.getByTestId('reset-send')); });
    await act(async () => { fireEvent.changeText(screen.getByTestId('reset-code'), '123456'); });
    await fireEvent.press(screen.getByTestId('reset-head-left'));
    await act(async () => { finish({ data: { session: { user: { id: 'u1' } } }, error: null }); });
    await settle();
    expect(screen.getByTestId('reset-email')).toBeTruthy();
    expect(screen.queryByText(t('resetNewTitle'))).toBeNull();
    expect(side.auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });
  test('an email that isn\'t one is caught before anything is sent', async () => {
    const side = sideClient();
    await wrap(<ResetSheet email="" from="welcome" side={side.client} />, state());
    await act(async () => { fireEvent.press(screen.getByTestId('reset-send')); });
    expect(side.auth.resetPasswordForEmail).not.toHaveBeenCalled();
    expect(screen.getByTestId('auth-error')).toHaveTextContent(t('invalidEmail'));
  });
});

describe('Settings › Account and sync › Password', () => {
  const page = (side = sideClient(), more: Partial<AuthState> = {}) => {
    const updatePassword = jest.fn(async () => null);
    const auth = state({ session: signedIn as unknown as AuthState['session'], passwordClient: () => side.client, updatePassword, ...more });
    return { side, updatePassword, view: wrap(<PasswordPage />, auth) };
  };
  test('Change password waits for both fields, then saves with this phone\'s session and closes', async () => {
    const { side, updatePassword, view } = page();
    await view;
    expect(screen.getByText('maya@example.com')).toBeTruthy();
    expect(screen.getByTestId('password-change')).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText(t('passwordCurrent')), 'oldpass123');
    await fireEvent.changeText(screen.getByLabelText(t('resetNewLabel')), 'newpass123');
    await act(async () => { fireEvent.press(screen.getByTestId('password-change')); });
    await settle();
    expect(side.auth.signInWithPassword).toHaveBeenCalledWith({ email: 'maya@example.com', password: 'oldpass123' });
    expect(updatePassword).toHaveBeenCalledWith('newpass123', 'u1', undefined);
    expect(router.back).toHaveBeenCalled();
    expect(mockToast).toHaveBeenCalledWith(t('passwordChanged'));
  });
  test('the same password again, or a wrong current one, says so and changes nothing', async () => {
    const { updatePassword, view } = page(sideClient({ signIn: { data: { session: null }, error: { code: 'invalid_credentials', status: 400 } } }));
    await view;
    await fireEvent.changeText(screen.getByLabelText(t('passwordCurrent')), 'samepass123');
    await fireEvent.changeText(screen.getByLabelText(t('resetNewLabel')), 'samepass123');
    await act(async () => { fireEvent.press(screen.getByTestId('password-change')); });
    expect(screen.getByTestId('auth-error')).toHaveTextContent(t('passwordSame'));
    await fireEvent.changeText(screen.getByLabelText(t('resetNewLabel')), 'newpass123');
    await act(async () => { fireEvent.press(screen.getByTestId('password-change')); });
    await settle();
    expect(screen.getByTestId('auth-error')).toHaveTextContent(t('passwordCurrentWrong'));
    expect(updatePassword).not.toHaveBeenCalled();
  });
  test('Forgot your current password opens the reset on the account\'s email', async () => {
    const { view } = page();
    await view;
    await fireEvent.press(screen.getByTestId('password-forgot'));
    expect(router.push).toHaveBeenCalledWith('/settings/password-reset');
  });
  test('the reset from Settings saves with this phone\'s session, then closes the sheet and the Password screen', async () => {
    const side = sideClient();
    const updatePassword = jest.fn(async () => null);
    await wrap(<ResetSheet email="maya@example.com" locked from="settings" side={side.client} />, state({ session: signedIn as unknown as AuthState['session'], updatePassword }));
    expect(screen.queryByTestId('reset-email')).toBeNull();
    await act(async () => { fireEvent.press(screen.getByTestId('reset-send')); });
    expect(screen.queryByTestId('reset-other-email')).toBeNull();
    await act(async () => { fireEvent.changeText(screen.getByTestId('reset-code'), '123456'); });
    await settle();
    await fireEvent.changeText(screen.getByLabelText(t('resetNewLabel')), 'newpass123');
    await act(async () => { fireEvent.press(screen.getByTestId('reset-save')); });
    await settle();
    expect(updatePassword).toHaveBeenCalledWith('newpass123', 'u1', undefined);
    expect(side.auth.updateUser).not.toHaveBeenCalled();
    expect(router.dismiss).toHaveBeenCalledWith(2);
    expect(mockToast).toHaveBeenCalledWith(t('passwordChanged'));
  });
});

describe('the bot check (mockup v44)', () => {
  const botCheck = require('../src/features/onboarding/bot-check') as typeof import('../src/features/onboarding/bot-check');
  const { sendResetCode } = require('../src/features/onboarding/password') as typeof import('../src/features/onboarding/password');
  const spies: jest.SpyInstance[] = [];
  const spyToken = () => { const spy = jest.spyOn(botCheck, 'botCheckToken'); spies.push(spy); return spy; };
  afterEach(() => { spies.splice(0).forEach(spy => spy.mockRestore()); });
  test('the reset email and the current-password check carry a fresh token when the check is on', async () => {
    spyToken().mockResolvedValueOnce('token-1').mockResolvedValueOnce('token-2');
    const side = sideClient();
    expect(await sendResetCode(side.client, ' maya@example.com ')).toBeNull();
    expect(side.auth.resetPasswordForEmail).toHaveBeenCalledWith('maya@example.com', { captchaToken: 'token-1' });
    expect(await checkCurrentPassword(side.client, 'maya@example.com', 'secret123')).toBeNull();
    expect(side.auth.signInWithPassword).toHaveBeenCalledWith({ email: 'maya@example.com', password: 'secret123', options: { captchaToken: 'token-2' } });
  });
  test('a failed or cancelled check sends nothing; Supabase refusing the token is the check failing, not a wrong password', async () => {
    spyToken().mockRejectedValueOnce(new botCheck.BotCheckError('failed')).mockRejectedValueOnce(new botCheck.BotCheckError('cancelled'));
    const side = sideClient();
    expect(await sendResetCode(side.client, 'maya@example.com')).toBe('botCheckFailed');
    expect(await checkCurrentPassword(side.client, 'maya@example.com', 'secret123')).toBe('botCheckCancelled');
    expect(side.auth.resetPasswordForEmail).not.toHaveBeenCalled(); expect(side.auth.signInWithPassword).not.toHaveBeenCalled();
    expect(await sendResetCode(sideClient({ reset: { error: { code: 'captcha_failed', status: 400 } } }).client, 'maya@example.com')).toBe('botCheckFailed');
    expect(await checkCurrentPassword(sideClient({ signIn: { data: { session: null }, error: { code: 'captcha_failed', status: 400 } } }).client, 'maya@example.com', 'secret123')).toBe('botCheckFailed');
  });
  test('Continue with email shows a failed check plainly, and a cancelled one not at all', async () => {
    const continueWithEmail = jest.fn(async () => 'botCheckFailed').mockResolvedValueOnce('botCheckFailed').mockResolvedValueOnce('botCheckCancelled');
    await wrap(<EmailSheet />, state({ continueWithEmail }));
    await fireEvent.changeText(screen.getByLabelText(t('obaEmailLabel')), 'maya@example.com');
    await fireEvent.changeText(screen.getByTestId('email-sheet-password-input'), 'secret123');
    await fireEvent.press(screen.getByTestId('email-sheet-continue')); await settle();
    expect(screen.getByText(t('botCheckFailed'))).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('email-sheet-password-input'), 'secret123');
    await fireEvent.press(screen.getByTestId('email-sheet-continue')); await settle();
    expect(screen.queryByTestId('auth-error')).toBeNull();
    expect(screen.queryByText(t('authFailed'))).toBeNull();
  });
});

describe('a password change stays with the account that started it (reported by Cole, Dec 21)', () => {
  const B = { user: { id: 'u2', email: 'sam@example.com', app_metadata: { providers: ['email'] }, identities: [{ provider: 'email' }] } };
  test('a reset code proven for one account never saves another account\'s password', async () => {
    const proofForU1 = sideClient({ sessionUser: 'u1' });
    const update = jest.fn(async () => null), signInAgain = jest.fn(async () => null);
    expect(await saveSignedInPassword({ update, side: proofForU1.client, userId: 'u2', email: 'sam@example.com', password: 'newpass123', proven: true,
      fresh: async () => null, signInAgain, isSignedInAs: () => true }, 'resetSaveFailed')).toBe('resetSaveFailed');
    expect(update).not.toHaveBeenCalled(); expect(proofForU1.auth.updateUser).not.toHaveBeenCalled();
  });
  test('the fallback never signs an account back in after this phone signed out or switched', async () => {
    const side = sideClient();
    const needsFresh = jest.fn(async () => ({ code: 'reauthentication_needed', status: 400 })), signInAgain = jest.fn(async () => null);
    expect(await saveSignedInPassword({ update: needsFresh, side: side.client, userId: 'u1', email: 'maya@example.com', password: 'newpass123',
      fresh: async () => null, signInAgain, isSignedInAs: () => false }, 'passwordChangeFailed')).toBe('resetDoneSignIn');
    // The password is saved for the account that proved it, but nobody is signed back in over what this phone is now.
    expect(side.auth.updateUser).toHaveBeenCalledWith({ password: 'newpass123' });
    expect(signInAgain).not.toHaveBeenCalled(); expect(side.auth.signOut).toHaveBeenCalled();
  });
  test('the reset from Settings saves for the account it was opened for, even if the phone switched account meanwhile', async () => {
    const side = sideClient({ sessionUser: 'u1' });
    let current = 'u1';
    // As the auth provider: it refuses unless this phone is signed in as the account named.
    const updatePassword = jest.fn(async (_password: string, userId: string) => userId === current ? null : { code: 'no_session' });
    const isSignedInAs = (userId: string) => userId === current;
    const ui = <ResetSheet email="maya@example.com" locked from="settings" side={side.client} />;
    const view = await wrap(ui, state({ session: signedIn as unknown as AuthState['session'], updatePassword, isSignedInAs }));
    await act(async () => { fireEvent.press(screen.getByTestId('reset-send')); });
    await act(async () => { fireEvent.changeText(screen.getByTestId('reset-code'), '123456'); });
    await settle();
    // The phone switches to another account while the new-password step is open.
    current = 'u2';
    await view.rerender(<AuthContext.Provider value={state({ session: B as unknown as AuthState['session'], updatePassword, isSignedInAs })}><ThemeProvider>{ui}</ThemeProvider></AuthContext.Provider>);
    await fireEvent.changeText(screen.getByLabelText(t('resetNewLabel')), 'newpass123');
    await act(async () => { fireEvent.press(screen.getByTestId('reset-save')); });
    await settle();
    expect(updatePassword.mock.calls.some(([, userId]) => userId === 'u2')).toBe(false);
    expect(side.auth.updateUser).not.toHaveBeenCalled();
    expect(mockToast).not.toHaveBeenCalledWith(t('passwordChanged'));
    expect(screen.getByText(t('resetSaveFailed'))).toBeTruthy();
  });
  test('the reset from Settings saves nothing after this phone signed out and back in as the same account', async () => {
    const side = sideClient({ sessionUser: 'u1' });
    let turn = 1;
    // As the auth provider: a step started under an earlier sign-in is refused, even for the same account.
    const updatePassword = jest.fn(async (_password: string, userId: string, started?: number) => userId === 'u1' && started === turn ? null : { code: 'no_session' });
    const isSignedInAs = (userId: string, started?: number) => userId === 'u1' && (started === undefined || started === turn);
    const ui = <ResetSheet email="maya@example.com" locked from="settings" side={side.client} />;
    await wrap(ui, state({ session: signedIn as unknown as AuthState['session'], updatePassword, isSignedInAs, authTurn: () => turn }));
    await act(async () => { fireEvent.press(screen.getByTestId('reset-send')); });
    await act(async () => { fireEvent.changeText(screen.getByTestId('reset-code'), '123456'); });
    await settle();
    turn = 3; // signed out, then back in as u1
    await fireEvent.changeText(screen.getByLabelText(t('resetNewLabel')), 'newpass123');
    await act(async () => { fireEvent.press(screen.getByTestId('reset-save')); });
    await settle();
    expect(updatePassword).toHaveBeenCalledWith('newpass123', 'u1', 1);
    expect(side.auth.updateUser).not.toHaveBeenCalled();
    expect(mockToast).not.toHaveBeenCalledWith(t('passwordChanged'));
    expect(screen.getByText(t('resetSaveFailed'))).toBeTruthy();
  });
  test('only an account that signs in with email has a password here, not one with Apple or nothing known', () => {
    expect(signsInWithEmail(signedIn.user)).toBe(true);
    expect(signsInWithEmail({ app_metadata: { providers: ['google'] }, identities: [{ provider: 'google' }] })).toBe(false);
    expect(signsInWithEmail({})).toBe(false);
    expect(signsInWithEmail({ app_metadata: { providers: ['email', 'apple'] }, identities: [{ provider: 'email' }, { provider: 'apple' }] })).toBe(false);
  });
});
