import { act, render, screen } from '@testing-library/react-native';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Platform } from 'react-native';
import { router } from 'expo-router';
import { AuthContext, type AuthState } from '../src/auth/provider';
import { ThemeProvider } from '../src/design/theme-provider';
import { AGE_SIGNAL_KEY, askForSignal, canAsk, currentSignal, readRange, type AgeRange, type AgeRangeModule } from '../src/features/age-range/signal';
import { AgeSignalRuntime } from '../src/features/age-range/runtime';
import { Onboarding, OnboardingDraftProvider } from '../src/features/onboarding/screen';
import { t } from '../src/i18n/en';
import { memoryRepository } from './workout-repository';

const mockDevice = new Map<string, unknown>();
let mockDatabaseFails = false;
jest.mock('../src/data/database', () => ({ openLocalDatabase: jest.fn(async () => {
  if (mockDatabaseFails) throw new Error('made-up database failure');
  return { forOwner: (owner: string) => {
    if (owner !== 'device') throw new Error(`The age signal was kept under ${owner}.`);
    return { localGet: (key: string) => mockDevice.get(key) ?? null, localSave: (key: string, value: unknown) => { mockDevice.set(key, value); } };
  } };
}) }));
jest.mock('../src/auth/client', () => ({ getAuthClient: () => null }));
jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => false) }, Stack: { Screen: () => null }, useLocalSearchParams: () => ({}) }));
jest.mock('../src/features/health/use-apple-health', () => ({ useAppleHealth: () => ({ access: 'unavailable', busy: false, added: null, failed: false, connect: jest.fn() }) }));
jest.mock('../src/features/health/use-oura', () => ({ useOura: () => ({ state: 'unavailable', busy: false, failed: false, connect: jest.fn(), refresh: jest.fn(), disconnect: jest.fn() }) }));
const mockApple = { isEligibleForAgeFeaturesAsync: jest.fn<Promise<boolean | null>, []>(), requestAgeRangeAsync: jest.fn<Promise<AgeRange>, [{ threshold1: number }]>() };
jest.mock('expo-age-range', () => mockApple);

const refusal = (code: string) => Object.assign(new Error('made-up refusal'), { code });
const range = (lowerBound: number | null, upperBound: number | null): AgeRange => ({ lowerBound, upperBound });
const versionWas = Object.getOwnPropertyDescriptor(Platform, 'Version');
const onIos = (version: string) => Object.defineProperty(Platform, 'Version', { configurable: true, get: () => version });

beforeEach(() => {
  mockDevice.clear(); mockDatabaseFails = false; onIos('27.3');
  mockApple.isEligibleForAgeFeaturesAsync.mockReset().mockResolvedValue(true);
  mockApple.requestAgeRangeAsync.mockReset().mockResolvedValue(range(18, null));
  jest.mocked(router.replace).mockClear();
});
afterAll(() => { if (versionWas) Object.defineProperty(Platform, 'Version', versionWas); });

describe('reading the range', () => {
  test.each([
    [range(null, 12), 'under'], [range(0, 12), 'under'], [range(null, 13), 'under'],
    [range(13, 15), 'over'], [range(16, 17), 'over'], [range(13, null), 'over'], [range(18, null), 'over'],
    // A bracket that spans 13 settles nothing, and neither does an empty answer.
    [range(null, 17), 'unclear'], [range(null, null), 'unclear'],
  ])('%j is %s', (given, expected) => { expect(readRange(given)).toBe(expected); });
});

