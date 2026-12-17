import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useAuth } from '@/auth/provider';
import { Icon } from '@/components/icon';
import { selectionTick } from '@/components/selection-haptic';
import { alpha, capitals, mix } from '@/components/kit-style';
import type { ThemeColors, ThemeMode } from '@/design/tokens';
import type { TileRenderProps } from '@/features/tiles';
import type { TileLiveLabel } from '@/features/tiles/types';
import { trainingNav } from '../workout/nav';
import { IconChip, Material, S, T, TileButton, useTrainingData } from '../workout/tiles/parts';
import { tr } from '../workout/tr';
import { frequency, timesPerWeek, weeklySets } from './model';
import { SPLIT_PRESETS, dayKinds, type SplitPreset } from './presets';
import { SplitStore, type SplitView } from './store';
import { restName, runLine, upIndex } from './a-lines';
import { AIcon } from './a-ui';
import { undoToast, weekdayOfToday } from './ui';

/** The split store and today's view, read again whenever the repository changes or the minute turns. */
export function useSplit(): { store: SplitStore; view: SplitView | null } | null {
  const { repository } = useAuth(), data = useTrainingData();
  // `data` is new with every repository revision and minute, and its clock is the one the view reads, so the React
  // Compiler (which memoizes on what the body reads) recomputes the view whenever the data or the minute changes.
  const now = data?.now;
  return useMemo(() => {
    if (!repository) return null;
    const store = new SplitStore(repository);
    return { store, view: store.view(now == null ? new Date() : new Date(now)) };
  }, [repository, now]);
}

/** "Each muscle 2× a week" for a preset, from its days' sets. */
export function presetFrequency(store: SplitStore, p: SplitPreset) {
  const days = p.days.map(d => d.ex.map(([name, sets]) => ({ name, sets })));
  return frequency(weeklySets(days, timesPerWeek({ mode: 'rotate', perWeek: p.perWeek, week: [...p.week] }, p.days.length), store.muscles));
}
export const scheduleLine = (v: Pick<SplitView, 'def'>) => v.def.mode === 'rotate'
  ? tr('splitSchedRotate', { n: v.def.perWeek }) : tr('splitSchedWeekdays', { n: v.def.week.filter(w => w >= 0).length });

/** The Split tile (Insight Mockup v21): a one-time picker until a split is chosen, then today's day and the week. */
export function SplitTile(p: TileRenderProps) {
  const split = useSplit(), chosen = !!split?.view, { preview } = p;
  useEffect(() => { if (!preview && chosenNow !== chosen) { chosenNow = chosen; heard.forEach(f => f()); } }, [chosen, preview]);
  if (!split) return null;
  return split.view ? <Tracker {...p} store={split.store} v={split.view} /> : <Picker {...p} store={split.store} />;
}

/** Whether the tile on the page shows a split, for what a tap on the tile opens (the picker's cards take their own taps). */
let chosenNow = false, labelNow = '';
export function openSplit() { if (chosenNow) trainingNav.plan(); }
const heard = new Set<() => void>();
/** The track's days as VoiceOver actions on the tile ("Switch to Pull B"), while a tap on a day switches it. */
let trackNow: { actions: { name: string; label: string }[]; pick: (i: number) => void } | null = null;
/** What VoiceOver reads for the whole tile once a split is chosen: "Edit Upper Lower", how it runs and today's day. */
export const splitTileLabel: TileLiveLabel = {
  subscribe: f => { heard.add(f); return () => { heard.delete(f); }; },
  get: () => chosenNow && labelNow ? labelNow : tr('splitTileLabel'),
  more: () => chosenNow && trackNow ? trackNow.actions : [],
  run: name => { const m = /^track-(\d+)$/.exec(name); if (m && trackNow) trackNow.pick(Number(m[1])); },
};
const setLabel = (x: string) => { if (x !== labelNow) { labelNow = x; heard.forEach(f => f()); } };

