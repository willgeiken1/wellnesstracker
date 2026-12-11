import { fireEvent, render, screen } from '@testing-library/react-native';
import type { Session } from '@supabase/supabase-js';
import { memoryRepository } from './workout-repository';
import { ThemeProvider } from '../src/design/theme-provider';
import { AuthContext, type AuthState } from '../src/auth/provider';
import type { LosingVersion } from '../src/data/losing-version';
import Section from '../src/app/settings/[section]';
import { syntheticRow } from '../fixtures/sync';

/* Settings, Account and sync: an edit another phone overwrote can be put back from here, and nothing shows when there is none. */
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '1.0.0', extra: { phoneOnly: false } } } }));
jest.mock('expo-router', () => {
  const Stack = function Stack({ children }: { children: React.ReactNode }) { return children; };
  Stack.Screen = function Screen() { return null; };
  return { Stack, router: { push: jest.fn(), navigate: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) },
    useLocalSearchParams: () => ({ section: 'account' }) };
});
jest.mock('../src/auth/client', () => ({ getAuthClient: () => null }));
jest.mock('../src/data/database', () => ({ openLocalDatabase: jest.fn() }));
jest.mock('../src/features/shell/toast', () => ({ showToast: jest.fn() }));

const session = { user: { id: '10000000-0000-4000-8000-000000000001', email: 'fixture@example.test' } } as Session;
function auth(versions: LosingVersion[]) {
  let kept = versions;
  const base = memoryRepository();
  const repository = Object.assign(base, { unsyncedCount: () => 0, owner: session.user.id,
    losingVersions: jest.fn(() => kept),
    restoreLosingVersion: jest.fn(() => { kept = []; base.save('sessions', { name: 'Fixture restored' }); return true; }) });
  return { session, demo: false, ready: true, configured: true, configError: null, repository, pending: 0, conflicts: 0,
    syncStatus: 'idle', lookAround: jest.fn(), signIn: jest.fn(async () => null), createAccount: jest.fn(async () => null),
    signOut: jest.fn(async () => {}), syncNow: jest.fn(async () => {}), prepareSignOut: jest.fn(async () => {}) } as unknown as AuthState & { repository: typeof repository };
}
const version = (): LosingVersion => ({ key: 'fixture-version', row: syntheticRow(), winningRevision: '200:20000000-0000-4000-8000-000000000002', expiresAt: Date.now() + 1000 });

test('an edit another phone overwrote is offered under Sync and goes once restored', async () => {
  const a = auth([version()]);
  await render(<AuthContext.Provider value={a}><ThemeProvider><Section /></ThemeProvider></AuthContext.Provider>);
  expect(screen.getByText('Changed on your other phone')).toBeTruthy();
  expect(screen.getByText('Previous versions stay on this phone for 7 days. Restoring creates a new change to sync.')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: /Restore previous Workout session copy 1 from/ }));
  expect(a.repository.restoreLosingVersion).toHaveBeenCalledWith('fixture-version');
  expect(screen.queryByText('Changed on your other phone')).toBeNull();
  expect(screen.queryByTestId('settings-sync-restore')).toBeNull();
});

test('with nothing to restore the Sync section shows nothing extra', async () => {
  await render(<AuthContext.Provider value={auth([])}><ThemeProvider><Section /></ThemeProvider></AuthContext.Provider>);
  expect(screen.getByText('Sync now')).toBeTruthy();
  expect(screen.queryByTestId('settings-sync-restore')).toBeNull();
  expect(screen.queryByText('Changed on your other phone')).toBeNull();
  expect(screen.queryByRole('button', { name: /Restore previous/ })).toBeNull();
});
