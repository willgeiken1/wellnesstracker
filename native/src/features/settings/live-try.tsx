import { useEffect, useState } from 'react';
import { Modal, Pressable, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { tokens } from '@/design/tokens';
import type { LookCase, LookColors } from '@/features/workout/live-looks';
import { st } from './copy';
import { IslandExpanded, IslandPill, LookCard, lookSample, type LookAction, type LookSample } from './live-look-preview';

/*
 * Settings, Appearance, Live Activity, "Try it": the Lock Screen or the Home Screen with the Dynamic Island, drawn in the app
 * with a sample workout in the look you picked (liveactivity.js). Its buttons work on the sample: the check starts a rest,
 * Skip ends it. Nothing here starts a real Live Activity, so a workout under way is never touched. Settings gives it a new
 * key for each visit, so each one starts on the set to log.
 */

const STEP = { lb: 5, kg: 2.5 } as const;
const H = tokens.font.heading, B = tokens.font.bodyStrong;

function Stage({ C }: { C: LookColors }) {
  return <Svg width="100%" height="100%" style={{ position: 'absolute' }}>
    <Defs>
      <LinearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#17141D" /><Stop offset=".72" stopColor="#0A090D" /></LinearGradient>
      <RadialGradient id="ac" cx="12%" cy="6%" rx="120%" ry="65%"><Stop offset="0" stopColor={C.ac} stopOpacity={0.46} /><Stop offset=".62" stopColor={C.ac} stopOpacity={0} /></RadialGradient>
      <RadialGradient id="tr" cx="100%" cy="62%" rx="95%" ry="55%"><Stop offset="0" stopColor={C.tr} stopOpacity={0.3} /><Stop offset=".64" stopColor={C.tr} stopOpacity={0} /></RadialGradient>
    </Defs>
    <Rect width="100%" height="100%" fill="url(#sky)" /><Rect width="100%" height="100%" fill="url(#ac)" /><Rect width="100%" height="100%" fill="url(#tr)" />
  </Svg>;
}

/** The phone's time and date, as the Lock Screen shows them. */
function lockTime(now: Date, clock: '12' | '24') {
  const h = now.getHours(), m = String(now.getMinutes()).padStart(2, '0');
  const time = clock === '24' ? `${String(h).padStart(2, '0')}:${m}` : `${h % 12 || 12}:${m}`;
  let date: string;
  try { date = now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }); } catch { date = now.toDateString(); }
  return { time, date };
}