describe('asking', () => {
  test('only an iPhone that can tell whether a law applies is asked', () => {
    expect(canAsk('ios', '26.2')).toBe(true); expect(canAsk('ios', '27.0')).toBe(true); expect(canAsk('ios', '27.3.1')).toBe(true);
    expect(canAsk('ios', '26.1')).toBe(false); expect(canAsk('ios', '18.6')).toBe(false); expect(canAsk('ios', '17')).toBe(false);
    expect(canAsk('android', 36)).toBe(false); expect(canAsk('web', '27.3')).toBe(false);
  });
  // expo-age-range answers "18 or over" on an older iPhone without asking anyone: that must never be kept as an answer.
  test.each(['18.6', '26.1'])('iOS %s is never asked and keeps nothing', async version => {
    onIos(version);
    expect(await currentSignal()).toBeNull();
    expect(mockApple.isEligibleForAgeFeaturesAsync).not.toHaveBeenCalled(); expect(mockApple.requestAgeRangeAsync).not.toHaveBeenCalled();
    expect(mockDevice.size).toBe(0);
  });
  test.each([false, null])('where Apple says %s, nobody is asked', async eligible => {
    mockApple.isEligibleForAgeFeaturesAsync.mockResolvedValue(eligible);
    expect(await currentSignal()).toBeNull();
    expect(mockApple.requestAgeRangeAsync).not.toHaveBeenCalled(); expect(mockDevice.size).toBe(0);
  });
  test('it asks for one gate, 13, and keeps only the answer to it, never the range', async () => {
    mockApple.requestAgeRangeAsync.mockResolvedValue({ ...range(16, 17), ageRangeDeclaration: 'guardianDeclared', activeParentalControls: ['communicationLimits'] } as AgeRange);
    expect(await currentSignal()).toBe('over');
    expect(mockApple.requestAgeRangeAsync).toHaveBeenCalledWith({ threshold1: 13 });
    expect([...mockDevice]).toEqual([[AGE_SIGNAL_KEY, 'over']]);
  });
  test.each([[range(18, null), 'over'], [range(null, 17), 'unclear']])('%j is asked for once, not on every open', async (given, kept) => {
    mockApple.requestAgeRangeAsync.mockResolvedValue(given);
    expect(await currentSignal()).toBe(kept); expect(await currentSignal()).toBe(kept);
    expect(mockApple.requestAgeRangeAsync).toHaveBeenCalledTimes(1);
  });
  test('someone who declines is not asked again', async () => {
    mockApple.requestAgeRangeAsync.mockRejectedValue(refusal('ERR_AGE_RANGE_USER_DECLINED'));
    expect(await currentSignal()).toBe('declined'); expect(await currentSignal()).toBe('declined');
    expect(mockApple.requestAgeRangeAsync).toHaveBeenCalledTimes(1);
  });
  test('when iOS cannot answer, nothing is kept and the next open asks again', async () => {
    mockApple.requestAgeRangeAsync.mockRejectedValueOnce(refusal('ERR_AGE_RANGE_NOT_AVAILABLE'));
    expect(await currentSignal()).toBeNull(); expect(mockDevice.size).toBe(0);
    expect(await currentSignal()).toBe('over');
  });
  test('an under-13 answer is asked again each open: it holds while iOS cannot answer and lifts on a new answer', async () => {
    mockApple.requestAgeRangeAsync.mockResolvedValueOnce(range(null, 12));
    expect(await currentSignal()).toBe('under');
    mockApple.requestAgeRangeAsync.mockRejectedValueOnce(refusal('ERR_AGE_RANGE_NOT_AVAILABLE'));
    expect(await currentSignal()).toBe('under');
    mockApple.requestAgeRangeAsync.mockResolvedValueOnce(range(13, 15));
    expect(await currentSignal()).toBe('over'); expect(mockDevice.get(AGE_SIGNAL_KEY)).toBe('over');
  });
  test('a build without the native part, or a phone whose storage fails, goes on without a signal', async () => {
    expect(await askForSignal((): AgeRangeModule => { throw new Error('Cannot find native module'); })).toBeNull();
    mockDatabaseFails = true;
    expect(await currentSignal()).toBeNull();
  });
});

