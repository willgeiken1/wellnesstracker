import { useEffect } from 'react';
import { View } from 'react-native';
import * as SplashScreen from 'expo-splash-screen';
import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { useKit } from '@/components/kit-style';
import { KitText } from '@/components/themed-text';
import { ThemeProvider } from '@/design/theme-provider';
import { t } from '@/i18n/en';
import { reportCrash } from '@/telemetry/sdk';

/* What the app shows when something below the app root throws while it draws (expo-router's ErrorBoundary in
   app/_layout.tsx), in place of a white screen or a closed app. It names no cause and shows no error text: the error may
   hold row values. The error goes to crash reports only while that switch is on, through the same scrubbing as every
   crash report (telemetry/sdk.ts); the phone-only build sends nothing. */

type Updates = { isEnabled?: boolean; reloadAsync?: () => Promise<void> };
// eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded lazily so a build without the module still shows this screen.
function loadUpdates(): Updates | null { try { return require('expo-updates') as Updates; } catch { return null; } }

/** A restart that loads the app again from the start, where the build takes over-the-air updates. Null where it can't. */
export function restartApp(updates: Updates | null = loadUpdates()): (() => void) | null {
  if (!updates?.isEnabled || typeof updates.reloadAsync !== 'function') return null;
  const reload = updates.reloadAsync;
  return () => { void reload().catch(() => { /* Try again is still there. */ }); };
}

export function CrashScreen({ error, retry, restart = restartApp() }: { error: Error; retry: () => Promise<void>; restart?: (() => void) | null }) {
  useEffect(() => { try { reportCrash(error); } catch { /* reporting never adds a second failure */ } }, [error]);
  // A failure before the first screen drew would otherwise leave the splash screen up.
  useEffect(() => { void SplashScreen.hideAsync().catch(() => {}); }, []);
  return <ThemeProvider><CrashBody retry={retry} restart={restart} /></ThemeProvider>;
}

function CrashBody({ retry, restart }: { retry: () => Promise<void>; restart: (() => void) | null }) {
  const k = useKit();
  return <View testID="crash-screen" style={{ flex: 1, backgroundColor: k.c.bg, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, gap: 10 }}>
    <View style={{ width: 52, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: k.tint(k.c.accent, 0.14), marginBottom: 6 }}>
      <Icon name="info" size={26} color={k.c.accent} />
    </View>
    <KitText weight={700} size={20} tracking={-0.02} accessibilityRole="header" style={{ textAlign: 'center' }}>{t('crashTitle')}</KitText>
    <KitText weight={500} size={15} lineHeight={1.45} color="text-muted" style={{ textAlign: 'center', maxWidth: 300 }}>{t('crashBody')}</KitText>
    <View style={{ marginTop: 14, gap: 10, width: '100%', maxWidth: 320 }}>
      <Button testID="crash-try-again" label={t('tryAgain')} full onPress={() => { void retry().catch(() => {}); }} />
      {restart ? <Button testID="crash-restart" label={t('crashRestart')} variant="secondary" full onPress={restart} /> : null}
    </View>
  </View>;
}
