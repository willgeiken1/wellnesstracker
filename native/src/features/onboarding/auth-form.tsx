import { useEffect, useRef, useState, type ComponentRef } from 'react';
import type { ScrollView } from 'react-native';
import { router } from 'expo-router';
import { Button, KitText, Sheet, SheetHeader, TextField } from '@/components/kit';
import { useAuth } from '../../auth/provider';
import { t, type MessageKey } from '../../i18n/en';
import { ageOn } from './model';
import { Field, PreferenceFields, type FieldInput } from './fields';
import { useDevicePreferences } from './device-preferences';
import { Group, Heading, Notice, PrimaryButton, Shell } from './parts';
import { BigTitle, ErrorLine, ResetSheet, SecretField, type InputRef } from './password-parts';
import { useBotCheck, useShowBotCheck } from './bot-check-panel';

// Answers the auth provider gives that the form shows as they are; anything else is the general sign-in problem.
const SHOWN: readonly string[] = ['authUnavailable', 'confirmEmail', 'invalidProfile', 'demoCarryUnavailable', 'botCheckFailed', 'botCheckCancelled'];

// Problems the person fixes by typing something else. Everything else is a failed request, which gets Retry.
const TYPED: readonly MessageKey[] = ['invalidEmail', 'shortPassword', 'requiredPassword', 'passwordMismatch', 'invalidProfile', 'confirmEmail', 'demoCarryUnavailable', 'botCheckCancelled'];

/**
 * Email and password for signing in or creating an account. This is the look only: the checks, their order
 * and the calls into the auth provider match the form in src/auth/screens.tsx line for line.
 */
export function AuthForm({ create = false, dob, onCreated, embedded = false, beforeSubmit }: { create?: boolean; dob?: string; onCreated?: () => void; embedded?: boolean; beforeSubmit?: () => boolean }) {
  const auth = useAuth();
  const cancelFlow = auth.cancelAuthFlow;
  useEffect(() => () => cancelFlow?.(), [cancelFlow]);
  const preferences = useDevicePreferences();
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [confirm, setConfirm] = useState('');
  const [error, setError] = useState<MessageKey | null>(null), [busy, setBusy] = useState(false);
  const passwordInput = useRef<FieldInput>(null), confirmInput = useRef<FieldInput>(null);
  const check = useBotCheck();
  const submit = async () => {
    if (busy) return;
    if (beforeSubmit && !beforeSubmit()) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setError('invalidEmail'); return; }
    if (create && password.length < 8) { setError('shortPassword'); return; }
    if (!password) { setError('requiredPassword'); return; }
    if (create && password !== confirm) { setError('passwordMismatch'); return; }
    if (create) { const age = ageOn(dob ?? ''); if (age === null || age < 13) { setError('invalidProfile'); return; } }
    setBusy(true); setError(null);
    try {
      const result = await (create ? auth.createAccount(email.trim(), password, dob) : auth.signIn(email.trim(), password));
      setPassword(''); setConfirm('');
      if (result) setError(SHOWN.includes(result) ? result as MessageKey : 'authFailed');
      else if (create) { if (onCreated) onCreated(); else router.replace('/onboarding'); }
      else { await preferences.save(); }
    } catch { setError('authFailed'); } finally { setBusy(false); }
  };
  const fields = <Group testID="auth-fields" title={embedded ? t('signInDetails') : undefined}>
    {!auth.configured && <Notice testID="auth-unavailable" text={t('accountsUnavailable')} />}
    <Field label={t('email')} value={email} onChange={setEmail} disabled={busy}
      input={{ keyboardType: 'email-address', autoComplete: 'email', textContentType: 'emailAddress', returnKeyType: 'next',
        submitBehavior: 'submit', onSubmitEditing: () => passwordInput.current?.focus() }} />
    <Field ref={passwordInput} label={t('password')} value={password} onChange={setPassword} disabled={busy} helper={create ? t('passwordHelp') : undefined}
      input={{ secureTextEntry: true, autoComplete: create ? 'new-password' : 'current-password', textContentType: create ? 'newPassword' : 'password',
        returnKeyType: create ? 'next' : 'go', submitBehavior: create ? 'submit' : 'blurAndSubmit',
        onSubmitEditing: () => { if (create) confirmInput.current?.focus(); else void submit(); } }} />
    {create && <Field ref={confirmInput} label={t('confirmPassword')} value={confirm} onChange={setConfirm} disabled={busy}
      input={{ secureTextEntry: true, autoComplete: 'new-password', textContentType: 'newPassword', returnKeyType: 'go', onSubmitEditing: () => { void submit(); } }} />}
  </Group>;
  // The password is cleared after a failed request, so Retry puts the cursor back in it instead of resending.
  const notice = error && error !== 'botCheckCancelled' && <Notice testID="auth-error" text={t(error === 'authUnavailable' ? 'accountsUnavailable' : error)} onRetry={TYPED.includes(error) || !auth.configured ? undefined : () => passwordInput.current?.focus()} />;
  const action = <PrimaryButton testID={create ? 'onboarding-create-account' : 'auth-sign-in'} label={t(busy ? 'working' : create ? 'createAccount' : 'signIn')}
    busy={busy} disabled={busy || !auth.configured} onPress={() => { void submit(); }} />;
  const prefs = !create && <PreferenceFields value={preferences.value} disabled={!preferences.loaded} onChange={preferences.onChange} />;
  const shownAction = <>{check.asking ? null : action}{check.panel}</>;
  if (embedded) return <>{fields}{prefs}{notice}{shownAction}</>;
  return <Shell onBack={() => router.replace('/auth')}>
    <Heading title={t(create ? 'createAccount' : 'signIn')} body={create ? undefined : t('signInBody')} />
    {fields}
    {prefs}
    {notice}
    {shownAction}
  </Shell>;
}

