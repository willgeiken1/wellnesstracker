import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { ScrollView, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { font, tabular, useKit, useSelectionHaptic } from '@/components/kit';
import { t } from '@/i18n/en';
import { parseTime } from '@/features/reminders/plan';
import { clockHM, type ClockUnit } from './clock';

/*
 * A time on wheels, in the card under its row (mockup `.st-rmw`): the hour, five-minute steps, and AM or PM on a 12-hour
 * clock. One band runs behind the picked line. The picker the app already has is not used here: on this React Native it
 * draws a band of its own on every wheel and cuts short words off in a narrow one.
 */

const LINE = 36, SHOWN = 5, WIDE = 68, STEP = 5;
/** How far text may grow in the wheel, so its three wheels still fit the card. The pill above says the time at full size. */
const MOST = 1.6;
/** How long after a wheel stops moving its choice is kept. */
const SETTLE_MS = 90;

const pad2 = (n: number) => String(n).padStart(2, '0');
const HOURS_12 = Array.from({ length: 12 }, (_, i) => String(i || 12)), HOURS_24 = Array.from({ length: 24 }, (_, i) => pad2(i));
const MINUTES = Array.from({ length: 60 / STEP }, (_, i) => pad2(i * STEP)), HALVES = ['AM', 'PM'];

/** `value` and what `onChange` gives are times as Settings keeps them, "5:30 PM", whatever clock is shown. */
export function TimeWheel({ value, clock, onChange, testID }: { value: string; clock: ClockUnit; onChange: (time: string) => void; testID?: string }) {
  const k = useKit(), scale = Math.min(MOST, Math.max(1, useWindowDimensions().fontScale || 1)), line = Math.round(LINE * scale);
  const { hour, minute } = parseTime(value), h24 = clock === '24', at5 = Math.round(minute / STEP) % MINUTES.length;
  // What the wheels say together, so two that stop at the same moment both count.
  const now = useRef({ h: hour, m: at5 });
  useEffect(() => { now.current = { h: hour, m: at5 }; }, [hour, at5]);
  const keep = (part: Partial<{ h: number; m: number }>) => { now.current = { ...now.current, ...part }; onChange(clockHM(now.current.h, now.current.m * STEP, '12')); };
  const fade = (top: boolean) => <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, height: line * 1.7, ...(top ? { top: 0 } : { bottom: 0 }) }}>
    <Svg width="100%" height="100%"><Defs><LinearGradient id={top ? 'whTop' : 'whEnd'} x1="0" y1={top ? 0 : 1} x2="0" y2={top ? 1 : 0}>
      <Stop offset="0" stopColor={k.cardBg} stopOpacity={1} /><Stop offset="1" stopColor={k.cardBg} stopOpacity={0} />
    </LinearGradient></Defs><Rect x="0" y="0" width="100%" height="100%" fill={`url(#${top ? 'whTop' : 'whEnd'})`} /></Svg>
  </View>;
  return <View testID={testID} style={{ height: line * SHOWN, marginHorizontal: 16, marginBottom: 12, flexDirection: 'row', justifyContent: 'center' }}>
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: (line * (SHOWN - 1)) / 2, height: line, borderRadius: 10, backgroundColor: k.fill }} />
    <Wheel testID={testID && `${testID}-hour`} label={t('settingsWheelHour')} items={h24 ? HOURS_24 : HOURS_12} at={h24 ? hour : hour % 12} line={line} width={WIDE * scale}
      onPick={i => keep({ h: h24 ? i : i + (now.current.h >= 12 ? 12 : 0) })} />
    <Wheel testID={testID && `${testID}-minute`} label={t('settingsWheelMinute')} items={MINUTES} at={at5} line={line} width={WIDE * scale} onPick={i => keep({ m: i })} />
    {h24 ? null : <Wheel testID={testID && `${testID}-half`} label={t('settingsWheelHalf')} items={HALVES} at={hour >= 12 ? 1 : 0} line={line} width={WIDE * scale} onPick={i => keep({ h: (now.current.h % 12) + i * 12 })} />}
    {fade(true)}{fade(false)}
  </View>;
}

/** One wheel: a list that stops on a line, with a tick as each line passes. VoiceOver moves it a line at a time with a swipe up or down. */
function Wheel({ label, items, at, line, width, onPick, testID }: {
  label: string; items: readonly string[]; at: number; line: number; width: number; onPick: (i: number) => void; testID?: string;
}) {
  const k = useKit(), haptic = useSelectionHaptic(), ref = useRef<ComponentRef<typeof ScrollView>>(null);
  const [now, setNow] = useState(at), moved = useRef<{ i: number; timer: ReturnType<typeof setTimeout> } | null>(null), pick = useRef(onPick), placed = useRef(false);
  useEffect(() => { pick.current = onPick; }, [onPick]);
  // Closed while it still turns: the line it is on is the one that was picked.
  useEffect(() => () => { const m = moved.current; if (m) { clearTimeout(m.timer); pick.current(m.i); } }, []);
  const settle = (i: number) => {
    if (moved.current) clearTimeout(moved.current.timer);
    moved.current = { i, timer: setTimeout(() => { moved.current = null; if (i !== at) pick.current(i); }, SETTLE_MS) };
  };
  const step = (d: 1 | -1) => {
    const i = Math.max(0, Math.min(items.length - 1, now + d));
    if (i === now) return;
    setNow(i); ref.current?.scrollTo({ y: i * line, animated: !k.reduceMotion }); pick.current(i);
  };
  return <View testID={testID} accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ text: items[now] }}
    accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]} onAccessibilityAction={e => step(e.nativeEvent.actionName === 'increment' ? 1 : -1)} style={{ width }}>
    <ScrollView ref={ref} testID={testID && `${testID}-list`} nestedScrollEnabled showsVerticalScrollIndicator={false} snapToInterval={line} decelerationRate="fast" scrollEventThrottle={16} contentOffset={{ x: 0, y: at * line }}
      onLayout={() => { if (placed.current) return; placed.current = true; ref.current?.scrollTo({ y: at * line, animated: false }); }}
      onScroll={e => {
        const i = Math.max(0, Math.min(items.length - 1, Math.round(e.nativeEvent.contentOffset.y / line)));
        if (i !== now) { setNow(i); haptic(); }
        settle(i);
      }}
      contentContainerStyle={{ paddingVertical: (line * (SHOWN - 1)) / 2 }}>
      {items.map((x, i) => <View key={x} style={{ height: line, alignItems: 'center', justifyContent: 'center' }}>
        <Text allowFontScaling maxFontSizeMultiplier={MOST} style={[font(i === now ? 600 : 500, 20), tabular, { color: i === now ? k.c.text : k.c['text-muted'] }]}>{x}</Text>
      </View>)}
    </ScrollView>
  </View>;
}
