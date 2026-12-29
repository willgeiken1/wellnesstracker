import { useEffect, useRef, useState, type ComponentRef, type ReactNode, type RefObject } from 'react';
import { ActivityIndicator, TextInput, View, type ReturnKeyTypeOptions, type ScrollView } from 'react-native';
import { router } from 'expo-router';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Button, KIT, KitText, Sheet, SheetHeader, TextField, font, useKit } from '@/components/kit';
import { Icon } from '@/components/icon';
import { Tappable } from '@/components/tappable';
import { showToast } from '@/features/shell/toast';
import { useAuth } from '../../auth/provider';
import { RESET_RESEND_WAIT_S, endSide, saveResetPassword, saveSignedInPassword, sendResetCode, verifyResetCode, type PasswordProblem } from './password';
import { t, type MessageKey } from '../../i18n/en';
import { useBotCheck, useShowBotCheck } from './bot-check-panel';

/* The parts of email sign-in, password reset and password change (mockup v41, pages/signin.js): a password field with
 * an optional eye, the 8-character rule, an error line, the six code boxes and the reset steps themselves. */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** A text field's instance, for focusing it. */
export type InputRef = ComponentRef<typeof TextInput>;
export const PASSWORD_MIN = 8;
const fill = (key: MessageKey, vars: Record<string, string>) => t(key).replace(/\{(\w+)\}/g, (m, n: string) => vars[n] ?? m);

/** Copy with `{email}` set in the text colour and weight 600, as the mockup's `.lede b`. */
export function Lede({ text, email, testID }: { text: MessageKey; email?: string; testID?: string }) {
  const [before, after] = t(text).split('{email}');
  return <KitText testID={testID} weight={500} size={15} lineHeight={1.45} color="text-muted" style={{ marginBottom: 8 }}>
    {before}{email !== undefined && after !== undefined ? <><KitText weight={600} size={15} color="text">{email}</KitText>{after}</> : null}
  </KitText>;
}

/** The step's large title (`.bigt`). */
export function BigTitle({ children }: { children: string }) {
  return <KitText weight={700} size={30} lineHeight={1.1} tracking={-0.03} accessibilityRole="header" style={{ marginTop: 2 }}>{children}</KitText>;
}

/** A problem under the fields (`.err`): the info icon and the text in the danger colour, read out as it appears. */
export function ErrorLine({ text, testID = 'auth-error' }: { text: string | null; testID?: string }) {
  const k = useKit();
  if (!text) return null;
  return <View testID={testID} accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginHorizontal: 2 }}>
    <View style={{ marginTop: 2 }}><Icon name="info" size={16} color={k.c.danger} /></View>
    <KitText weight={500} size={14} lineHeight={1.4} color="danger" style={{ flex: 1 }}>{text}</KitText>
  </View>;
}

/**
 * A password field in the kit's field look. `current` is a sign-in or current password (iOS fills it from saved
 * passwords); `new` asks iOS for a strong password (8 or more characters) and has an eye that shows or hides it.
 */
export function SecretField({ label, value, onChange, kind, placeholder, inputRef, onSubmit, returnKeyType = 'go', disabled = false, testID }: {
  label: string; value: string; onChange: (v: string) => void; kind: 'current' | 'new'; placeholder?: string;
  inputRef?: RefObject<InputRef | null>; onSubmit?: () => void; returnKeyType?: ReturnKeyTypeOptions; disabled?: boolean; testID?: string;
}) {
  const k = useKit();
  const [focused, setFocused] = useState(false), [shown, setShown] = useState(false);
  const isNew = kind === 'new';
  return <View testID={testID} style={{ backgroundColor: k.cardBg, borderRadius: KIT.radius.field, paddingVertical: 10, paddingHorizontal: 14,
    boxShadow: focused ? `0px 0px 0px 1.5px ${k.c.accent}` : k.cardEdge }}>
    <KitText weight={600} size={12} color="text-muted">{label}</KitText>
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <TextInput ref={inputRef} testID={testID ? `${testID}-input` : undefined} accessibilityLabel={label} value={value} onChangeText={onChange} editable={!disabled}
        placeholder={placeholder} secureTextEntry={!shown} autoCapitalize="none" autoCorrect={false} spellCheck={false}
        autoComplete={isNew ? 'new-password' : 'current-password'} textContentType={isNew ? 'newPassword' : 'password'}
        passwordRules={isNew ? `minlength: ${PASSWORD_MIN};` : undefined}
        returnKeyType={returnKeyType} submitBehavior={returnKeyType === 'next' ? 'submit' : 'blurAndSubmit'} onSubmitEditing={onSubmit}
        allowFontScaling maxFontSizeMultiplier={0} placeholderTextColor={k.tint(k.c['text-muted'], 0.78)} selectionColor={k.c.accent} cursorColor={k.c.accent}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        style={[font(600, 17), { flex: 1, minWidth: 0, color: k.c.text, paddingTop: 2, paddingBottom: 0, paddingHorizontal: 0, minHeight: 24 }]} />
      {isNew ? <Tappable dim="text" testID={testID ? `${testID}-eye` : undefined} accessibilityRole="button" accessibilityLabel={t(shown ? 'passwordHide' : 'passwordShow')}
        accessibilityState={{ selected: shown }} onPress={() => setShown(s => !s)}
        style={{ width: 44, height: 36, marginVertical: -6, marginRight: -12, borderRadius: 10, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={shown ? 'eye-off' : 'eye'} size={20} color={k.c['text-muted']} />
      </Tappable> : null}
    </View>
  </View>;
}

/** The rule under a new password (`.pw-rule`): a ring that turns into a green check at 8 characters. */
export function RuleLine({ ok }: { ok: boolean }) {
  const k = useKit();
  return <View testID="password-rule" accessibilityLabel={t('passwordRule')} accessibilityState={{ checked: ok }}
    style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2, marginHorizontal: 4 }}>
    <View style={{ width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center',
      backgroundColor: ok ? k.c.success : 'transparent', boxShadow: ok ? undefined : `inset 0px 0px 0px 1.5px ${k.c.ghost}` }}>
      {ok ? <Icon name="check" size={12} color={k.c['on-accent']} /> : null}
    </View>
    <KitText weight={500} size={14} lineHeight={1.3} color={ok ? 'text' : 'text-muted'}>{t('passwordRule')}</KitText>
  </View>;
}