/* ---------- the first-time picker ---------- */
// The cards sink a touch while held, and stay still with Reduce Motion.
const CARD_W = 250, CARD_H = 184, CARD_GAP = 10, CARD_PRESS_SCALE = 0.98;
function Picker(p: TileRenderProps & { store: SplitStore }) {
  const { colors, mode, size, body, editing, preview, store, reduceMotion } = p, tint = colors.training;
  const [page, setPage] = useState(0);
  const live = !editing && !preview, sink = live && !reduceMotion;
  if (size !== 'L') {
    // S and M have no room for the cards: the lead and one button that opens every split.
    return <View style={{ flex: 1 }}>
      <View style={{ flexDirection: size === 'M' ? 'row' : 'column', alignItems: size === 'M' ? 'center' : 'flex-start', gap: size === 'M' ? 12 : 10 }}>
        <IconChip name="sp-split" color={tint} size={size === 'M' ? 40 : 34} icon={size === 'M' ? 20 : 18} radius={12} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <T w={700} s={size === 'M' ? 19 : 16} lh={1.15} tr={-0.02} c={colors.text} lines={2}>{tr('splitChooseTitle')}</T>
          {size === 'M' ? <S colors={colors} lines={2} style={{ marginTop: 3 }}>{tr('splitChooseShortLead')}</S> : null}
        </View>
      </View>
      {size === 'S' ? <S colors={colors} lines={2} style={{ marginTop: 6 }}>{tr('splitChooseShortLead')}</S> : null}
      <View style={{ marginTop: 'auto' }}>
        <TileButton label={tr('splitChooseButton')} icon="sp-split" small w={body.w} tint={tint} colors={colors} mode={mode} a11y={tr('splitChooseASplit')}
          onPress={live ? () => trainingNav.splitSheet({ view: 'new' }) : undefined} />
      </View>
    </View>;
  }
  const count = SPLIT_PRESETS.length + 1;
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
    const i = contentOffset.x + layoutMeasurement.width >= contentSize.width - 4 ? count - 1 : Math.round(contentOffset.x / (CARD_W + CARD_GAP));
    if (i !== page) setPage(Math.max(0, Math.min(count - 1, i)));
  };
  // L sizes to what it shows (TileDef.fit), so the picker does not stretch.
  return <View testID="split-picker">
    <T w={700} s={19} lh={1.15} tr={-0.02} c={colors.text} style={{ marginTop: 0 }}>{tr('splitChooseTitle')}</T>
    <S colors={colors} lines={2} style={{ marginTop: 3, lineHeight: 16.25 }}>{tr('splitChooseLead')}</S>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={CARD_W + CARD_GAP} decelerationRate="fast" disableIntervalMomentum
      scrollEnabled={live} onScroll={onScroll} scrollEventThrottle={32} accessibilityRole="list"
      style={{ marginTop: 12, marginHorizontal: -16, flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 2, paddingBottom: 10, gap: CARD_GAP }}>
      {SPLIT_PRESETS.map(preset => <PresetCard key={preset.key} preset={preset} store={store} colors={colors} mode={mode} live={live} sink={sink} />)}
      <Pressable accessibilityRole="button" accessibilityLabel={`${tr('splitBuildOwn')}. ${tr('splitBuildOwnBody')}`} disabled={!live} onPress={() => trainingNav.splitNew()}
        testID="split-build-own"
        style={({ pressed }) => ({ width: CARD_W, height: CARD_H, borderRadius: 18, borderWidth: 1.5, borderColor: alpha(tint, 0.45), padding: 14, paddingBottom: 12,
          justifyContent: 'center', alignItems: 'flex-start', transform: [{ scale: pressed && sink ? CARD_PRESS_SCALE : 1 }] })}>
        <IconChip name="plus" color={tint} size={40} icon={20} radius={13} />
        <T w={700} s={17} lh={1.15} tr={-0.02} c={colors.text} style={{ marginTop: 12 }}>{tr('splitBuildOwn')}</T>
        <S colors={colors} size={12} lines={3} style={{ marginTop: 6 }}>{tr('splitBuildOwnBody')}</S>
      </Pressable>
    </ScrollView>
    <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 4 }} accessible accessibilityLabel={tr('splitPageOf', { n: page + 1, total: count })}>
      {Array.from({ length: count }, (_, i) => <View key={i} style={{ width: i === page ? 18 : 6, height: 6, borderRadius: 3,
        backgroundColor: i === page ? tint : alpha(colors.text, 0.18) }} />)}
    </View>
  </View>;
}