/** Typed problems with the email sheet's own fields, checked before anything is sent. */
export function emailProblem(email: string, password: string): MessageKey | null {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return 'invalidEmail';
  if (!password) return 'requiredPassword';
  return null;
}

/**
 * ob-email, the Continue with email sheet: one path for new and returning people. It signs in, or makes the account when
 * there is none (the auth provider's `continueWithEmail`). Once signed in, the sign-in screens close and the app's own
 * check for a new account opens setup. Forgot your password turns this same sheet into the reset (mockup v41): nothing
 * closes and reopens, and its Back comes straight back here with the email kept.
 */
export function EmailSheet() {
  const auth = useAuth();
  const cancelFlow = auth.cancelAuthFlow;
  useEffect(() => () => cancelFlow?.(), [cancelFlow]);
  const [email, setEmail] = useState(''), [password, setPassword] = useState('');
  const [error, setError] = useState<MessageKey | null>(null), [busy, setBusy] = useState(false), [reset, setReset] = useState(false);
  const passwordInput = useRef<InputRef>(null), scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const check = useBotCheck();
  useShowBotCheck(check.asking, scroll);
  const submit = async () => {
    if (busy) return;
    const problem = emailProblem(email, password);
    if (problem) { setError(problem); return; }
    setBusy(true); setError(null);
    try {
      const go = auth.continueWithEmail ?? auth.signIn;
      const result = await go(email.trim(), password);
      setPassword('');
      if (result) setError(SHOWN.includes(result) ? result as MessageKey : 'authFailed');
    } catch { setError('authFailed'); } finally { setBusy(false); }
  };
  if (reset) return <ResetSheet email={email.trim()} from="welcome"
    onBack={typed => { if (typed.trim()) setEmail(typed.trim()); setError(null); setReset(false); }}
    onSignInFailed={typed => { setEmail(typed); setPassword(''); setError('resetDoneSignIn'); setReset(false); }} />;
  return <Sheet testID="email-sheet" header={<SheetHeader />} gap={10} scrollRef={scroll}>
    <BigTitle>{t('obaEmail')}</BigTitle>
    <KitText weight={500} size={15} lineHeight={1.45} color="text-muted" style={{ marginBottom: 8 }}>{t('obaEmailLede')}</KitText>
    <TextField testID="email-sheet-email" label={t('obaEmailLabel')} placeholder={t('obaEmailPlaceholder')} value={email} onChangeText={v => { setEmail(v); if (error) setError(null); }} editable={!busy}
      keyboardType="email-address" autoComplete="email" textContentType="emailAddress" autoCapitalize="none" autoCorrect={false}
      returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => passwordInput.current?.focus()} />
    <SecretField testID="email-sheet-password" kind="current" label={t('obaPasswordLabel')} placeholder={t('obaPasswordPlaceholder')} value={password}
      onChange={v => { setPassword(v); if (error) setError(null); }} disabled={busy} inputRef={passwordInput} onSubmit={() => { void submit(); }} />
    <ErrorLine text={error ? t(error === 'authUnavailable' ? 'accountsUnavailable' : error) : null} />
    {check.asking ? null : <Button testID="email-sheet-continue" full label={t(busy ? 'working' : 'obaContinue')} busy={busy} onPress={() => { void submit(); }} style={{ marginTop: 8 }} />}
    {check.panel}
    <KitText weight={500} size={12.5} lineHeight={1.45} color="text-muted" style={{ textAlign: 'center', marginTop: 6, marginHorizontal: 4 }}>
      {t('obaForgot')}<KitText testID="email-sheet-reset" weight={600} size={12.5} color="accent" accessibilityRole="link" accessibilityHint={t('obaResetHint')}
        onPress={() => { setError(null); setReset(true); }}>{t('obaReset')}</KitText>
    </KitText>
  </Sheet>;
}
