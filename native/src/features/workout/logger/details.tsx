import { useEffect, useMemo, useState } from 'react';
import { Text, View, useWindowDimensions } from 'react-native';
import { GestureDetector, ScrollView, usePanGesture } from 'react-native-gesture-handler';
import Animated, { Easing, FadeIn, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';
import { SvgText } from '@/components/svg-text';
import { alpha, font, tabular } from '@/components/kit-style';
import { Tappable } from '@/components/tappable';
import { useTheme } from '@/design/theme-provider';
import { epley } from '../training-data';
import { tr } from '../tr';
import { trainingNav } from '../nav';
import { restingPoint, rubberBand, sheetDims, sheetProgress, type SheetDims, type SheetStop } from './look';
import type { ExerciseDetails, ExerciseView } from './model';
import { Glyph } from './glyph';
import { LT, num, wr, type LoggerColors } from './parts';

const day = (at: number) => Number.isFinite(at) ? new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '';
/** The bar's line (the design's v34 logger): today's best set and its estimated one rep max once it beats the best before
 * today, else that best before, else a first-time line. Before a set is logged today it is the best before. */
export function barLine(d: ExerciseDetails, e: ExerciseView) {
  if (e.best && (!d.best || epley(e.best.w, e.best.r) > epley(d.best.w, d.best.r))) {
    return tr('wkBarToday', { set: wr(e.best.w, e.best.r), n: Math.round(epley(e.best.w, e.best.r)) });
  }
  return d.best ? tr('wkBarBest', { set: wr(d.best.w, d.best.r), n: Math.round(epley(d.best.w, d.best.r)) }) : tr('wkBarNew');
}

/** An exercise's details (`.dt`): best set, estimated one rep max and today's volume, the weight that would set a record,
 * the trend, last time and the muscles. */
export function DetailsContent({ e, d, col }: { e: ExerciseView; d: ExerciseDetails; col: LoggerColors }) {
  const { c, go } = col;
  const h4 = (text: string) => <LT w={700} s={13} lines={2} color={c['text-muted']} style={{ marginTop: 18, marginBottom: 8 }}>{text}</LT>;
  const tile = (value: string, label: string) => <View style={{ flex: 1, minWidth: 0, gap: 2, paddingVertical: 11, paddingHorizontal: 10, borderRadius: 14, backgroundColor: col.field }}>
    <LT w={700} s={17} num fit color={c.text}>{value}</LT>
    <LT w={600} s={11.5} lines={2} color={c['text-muted']}>{label}</LT>
  </View>;
  return <View>
    <View style={{ flexDirection: 'row', gap: 8 }}>
      {tile(d.best ? wr(d.best.w, d.best.r) : '–', tr('wkBestSet'))}
      {tile(d.e1rm ? String(Math.round(d.e1rm)) : '–', tr('wkE1rm'))}
      {tile(num(e.volume), tr('wkVolToday'))}
    </View>
    {d.record && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 14, backgroundColor: alpha(c.warning, 0.12) }}>
      <Glyph name="trophy" size={16} weight={2} color={c.warning} />
      <Text style={[font(600, 13.5), { color: c.text, flex: 1 }]}>{tr('wkRecordOn')}<Text style={[font(700, 13.5), tabular]}>{wr(d.record.w, d.record.r)}</Text></Text>
    </View>}
    {h4(tr('wkChartTitle', { unit: e.unit }))}
    {d.trend.length > 1 ? <Trend d={d} unit={e.unit} col={col} /> : <LT w={500} s={13} lines={3} color={c['text-muted']}>{tr('wkNoTrend')}</LT>}
    {d.last && <>
      {h4(tr('wkLastOn', { date: day(d.last.at) }))}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 8, rowGap: 4 }}>
        {d.last.sets.map((s, i) => <View key={i} style={{ flexDirection: 'row', gap: 8 }}>
          {i > 0 && <LT w={700} s={15} color={c['text-muted']}>·</LT>}
          <LT w={700} s={15} num color={c.text}>{wr(s.w, s.r)}</LT>
        </View>)}
      </View>
    </>}
    {(d.main || d.more.length > 0) && <>
      {h4(tr('wkMuscles'))}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {d.main && <View style={{ paddingVertical: 6, paddingHorizontal: 11, borderRadius: 999, backgroundColor: alpha(go, 0.16) }}><LT w={700} s={13} color={go}>{d.main}</LT></View>}
        {d.more.map(m => <View key={m} style={{ paddingVertical: 6, paddingHorizontal: 11, borderRadius: 999, backgroundColor: col.field }}><LT w={600} s={13} color={c.text}>{m}</LT></View>)}
      </View>
    </>}
    <Tappable dim="fill" accessibilityRole="button" accessibilityLabel={tr('trainingExHistory')} onPress={() => trainingNav.exercise(e.name)}
      style={{ alignSelf: 'flex-start', marginTop: 18, height: 36, paddingHorizontal: 14, borderRadius: 999, justifyContent: 'center', backgroundColor: col.field }}>
      <LT w={700} s={13} color={c.accent}>{tr('trainingExHistory')}</LT>
    </Tappable>
  </View>;
}

