import { FoodAiRuntime } from '../features/food/ai/runtime';
import { AI_FEATURES_ENABLED } from '../features/ai-launch';
import { TelemetryRuntime } from '../telemetry/runtime';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { router, Stack, ThemeProvider as NavigationThemeProvider, DarkTheme, DefaultTheme, type ErrorBoundaryProps } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { Lexend_300Light } from '@expo-google-fonts/lexend/300Light';
import { Lexend_500Medium } from '@expo-google-fonts/lexend/500Medium';
import { PlusJakartaSans_500Medium } from '@expo-google-fonts/plus-jakarta-sans/500Medium';
import { PlusJakartaSans_600SemiBold } from '@expo-google-fonts/plus-jakarta-sans/600SemiBold';
import { PlusJakartaSans_700Bold } from '@expo-google-fonts/plus-jakarta-sans/700Bold';
import { PlusJakartaSans_800ExtraBold } from '@expo-google-fonts/plus-jakarta-sans/800ExtraBold';
import * as SplashScreen from 'expo-splash-screen';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { configureTileToast } from '@/features/tiles/store';
import { onTilesNeeded } from '@/features/tiles/registry';
import { ROOT_ROUTES, routeOptions } from '@/features/navigation/presentation';
import { sheetScreenLayout } from '@/features/navigation/sheet-frame';
// Every page's tiles register at startup, so each page and Home's tray can draw any of them on first open.
import '@/features/food/tiles';
import '@/features/progress/tiles';
import '@/features/workout/tiles';
// Routine check-ins live in the Routines tab's own tables: this lets Settings › Delete a date range remove them.
import '@/features/routines/range-delete';
import { registerHomeTiles } from '@/features/home/tiles/register';
import { showToast } from '@/features/shell/toast';
import { ThemeProvider, useTheme } from '@/design/theme-provider';
import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { AuthProvider, useAuth } from '../auth/provider';
import { useSyncPullRevision, useSyncState } from '../core/sync-state';
import { SyncedPicksSeed } from '@/features/settings/synced-picks-seed';
import { LocalDataRecovery } from '../auth/screens';
import { setAndroidCopy, t } from '@/i18n/en';
import { OnboardingDraftProvider } from '../features/onboarding/screen';
import { PrivacyCover } from '@/features/privacy-lock/cover';
import { useWorkoutLiveActivity } from '@/features/workout/live-activity';
import { LeftOpenPrompt } from '@/features/workout/left-open-prompt';
import { SaveChoicePrompt } from '@/features/save-choice/prompt';
import { ReminderSync } from '@/features/reminders/sync';
import { LaunchOverlay } from '@/features/onboarding/launch';
import { CrashScreen } from '@/features/shell/crash-screen';

import { LegacyImportPrompt, SharedImportEntry } from '../features/importer/screen';
void SplashScreen.preventAutoHideAsync();
// Android has no Apple Health in v1, so its copy names only Oura.
setAndroidCopy(Platform.OS === 'android');
// The tile grid's removes and resets use the shell's toast, with Undo.
configureTileToast((message, action) => showToast(message, { color: 'accent', action }));
registerHomeTiles();
// Routines' tiles load with their tab (they draw with Skia); a Routines tile placed on another tab builds them first.
// eslint-disable-next-line @typescript-eslint/no-require-imports
onTilesNeeded('routines', () => { require('@/features/routines/tiles'); });
/** Names VoiceOver reads for screens whose own bar is hidden. */
const TITLES: Record<string, () => { title: string }> = { 'food/log': () => ({ title: t('foodLog') }), score: () => ({ title: t('scoreTitle') }), sleep: () => ({ title: t('sleepTitle') }) };
export function NavigationShell({ access = false, signedIn = false }: {access?: boolean;signedIn?:boolean}) {
  const { colors, mode, reduceMotion, motion } = useTheme();
  const base = mode === 'dark' ? DarkTheme : DefaultTheme;
  return <NavigationThemeProvider value={{ ...base, colors: { ...base.colors, primary: colors.accent,
    background: colors.bg, card: colors.surface, text: colors.text, border: colors['surface-2'], notification: colors.accent } }}>
    <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
    {/* Full-screen modals (the workout logger) take the status bar from their own screen, not from the component
        above, so the style is also set per screen. Without it a dark theme showed dark clock text on a dark page. */}
    <Stack screenLayout={sheetScreenLayout} screenOptions={{ statusBarStyle: mode === 'dark' ? 'light' : 'dark', headerTintColor: colors.text, headerStyle: { backgroundColor: colors.surface },
      contentStyle: { backgroundColor: colors.bg }, animation: reduceMotion ? 'none' : 'default', animationDuration: motion.sheet }}>
      <Stack.Protected guard={!access}>
        <Stack.Screen name="auth" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={access}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="dev/sample-data" options={{ headerShown: false }} />
      <Stack.Screen name="dev/logger-fixture" options={{ headerShown: false, presentation: 'fullScreenModal' }} />
      {/* Every screen and sheet that opens over the tabs, set before it opens: the design's pushes slide in from the right
          (the workout logger too) and its sheets rise with a grabber, large ones just short of the top, medium ones at
          their own height. Training's and Food's sheets sit here so they open the same way over a tab or a workout. */}
      {Object.keys(ROOT_ROUTES).map(name => <Stack.Screen key={name} name={name} options={routeOptions(name, TITLES[name]?.())} />)}
      <Stack.Screen name="paywall" options={{ headerShown: false, presentation: 'modal' }} />
      </Stack.Protected>
      <Stack.Screen name="import" options={{ title: t('importTitle') }} />
      <Stack.Protected guard={!signedIn}><Stack.Screen name="sign-in" options={{ headerShown: false }} /></Stack.Protected>
      <Stack.Screen name="onboarding" options={{ headerShown: false }} />
    </Stack>
  </NavigationThemeProvider>;
}
/** Keeps the workout on the Lock Screen and in the Dynamic Island in step from launch, and saves what its buttons did. */
function WorkoutLiveActivity() { useWorkoutLiveActivity(); return null; }
/** Resumes an interrupted first setup (including email confirmation on restart) once a pull has come down. Its own small
 * part: every finished sync counts here, and Application above it would otherwise redraw the whole app each time. */
