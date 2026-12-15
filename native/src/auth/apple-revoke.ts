import { Platform } from 'react-native';
import * as Apple from 'expo-apple-authentication';
import type { User } from '@supabase/supabase-js';

/* Deleting an account that signs in with Apple also takes back Insight's Sign in with Apple access (App Store Review
 * Guideline 5.1.1(v)). Apple revokes only with a fresh authorization code, so Apple's own sheet asks once more just before
 * the delete, and the server turns the code into a revoke (supabase/functions/_shared/apple-revoke.js). Nothing is kept. */

/** True when this account has ever signed in with Apple. */
export function usesAppleSignIn(user: Pick<User, 'app_metadata' | 'identities'> | null | undefined): boolean {
  const providers = user?.app_metadata?.providers;
  return (Array.isArray(providers) && providers.includes('apple')) || !!user?.identities?.some(identity => identity.provider === 'apple');
}

/** Closing Apple's sheet: the person chose not to go on, so nothing is deleted. */
export const APPLE_REVOKE_CANCELLED = 'cancelled';

/**
 * A fresh authorization code for the revoke, `'cancelled'` when the person closes Apple's sheet, or null when no code
 * can be had (not an iPhone, Sign in with Apple unavailable, or Apple's sheet failed). A null never stops the deletion.
 */
export async function appleRevokeCode(): Promise<string | typeof APPLE_REVOKE_CANCELLED | null> {
  if (Platform.OS !== 'ios') return null;
  try {
    if (!(await Apple.isAvailableAsync())) return null;
    const credential = await Apple.signInAsync({ requestedScopes: [] });
    return typeof credential.authorizationCode === 'string' && credential.authorizationCode ? credential.authorizationCode : null;
  } catch (error) {
    const code = (error as { code?: string } | null)?.code;
    return code === 'ERR_REQUEST_CANCELED' || code === 'ERR_CANCELED' ? APPLE_REVOKE_CANCELLED : null;
  }
}