/** The estimated one rep max over the last workouts with this exercise, today's point in the training colour (`.dch`). */
function Trend({ d, unit, col }: { d: ExerciseDetails; unit: string; col: LoggerColors }) {
  const { c, go } = col, pts = d.trend.map(p => p.v), W = 300, H = 92, li = pts.length - 1;
  const lo = Math.min(...pts) * 0.97, hi = Math.max(...pts) * 1.02, span = hi - lo || 1;
  const X = (i: number) => 10 + i * (W - 20) / Math.max(1, li), Y = (v: number) => 8 + (H - 22) * (1 - (v - lo) / span);
  const line = pts.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`).join('');
  const today = d.trend[li].today;
  return <View accessible accessibilityRole="image" accessibilityLabel={tr('wkChartLabel', { a: Math.round(pts[0]), b: Math.round(pts[li]), unit })}>
    <Svg width="100%" height={undefined} viewBox={`0 0 ${W} ${H + 4}`} style={{ aspectRatio: W / (H + 4) }}>
      <Path d={`${line}L${X(li).toFixed(1)} ${H - 14}L${X(0)} ${H - 14}Z`} fill={alpha(c.accent, 0.14)} />
      <Path d={line} fill="none" stroke={c.accent} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
      {pts.map((v, i) => <Circle key={i} cx={X(i)} cy={Y(v)} r={i === li ? 4.5 : 3} fill={today && i === li ? go : c.bg} stroke={today && i === li ? c.bg : c.accent} strokeWidth={2} />)}
      <SvgText x={X(0)} y={H - 1} fill={c['text-muted']} fontFamily={font(600, 11).fontFamily} fontSize={11}>{day(d.trend[0].at)}</SvgText>
      <SvgText x={X(li)} y={H - 1} fill={c['text-muted']} fontFamily={font(600, 11).fontFamily} fontSize={11} textAnchor="end">{today ? tr('wkToday') : day(d.trend[li].at)}</SvgText>
    </Svg>
  </View>;
}

const IOS = Easing.bezier(0.32, 0.72, 0, 1);

/** The pull-up details sheet: a slim bar at the bottom that follows the finger as it is pulled up, and comes to rest tucked
 * away, halfway or full, wherever a release (and its speed) carries it. At half the whole sheet drags; at full its content
 * scrolls, and pulling down from the top drags the sheet again. Everything that moves runs on the UI thread. */
export function DetailsSheet({ e, d, col, top, bottomInset, onBar }: {
  e: ExerciseView; d: ExerciseDetails; col: LoggerColors; top: number; bottomInset: number; onBar: (h: number) => void;
}) {
  const { c } = col, { height: screen } = useWindowDimensions(), { reduceMotion } = useTheme();
  const [bar, setBar] = useState(88), [stop, setStop] = useState<SheetStop>('closed');
  const height = Math.max(0, screen - top);
  const dims = useMemo(() => sheetDims(height, bar), [height, bar]);
  const dv = useSharedValue<SheetDims>(dims), pos = useSharedValue(dims.closed), start = useSharedValue(0), mode = useSharedValue(0), scrollY = useSharedValue(0);
  const stopV = useSharedValue<SheetStop>('closed'), barV = useSharedValue(88);
  const ms = reduceMotion ? 0 : 440;
  useEffect(() => {
    dv.set(dims); barV.set(bar);
    pos.set(withTiming(dims[stopV.value], { duration: 0 }));
  }, [dims, dv, pos, stopV, bar, barV]);
  const settle = (to: SheetStop) => {
    stopV.set(to);
    setStop(to);
    pos.set(withTiming(dv.value[to], { duration: ms, easing: IOS }));
  };
  const pan = usePanGesture({
    activeOffsetY: [-6, 6], failOffsetX: [-14, 14],
    onActivate: ev => {
      'worklet';
      // At full the content scrolls, unless it is already at its top and the finger pulls down: then the sheet follows.
      // The bar always drags the sheet.
      const onBar = ev.y - ev.translationY < barV.value;
      mode.set(onBar || stopV.value !== 'full' || (scrollY.value <= 0 && ev.translationY > 0) ? 1 : 0);
      start.set(pos.value - ev.translationY);
    },
    onUpdate: ev => {
      'worklet';
      if (!mode.value) {
        if (scrollY.value > 0 || ev.translationY <= 0) return;
        mode.set(1); start.set(pos.value - ev.translationY);
      }
      pos.set(rubberBand(start.value + ev.translationY, dv.value));
    },
    onDeactivate: ev => {
      'worklet';
      if (!mode.value) return;
      mode.set(0);
      const to = ev.canceled ? stopV.value : restingPoint(pos.value, ev.velocityY / 1000, dv.value);
      stopV.set(to);
      pos.set(withTiming(dv.value[to], { duration: ms, easing: IOS }));
      runOnJS(setStop)(to);
    },
  });
  const sheet = useAnimatedStyle(() => ({ transform: [{ translateY: pos.value }] }));
  const dim = useAnimatedStyle(() => ({ opacity: sheetProgress(pos.value, dv.value) }));
  const chev = useAnimatedStyle(() => ({ transform: [{ rotate: `${sheetProgress(pos.value, dv.value) * 180}deg` }] }));
  // Tucked away, only the bar shows: the details under it fade in as the sheet comes up.
  const body = useAnimatedStyle(() => ({ opacity: Math.min(1, sheetProgress(pos.value, dv.value) * 4) }));
  const full = stop === 'full', closed = stop === 'closed';
  // Tucked away, the dim behind the sheet and the details under its bar are out of sight, so VoiceOver skips them too.
  const hidden = closed ? { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const } : {};
  return <>
    <Animated.View pointerEvents={closed ? 'none' : 'auto'} {...hidden} style={[{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, zIndex: 19, backgroundColor: col.k.scrim }, dim]}>
      <Tappable dim="none" accessible={!closed} accessibilityRole="button" accessibilityLabel={tr('wkCloseDetails')} onPress={() => settle('closed')} style={{ flex: 1 }} />
    </Animated.View>
    <GestureDetector gesture={pan}>
      <Animated.View testID="details-sheet" accessibilityLabel={tr('wkDetailsOf', { name: e.label })}
        style={[{ position: 'absolute', left: 0, right: 0, top, height, zIndex: 20, borderTopLeftRadius: 26, borderTopRightRadius: 26, backgroundColor: c.surface,
          boxShadow: `0px -10px 30px -12px rgba(0,0,0,0.35), 0px -1px 0px ${c.hair}` }, sheet]}>
        <View onLayout={ev => { const h = Math.round(ev.nativeEvent.layout.height); setBar(h); onBar(h); }}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 18, paddingHorizontal: 22, paddingBottom: Math.max(30, bottomInset + 8) }}>
          <View style={{ position: 'absolute', top: 7, alignSelf: 'center', left: '50%', marginLeft: -18, width: 36, height: 5, borderRadius: 3, backgroundColor: c['hair-2'] }} />
          <Tappable dim="none" testID="details-bar" accessibilityRole="button" accessibilityState={{ expanded: stop !== 'closed' }}
            accessibilityLabel={stop === 'closed' ? tr('wkDetailsBar', { name: e.label }) : tr(full ? 'wkShowLess' : 'wkShowAll', { name: e.label })}
            onPress={() => settle(stop === 'half' ? 'full' : 'half')} style={{ flex: 1, minWidth: 0 }}>
            <LT w={700} s={15} lines={2} color={c.text}>{e.label}</LT>
            <LT w={600} s={12.5} num lines={2} color={c['text-muted']}>{barLine(d, e)}</LT>
          </Tappable>
          <Tappable dim="fill" accessibilityRole="button" accessibilityLabel={stop === 'closed' ? tr('wkDetailsBar', { name: e.label }) : tr('wkCloseDetails')}
            onPress={() => settle(stop === 'closed' ? 'half' : 'closed')} hitSlop={6}
            style={{ width: 32, height: 32, margin: -6, marginLeft: 0, borderRadius: 16, alignItems: 'center', justifyContent: 'center' }}>
            <Animated.View style={chev}><Glyph name="up" size={18} weight={2.2} color={c['text-muted']} /></Animated.View>
          </Tappable>
        </View>
        <Animated.View {...hidden} style={[{ flex: 1, marginTop: -14 }, body]}>
          <ScrollView simultaneousWith={pan} scrollEnabled={full} bounces={false} showsVerticalScrollIndicator={false} scrollEventThrottle={16}
            onScroll={ev => { scrollY.set(ev.nativeEvent.contentOffset.y); }} style={{ flex: 1 }}
            contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 + bottomInset }}>
            <DetailsContent e={e} d={d} col={col} />
          </ScrollView>
        </Animated.View>
      </Animated.View>
    </GestureDetector>
  </>;
}

/** The card stretched open to full screen with the details (`.big`). Pulling its header down, or the close button, shrinks it. */
export function StretchView({ e, d, eyebrow, col, top, bottomInset, onClose }: {
  e: ExerciseView; d: ExerciseDetails; eyebrow: string; col: LoggerColors; top: number; bottomInset: number; onClose: () => void;
}) {
  const { c } = col, { reduceMotion } = useTheme(), y = useSharedValue(0);
  const pull = usePanGesture({
    activeOffsetY: [-8, 8],
    onUpdate: ev => { 'worklet'; y.set(Math.max(0, ev.translationY) * 0.5); },
    onDeactivate: ev => {
      'worklet';
      if (!ev.canceled && ev.translationY > 34) runOnJS(onClose)();
      else y.set(withTiming(0, { duration: 200 }));
    },
  });
  const follow = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  // In light the page colour is also the tiles' colour, so the stretched card is white, like the pull-up sheet.
  return <Animated.View entering={reduceMotion ? undefined : FadeIn.duration(380)} testID="details-stretch" accessibilityViewIsModal accessibilityLabel={tr('wkDetailsOf', { name: e.label })}
    style={[{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, zIndex: 18, backgroundColor: col.dark ? c.bg : col.card, paddingTop: top }, follow]}>
    <GestureDetector gesture={pull}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10, paddingTop: 26, paddingHorizontal: 18, paddingBottom: 14 }}>
        <View style={{ position: 'absolute', top: 7, left: '50%', marginLeft: -18, width: 36, height: 5, borderRadius: 3, backgroundColor: c['hair-2'] }} />
        <View style={{ flex: 1, minWidth: 0 }}>
          {eyebrow ? <LT w={700} s={12} color={col.go} style={{ marginBottom: 3 }}>{eyebrow}</LT> : null}
          <LT w={700} s={26} lh={1.1} tr={-0.02} lines={3} color={c.text}>{e.label}</LT>
        </View>
        <Tappable dim="fill" accessibilityRole="button" accessibilityLabel={tr('wkCloseDetails')} onPress={onClose}
          style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: c['surface-2'] }} hitSlop={4}>
          <Glyph name="down" size={20} weight={2.2} color={c['text-muted']} />
        </Tappable>
      </View>
    </GestureDetector>
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 40 + bottomInset }}>
      <DetailsContent e={e} d={d} col={col} />
    </ScrollView>
  </Animated.View>;
}
