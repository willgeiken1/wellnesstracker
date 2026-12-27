/*
 * The quick bot check before email sign-in, sign-up, a reset email and a password check (mockup v44, pages/signin.js).
 *
 * Supabase Auth's captcha setting (Cloudflare Turnstile) refuses POST /signup, /recover, /resend, /otp, /magiclink and
 * /token with grant_type=password unless the request carries a fresh token (auth internal/api/api.go verifyCaptcha;
 * middleware.go isIgnoreCaptchaRoute leaves out the id_token, pkce and refresh_token grants). So Sign in with Apple,
 * refreshing a session and checking a reset code never need one, and every token is good for one request only.
 *
 * The check stays off until BOT_CHECK_SITE_KEY is filled in. Off, no token is asked for and nothing changes. On, every
 * call that Supabase checks asks the screen's check panel (useBotCheck) for a new token first. The site key is public by
 * design (every web page with the widget shows it); the secret key lives only in Supabase's dashboard.
 *
 * Order for turning it on, so sign-in never breaks: the key reaches phones first, then Supabase's setting goes on.
 */

/** Cloudflare Turnstile site key for Insight. Empty keeps the check off. */
export const BOT_CHECK_SITE_KEY: string = '';
/** The page address the check runs as. The widget in Cloudflare lists this hostname; the app never loads anything from it,
 *  and the path is one that is never published, so nothing real could ever load in its place. */
export const BOT_CHECK_ORIGIN = 'https://willgeiken1.github.io/insight-bot-check';

export type BotCheckEnd = 'failed' | 'cancelled';
/** Why a token couldn't be had: the check failed (no connection, refused, too slow) or the person pressed Cancel. */
export class BotCheckError extends Error {
  constructor(readonly end: BotCheckEnd, detail?: string) { super(`Bot check ${end}${detail ? `: ${detail}` : ''}`); }
}

type Runner = () => Promise<string>;
const runners: Runner[] = [];

/** A mounted check panel offers itself; the newest one on screen runs the check. Returns how to take it back. */
export function offerBotCheck(run: Runner) {
  runners.push(run);
  return () => { const at = runners.lastIndexOf(run); if (at >= 0) runners.splice(at, 1); };
}

export const botCheckOn = (key = BOT_CHECK_SITE_KEY) => key.trim().length > 0;

/**
 * A new token for one Supabase request, or undefined while the check is off. Throws BotCheckError when the check is on
 * but can't give one, including when no screen has a check panel (a missing panel must fail plainly, not send nothing).
 */
export async function botCheckToken(key = BOT_CHECK_SITE_KEY): Promise<string | undefined> {
  if (!botCheckOn(key)) return undefined;
  const run = runners[runners.length - 1];
  if (!run) throw new BotCheckError('failed', 'no check panel on screen');
  return run();
}

/** Supabase's answer when the token was missing, used or wrong. */
export const isBotCheckRefusal = (error: { code?: string } | null | undefined) => error?.code === 'captcha_failed';

/** The problem a failed check names on screen; a cancel names none. */
export const botCheckProblem = (error: unknown) => error instanceof BotCheckError && error.end === 'cancelled' ? 'botCheckCancelled' as const : 'botCheckFailed' as const;
