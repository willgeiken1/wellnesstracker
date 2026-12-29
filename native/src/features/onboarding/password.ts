import type { SupabaseClient } from '@supabase/supabase-js';
import type { MessageKey } from '../../i18n/en';
import { botCheckProblem, botCheckToken, isBotCheckRefusal } from './bot-check';

/*
 * Password reset and password change (mockup v41, pages/signin.js).
 *
 * Reset is the 6-digit code Supabase puts in the Reset password email ({{ .Token }}), entered in the app, so the whole
 * reset happens here and works when the email is read on another device. The code is checked on a side client (memory
 * only, never refreshed), so proving who someone is never touches the app's own session: nothing is signed in, synced or
 * erased until the new password is saved.
 *
 * Supabase signs every other session out when a password changes (auth/internal/models/user.go UpdatePassword: "log out
 * user from all other sessions"). So a signed-in change saves the password with this phone's own session, which stays
 * signed in, and other devices ask for the new password. Signed out (Welcome), the side client saves it and the app then
 * signs in with the new password.
 */

/** How long a reset code lasts on the server (Supabase's default email code expiry, one hour). */
export const RESET_CODE_LIFETIME_MS = 60 * 60 * 1000;
/** How long Supabase makes the same email wait before it sends another code. */
export const RESET_RESEND_WAIT_S = 60;

export type PasswordProblem = Extract<MessageKey,
  'resetSendFailed' | 'resetCodeWrong' | 'resetCodeExpired' | 'resetCheckFailed' | 'resetSaveFailed' |
  'passwordSame' | 'passwordWeak' | 'passwordCurrentWrong' | 'passwordChangeFailed' | 'accountsUnavailable' | 'resetDoneSignIn' |
  'botCheckFailed' | 'botCheckCancelled'>;

/** A fresh bot check token as request options (none while the check is off), or the problem that stopped it. */
async function checked(): Promise<{ options: { captchaToken?: string } } | { problem: PasswordProblem }> {
  try { const captchaToken = await botCheckToken(); return { options: captchaToken ? { captchaToken } : {} }; }
  catch (error) { return { problem: botCheckProblem(error) }; }
}

type AuthErrorLike = { code?: string; status?: number; name?: string; message?: string } | null | undefined;
const codeOf = (error: AuthErrorLike) => error?.code ?? '';

/** The problem a failed save names, or the general one for anything else (no connection, the server). */
function saveProblem(error: AuthErrorLike, otherwise: PasswordProblem): PasswordProblem {
  const code = codeOf(error);
  if (code === 'same_password') return 'passwordSame';
  if (code === 'weak_password') return 'passwordWeak';
  return otherwise;
}

/** Sends the reset email with its 6-digit code. Supabase answers an email with no account the same as one with an
 *  account, though its per-email wait between codes only applies to real accounts, so the screen waits that out itself. */
export async function sendResetCode(client: SupabaseClient | null, email: string): Promise<PasswordProblem | null> {
  if (!client) return 'accountsUnavailable';
  try {
    const check = await checked();
    if ('problem' in check) return check.problem;
    const { error } = check.options.captchaToken
      ? await client.auth.resetPasswordForEmail(email.trim(), check.options)
      : await client.auth.resetPasswordForEmail(email.trim());
    return isBotCheckRefusal(error) ? 'botCheckFailed' : error ? 'resetSendFailed' : null;
  } catch { return 'resetSendFailed'; }
}

/**
 * Checks a reset code on the side client, which holds the reset's session from then on. Supabase gives one answer
 * (otp_expired) for a wrong code and an old one, so a code checked more than an hour after it was sent is called
 * expired and any other refusal wrong.
 */
export async function verifyResetCode(side: SupabaseClient | null, email: string, code: string, sentAt: number, now = Date.now()): Promise<PasswordProblem | null> {
  if (!side) return 'accountsUnavailable';
  try {
    const { data, error } = await side.auth.verifyOtp({ email: email.trim(), token: code, type: 'recovery' });
    if (!error && data?.session) return null;
    const refused = codeOf(error) === 'otp_expired' || codeOf(error) === 'otp_disabled' || error?.status === 403 || (!error && !data?.session);
    if (!refused) return 'resetCheckFailed';
    return now - sentAt >= RESET_CODE_LIFETIME_MS ? 'resetCodeExpired' : 'resetCodeWrong';
  } catch { return 'resetCheckFailed'; }
}

/** Ends the side client's session on the server (this session only) and forgets it. Never fails. */
export async function endSide(side: SupabaseClient | null) {
  if (!side) return;
  try { await side.auth.signOut({ scope: 'local' }); } catch { /* it only lived in memory */ }
}

/** Saves the new password with the reset's own session (signed out, from Welcome), then ends that session. The session
 *  must be the account of the email on screen, so a stale code check can never save for another account. */
