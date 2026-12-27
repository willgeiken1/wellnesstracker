// The quick bot check (mockup v44, pages/signin.js): off until its key is added; on, a fresh Turnstile token per request,
// a card in the button's place only when the check wants a tap, and a plain failure when it can't finish.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Keyboard, Text } from 'react-native';
import { ThemeProvider } from '../src/design/theme-provider';
import { BOT_CHECK_ORIGIN, BOT_CHECK_SITE_KEY, BotCheckError, botCheckOn, botCheckToken, offerBotCheck } from '../src/features/onboarding/bot-check';
import { BOT_CHECK_QUIET_MS, botCheckMayLoad, botCheckPage, useBotCheck } from '../src/features/onboarding/bot-check-panel';
import { t } from '../src/i18n/en';

const KEY = '1x00000000000000000000AA';
function Screen({ siteKey = KEY }: { siteKey?: string }) {
  const check = useBotCheck(siteKey);
  return <>{check.asking ? null : <Text testID="button">Continue</Text>}{check.panel}</>;
}
const show = (siteKey?: string) => render(<ThemeProvider><Screen siteKey={siteKey} /></ThemeProvider>);
const say = (message: object) => act(async () => { screen.getByTestId('bot-check-widget', { includeHiddenElements: true }).props.onMessage({ nativeEvent: { data: JSON.stringify(message) } }); });

describe('off until its key is added', () => {
  test('this build ships with the check off', () => { expect(BOT_CHECK_SITE_KEY).toBe(''); expect(botCheckOn()).toBe(false); });
  test('off, no token is asked for and nothing is drawn', async () => {
    await show('');
    await expect(botCheckToken('')).resolves.toBeUndefined();
    expect(screen.queryByTestId('bot-check', { includeHiddenElements: true })).toBeNull();
  });
  test('on with no panel on screen fails plainly instead of sending nothing', async () => {
    await expect(botCheckToken(KEY)).rejects.toMatchObject({ end: 'failed' });
  });
});

describe('the check on a screen', () => {
  test('a quiet pass: the widget loads unseen, the token comes back once, the button never moves', async () => {
    await show();
    let token: Promise<string | undefined>;
    await act(async () => { token = botCheckToken(KEY); token.catch(() => {}); });
    expect(screen.getByTestId('button')).toBeTruthy();
    expect(screen.getByTestId('bot-check', { includeHiddenElements: true }).props.pointerEvents).toBe('none');
    const widget = screen.getByTestId('bot-check-widget', { includeHiddenElements: true });
    expect(widget.props.source.baseUrl).toBe(BOT_CHECK_ORIGIN);
    expect(widget.props.source.html).toContain(KEY);
    await say({ type: 'token', token: 'token-1' });
    await expect(token!).resolves.toBe('token-1');
    expect(screen.queryByTestId('bot-check', { includeHiddenElements: true })).toBeNull();
  });
  test('when it wants a tap, the card takes the button\'s place; Cancel ends it with nothing sent', async () => {
    await show();
    let token!: Promise<string | undefined>;
    await act(async () => { token = botCheckToken(KEY); token.catch(() => {}); });
    const dismiss = jest.spyOn(Keyboard, 'dismiss');
    await say({ type: 'interactive' });
    // The keyboard goes down so the card is in view.
    expect(dismiss).toHaveBeenCalled(); dismiss.mockRestore();
    expect(screen.queryByTestId('button')).toBeNull();
    expect(screen.getByText(t('botCheckTitle'))).toBeTruthy();
    expect(screen.getByText(t('botCheckBody'))).toBeTruthy();
    await fireEvent.press(screen.getByTestId('bot-check-cancel'));
    await expect(token).rejects.toMatchObject({ end: 'cancelled' });
    expect(screen.getByTestId('button')).toBeTruthy();
  });
  test('a tap that passes carries on by itself', async () => {
    await show();
    let token!: Promise<string | undefined>;
    await act(async () => { token = botCheckToken(KEY); token.catch(() => {}); });
    await say({ type: 'interactive' });
    await say({ type: 'token', token: 'token-2' });
    await expect(token).resolves.toBe('token-2');
    expect(screen.getByTestId('button')).toBeTruthy();
  });
  test('an error from the widget, or no answer in time, fails; a person looking at it is never timed out', async () => {
    jest.useFakeTimers();
    try {
      await show();
      let token!: Promise<string | undefined>;
      await act(async () => { token = botCheckToken(KEY); token.catch(() => {}); });
      await say({ type: 'error', code: 'offline' });
      await expect(token).rejects.toMatchObject({ end: 'failed' });
      await act(async () => { token = botCheckToken(KEY); token.catch(() => {}); });
      await act(async () => { jest.advanceTimersByTime(BOT_CHECK_QUIET_MS); });
      await expect(token).rejects.toMatchObject({ end: 'failed' });
      await act(async () => { token = botCheckToken(KEY); token.catch(() => {}); });
      await say({ type: 'interactive' });
      await act(async () => { jest.advanceTimersByTime(BOT_CHECK_QUIET_MS * 5); });
      expect(screen.getByTestId('bot-check-cancel')).toBeTruthy();
      await say({ type: 'token', token: 'late-but-fine' });
      await expect(token).resolves.toBe('late-but-fine');
    } finally { jest.useRealTimers(); }
  });
  test('leaving the screen ends a check still running', async () => {
    const view = await show();
    let token!: Promise<string | undefined>;
    await act(async () => { token = botCheckToken(KEY); token.catch(() => {}); });
    await view.unmount();
    await expect(token).rejects.toBeInstanceOf(BotCheckError);
  });
  test('the newest screen runs the check, and the one under it again once it closes', async () => {
    const under = jest.fn(async () => 'under'), over = jest.fn(async () => 'over');
    const takeUnder = offerBotCheck(under), takeOver = offerBotCheck(over);
    await expect(botCheckToken(KEY)).resolves.toBe('over');
    takeOver();
    await expect(botCheckToken(KEY)).resolves.toBe('under');
    takeUnder();
  });
});

describe('the widget page', () => {
  test('loads only itself and Cloudflare\'s challenge, so it can never open another page', () => {
    expect(botCheckMayLoad(BOT_CHECK_ORIGIN)).toBe(true);
    expect(botCheckMayLoad('about:blank')).toBe(true);
    expect(botCheckMayLoad('https://challenges.cloudflare.com/cdn-cgi/challenge-platform/x')).toBe(true);
    expect(botCheckMayLoad('https://challenges.cloudflare.com.evil.example/')).toBe(false);
    expect(botCheckMayLoad('http://challenges.cloudflare.com/')).toBe(false);
    expect(botCheckMayLoad('https://example.com/')).toBe(false);
    expect(botCheckMayLoad(`${BOT_CHECK_ORIGIN}other`)).toBe(false);
  });
  test('the key is set as data, never as script', () => {
    const page = botCheckPage('</script><script>alert(1)</script>', 'dark');
    expect(page).not.toContain('</script><script>alert(1)');
    expect(page).toContain("appearance:'interaction-only'");
  });
});
