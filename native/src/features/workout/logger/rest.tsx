import { useEffect } from 'react';
import { View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { alpha } from '@/components/kit-style';
import { Tappable } from '@/components/tappable';
import type { WorkoutStore } from '@/data/workout/store';
import { useTheme } from '@/design/theme-provider';
import { clock } from '../training-data';
import { tr } from '../tr';
import { useRest } from './chrome';
import { Glyph } from './glyph';
import { LT, type LoggerColors } from './parts';

/** The running rest for this session with its three controls; null while none runs. −15 with 15 seconds or less left ends it. */
export function useRestControls(store: WorkoutStore, sessionId: string) {
  // The buzz at zero comes from RestKeeper alone, however many places show the countdown.
  const rest = useRest(store, sessionId, false);
  if (!rest) return null;
  return {
    ...rest,
    /** Time left as the mockup prints it. */ text: rest.done ? '0:00' : clock(Math.ceil(rest.left) * 1000),
    /** Share of the rest still to go, 1 at the start and 0 at the end. */ part: rest.done ? 0 : Math.min(1, rest.left / rest.total),
    less: () => { if (rest.left <= 15) store.skipTimer(); else store.adjustTimer(-15); },
    more: () => store.adjustTimer(15),
    skip: () => store.skipTimer(),
  };
}
export type RestNow = NonNullable<ReturnType<typeof useRestControls>>;

/** Buzzes once when rest runs out, and a moment later ("0:00" stays on screen) clears it, as before. Draws nothing, so the
 * ticking stays out of the rest of the screen. */
export function RestKeeper({ store, sessionId }: { store: WorkoutStore; sessionId: string }) {
  const rest = useRest(store, sessionId);
  useEffect(() => {
    if (!rest?.done) return;
    const id = setTimeout(() => { if (store.timer()?.setId === rest.timer.setId) store.skipTimer(); }, 3200);
    return () => clearTimeout(id);
  }, [rest?.done, rest?.timer.setId, store]);
  return null;
}

/** The ring that drains as rest runs out (`.rr`). */
export function RestRing({ size, part, col }: { size: number; part: number; col: LoggerColors }) {
  const r = size / 2 - 3, c = 2 * Math.PI * r;
  return <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ transform: [{ rotate: '-90deg' }] }} accessible={false}>
    <Circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={alpha(col.go, 0.22)} strokeWidth={4} />
    <Circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={col.go} strokeWidth={4} strokeLinecap="round" strokeDasharray={`${c} ${c}`} strokeDashoffset={c * (1 - part)} />
  </Svg>;
}

/** −15, +15 and Skip, in each place's own size. */
export function RestButtons({ rest, col, h, size, bg, minW = 44 }: { rest: RestNow; col: LoggerColors; h: number; size: number; bg?: string; minW?: number }) {
  const b = (label: string, spoken: string, run: () => void, skip = false) => <Tappable key={label} dim="fill" accessibilityRole="button" accessibilityLabel={spoken} onPress={run}
    hitSlop={h < 44 ? { top: (44 - h) / 2, bottom: (44 - h) / 2 } : undefined}
    style={{ height: h, minWidth: minW, paddingHorizontal: 10, borderRadius: 999, alignItems: 'center', justifyContent: 'center',
      backgroundColor: skip && !bg ? alpha(col.go, 0.14) : bg }}>
    <LT w={700} s={size} num color={skip ? col.go : col.c.text}>{label}</LT>
  </Tappable>;
  return <>
    {b('−15', tr('trainingLess15'), rest.less)}
    {b('+15', tr('trainingMore15'), rest.more)}
    {b(tr('trainingSkip'), tr('trainingSkipRest'), rest.skip, true)}
  </>;
}

/** The floating capsule (`.rcap`): ring, time left, −15, +15 and Skip. Tapping the time opens the full rest screen. */
export function RestCapsule({ rest, col, onExpand }: { rest: RestNow; col: LoggerColors; onExpand: () => void }) {
  const { reduceMotion } = useTheme();
  return <Animated.View entering={reduceMotion ? undefined : FadeInDown.duration(300)} testID="rest-bar" accessibilityRole="timer" accessibilityLabel={tr('trainingRestTimer')}
    style={{ height: 64, borderRadius: 999, backgroundColor: col.pill, flexDirection: 'row', alignItems: 'center', gap: 4, paddingLeft: 12, paddingRight: 8,
      boxShadow: `${col.k.lift}, 0px 0px 0px 1px ${col.c.hair}` }}>
    <RestRing size={40} part={rest.part} col={col} />
    <Tappable dim="text" accessibilityRole="button" accessibilityLabel={tr('trainingExpandRest')} onPress={onExpand}
      style={{ flex: 1, minWidth: 0, marginLeft: 6, height: 52, justifyContent: 'center' }}>
      <LT w={700} s={20} lh={1.1} num color={col.c.text}>{rest.text}</LT>
      <LT w={600} s={12} lh={1.1} color={alpha(col.c.text, 0.65)}>{tr('wkRest')}</LT>
    </Tappable>
    <RestButtons rest={rest} col={col} h={44} size={14} minW={48} />
  </Animated.View>;
}

/** The countdown between sets (`.rin`), right above the set to do next. */
export function RestInline({ rest, col }: { rest: RestNow; col: LoggerColors }) {
  return <View testID="rest-bar" accessibilityRole="timer" accessibilityLabel={tr('trainingRestTimer')}
    style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 44, marginLeft: 4, paddingLeft: 2, paddingRight: 4 }}>
    <View style={{ marginRight: 4 }}><RestRing size={26} part={rest.part} col={col} /></View>
    <LT w={600} s={13} num color={col.c['text-muted']} style={{ flex: 1 }}>
      <LT w={700} s={17} num color={col.c.text}>{rest.text}</LT>{` ${tr('wkRest').toLowerCase()}`}
    </LT>
    <RestButtons rest={rest} col={col} h={32} size={13} bg={col.field} />
  </View>;
}

/** The small controls under a Log button that counts down (`.rmini`). */
export function RestMini({ rest, col, inset = 40 }: { rest: RestNow; col: LoggerColors; inset?: number }) {
  return <View testID="rest-bar" accessibilityRole="timer" accessibilityLabel={tr('trainingRestTimer')}
    style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingLeft: inset, paddingRight: 4, paddingBottom: 2 }}>
    <Glyph name="timer" size={14} weight={2} color={col.c['text-muted']} />
    <LT w={600} s={12.5} color={col.c['text-muted']} style={{ marginLeft: 2, marginRight: 'auto' }}>{tr('wkRest')}</LT>
    <RestButtons rest={rest} col={col} h={30} size={12.5} bg={col.field} minW={42} />
  </View>;
}

/** The rest in the header (`.hbar`): a draining bar with −15, +15 and Skip. */
export function HeaderRest({ rest, col }: { rest: RestNow; col: LoggerColors }) {
  return <View testID="rest-bar" accessibilityRole="timer" accessibilityLabel={tr('trainingRestTimer')}
    style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingLeft: 20, paddingRight: 12, paddingBottom: 10 }}>
    <View style={{ flex: 1, height: 4, borderRadius: 2, marginRight: 6, overflow: 'hidden', backgroundColor: alpha(col.go, 0.2) }}>
      <View style={{ width: `${rest.part * 100}%`, height: '100%', backgroundColor: col.go }} />
    </View>
    <RestButtons rest={rest} col={col} h={32} size={13} bg={col.c['surface-2']} />
  </View>;
}