function PresetCard({ preset, store, colors, mode, live, sink }: { preset: SplitPreset; store: SplitStore; colors: ThemeColors; mode: ThemeMode; live: boolean; sink: boolean }) {
  const tint = colors.training, freq = presetFrequency(store, preset) === 2 ? tr('splitFreq2') : tr('splitFreq1');
  const days = tr(preset.days.length === 1 ? 'splitDays_one' : 'splitDays_other', { n: preset.days.length });
  return <Pressable accessibilityRole="button" disabled={!live} onPress={() => trainingNav.splitSetup(preset.key)} testID={`split-card-${preset.key}`}
    accessibilityLabel={tr('splitPresetLabel', { name: preset.name, days, freq: tr('splitNAWeek', { n: preset.perWeek }), blurb: preset.blurb })}
    style={({ pressed }) => ({ width: CARD_W, height: CARD_H, transform: [{ scale: pressed && sink ? CARD_PRESS_SCALE : 1 }] })}>
    <Material kind="plate" mode={mode} colors={colors} radius={18} w={CARD_W} h={CARD_H}>
      <View style={{ flex: 1, paddingTop: 14, paddingHorizontal: 14, paddingBottom: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <T w={700} s={17} lh={1.15} tr={-0.02} c={colors.text} style={{ flex: 1, minWidth: 0 }}>{preset.name}</T>
          <View style={{ height: 22, paddingHorizontal: 8, borderRadius: 999, justifyContent: 'center', backgroundColor: alpha(tint, 0.14) }}>
            <T w={700} s={11} lh={1} c={tint}>{preset.level}</T>
          </View>
        </View>
        <S colors={colors} size={12} lines={2} style={{ marginTop: 6 }}>{preset.blurb}</S>
        <View style={{ marginTop: 'auto', minWidth: 0 }}>
          <T w={700} s={12} lh={1.2} c={mix(tint, colors.text, 0.8)} style={{ marginBottom: 8 }}>{dayKinds(preset.days).join(' · ')}</T>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            {Array.from({ length: preset.perWeek }, (_, i) => <Material key={i} kind="fill" fill={tint} mode={mode} colors={colors} radius={13} w={26} h={26}>
              <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><T w={700} s={10} lh={1} c={colors['on-accent']} num>{i + 1}</T></View>
            </Material>)}
            <T w={600} s={11.5} c={colors['text-muted']} style={{ marginLeft: 3 }}>{tr('splitAWeek')}</T>
          </View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 10 }}>
          <T w={600} s={11.5} c={colors['text-muted']}>{freq}</T>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <T w={700} s={11.5} c={tint}>{tr('splitChooseButton')}</T>
            <Icon name="chevron-right" size={14} color={tint} />
          </View>
        </View>
      </View>
    </Material>
  </Pressable>;
}