/**
 * Six boxes over one real field (`.pw-code`). The field is a one-time code field, so iOS offers the code from Mail or
 * Messages above the keyboard; it takes digits only. The box the next digit goes in is ringed while the field has focus.
 * The field has no length limit of its own, so a pasted "123 456" keeps all six digits: the limit applies after the
 * spaces are taken out.
 */
export function CodeBoxes({ value, onChange, bad, busy, inputRef }: { value: string; onChange: (v: string) => void; bad: boolean; busy: boolean; inputRef: RefObject<InputRef | null> }) {
  const k = useKit();
  const [focused, setFocused] = useState(false);
  const at = Math.min(value.length, 5);
  return <View style={{ marginTop: 2 }}>
    <View style={{ flexDirection: 'row', gap: 8, opacity: busy ? 0.55 : 1 }} accessible={false} importantForAccessibility="no-hide-descendants">
      {[0, 1, 2, 3, 4, 5].map(i => <View key={i} style={{ flex: 1, height: 58, borderRadius: 14, backgroundColor: k.cardBg, alignItems: 'center', justifyContent: 'center',
        boxShadow: bad ? `0px 0px 0px 1.5px ${k.c.danger}` : focused && i === at ? `0px 0px 0px 1.5px ${k.c.accent}` : k.dark ? undefined : k.cardEdge }}>
        <KitText weight={700} size={26} tracking={-0.02} numeric>{value[i] ?? ''}</KitText>
      </View>)}
    </View>
    <TextInput ref={inputRef} testID="reset-code" accessibilityLabel={t('resetCodeLabel')} value={value} editable={!busy}
      onChangeText={v => onChange(v.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code"
      caretHidden contextMenuHidden={false} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0.02, color: 'transparent', fontSize: 16 }} />
  </View>;
}

type Step = 'email' | 'code' | 'new';
const minutes = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/**
 * The reset (mockup `resetFlow`): Reset your password (the email, Send code), Check your email (the code, checked as soon
 * as its sixth digit is in) and Choose a new password. It is drawn in whatever sheet opens it, so Reset it on the
 * Continue with email sheet turns that same sheet into the reset and nothing closes and reopens.
 *
 * `from: 'welcome'`, signed out: the new password is saved with the reset's own session, then this phone signs in with it.
 * `from: 'settings'`, signed in and `locked` to the account's email: it is saved with this phone's session, which stays
 * signed in, then the sheet and the Password screen close.
 */