export async function saveResetPassword(side: SupabaseClient | null, password: string, email: string): Promise<PasswordProblem | null> {
  if (!side) return 'accountsUnavailable';
  try {
    const { data } = await side.auth.getSession();
    if (!data?.session || data.session.user.email?.trim().toLowerCase() !== email.trim().toLowerCase()) return 'resetSaveFailed';
    const { error } = await side.auth.updateUser({ password });
    if (error) return saveProblem(error, 'resetSaveFailed');
    await endSide(side);
    return null;
  } catch { return 'resetSaveFailed'; }
}

/** Checks the current password on the side client, then ends what that signed in (unless `keep`, when the caller
 *  saves the password with it and ends it). */
export async function checkCurrentPassword(side: SupabaseClient | null, email: string, password: string, keep = false): Promise<PasswordProblem | null> {
  if (!side) return 'accountsUnavailable';
  try {
    // A session left from an earlier try is ended first, so only one is ever open.
    await endSide(side);
    const check = await checked();
    if ('problem' in check) return check.problem;
    const { data, error } = await side.auth.signInWithPassword({ email: email.trim(), password, ...(check.options.captchaToken ? { options: check.options } : {}) });
    if (isBotCheckRefusal(error)) return 'botCheckFailed';
    if (error || !data?.session) return codeOf(error) === 'invalid_credentials' ? 'passwordCurrentWrong' : 'passwordChangeFailed';
    if (!keep) await endSide(side);
    return null;
  } catch { return 'passwordChangeFailed'; }
}

/**
 * Saves a new password for the signed-in account with this phone's session, so this phone stays signed in.
 * `update` is the auth provider's updatePassword, which refuses unless this phone is still signed in as `userId`.
 * Where the project asks for a recent sign-in first (reauthentication_needed), the password is saved with a fresh side
 * session instead, but only one that is the same account, and this phone signs in again with it (`signInAgain`). If
 * that sign-in fails the password is saved but this phone will be signed out, so it says so (resetDoneSignIn).
 * The side session is ended once the password is saved; after a failed try it is kept for another try, and the screen
 * ends it when it closes.
 */
export async function saveSignedInPassword(o: {
  update: (password: string, userId: string) => Promise<AuthErrorLike>;
  side: SupabaseClient | null;
  /** The account the screen was opened for and proved, never whoever happens to be signed in when Save is pressed. */
  userId: string; email: string; password: string;
  /** The side client already holds the proof (a checked reset code): it must be this same account before anything is saved. */
  proven?: boolean;
  /** Proves who it is on the side client when a fresh session is needed: the current password, or the reset code already checked. */
  fresh: () => Promise<PasswordProblem | null>;
  signInAgain: (email: string, password: string) => Promise<string | null>;
  /** Whether this phone is still signed in as that account, under the sign-in the step started with (the auth provider's isSignedInAs). */
  isSignedInAs: (userId: string) => boolean;
}, otherwise: PasswordProblem): Promise<PasswordProblem | null> {
  try {
    if (!o.userId) return otherwise;
    // A reset code proves one account: if it isn't the account being saved for, nothing is saved anywhere.
    if (o.proven) {
      const { data } = o.side ? await o.side.auth.getSession() : { data: null };
      if (!data?.session || data.session.user.id !== o.userId) return otherwise;
    }
    const error = await o.update(o.password, o.userId);
    if (!error) { await endSide(o.side); return null; }
    if (codeOf(error) !== 'reauthentication_needed') return saveProblem(error, otherwise);
    const proved = await o.fresh();
    if (proved) return proved;
    if (!o.side) return otherwise;
    const { data } = await o.side.auth.getSession();
    if (data?.session?.user.id !== o.userId) return otherwise;
    const { error: sideError } = await o.side.auth.updateUser({ password: o.password });
    if (sideError) return saveProblem(sideError, otherwise);
    await endSide(o.side);
    // Saved for the account that proved it. Sign this phone back in only if it is still that account: never over a
    // sign-out or another account that took its place while the password was being saved.
    if (!o.isSignedInAs(o.userId)) return 'resetDoneSignIn';
    return (await o.signInAgain(o.email, o.password)) ? 'resetDoneSignIn' : null;
  } catch { return otherwise; }
}

/** Whether a signed-in account signs in with email and a password (it has no Sign in with Apple). */
export function signsInWithEmail(user: { app_metadata?: { providers?: unknown }; identities?: { provider: string }[] | null } | null | undefined): boolean {
  if (!user) return false;
  const providers = Array.isArray(user.app_metadata?.providers) ? user.app_metadata.providers as unknown[] : [];
  const has = (name: string) => providers.includes(name) || !!user.identities?.some(i => i.provider === name);
  // Only an account that has an email sign-in, and no Sign in with Apple (which keeps its own sign-in and no password here).
  return has('email') && !has('apple');
}