/* ---------- the tracker ---------- */
/** A tap on the track (Insight Mockup v40): that day is up, with Undo; the toast says which day waits, or that one is back. */
function pickOnTrack(store: SplitStore, v: SplitView, i: number) {
  const r = store.trackPick(i);
  if (!r) return;
  selectionTick(store.repo);
  const name = (k: number) => v.days[k]?.name ?? '';
  undoToast(r.back ? tr('splitToastBack', { name: name(i) })
    : r.waits >= 0 ? tr('splitToastSwapNext', { to: name(i), name: name(r.waits) }) : tr('splitToastIsNext', { to: name(i) }), r.undo);
}
/**
 * The split tile once a split is chosen (split-editor-final, direction A `tile tA`): the split's name and how it runs,
 * Edit, and a station track of its days in order with today's marked, then back to the first. Set weekdays shows Monday
 * to Sunday. A tap on the tile opens the editor ("Edit Upper Lower"). In Rotate in order with two training days or more,
 * and no workout going, the track's training days take their own taps (Mockup v40, Will Dec 17 "Tap the track"): the day
 * tapped is up, the day it replaces waits on a ring and comes next, and a tap on that ring puts it back. VoiceOver reaches
 * the same switch through the tile's actions. L adds the Then line, with "Tap a day to switch", and ends there.
 */