export function ResetSheet({ email: start = '', locked = false, from, onBack, onSignInFailed, side: given }: {
  email?: string; locked?: boolean; from: 'welcome' | 'settings';
  /** Step 1's left button goes back (to the sign-in it came from) instead of closing, with the email typed so far. */
  onBack?: (email: string) => void;
  /** The password was saved but signing in with it did not work: back to sign-in, with the email. */
  onSignInFailed?: (email: string) => void;
  /** The side sign-in client, for tests; the auth provider's otherwise. */
  side?: SupabaseClient | null;
}) {
  const auth = useAuth();
  const side = useRef<SupabaseClient | null | undefined>(given);
  const client = () => { if (side.current === undefined) side.current = auth.passwordClient?.() ?? null; return side.current; };
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState(start), [code, setCode] = useState(''), [password, setPassword] = useState('');
  const [error, setError] = useState<MessageKey | null>(null), [busy, setBusy] = useState(false), [secs, setSecs] = useState(0);
  const sentAt = useRef(0), sentTo = useRef(''), alive = useRef(true), saved = useRef(false);
  // Each code check is numbered; leaving the step makes any check still running stale, so its answer can't move the
  // reset on (a code for one email must never open the new password step under another).
  const run = useRef(0), lastCheck = useRef(0);
  const codeInput = useRef<InputRef>(null), newInput = useRef<InputRef>(null);
  // The bot check before a reset email and before signing in with the new password (mockup v44).
  const check = useBotCheck(), sending = useRef(false), scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  // From Settings, the account the reset was opened for. Everything it saves is for this account, even if the phone
  // switches account while the sheet is open.
  const owner = useRef(auth.session?.user.id ?? '');
  // The sign-in the sheet opened under: a sign-out, a switch, or out and back in as the same account stops the save.
  const turn = useRef(auth.authTurn?.());
  useShowBotCheck(check.asking, scroll);
  // Leaving the reset before a password is saved ends the session the code opened.
  useEffect(() => { alive.current = true; return () => { alive.current = false; if (!saved.current) void endSide(side.current ?? null); }; }, []);
  useEffect(() => {
    if (secs <= 0) return;
    const id = setInterval(() => setSecs(s => Math.max(0, s - 1)), 1000);
    return () => clearInterval(id);
  }, [secs > 0]); // eslint-disable-line react-hooks/exhaustive-deps -- one timer per countdown, not one per second
  // Each step puts the cursor in its field, as the mockup does (the email field focuses itself).
  useEffect(() => {
    const field = step === 'code' ? codeInput : step === 'new' ? newInput : null;
    const id = setTimeout(() => field?.current?.focus(), 60);
    return () => clearTimeout(id);
  }, [step]);
  const go = (next: Step) => { run.current++; setBusy(false); setError(null); setCode(''); setStep(next); };
  const send = async (again = false) => {
    if (busy) return;
    if (!EMAIL_RE.test(email.trim())) { setError('invalidEmail'); return; }
    // Back to the same email while its code is still fresh: that code is on its way, so go straight back to it.
    if (!again && secs > 0 && sentTo.current === email.trim().toLowerCase()) { setError(null); setCode(''); setStep('code'); return; }
    if (sending.current) return;
    sending.current = true; setBusy(!again); setError(null);
    const problem = await sendResetCode(client(), email.trim());
    sending.current = false;
    if (!alive.current) return;
    setBusy(false);
    if (problem) { setError(problem); return; }
    sentAt.current = Date.now(); sentTo.current = email.trim().toLowerCase(); setSecs(RESET_RESEND_WAIT_S); setCode('');
    if (again) showToast(fill('resetSentAgain', { email: email.trim() })); else setStep('code');
  };
  const verify = async (value: string) => {
    const mine = ++run.current; lastCheck.current = mine;
    setBusy(true); setError(null);
    const problem = await verifyResetCode(client(), email.trim(), value, sentAt.current);
    // Closed or left while the code was checked: drop the answer, and end the session it opened unless a newer check
    // has started since.
    if (!alive.current || mine !== run.current) { if (!problem && lastCheck.current === mine) void endSide(client()); return; }
    setBusy(false);
    if (problem) { setCode(''); setError(problem); if (problem === 'resetCodeExpired') setSecs(0); setTimeout(() => codeInput.current?.focus(), 60); return; }
    go('new');
  };
  const typeCode = (value: string) => { setCode(value); if (error) setError(null); if (value.length === 6 && !busy) void verify(value); };
  const save = async () => {
    if (busy || password.length < PASSWORD_MIN) return;
    setBusy(true); setError(null);
    let problem: PasswordProblem | null;
    if (from === 'settings') {
      problem = auth.updatePassword
        ? await saveSignedInPassword({ update: (next, userId) => auth.updatePassword!(next, userId, turn.current), side: client(), userId: owner.current, email: email.trim(), password, proven: true,
          fresh: async () => null, signInAgain: (address, next) => auth.signInAgainAs ? auth.signInAgainAs(address, next, owner.current, turn.current) : Promise.resolve('authFailed'), isSignedInAs: userId => auth.isSignedInAs?.(userId, turn.current) ?? false }, 'resetSaveFailed')
        : 'accountsUnavailable';
    } else problem = await saveResetPassword(client(), password, email.trim());
    if (!alive.current) return;
    if (problem) { setBusy(false); setError(problem); return; }
    saved.current = true;
    if (from === 'settings') { router.dismiss(2); showToast(t('passwordChanged')); return; }
    const failed = await auth.signIn(email.trim(), password);
    // Signing in closes the sign-in screens, often before this resolves, so the toast goes up first.
    if (!failed) showToast(t('resetDoneSignedIn'));
    if (!alive.current) return;
    setBusy(false); setPassword('');
    if (failed) onSignInFailed?.(email.trim());
  };
  const leaveLabel = onBack ? t('kitBack') : t('kitCancel');
  let header: ReactNode, body: ReactNode;
  if (step === 'email') {
    header = <SheetHeader testID="reset-head" left={leaveLabel} onLeft={onBack ? () => onBack(email) : undefined} />;
    body = <>
      <BigTitle>{t('resetTitle')}</BigTitle>
      {locked ? <Lede text="resetLedeLocked" email={email} /> : <>
        <Lede text="resetLede" />
        <TextField testID="reset-email" label={t('obaEmailLabel')} placeholder={t('obaEmailPlaceholder')} value={email} editable={!busy}
          onChangeText={v => { setEmail(v); if (error) setError(null); }} autoFocus keyboardType="email-address" autoComplete="email" textContentType="emailAddress"
          autoCapitalize="none" autoCorrect={false} returnKeyType="send" onSubmitEditing={() => { void send(); }} />
      </>}
      <ErrorLine text={error ? t(error) : null} />
      {check.asking ? null : <Button testID="reset-send" full label={t(busy ? 'resetSending' : 'resetSend')} busy={busy} onPress={() => { void send(); }} style={{ marginTop: 8 }} />}
      {check.panel}
    </>;
  } else if (step === 'code') {
    header = <SheetHeader testID="reset-head" left={t('kitBack')} onLeft={() => go('email')} />;
    body = <>
      <BigTitle>{t('resetCodeTitle')}</BigTitle>
      <Lede text="resetCodeLede" email={email.trim()} />
      <CodeBoxes value={code} onChange={typeCode} bad={!!error && error !== 'resetSendFailed' && error !== 'resetCheckFailed'} busy={busy} inputRef={codeInput} />
      {busy ? <View testID="reset-checking" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2, marginHorizontal: 2 }}>
        <ActivityIndicator size="small" /><KitText weight={500} size={14} color="text-muted">{t('resetChecking')}</KitText>
      </View> : null}
      <ErrorLine text={error ? t(error) : null} />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginTop: 6, marginHorizontal: 2 }}>
        <Tappable dim="text" testID="reset-again" accessibilityRole="button" disabled={secs > 0 || busy} accessibilityState={{ disabled: secs > 0 || busy }}
          onPress={() => { void send(true); }} style={{ minHeight: 44, justifyContent: 'center' }}>
          <KitText weight={secs > 0 ? 500 : 600} size={14} numeric color={secs > 0 ? 'text-muted' : 'accent'}>
            {secs > 0 ? fill('resetAgainIn', { time: minutes(secs) }) : t('resetAgain')}
          </KitText>
        </Tappable>
        {locked ? null : <Tappable dim="text" testID="reset-other-email" accessibilityRole="button" onPress={() => go('email')} style={{ minHeight: 44, justifyContent: 'center' }}>
          <KitText weight={600} size={14} color="accent">{t('resetOtherEmail')}</KitText>
        </Tappable>}
      </View>
      {check.panel}
    </>;
  } else {
    header = <SheetHeader testID="reset-head" />;
    body = <>
      <BigTitle>{t('resetNewTitle')}</BigTitle>
      <Lede text="resetNewLede" />
      {/* The account's email beside the new password, so iOS saves the password under it. */}
      <TextInput value={email.trim()} editable={false} textContentType="username" autoComplete="username" accessible={false} importantForAccessibility="no"
        pointerEvents="none" style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }} />
      <SecretField testID="reset-new" label={t('resetNewLabel')} kind="new" placeholder={t('obaPasswordPlaceholder')} value={password} disabled={busy}
        onChange={v => { setPassword(v); if (error) setError(null); }} inputRef={newInput} onSubmit={() => { void save(); }} />
      <RuleLine ok={password.length >= PASSWORD_MIN} />
      <ErrorLine text={error ? t(error) : null} />
      {check.asking ? null : <Button testID="reset-save" full label={t(busy ? 'resetSaving' : 'resetSave')} busy={busy} disabled={password.length < PASSWORD_MIN}
        onPress={() => { void save(); }} style={{ marginTop: 8 }} />}
      {check.panel}
    </>;
  }
  return <Sheet testID={`reset-step-${step}`} header={header} gap={10} scrollRef={scroll}>{body}</Sheet>;
}
