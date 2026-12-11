import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import type { PropsWithChildren } from 'react';
import * as WebBrowser from 'expo-web-browser';
import { ThemeProvider } from '../src/design/theme-provider';
import { ConnectedServices } from '../src/features/connections/screen';
import { finishParams, ouraFinish, resetOuraAsk, startedState, type OuraFinish, type OuraSource } from '../src/features/health/oura';
import { useOura } from '../src/features/health/use-oura';

// Connecting Oura in two halves: the sign-in sheet closes on insight://oura with Oura's one-time code, and the app
// hands it back to the server, which saves the login only for the account that started it. Made-up values only.
jest.mock('expo-web-browser', () => ({ openAuthSessionAsync: jest.fn() }));
const wrapper = ({ children }: PropsWithChildren) => <ThemeProvider>{children}</ThemeProvider>;
const URL = 'https://cloud.ouraring.com/oauth/authorize?client_id=made-up&state=app.made-up-state';
const BACK = 'insight://oura?oura=finish&code=made-up-code&state=app.made-up-state';

function fakes(answer: OuraFinish) {
  let connected = false;
  const source = {
    status: jest.fn(async () => ({ connected, expired: false, lastSync: null })),
    connectUrl: jest.fn(async () => URL), sync: jest.fn(async () => {}), days: jest.fn(async () => []), disconnect: jest.fn(async () => {}),
    finish: jest.fn(async () => { if (answer === 'connected') connected = true; return answer; }),
  } satisfies OuraSource;
  const storage = { localGet: () => undefined, localSave: () => {} };
  return { source, storage };
}
function Page({ source, storage }: { source: OuraSource; storage: { localGet: () => undefined; localSave: () => void } }) {
  return <ConnectedServices oura={useOura(storage as never, source)} />;
}
const settle = () => act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
beforeEach(() => { jest.clearAllMocks(); resetOuraAsk(); });

test('finishParams reads only a finish address back into the app', () => {
  expect(finishParams(BACK)).toEqual({ code: 'made-up-code', state: 'app.made-up-state' });
  expect(finishParams('insight://oura?oura=connected')).toBeNull();
  expect(finishParams('insight://oura?oura=finish&state=s')).toBeNull();
  expect(finishParams('insight://oura?oura=finish&code=c')).toBeNull();
  expect(finishParams('https://evil.example/?oura=finish&code=c&state=s')).toBeNull();
  expect(finishParams(`insight://oura?oura=finish&code=c&state=${'x'.repeat(65)}`)).toBeNull();
  expect(finishParams(undefined)).toBeNull();
  expect(ouraFinish('connected')).toBe('connected');
  expect(ouraFinish('something else')).toBe('error');
});

test('the code from the sheet goes to the server, and the row reads Connected once the server saved it', async () => {
  const { source, storage } = fakes('connected');
  jest.mocked(WebBrowser.openAuthSessionAsync).mockResolvedValue({ type: 'success', url: BACK } as never);
  await render(<Page source={source} storage={storage} />, { wrapper });
  await settle();
  await fireEvent.press(screen.getByTestId('connect-oura-button'));
  await settle();
  expect(source.finish).toHaveBeenCalledWith('made-up-code', 'app.made-up-state');
  expect(within(screen.getByTestId('connect-oura')).getByText('Connected')).toBeTruthy();
  expect(screen.queryByTestId('connect-oura-failed')).toBeNull();
});

test.each(['other-account', 'expired', 'error'] as const)('a finish the server refuses (%s) shows the failure and connects nothing', async answer => {
  const { source, storage } = fakes(answer);
  jest.mocked(WebBrowser.openAuthSessionAsync).mockResolvedValue({ type: 'success', url: BACK } as never);
  await render(<Page source={source} storage={storage} />, { wrapper });
  await settle();
  await fireEvent.press(screen.getByTestId('connect-oura-button'));
  await settle();
  expect(source.finish).toHaveBeenCalledTimes(1);
  expect(source.sync).not.toHaveBeenCalled();
  expect(screen.getByTestId('connect-oura-failed')).toBeTruthy();
  expect(within(screen.getByTestId('connect-oura')).getByText('Not connected')).toBeTruthy();
});

test('a cancelled sheet sends nothing to the server', async () => {
  const { source, storage } = fakes('connected');
  jest.mocked(WebBrowser.openAuthSessionAsync).mockResolvedValue({ type: 'success', url: 'insight://oura?oura=cancelled' } as never);
  await render(<Page source={source} storage={storage} />, { wrapper });
  await settle();
  await fireEvent.press(screen.getByTestId('connect-oura-button'));
  await settle();
  expect(source.finish).not.toHaveBeenCalled();
  expect(within(screen.getByTestId('connect-oura')).getByText('Not connected')).toBeTruthy();
});

test('a return for a login this phone did not start sends nothing to the server', async () => {
  const { source, storage } = fakes('connected');
  expect(startedState(URL)).toBe('app.made-up-state');
  jest.mocked(WebBrowser.openAuthSessionAsync).mockResolvedValue({ type: 'success', url: 'insight://oura?oura=finish&code=c&state=app.someone-else' } as never);
  await render(<Page source={source} storage={storage} />, { wrapper });
  await settle();
  await fireEvent.press(screen.getByTestId('connect-oura-button'));
  await settle();
  expect(source.finish).not.toHaveBeenCalled();
  expect(within(screen.getByTestId('connect-oura')).getByText('Not connected')).toBeTruthy();
});
