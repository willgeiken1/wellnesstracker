import { useEffect, useRef, useState } from 'react';
import { TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { Button, KitText, Tappable } from '@/components/kit';
import { useAuth } from '@/auth/provider';
import { checkCurrentPassword, endSide, saveSignedInPassword, signsInWithEmail, type PasswordProblem } from '@/features/onboarding/password';
import { ErrorLine, Lede, PASSWORD_MIN, RuleLine, SecretField, type InputRef } from '@/features/onboarding/password-parts';
import { useBotCheck } from '@/features/onboarding/bot-check-panel';
import { showToast } from '@/features/shell/toast';
import { t, type MessageKey } from '@/i18n/en';
import { SetPage } from './ui';

/**
 * Settings > Account and sync > Password (mockup v41 `settings-password`), for an account that signs in with email.
 * The current password is checked on a side sign-in client, then the new one is saved with this phone's own session,
 * so this phone stays signed in; Supabase signs the account's other devices out, and they ask for the new password.
 * Forgot your current password opens the reset sheet on the account's email.
 */
export function PasswordPage() {
  const auth = useAuth();
  const email = auth.session?.user.email ?? '', userId = auth.session?.user.id ?? '';
  const [current, setCurrent] = useState(''), [next, setNext] = useState('');
  const [error, setError] = useState<MessageKey | null>(null), [busy, setBusy] = useState(false);
  const nextInput = useRef<InputRef>(null);
  const alive = useRef(true);
  // The bot check before the current password is checked (mockup v44).
  const check = useBotCheck();
  const [side] = useState(() => auth.passwordClient?.() ?? null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; void endSide(side); }; }, [side]);
  const ready = !!current && next.length >= PASSWORD_MIN;
  const edit = (set: (v: string) => void) => (v: string) => { set(v); if (error) setError(null); };
  const change = async () => {
    if (busy || !ready) return;
    if (next === current) { setError('passwordSame'); return; }
    if (!auth.updatePassword) { setError('accountsUnavailable'); return; }
    setBusy(true); setError(null);
    // The sign-in this change started under: a sign-out, a switch, or out and back in as the same account stops the save.
    const started = auth.authTurn?.(), update = auth.updatePassword;
    let problem: PasswordProblem | null = await checkCurrentPassword(side, email, current);
    if (!problem) problem = await saveSignedInPassword({ update: (password, id) => update(password, id, started), side, userId, email, password: next,
      fresh: () => checkCurrentPassword(side, email, current, true), signInAgain: (address, password) => auth.signInAgainAs ? auth.signInAgainAs(address, password, userId, started) : Promise.resolve('authFailed'), isSignedInAs: id => auth.isSignedInAs?.(id, started) ?? false }, 'passwordChangeFailed');
    if (!alive.current) return;
    setBusy(false);
    if (problem) { setError(problem); return; }
    setCurrent(''); setNext('');
    router.back();
    showToast(t('passwordChanged'));
  };
  // Only an account that signs in with email has a password here (Account and sync shows the row only then).
  if (!auth.session || !signsInWithEmail(auth.session.user)) return <SetPage back={t('settingsAccountBack')} title={t('passwordTitle')} testID="settings-password">{null}</SetPage>;
  return <SetPage back={t('settingsAccountBack')} title={t('passwordTitle')} testID="settings-password">
    <View style={{ gap: 10 }}>
      <View style={{ marginTop: 4, marginHorizontal: 4, marginBottom: -2 }}><Lede text="passwordLede" email={email} /></View>
      {/* The account's email beside the passwords, so iOS fills and saves them under it. */}
      <TextInput value={email} editable={false} textContentType="username" autoComplete="username" accessible={false} importantForAccessibility="no"
        pointerEvents="none" style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }} />
      <SecretField testID="password-current" kind="current" label={t('passwordCurrent')} value={current} onChange={edit(setCurrent)} disabled={busy}
        returnKeyType="next" onSubmit={() => nextInput.current?.focus()} />
      <SecretField testID="password-new" kind="new" label={t('resetNewLabel')} placeholder={t('obaPasswordPlaceholder')} value={next} onChange={edit(setNext)}
        disabled={busy} inputRef={nextInput} onSubmit={() => { void change(); }} />
      <RuleLine ok={next.length >= PASSWORD_MIN} />
      <ErrorLine text={error ? t(error) : null} />
      {check.asking ? null : <Button testID="password-change" full label={t(busy ? 'passwordChanging' : 'passwordChange')} busy={busy} disabled={!ready}
        onPress={() => { void change(); }} style={{ marginTop: 10 }} />}
      {check.panel}
      <Tappable dim="text" testID="password-forgot" accessibilityRole="button" onPress={() => router.push('/settings/password-reset' as never)}
        style={{ alignSelf: 'center', minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 }}>
        <KitText weight={600} size={15} color="accent">{t('passwordForgot')}</KitText>
      </Tappable>
      <KitText weight={500} size={12.5} lineHeight={1.45} color="text-muted" style={{ textAlign: 'center', marginTop: 2, marginHorizontal: 4 }}>{t('passwordFoot')}</KitText>
    </View>
  </SetPage>;
}