function Tracker(p: TileRenderProps & { store: SplitStore; v: SplitView }) {
  const { colors: c, mode, size, body, frame, v, editing, preview } = p;
  const live = !editing && !preview, dark = mode === 'dark', rotate = v.def.mode === 'rotate';
  // The tile's own colour (Training's, or the one picked under Colour), as the mockup draws `.spa-ic` and `.spa-edit`.
  const accent = p.tint, fill = dark ? c['surface-2'] : mix(c.text, c.surface, 0.065);
  // Edit reads as the tile's action, but it is a label: the press belongs to the whole tile.
  const edit = <View testID="split-edit" importantForAccessibility="no-hide-descendants" style={{ height: 34, minWidth: 34, borderRadius: 999, flexDirection: 'row', alignItems: 'center',
    justifyContent: 'center', gap: 6, paddingHorizontal: size === 'S' ? 0 : 14, backgroundColor: alpha(accent, 0.14) }}>
    <Icon name="edit" size={15} color={accent} />
    {size === 'S' ? null : <T w={700} s={14} lh={1.2} c={accent}>{tr('saEdit')}</T>}
  </View>;
  const icon = <View style={{ width: size === 'S' ? 34 : 42, height: size === 'S' ? 34 : 42, borderRadius: size === 'S' ? 11 : 13, alignItems: 'center', justifyContent: 'center',
    backgroundColor: alpha(accent, 0.14) }}>
    <AIcon name={rotate ? 'loop' : 'cal'} size={size === 'S' ? 17 : 20} color={accent} />
  </View>;
  const eyebrow = <T w={700} s={11.5} lh={1.3} tr={0.06} c={c['text-muted']} style={capitals}>{tr('saYourSplit')}</T>;
  const name = <T w={700} s={size === 'S' ? 16 : 19} lh={1.2} tr={-0.01} c={c.text} lines={size === 'S' ? 2 : 1}>{v.def.name}</T>;
  const run = <T w={600} s={13} lh={1.35} c={c['text-muted']} lines={size === 'L' ? 2 : 1}>{runLine(v.def)}</T>;
  // The tile's wash (`.tile`): its colour faint at the top left, fading out by the middle.
  const wash = <View pointerEvents="none" style={{ position: 'absolute', left: -16, top: -16, width: frame.w, height: frame.h }}>
    <Svg width={frame.w} height={frame.h}>
      <Defs><LinearGradient id="splitWash" x1="0.38" y1="0" x2="0.62" y2="1">
        <Stop offset="0" stopColor={accent} stopOpacity={0.08} /><Stop offset="0.46" stopColor={accent} stopOpacity={0} />
      </LinearGradient></Defs>
      <Rect x={0} y={0} width={frame.w} height={frame.h} fill="url(#splitWash)" />
    </Svg>
  </View>;
  const on = v.now.kind === 'live' ? v.now.focus : upIndex(v);
  const dayName = (i: number) => { const d = v.days[i]; return d ? (d.rest ? restName(d.name) : d.name) : ''; };
  const waits = v.waits >= 0 && v.days[v.waits] ? v.waits : -1;
  const label = [tr('saTileEdit', { name: v.def.name }), runLine(v.def), on >= 0 ? tr('saStationToday', { name: dayName(on) }) : '',
    waits >= 0 ? tr('saWaitsNext', { name: dayName(waits) }) : ''].filter(Boolean).join('. ');
  useEffect(() => { if (live) setLabel(label); }, [live, label]);
  // The track switches the day only in Rotate in order, with a choice to make and no workout going.
  const switches = live && rotate && size !== 'S' && v.now.kind !== 'live' && v.days.filter(d => !d.rest).length > 1;
  const { store } = p;
  useEffect(() => {
    if (!switches) return;
    const actions = v.days.flatMap((d, i) => d.rest || i === on ? [] : [{ name: `track-${i}`, label: tr(i === waits ? 'saTrackBack' : 'saTrackSwitch', { name: d.name }) }]);
    const now = { actions, pick: (i: number) => pickOnTrack(store, v, i) };
    trackNow = now;
    return () => { if (trackNow === now) trackNow = null; };
  }, [switches, store, v, on, waits]);

  if (size === 'S') {
    const d = on >= 0 ? v.days[on] : undefined, n = d && !d.rest ? v.days.slice(0, on + 1).filter(x => !x.rest).length : 0;
    return <View style={{ flex: 1, minWidth: 0 }} testID="split-tracker">
      {wash}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        {icon}<View style={{ flex: 1 }} />{edit}
      </View>
      <View style={{ marginTop: 6 }}>{eyebrow}</View>
      {name}
      {d ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 'auto' }}>
        <Station n={n} on rest={d.rest} c={c} fill={fill} px={24} />
        <T w={700} s={13} lh={1.2} c={c.text} lines={1} style={{ flex: 1 }}>{d.rest ? restName(d.name) : d.name}</T>
      </View> : null}
    </View>;
  }

  let track: React.ReactNode;
  if (!v.days.length) track = <View style={{ marginTop: 12, padding: 14, borderRadius: 16, backgroundColor: fill }}>
    <T w={600} s={14} lh={1.35} c={c['text-muted']} style={{ textAlign: 'center' }} lines={2}>{tr('saTileEmpty')}</T>
  </View>;
  else if (rotate) {
    let k = 0;
    const gap = Math.max(0, Math.min(8, (7 - v.days.length) * 3));
    track = <Track c={c} gap={gap} w={body.w}>
      {v.days.map((d, i) => {
        if (!d.rest) k++;
        const label = d.rest ? restName(d.name) : d.name;
        const tap = switches && !d.rest ? () => pickOnTrack(store, v, i) : undefined;
        return <StationButton key={d.routineId} testID={`split-station-${i}`} onPress={tap} still={p.reduceMotion}>
          <Station n={k} on={i === on} wait={i === waits} rest={d.rest} c={c} fill={fill} />
          <T w={700} s={12} lh={1.2} c={i === on ? c.text : i === waits ? c.training : c['text-muted']} lines={2} style={{ textAlign: 'center' }}>{label}</T>
        </StationButton>;
      })}
    </Track>;
  } else {
    const abbr = tr('splitWeekdayAbbr').split(','), today = weekdayOfToday(v.today);
    track = <Track c={c} gap={0} w={body.w}>
      {v.def.week.map((di, k) => {
        const d = di >= 0 ? v.days[di] : undefined, train = !!d && !d.rest;
        const n = train ? v.days.slice(0, di + 1).filter(x => !x.rest).length : 0;
        return <StationButton key={k} testID={`split-station-${k}`}>
          <Station n={n} on={k === today} rest={!train} c={c} fill={fill} />
          <T w={700} s={12} lh={1.2} c={k === today ? c.text : c['text-muted']} lines={1} style={{ textAlign: 'center' }}>{abbr[k]}</T>
        </StationButton>;
      })}
    </Track>;
  }
  // At L the tile is as tall as what it shows (TileDef.fit): it ends after the track and its Then line, as the design does.
  return <View style={size === 'L' ? { minWidth: 0 } : { flex: 1, minWidth: 0 }} testID="split-tracker">
    {wash}
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 2 }}>
      {icon}
      <View style={{ flex: 1, minWidth: 0, gap: 1 }}>{eyebrow}{name}{run}</View>
      {edit}
    </View>
    {track}
    {size === 'L' && rotate && v.days.length ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8, paddingLeft: 4 }}>
      <AIcon name="loop" size={14} color={c['text-muted']} />
      <T w={600} s={12.5} lh={1.3} c={c['text-muted']} style={{ flex: 1 }}>{tr('saThenBack', { name: v.days[0].rest ? restName(v.days[0].name) : v.days[0].name })}</T>
      {switches ? <T w={600} s={12.5} lh={1.3} c={c.training} style={{ textAlign: 'right' }}>{tr('saTapToSwitch')}</T> : null}
    </View> : null}
  </View>;
}