describe('in the app', () => {
  const state = (over: Partial<AuthState> = {}): AuthState => ({ initialPullComplete: true, session: null, demo: false, ready: true, configured: true, configError: null, repository: null,
    pending: 0, conflicts: 0, syncStatus: 'idle', lookAround: jest.fn(), signIn: jest.fn(async () => null), createAccount: jest.fn(async () => null), signOut: jest.fn(async () => {}),
    syncNow: jest.fn(async () => {}), blockOnboarding: jest.fn(), ...over });
  const signedIn = { user: { id: 'synthetic' } } as AuthState['session'];
  async function open(auth: AuthState, setup = false) {
    jest.useFakeTimers();
    try {
      await render(<AuthContext.Provider value={auth}><OnboardingDraftProvider><ThemeProvider><AgeSignalRuntime />{setup && <Onboarding />}</ThemeProvider></OnboardingDraftProvider></AuthContext.Provider>);
      // Nothing is asked while the opening animation is on screen.
      await act(async () => { await jest.advanceTimersByTimeAsync(1100); });
      expect(mockApple.isEligibleForAgeFeaturesAsync).not.toHaveBeenCalled();
      await act(async () => { await jest.advanceTimersByTimeAsync(1000); });
    } finally { jest.useRealTimers(); }
  }

  test('13 or over, or no answer: nothing on screen changes', async () => {
    const auth = state(); await open(auth);
    expect(mockApple.requestAgeRangeAsync).toHaveBeenCalledTimes(1);
    expect(auth.blockOnboarding).not.toHaveBeenCalled(); expect(router.replace).not.toHaveBeenCalled();
  });
  test('under 13 on Welcome: no account can be made, and the page for it opens', async () => {
    mockApple.requestAgeRangeAsync.mockResolvedValue(range(null, 12));
    const auth = state(); await open(auth);
    expect(auth.blockOnboarding).toHaveBeenCalledTimes(1); expect(router.replace).toHaveBeenCalledWith('/onboarding');
  });
  test('under 13 during setup: setup stops on the page already there for a typed age, with nothing saved', async () => {
    mockApple.requestAgeRangeAsync.mockResolvedValue(range(null, 12));
    const repository = memoryRepository(), auth = state({ session: signedIn, repository });
    await open(auth, true);
    expect(screen.getByText(t('ages13Title'))).toBeTruthy();
    expect(repository.list('profile')).toEqual([]); expect(router.replace).not.toHaveBeenCalled();
  });
  test.each([['signed out', {}], ['signed in', { session: signedIn }]] as const)('under 13, %s: the page says setup stops and claims nothing about an account', async (_who, over) => {
    mockApple.requestAgeRangeAsync.mockResolvedValue(range(null, 12));
    await open(state({ repository: memoryRepository(), ...over }), true);
    expect(screen.getByText(t('ages13Title'))).toBeTruthy(); expect(screen.getByText(t('ages13Body'))).toBeTruthy();
    expect(screen.queryByText(/account|saved/i)).toBeNull();
  });
  test('back on Welcome after signing out, nobody is asked or sent to the page again in the same open', async () => {
    mockApple.requestAgeRangeAsync.mockResolvedValue(range(null, 12));
    // The app redraws everything under the theme for a new owner, so the part that asks starts over.
    const App = ({ auth, owner }: { auth: AuthState; owner: string }) => <AuthContext.Provider value={auth}><OnboardingDraftProvider><ThemeProvider key={owner}><AgeSignalRuntime /></ThemeProvider></OnboardingDraftProvider></AuthContext.Provider>;
    jest.useFakeTimers();
    try {
      const view = await render(<App auth={state({ session: signedIn })} owner="synthetic" />);
      await act(async () => { await jest.advanceTimersByTimeAsync(2000); });
      expect(mockApple.requestAgeRangeAsync).toHaveBeenCalledTimes(1);
      await view.rerender(<App auth={state()} owner="guest" />);
      await act(async () => { await jest.advanceTimersByTimeAsync(3000); });
      expect(mockApple.requestAgeRangeAsync).toHaveBeenCalledTimes(1); expect(router.replace).not.toHaveBeenCalled();
    } finally { jest.useRealTimers(); }
  });
  test.each([['signed in', { session: signedIn }], ['a guest', { guest: true }], ['in the example', { demo: true }]] as const)('under 13 while %s: nobody is sent away from what is open', async (_who, over) => {
    mockApple.requestAgeRangeAsync.mockResolvedValue(range(null, 12));
    await open(state(over));
    expect(router.replace).not.toHaveBeenCalled();
  });
  test('the phone-only build never asks', async () => {
    await open(state({ phoneOnly: true }));
    expect(mockApple.isEligibleForAgeFeaturesAsync).not.toHaveBeenCalled();
  });
});

describe('what ships', () => {
  test('the store build asks Apple for the age range permission; the phone-only build does not', () => {
    const base = require('../app.json').expo, config = require('../app.config.js');
    expect(config({ config: base }).ios.entitlements).toEqual({ 'com.apple.developer.declared-age-range': true });
    const was = process.env.APP_VARIANT;
    process.env.APP_VARIANT = 'freeiphone';
    try { expect(config({ config: base }).ios.entitlements).toEqual({}); }
    finally { if (was === undefined) delete process.env.APP_VARIANT; else process.env.APP_VARIANT = was; }
  });
  // The law and the privacy page both rest on this: the answer is for the age check alone, never analytics or ads.
  test('nothing outside src/features/age-range reads the signal', () => {
    const root = join(__dirname, '../src');
    const files = (dir: string): string[] => readdirSync(dir).flatMap(name => { const path = join(dir, name); return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : []; });
    const readers = files(root).filter(path => !path.includes('/features/age-range/') && /age-range|ageSignal|AGE_SIGNAL_KEY/.test(readFileSync(path, 'utf8'))).map(path => path.slice(root.length + 1));
    expect(readers).toEqual(['app/_layout.tsx']);
  });
});
