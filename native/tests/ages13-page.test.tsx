import { useState, type PropsWithChildren } from 'react';
import { Text } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { router, Stack } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import type { Session } from '@supabase/supabase-js';
import { NavigationShell } from '../src/app/_layout';
import { AuthContext, type AuthState } from '../src/auth/provider';
import { ThemeProvider } from '../src/design/theme-provider';
import { Onboarding, OnboardingDraftProvider, useBlockSetup } from '../src/features/onboarding/screen';
import { t } from '../src/i18n/en';
import { memoryRepository } from './workout-repository';

// The real page and the app's real routes: Welcome is closed to anyone signed in, so this is where the button can go wrong.
const session = { user: { id: 'synthetic' } } as Session;
/** What the iPhone's "under 13" does on Welcome: it stops setup, then opens the page. */
function PhoneSaysUnder() { const { block } = useBlockSetup(); return <Text onPress={() => { block(); router.replace('/onboarding'); }}>Fixture under 13</Text>; }
function app(start: 'signed in' | 'guest' | 'signed out') {
  function Auth({ children }: PropsWithChildren) {
    const [who, setWho] = useState(start);
    const [repository] = useState(memoryRepository);
    const auth = { configured: true, ready: true, error: null, demo: false, initialPullComplete: true, repository, session: who === 'signed in' ? session : null,
      guest: who === 'guest', exitGuest: () => setWho('signed out'), signOut: async () => { await Promise.resolve(); setWho('signed out'); } } as unknown as AuthState;
    return <AuthContext.Provider value={auth}><OnboardingDraftProvider>
      <ThemeProvider key={who}>{children}<PhoneSaysUnder /><NavigationShell access={who !== 'signed out'} signedIn={who === 'signed in'} /></ThemeProvider>
    </OnboardingDraftProvider></AuthContext.Provider>;
  }
  const plain = () => <Stack screenOptions={{ headerShown: false }} />;
  return { _layout: () => <Auth />, 'auth/_layout': plain, '(tabs)/_layout': plain, 'auth/index': () => <Text>Fixture welcome</Text>,
    '(tabs)/index': () => <Text>Fixture home</Text>, 'sign-in': () => <Text>Fixture sign in</Text>, onboarding: () => <Onboarding /> };
}
// The shell names every route of the app; this small one has only the few it needs, and the router warns about the rest.
beforeEach(() => { jest.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { jest.restoreAllMocks(); });
test.each(['signed in', 'guest', 'signed out'] as const)('%s: the page names no account, and Back to Welcome lands on Welcome', async who => {
  const typed = who !== 'signed out';
  const view = await renderRouter(app(who), { initialUrl: typed ? '/onboarding' : '/auth' });
  if (typed) {
    await fireEvent.changeText(screen.getByLabelText(t('obbFirstName')), 'Sam'); await fireEvent.press(screen.getByTestId('onboarding-continue'));
    await fireEvent.changeText(screen.getByLabelText(t('obbAgeYears')), '12'); await fireEvent.press(screen.getByTestId('onboarding-continue'));
  } else await fireEvent.press(screen.getByText('Fixture under 13'));
  expect(screen.getByText(t('ages13Body'))).toBeTruthy(); expect(screen.queryByText(/account|saved/i)).toBeNull();
  await fireEvent.press(screen.getByTestId('onboarding-blocked-back')); await act(async () => { await Promise.resolve(); });
  expect(view.getPathname()).toBe('/auth'); expect(screen.queryByText('Fixture home')).toBeNull();
});
