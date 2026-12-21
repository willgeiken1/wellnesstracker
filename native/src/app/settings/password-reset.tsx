import { useAuth } from '@/auth/provider';
import { ResetSheet } from '@/features/onboarding/password-parts';

/** Settings > Account and sync > Password > Forgot your current password: the reset, on the signed-in account's email. */
export default function PasswordResetSheet() {
  const auth = useAuth();
  return <ResetSheet email={auth.session?.user.email ?? ''} locked from="settings" />;
}