function ResumeSetup() {
  const auth = useAuth(), pullRevision = useSyncPullRevision();
  useEffect(()=>{
    if(auth.ready&&auth.session&&auth.repository&&auth.initialPullComplete&&auth.repository.list('profile').length===0)router.replace('/onboarding');
  },[auth.ready,auth.session,auth.repository,auth.initialPullComplete,pullRevision]);
  return null;
}
/** Sends this phone's look picks and Home map choices to the account once its first pull since launch has finished. */
function SyncedPicks() {
  const auth = useAuth(), pullRevision = useSyncPullRevision();
  return <SyncedPicksSeed repository={auth.repository} pulled={!!auth.session && !!auth.initialPullComplete} pullRevision={pullRevision} />;
}
/** A workout left open: Insight asks what to do with it, once a sync under way has brought down what other phones did. */
function LeftOpenQuestion({ access }: { access: boolean }) {
  const auth = useAuth(), { syncStatus } = useSyncState();
  return <LeftOpenPrompt repository={auth.repository} access={access} syncing={syncStatus === 'syncing'} />;
}
/** Asks whether Routines may be saved to the account, once the first sync after opening has said what the account holds. */
function SaveQuestion() {
  const auth = useAuth();
  return <SaveChoicePrompt repository={auth.session && !auth.demo ? auth.repository : null} pulled={!!auth.initialPullComplete} />;
}
function Application() {
  const auth = useAuth();
  return <ThemeProvider key={auth.session?.user.id ?? (auth.demo ? 'demo' : 'guest')} repository={auth.repository}>
    {auth.recovery!=='boot-error' && auth.configError && <ThemedText accessibilityRole="alert">{auth.configError}</ThemedText>}
    <ResumeSetup />
    <LocalDataRecovery />
    <LegacyImportPrompt />
    <SharedImportEntry />
    {AI_FEATURES_ENABLED && <FoodAiRuntime repo={auth.ready ? auth.repository : null} />}
    <TelemetryRuntime userId={auth.session?.user.id} />
    {auth.demoTransferError&&<><ThemedText accessibilityRole="alert">{t('demoTransferFailed')}</ThemedText><Button label={t('tryAgain')} onPress={()=>auth.retryDemoTransfer?.()}/></>}
    {auth.ready && <NavigationShell access={!!auth.session || auth.demo || auth.guest === true || auth.phoneOnly === true} signedIn={!!auth.session} />}
    {auth.ready && <WorkoutLiveActivity />}
    {auth.ready && <SyncedPicks />}
    {/* Keeps the reminders on the phone in step with what they depend on. Reads what iOS allows; never asks. */}
    {auth.ready && <ReminderSync repository={auth.repository} />}
    {auth.ready && <LeftOpenQuestion access={!!auth.session || auth.demo || auth.guest === true || auth.phoneOnly === true} />}
    {auth.ready && <SaveQuestion />}
    {auth.ready && <PrivacyCover access={!!auth.session || auth.demo || auth.guest === true || auth.phoneOnly === true} />}
  </ThemeProvider>;
}
/** Anything that throws while the app draws lands here instead of a white screen: a calm message, Try again, and a restart
 * where the build can. Each tile also catches its own failures (features/tiles/tile-frame.tsx). */
export function ErrorBoundary(props: ErrorBoundaryProps) { return <CrashScreen {...props} />; }
export default function RootLayout() {
  const [loaded, error] = useFonts({ Lexend_300Light, Lexend_500Medium, PlusJakartaSans_500Medium, PlusJakartaSans_600SemiBold, PlusJakartaSans_700Bold, PlusJakartaSans_800ExtraBold });
  useEffect(() => { if (loaded || error) void SplashScreen.hideAsync(); }, [loaded, error]);
  if (!loaded && !error) return null;
  return <GestureHandlerRootView style={{ flex: 1 }}><OnboardingDraftProvider><AuthProvider>{error && <ThemeProvider><ThemedText accessibilityRole="alert">{t('fontError')}</ThemedText></ThemeProvider>}<Application /></AuthProvider></OnboardingDraftProvider><LaunchOverlay /></GestureHandlerRootView>;
}