/** The track (`.trk`): stations side by side on a hairline that joins their circles. */
function Track({ c, gap, w, children }: { c: ThemeColors; gap: number; w: number; children: React.ReactNode }) {
  return <View style={{ flexDirection: 'row', gap, marginTop: 12 }}>
    <View pointerEvents="none" style={{ position: 'absolute', left: w * 0.07, right: w * 0.07, top: 25, height: 2, borderRadius: 1, backgroundColor: c['hair-2'] }} />
    {children}
  </View>;
}
/**
 * A station's place on the track: part of the tile's picture, or, where the track switches the day, its own tap (the
 * whole column, at least 44 pt, sinking a touch while held). VoiceOver keeps the tile as one button with an action per day.
 */
function StationButton({ testID, children, onPress, still }: { testID?: string; children: React.ReactNode; onPress?: () => void; still?: boolean }) {
  const box = { flex: 1, flexBasis: 0, minWidth: 0, minHeight: 56, alignItems: 'center', gap: 6, paddingTop: 8, paddingBottom: 4 } as const;
  if (!onPress) return <View testID={testID} style={box}>{children}</View>;
  return <Pressable testID={testID} onPress={onPress} accessible={false}
    style={({ pressed }) => [box, { transform: [{ scale: pressed && !still ? 0.94 : 1 }] }]}>
    {children}
  </Pressable>;
}
/**
 * One station (`.st i`): the day's number, filled in Training's colour today, a moon on a ring for a rest day. The day a
 * switch left waiting is a ring in Training's colour (`.spa-stop.w`).
 */
function Station({ n, on, wait = false, rest, c, fill, px = 34 }: { n: number; on: boolean; wait?: boolean; rest: boolean; c: ThemeColors; fill: string; px?: number }) {
  const ring = `0px 0px 0px 4px ${c.surface}`;
  if (wait && !on && !rest) return <View testID="split-station-waits" style={{ width: px, height: px, borderRadius: px / 2, alignItems: 'center', justifyContent: 'center',
    backgroundColor: c.surface, boxShadow: `${ring}, inset 0px 0px 0px 1.5px ${alpha(c.training, 0.7)}` }}>
    <T w={700} s={px > 30 ? 14 : 12} lh={1} c={c.training} num>{String(n)}</T>
  </View>;
  if (rest && !on) return <View style={{ width: px, height: px, borderRadius: px / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surface,
    boxShadow: `${ring}, inset 0px 0px 0px 1.5px ${c['hair-2']}` }}>
    <Icon name="moon" size={px * 0.41} color={c['text-muted']} />
  </View>;
  return <View style={{ width: px, height: px, borderRadius: px / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.training : fill, boxShadow: ring }}>
    {rest ? <Icon name="moon" size={px * 0.41} color={c['on-accent']} />
      : <T w={700} s={px > 30 ? 14 : 12} lh={1} c={on ? c['on-accent'] : c.text} num>{String(n)}</T>}
  </View>;
}
