import { fireEvent, render, screen } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { ThemeProvider } from '../src/design/theme-provider';
import { AuthContext, type AuthState } from '../src/auth/provider';
import Section from '../src/app/settings/[section]';
import { TEST_REPORTS_END } from '../src/features/settings/test-report';
import { crashReportState, sendTestCrash, sendTestError } from '../src/telemetry/sdk';

jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '1.0.0', extra: { phoneOnly: false } } } }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, router: { push: jest.fn() }, useLocalSearchParams: () => ({ section: 'about' }) }));
jest.mock('../src/auth/client', () => ({ getAuthClient: () => null }));
jest.mock('../src/data/database', () => ({ openLocalDatabase: jest.fn() }));
jest.mock('../src/telemetry/sdk', () => ({ crashReportState: jest.fn(() => 'on'), sendTestCrash: jest.fn(), sendTestError: jest.fn(), reportCrash: jest.fn() }));

const auth = { session: null, demo: false, ready: true, configured: true, configError: null, repository: null, pending: 0, conflicts: 0, syncStatus: 'idle' } as unknown as AuthState;
const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
let now = 0;
const tap = async (times: number, gapMs = 200) => {
  for (let i = 0; i < times; i++) { now += gapMs; await fireEvent(screen.getByTestId('settings-version'), 'touchEnd'); }
};
const button = (text: string) => alert.mock.calls[0][2]!.find(b => b.text === text)!;
beforeEach(async () => {
  jest.clearAllMocks();
  now = Date.UTC(2026, 11, 28);
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  await render(<AuthContext.Provider value={auth}><ThemeProvider><Section /></ThemeProvider></AuthContext.Provider>);
  now += 10_000;
});
afterEach(() => { jest.mocked(Date.now).mockRestore(); });

test('seven quick taps on Version ask, and nothing is sent until a choice is made', async () => {
  await tap(6);
  expect(alert).not.toHaveBeenCalled();
  await tap(1);
  expect(alert).toHaveBeenCalledTimes(1);
  expect(alert.mock.calls[0][0]).toBe('Send a test report?');
  expect(alert.mock.calls[0][2]!.map(b => b.text)).toEqual(['Send test error', 'Send test crash', 'Cancel']);
  expect(sendTestError).not.toHaveBeenCalled(); expect(sendTestCrash).not.toHaveBeenCalled();
  button('Send test error').onPress!();
  expect(sendTestError).toHaveBeenCalledTimes(1); expect(sendTestCrash).not.toHaveBeenCalled();
  button('Send test crash').onPress!();
  expect(sendTestCrash).toHaveBeenCalledTimes(1);
});
test('slow taps never ask, and the row does not look or read like a button', async () => {
  await tap(20, 700);
  expect(alert).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: /Version/ })).toBeNull();
});
test.each([['off', 'Crash reports are off'], ['missing', 'Crash reports are not set up']] as const)('with crash reports %s it says so and offers nothing to send', async (state, title) => {
  jest.mocked(crashReportState).mockReturnValueOnce(state);
  await tap(7);
  expect(alert).toHaveBeenCalledTimes(1);
  expect(alert.mock.calls[0][0]).toBe(title);
  expect(alert.mock.calls[0][2]).toBeUndefined();
});
test('it works until the last moment of January 3, 2027 UTC and never from January 4 on', async () => {
  expect(new Date(TEST_REPORTS_END).toISOString()).toBe('2027-01-04T00:00:00.000Z');
  now = TEST_REPORTS_END - 1 - 7 * 200;
  await tap(7);
  expect(now).toBe(TEST_REPORTS_END - 1);
  expect(alert).toHaveBeenCalledTimes(1);
  now = TEST_REPORTS_END - 200;
  await tap(7);
  now = Date.UTC(2027, 5, 1);
  await tap(7);
  expect(alert).toHaveBeenCalledTimes(1);
});
