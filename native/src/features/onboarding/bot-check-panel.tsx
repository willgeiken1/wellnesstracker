import { useCallback, useEffect, useRef, useState, type ComponentRef, type ReactNode, type RefObject } from 'react';
import { Keyboard, ScrollView, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { KIT, KitText, useKit } from '@/components/kit';
import { Tappable } from '@/components/tappable';
import { t } from '../../i18n/en';
import { BOT_CHECK_ORIGIN, BOT_CHECK_SITE_KEY, BotCheckError, botCheckOn, offerBotCheck } from './bot-check';

/*
 * The check panel (mockup v44 `.bc`). A screen that signs in, signs up, sends a reset code or checks a password calls
 * useBotCheck and puts `panel` right after its button. While a check runs, Cloudflare's widget loads unseen; most of the
 * time it passes with nobody seeing it and the button just stays busy a moment longer. When the widget wants a tap,
 * `asking` turns true: the screen hides its button and the panel shows in its place, with the widget and Cancel.
 *
 * Each check is a fresh widget, because a token is good for one request only. A check with no answer after
 * BOT_CHECK_QUIET_MS fails (no connection, or the service is down); once the widget is waiting on the person it waits for
 * them, and Cancel or leaving the screen ends it.
 */

export const BOT_CHECK_QUIET_MS = 20_000;
const MAX_TOKEN = 4096;
const WIDGET_HEIGHT = 65, WIDGET_WIDTH = 300;
const CHALLENGES = /^https:\/\/challenges\.cloudflare\.com(\/|$)/;

/** The page the widget runs in. Only the site key and theme come from the app, escaped for a script. */
export function botCheckPage(siteKey: string, theme: 'light' | 'dark') {
  const config = JSON.stringify({ sitekey: siteKey, theme }).replace(/</g, '\\u003c');
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<style>html,body{margin:0;padding:0;background:transparent;overflow:hidden}#w{display:flex;justify-content:center}</style></head>
<body><div id="w"></div><script>
(function(){var c=${config};
function send(m){window.ReactNativeWebView.postMessage(JSON.stringify(m))}
window.onTurnstile=function(){try{turnstile.render('#w',{sitekey:c.sitekey,theme:c.theme,appearance:'interaction-only',size:'flexible',
callback:function(t){send({type:'token',token:t})},
'error-callback':function(e){send({type:'error',code:String(e)});return true},
'timeout-callback':function(){try{turnstile.reset('#w')}catch(e){send({type:'error',code:'timeout'})}},
'expired-callback':function(){},
'before-interactive-callback':function(){send({type:'interactive'})},
'unsupported-callback':function(){send({type:'error',code:'unsupported'})}})}catch(e){send({type:'error',code:'render'})}};
var s=document.createElement('script');s.src='https://challenges.cloudflare.com/turnstile/v0/api.js?onload=onTurnstile&render=explicit';
s.async=true;s.onerror=function(){send({type:'error',code:'offline'})};document.head.appendChild(s);})();
</script></body></html>`;
}

/** The widget page may load itself and Cloudflare's challenge frames; nothing else, so it can never open another page.
 *  originWhitelist is '*' so every load comes here: a narrower list would hand refused addresses to iOS to open. */
export function botCheckMayLoad(url: string) {
  return url.startsWith('about:') || url === BOT_CHECK_ORIGIN || CHALLENGES.test(url);
}

type Waiting = { resolve: (token: string) => void; reject: (error: BotCheckError) => void; timer: ReturnType<typeof setTimeout> | null };

/** Scrolls a sheet to its end when the check card appears, so the card is in view on a short sheet. */
export function useShowBotCheck(asking: boolean, scroll: RefObject<ComponentRef<typeof ScrollView> | null>) {
  useEffect(() => {
    if (!asking) return;
    const id = setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 60);
    return () => clearTimeout(id);
  }, [asking, scroll]);
}

export function useBotCheck(siteKey: string = BOT_CHECK_SITE_KEY): { panel: ReactNode; asking: boolean } {
  const k = useKit();
  const [run, setRun] = useState(0), [asking, setAsking] = useState(false);
  const waiting = useRef<Waiting | null>(null), count = useRef(0);
  const end = useCallback((token?: string, error?: BotCheckError) => {
    const w = waiting.current;
    if (!w) return;
    waiting.current = null;
    if (w.timer) clearTimeout(w.timer);
    setRun(0); setAsking(false);
    if (token) w.resolve(token); else w.reject(error ?? new BotCheckError('failed'));
  }, []);
  const start = useCallback(() => new Promise<string>((resolve, reject) => {
    // One check at a time on a screen: a new one ends the one before it.
    if (waiting.current) end(undefined, new BotCheckError('failed', 'replaced'));
    const timer = setTimeout(() => end(undefined, new BotCheckError('failed', 'no answer')), BOT_CHECK_QUIET_MS);
    waiting.current = { resolve, reject, timer };
    setAsking(false); setRun(++count.current);
  }), [end]);
  useEffect(() => (botCheckOn(siteKey) ? offerBotCheck(start) : undefined), [siteKey, start]);
  // Leaving the screen ends a check still running, so nothing waits on a panel that is gone.
  useEffect(() => () => end(undefined, new BotCheckError('cancelled', 'screen closed')), [end]);
  const onMessage = (event: WebViewMessageEvent) => {
    let message: { type?: unknown; token?: unknown; code?: unknown };
    try { message = JSON.parse(event.nativeEvent.data); } catch { return; }
    if (message.type === 'token' && typeof message.token === 'string' && message.token.length > 0 && message.token.length <= MAX_TOKEN) end(message.token);
    else if (message.type === 'interactive') {
      // The person is looking at it now: no clock, they finish it or press Cancel.
      const w = waiting.current;
      if (w?.timer) { clearTimeout(w.timer); w.timer = null; }
      // The card takes the button's place: the keyboard goes down so the card and its box are in view.
      if (w) { Keyboard.dismiss(); setAsking(true); }
    } else if (message.type === 'error') end(undefined, new BotCheckError('failed', String(message.code ?? '')));
  };
  if (!run) return { panel: null, asking: false };
  const widget = <WebView key={run} testID="bot-check-widget"
    source={{ html: botCheckPage(siteKey, k.dark ? 'dark' : 'light'), baseUrl: BOT_CHECK_ORIGIN }}
    originWhitelist={['*']} onShouldStartLoadWithRequest={request => botCheckMayLoad(request.url)}
    onMessage={onMessage} onError={() => end(undefined, new BotCheckError('failed', 'load'))}
    onContentProcessDidTerminate={() => end(undefined, new BotCheckError('failed', 'ended'))}
    javaScriptEnabled domStorageEnabled thirdPartyCookiesEnabled setSupportMultipleWindows={false}
    scrollEnabled={false} bounces={false} style={{ backgroundColor: 'transparent' }} />;
  // The same tree in both looks, so the widget is never reloaded when it turns visible.
  return {
    asking,
    panel: <View testID="bot-check" accessibilityLabel={asking ? t('botCheckLabel') : undefined} pointerEvents={asking ? 'auto' : 'none'}
      accessibilityElementsHidden={!asking} importantForAccessibility={asking ? 'auto' : 'no-hide-descendants'}
      style={asking ? { alignItems: 'center', gap: 6, marginTop: 8, paddingTop: 16, paddingHorizontal: 14, paddingBottom: 6,
        borderRadius: KIT.radius.card, backgroundColor: k.cardBg, boxShadow: k.cardEdge } : { position: 'absolute', left: 0, top: 0, width: WIDGET_WIDTH, height: WIDGET_HEIGHT }}>
      {asking && <KitText weight={700} size={16.5} lineHeight={1.25} tracking={-0.015} accessibilityRole="header" style={{ textAlign: 'center' }}>{t('botCheckTitle')}</KitText>}
      {asking && <KitText weight={500} size={14} lineHeight={1.4} color="text-muted" style={{ textAlign: 'center' }}>{t('botCheckBody')}</KitText>}
      <View pointerEvents={asking ? 'auto' : 'none'} accessibilityElementsHidden={!asking} importantForAccessibility={asking ? 'auto' : 'no-hide-descendants'}
        style={asking ? { width: '100%', maxWidth: WIDGET_WIDTH, height: WIDGET_HEIGHT, marginTop: 6 } : { width: WIDGET_WIDTH, height: WIDGET_HEIGHT, opacity: 0 }}>
        {widget}
      </View>
      {asking && <Tappable dim="text" testID="bot-check-cancel" accessibilityRole="button" onPress={() => end(undefined, new BotCheckError('cancelled'))}
        style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 }}>
        <KitText weight={600} size={15} color="accent">{t('cancel')}</KitText>
      </Tappable>}
    </View>,
  };
}
