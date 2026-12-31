// The question before Routines leave the phone. It is never shown in the app yet (routine sync is off); made-up data only.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { router } from 'expo-router';
import type { PropsWithChildren } from 'react';
import { SyncSource } from '../src/core/sync-state';
import type { Repository, RoutineSync } from '../src/data/repository';
import type { SyncEngine } from '../src/data/sync/engine';
import { ThemeProvider } from '../src/design/theme-provider';
import { SaveChoicePrompt, resetSavePromptForTests } from '../src/features/save-choice/prompt';
import { SaveChoiceSheet } from '../src/features/save-choice/sheet';
import { setCovered } from '../src/features/privacy-lock/covered';
import { showToast } from '../src/features/shell/toast';
import { memoryRepository } from './workout-repository';

let mockPath = '/routines';
jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn() }, usePathname: () => mockPath }));
jest.mock('../src/features/shell/toast', () => ({ showToast: jest.fn() }));

let answer: RoutineSync, engine: { chooseRoutines: jest.Mock; sync: jest.Mock; subscribe: () => () => void }, repo: Repository, onApp: ((s: string) => void)[];
beforeEach(() => {
  jest.useFakeTimers(); jest.clearAllMocks(); mockPath = '/routines'; onApp = []; setCovered(false); resetSavePromptForTests();
  answer = { state: 'ask', existing: false };
  engine = { chooseRoutines: jest.fn(async () => {}), sync: jest.fn(async () => {}), subscribe: () => () => {} };
  repo = Object.assign(memoryRepository(), { routineSync: () => answer, answerRoutines: jest.fn(), subscribeSync: () => () => {} });
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_e: string, f: (s: string) => void) => { onApp.push(f); return { remove: () => {} }; }) as never);
  AppState.currentState = 'active';
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });
const wrapper = ({ children }: PropsWithChildren) => <ThemeProvider><SyncSource.Provider value={{ repo, engine: engine as unknown as SyncEngine }}>{children}</SyncSource.Provider></ThemeProvider>;
const wait = (ms = 8000) => act(async () => { jest.advanceTimersByTime(ms); });

describe('the sheet', () => {
  test('says what goes up, and nothing is sent until Save to my account', async () => {
    await render(<SaveChoiceSheet />, { wrapper });
    expect(screen.getByText('Save these to your account?')).toBeTruthy();
    expect(screen.getByText('What you take, how much, notes, injection sites and what you ticked off')).toBeTruthy();
    expect(engine.chooseRoutines).not.toHaveBeenCalled();
    await act(async () => { fireEvent.press(screen.getByTestId('save-choice-yes')); });
    expect(engine.chooseRoutines).toHaveBeenCalledWith(true); expect(engine.sync).toHaveBeenCalledTimes(1); expect(router.back).toHaveBeenCalledTimes(1);
  });
  test('Keep on this iPhone asks the server nothing', async () => {
    await render(<SaveChoiceSheet />, { wrapper });
    await act(async () => { fireEvent.press(screen.getByTestId('save-choice-no')); });
    expect(repo.answerRoutines).toHaveBeenCalledWith(false); expect(engine.chooseRoutines).not.toHaveBeenCalled(); expect(router.back).toHaveBeenCalledTimes(1);
  });
  test('without a connection it stays open, says nothing changed, and can be tried again', async () => {
    engine.chooseRoutines.mockRejectedValueOnce(new Error('offline'));
    await render(<SaveChoiceSheet />, { wrapper });
    await act(async () => { fireEvent.press(screen.getByTestId('save-choice-yes')); });
    expect(router.back).not.toHaveBeenCalled(); expect(showToast).toHaveBeenCalledWith('Nothing changed. Check your connection and try again.', { color: 'warning' });
    await act(async () => { fireEvent.press(screen.getByTestId('save-choice-yes')); });
    expect(router.back).toHaveBeenCalledTimes(1);
  });
  test('an account that already has some says what happens to both', async () => {
    answer = { state: 'ask', existing: true };
    await render(<SaveChoiceSheet />, { wrapper });
    expect(screen.getByText('Bring in what’s in your account?')).toBeTruthy(); expect(screen.getByText('Use my account')).toBeTruthy(); expect(screen.getByText('Keep them separate')).toBeTruthy();
  });
});

describe('when Insight opens', () => {
  const mount = (pulled = true) => render(<SaveChoicePrompt repository={repo} pulled={pulled} />, { wrapper });
  test('asks once a sync has said what the account holds, and not again for a week', async () => {
    const view = await mount(false); await wait(); expect(router.push).not.toHaveBeenCalled();
    await view.rerender(<SaveChoicePrompt repository={repo} pulled />); await wait(); expect(router.push).toHaveBeenCalledWith('/save-choice');
    await act(async () => { onApp.forEach(f => f('active')); }); await wait(); expect(router.push).toHaveBeenCalledTimes(1);
    jest.setSystemTime(Date.now() + 8 * 86_400_000);
    await act(async () => { onApp.forEach(f => f('active')); }); await wait(); expect(router.push).toHaveBeenCalledTimes(2);
  });
  test.each(['hidden', 'phone', 'joining', 'on'] as const)('never asks when the answer is %s', async state => {
    answer = { state, existing: false }; await mount(); await wait(); expect(router.push).not.toHaveBeenCalled();
  });
  test('never over a sheet, a form or a workout', async () => {
    mockPath = '/food/log'; await mount(); await wait(); expect(router.push).not.toHaveBeenCalled();
  });
});
