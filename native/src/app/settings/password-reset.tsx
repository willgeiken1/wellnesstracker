import { useAuth } from '@/auth/provider';
import { signsInWithEmail } from '@/features/onboarding/password';
import { ResetSheet } from '@/features/onboarding/password-parts';

/** Settings > Account and sync > Password > Forgot your current password: the reset, on the signed-in account's email.
 *  Only an account that signs in with email has a password to reset here. */
export default function PasswordResetSheet() {
  const auth = useAuth();
  if (!auth.session || !signsInWithEmail(auth.session.user)) return null;
  return <ResetSheet email={auth.session.user.email ?? ''} locked from="settings" />;
}