export function LiveTry({ mode, kind, pick, C, unit, clock, reduceMotion, onClose }: {
  mode: 'lock' | 'island' | null; kind: LookCase; pick: number; C: LookColors; unit: 'lb' | 'kg'; clock: '12' | '24'; reduceMotion: boolean; onClose: () => void;
}) {
  const win = useWindowDimensions(), insets = useSafeAreaInsets();
  const [s, setS] = useState<LookSample>(() => lookSample('lift', unit));
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());
  // The sample rest counts down, as the real one does, and the clock keeps time.
  useEffect(() => {
    if (!mode) return;
    const timer = setInterval(() => {
      setNow(new Date());
      setS(x => x.moment !== 'rest' ? x : x.left <= 1 ? { ...x, left: 0, moment: 'ready' } : { ...x, left: x.left - 1 });
    }, 1000);
    return () => clearInterval(timer);
  }, [mode]);
  const act = (a: LookAction) => setS(x => {
    switch (a) {
      case 'log': return x.moment === 'lift' || x.moment === 'ready' ? { ...x, moment: 'rest', left: 90 } : x;
      case 'skip': return x.moment === 'rest' ? { ...x, moment: 'lift' } : x;
      case 'add': return x.moment === 'rest' ? { ...x, left: x.left + 15 } : x;
      case 'w-': case 'w+': return { ...x, w: Math.max(0, x.w + (a === 'w+' ? 1 : -1) * STEP[x.unit]) };
      default: return { ...x, r: Math.min(100, Math.max(0, x.r + (a === 'r+' ? 1 : -1))) };
    }
  });
  const { time, date } = lockTime(now, clock);
  const cardW = Math.min(win.width - 24, 420), islW = Math.min(371, win.width - 20);
  return <Modal visible={mode != null} animationType={reduceMotion ? 'fade' : 'slide'} presentationStyle="fullScreen" statusBarTranslucent onRequestClose={onClose}>
    <View accessibilityViewIsModal accessibilityLabel={st(mode === 'island' ? 'settingsLiveHomeScreen' : 'settingsLiveLockScreen')} style={{ flex: 1, backgroundColor: '#0A090D' }}>
      <Stage C={C} />
      {mode === 'lock' ? <>
        <View pointerEvents="none" style={{ position: 'absolute', top: insets.top + 16, left: 0, right: 0, alignItems: 'center' }}>
          <Svg width={13} height={16} viewBox="0 0 13 16" opacity={0.9}><Path fill="#FFFFFF" d="M6.5 0A4 4 0 0 0 2.5 4v2.2H2A2 2 0 0 0 0 8.2V14a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V8.2a2 2 0 0 0-2-2h-.5V4a4 4 0 0 0-4-4zm-2.5 6.2V4a2.5 2.5 0 0 1 5 0v2.2z" /></Svg>
          <Text allowFontScaling={false} style={{ fontFamily: B, fontSize: 19, color: 'rgba(255,255,255,0.88)', marginTop: 8 }}>{date}</Text>
          <Text allowFontScaling={false} style={{ fontFamily: H, fontSize: 96, lineHeight: 104, letterSpacing: -3.4, color: '#FFFFFF', marginTop: 2, fontVariant: ['tabular-nums'] }}>{time}</Text>
        </View>
        <View accessibilityLabel={st('settingsLiveCardLabel')} style={{ position: 'absolute', left: (win.width - cardW) / 2, bottom: 126 + Math.max(0, insets.bottom - 34) }}>
          <LookCard kind={kind} pick={pick} sample={s} C={C} width={cardW} onAct={act} />
        </View>
        <Text allowFontScaling={false} style={{ position: 'absolute', bottom: insets.bottom + 18, left: 0, right: 0, textAlign: 'center', fontFamily: B, fontSize: 13, color: 'rgba(255,255,255,0.6)' }}>{st('settingsLiveSwipe')}</Text>
      </> : <>
        <View pointerEvents="none" style={{ position: 'absolute', top: insets.top + 80, left: 26, right: 26, flexDirection: 'row', flexWrap: 'wrap', rowGap: 26 }}>
          {Array.from({ length: 16 }, (_, i) => <View key={i} style={{ width: '25%', alignItems: 'center' }}>
            <View style={{ width: 62, height: 62, borderRadius: 15, backgroundColor: i === 5 ? C.tr : 'rgba(255,255,255,0.13)' }} />
          </View>)}
        </View>
        {open ? <Pressable accessibilityRole="button" accessibilityLabel={st('settingsLiveIslandClose')} onPress={() => setOpen(false)}
          style={({ pressed }) => ({ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: `rgba(0,0,0,${pressed ? 0.42 : 0.35})` })} /> : null}
        <View style={{ position: 'absolute', top: Math.max(11, insets.top - 48), left: 0, right: 0, alignItems: 'center' }}>
          {open ? <View accessibilityLabel={st('settingsLiveExpandedLabel')}><IslandExpanded kind={kind} pick={pick} sample={s} C={C} onAct={act} width={islW} /></View>
            : <Pressable accessibilityRole="button" accessibilityLabel={st('settingsLiveIslandLabel')} onLongPress={() => setOpen(true)} onPress={onClose} delayLongPress={380}
              accessibilityActions={[{ name: 'activate' }, { name: 'longpress' }]}
              onAccessibilityAction={e => (e.nativeEvent.actionName === 'longpress' ? setOpen(true) : onClose())}
              style={({ pressed }) => (pressed ? (reduceMotion ? { opacity: 0.8 } : { transform: [{ scale: 1.04 }] }) : null)}>
              <IslandPill kind={kind} sample={s} C={C} gap={126} height={37} />
            </Pressable>}
        </View>
        {!open ? <Text allowFontScaling={false} style={{ position: 'absolute', top: Math.max(11, insets.top - 48) + 55, left: 24, right: 24, textAlign: 'center', fontFamily: B, fontSize: 13, lineHeight: 17, color: 'rgba(255,255,255,0.72)' }}>{st('settingsLiveIslandTip')}</Text> : null}
      </>}
      <Pressable accessibilityRole="button" accessibilityLabel={st('settingsDone')} onPress={onClose} hitSlop={8}
        style={({ pressed }) => ({ position: 'absolute', right: 16, bottom: insets.bottom + 8, minWidth: 64, minHeight: 44, borderRadius: 22, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: `rgba(255,255,255,${pressed ? 0.26 : 0.16})` })}>
        <Text allowFontScaling={false} style={{ fontFamily: H, fontSize: 15, color: '#FFFFFF' }}>{st('settingsDone')}</Text>
      </Pressable>
    </View>
  </Modal>;
}
