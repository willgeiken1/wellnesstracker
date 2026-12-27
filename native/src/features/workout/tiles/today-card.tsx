import { useEffect, useRef } from 'react';
import { Pressable, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useAuth } from '@/auth/provider';
import { Icon, type IconName } from '@/components/icon';
import { alpha, capitals } from '@/components/kit-style';
import type { ThemeColors, ThemeMode } from '@/design/tokens';
import type { TileRenderProps } from '@/features/tiles';
import { raised } from '@/features/tiles/depth';
import { TileSurface } from '@/features/tiles/tile-surface';
import { t } from '@/i18n/en';
import { musLine } from '../../splits/a-lines';
import { AIcon, lastLine } from '../../splits/a-ui';
import { lastLogs } from '../../splits/last';
import { useSplit } from '../../splits/tile';
import { exLabel } from '../logger/model';
import { trainingNav } from '../nav';
import { startTraining } from '../start-workout';
import { tr, trCount } from '../tr';
import { Glow, K, S, T, TileButton, useTrainingData } from './parts';
import { setSession } from './session-label';

/** How many of the day's exercises the card lists before "and 3 more". */
const SHOWN = 3;

/**
 * The Training tab's Today card (split-editor-final `hero`): when no workout is going, the day that is up, its first
 * exercises with what each came to last time, and Start. A rest day says so and offers the next day anyway. At L the
 * card is as tall as what it shows (TileDef.fit); S and M keep the short form.
 */
export function TodayCard(p: TileRenderProps) {
  const { colors: c, mode, body, size, frame, editing, preview, reduceMotion } = p;
  const data = useTrainingData(), { repository } = useAuth(), split = useSplit();
  const tint = c.training, live = !editing && !preview;
  const next = data?.plan().next ?? null, v = split?.view ?? null;
  const name = next?.name || t('trainingEmptyWorkout');
  const start = () => { if (repository) void startTraining(repository, next?.routineId); };
  // Today when the split has it planned today (or, with no split, when it was not already done today); otherwise the next one.
  // A rest day is today's, so it reads Today too.
  const when = !next ? t('trainingToday') : v ? (v.now.kind === 'planned' || (size === 'L' && v.now.kind === 'rest') ? t('trainingToday') : t('trainingUpNext'))
    : data?.today === next.last ? t('trainingTomorrow') : t('trainingToday');

  const rest = size === 'L' && v?.now.kind === 'rest';
  // The day's exercises in order, each with its last result ("Last 185 × 8", or New), from the day's own template.
  const rows = size === 'L' && next && split ? split.store.workout.templateExercises(next.routineId) : [];
  const names = rows.map(r => String(r.data.exercise));
  const last = split && names.length ? lastLogs(split.store.workout, names.slice(0, SHOWN)) : new Map();
  const one = (id: string) => repository?.localGet<boolean>(`routineUnilateral:${id}`) === true;
  const count = next ? Math.max(names.length, next.exercises.length) : 0, more = count - SHOWN;
  const sub = rest ? (next ? tr('trainingNextUpName', { name: next.name }) : t('trainingNothingPlanned'))
    : next && data ? trCount('trainingHeroLine', count, { min: data.estimate(next) }) : '';
  const icon: IconName = rest ? 'moon' : 'workouts';
  // The day's muscles under its name, and the day a switch left waiting (Mockup v40 `dsw-mu`, `dsw-wait`).
  const mus = !rest && split && names.length ? musLine(split.store, names) : '';
  const waits = !rest && v && v.waits >= 0 ? v.days[v.waits]?.name ?? '' : '';
  const nextLine = next && data ? tr('trainingNextLine', { when, n: next.exercises.length, min: data.estimate(next) }) : '';

  // The whole tile is one VoiceOver button (session-label): it says what the card shows, and a tap does what Start does.
  const plan = rest && !next, action = plan ? t('trainingOpenPlanSaid') : rest ? tr('trainingTrainAnywayName', { name }) : tr('trainingStartName', { name });
  const said = size !== 'L' ? [tr('trainingCardShortSaid', { name, line: nextLine || when })]
    : rest ? [tr('trainingCardRestSaid', { when }), next ? `${tr('trainingNextUpName', { name: next.name })}.` : `${t('trainingNothingPlanned')}.`]
    : [next && data ? trCount('trainingCardSaid', count, { when, name, min: data.estimate(next) }) : `${when}, ${name}.`,
      mus ? `${mus}.` : '', waits ? `${tr('saWaitsNext', { name: waits })}.` : '',
      names.length ? `${names.slice(0, SHOWN).map((n, i) => lastSaid(exLabel(n), last.get(n), one(rows[i].id))).join('; ')}.` : '',
      more > 0 ? tr('trainingAndMoreSaid', { n: more }) : ''];
  const label = [...said, action].filter(Boolean).join(' ');
  const run = plan ? () => trainingNav.plan() : start;
  useEffect(() => { if (live) setSession(label, action, run); });
  // A switched day eases in (`dsw-in`); the card's first draw doesn't. An animated style on the same view, not a layout
  // animation on a remounted one: the card is never torn down and rebuilt while it animates.
  const dayKey = rest ? 'rest' : next?.routineId ?? '';
  const seen = useRef(dayKey), lift = useSharedValue(0);
  useEffect(() => {
    if (seen.current === dayKey) return;
    seen.current = dayKey;
    if (reduceMotion) return;
    lift.set(1);
    lift.set(withTiming(0, { duration: 420, easing: EASE }));
  }, [dayKey, reduceMotion, lift]);
  const eased = useAnimatedStyle(() => ({ opacity: 1 - 0.75 * lift.get(), transform: [{ translateY: 6 * lift.get() }] }));

  if (size !== 'L') {
    return <View style={{ flex: 1, justifyContent: 'space-between' }}>
      <Glow w={frame.w} h={frame.h} color={tint} />
      <View>
        <K colors={c}>{t('trainingNothingInProgress')}</K>
        <T w={700} s={20} lh={1.2} c={c.text} style={{ marginTop: 8 }}>{name}</T>
        {nextLine ? <S colors={c} style={{ marginTop: 3 }}>{nextLine}</S> : null}
      </View>
      <TileButton label={tr('trainingStartName', { name })} icon="play" small={size === 'S'} w={body.w} tint={tint} colors={c} mode={mode}
        onPress={live ? start : undefined} />
    </View>;
  }

  return <Animated.View testID="today-card" style={eased}>
    <Wash w={frame.w} h={frame.h} color={tint} />
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingTop: 2 }}>
      <View style={{ width: 48, height: 48, borderRadius: 15, alignItems: 'center', justifyContent: 'center',
        backgroundColor: rest ? c['surface-2'] : alpha(tint, 0.15) }}>
        <Icon name={icon} size={22} color={rest ? c['text-muted'] : tint} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <T w={700} s={11.5} lh={1.3} tr={0.06} c={rest ? c['text-muted'] : tint} style={capitals}>{when}</T>
        <T w={700} s={23} lh={1.15} tr={-0.015} c={c.text} lines={2}>{rest ? t('sxRestDay') : name}</T>
        {mus ? <T w={600} s={13} lh={1.35} c={alpha(c.text, 0.86)} lines={2}>{mus}</T> : null}
        {sub ? <T w={600} s={13} lh={1.35} c={c['text-muted']} lines={2}>{sub}</T> : null}
      </View>
    </View>
    {waits ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 }} testID="today-card-waits">
      <AIcon name="loop" size={14} color={tint} />
      <T w={500} s={13.5} lh={1.35} c={tint} style={{ flex: 1 }}>{tr('saWaitsNext', { name: waits })}</T>
    </View> : null}
    {!rest && names.length ? <View style={{ marginTop: 14 }} testID="today-card-exercises">
      {names.slice(0, SHOWN).map((n, i) => <View key={rows[i].id} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12,
        paddingVertical: 10, paddingHorizontal: 2, borderTopWidth: 1, borderTopColor: c.hair }}>
        <T w={600} s={14.5} lh={1.3} c={c.text} lines={2} style={{ flex: 1, minWidth: 0 }}>{exLabel(n)}</T>
        <T w={700} s={14.5} lh={1.3} c={c['text-muted']} num>{lastLine(last.get(n))}</T>
      </View>)}
      {more > 0 ? <T w={600} s={13} lh={1.35} c={c['text-muted']} style={{ paddingTop: 2, paddingHorizontal: 2 }}>{tr('trainingAndMore', { n: more })}</T> : null}
    </View> : null}
    {rest && !next ? null : <HeroButton style={{ marginTop: 14 }} w={body.w} c={c} mode={mode} kind={rest ? 'sec' : 'go'} still={reduceMotion}
      label={rest ? tr('trainingTrainAnywayName', { name }) : tr('trainingStartName', { name })} onPress={live ? start : undefined} />}
  </Animated.View>;
}

/** A switched day easing in (`dsw-in`): from faint and 6 pt low to its place, 0.42 s. */
const EASE = Easing.bezier(0.2, 0.8, 0.2, 1);

/** One exercise as VoiceOver reads it: "Bench press, last 185 by 8", or new. */
function lastSaid(name: string, l: { weight: number; reps: number } | undefined, oneSide: boolean) {
  if (!l) return tr('trainingNewSaid', { name });
  return (l.weight ? tr('trainingLastSaid', { name, w: l.weight, r: l.reps }) : tr('trainingLastSaidBW', { name, r: l.reps })) + (oneSide ? t('trainingASideSaid') : '');
}

/** The card's wash (`.hero`): Training's colour faint at the top left, gone by the middle. */
function Wash({ w, h, color }: { w: number; h: number; color: string }) {
  return <View pointerEvents="none" style={{ position: 'absolute', left: -16, top: -16, width: w, height: h }}>
    <Svg width={w} height={h}>
      <Defs><LinearGradient id="todayWash" x1="0.38" y1="0" x2="0.62" y2="1">
        <Stop offset="0" stopColor={color} stopOpacity={0.08} /><Stop offset="0.42" stopColor={color} stopOpacity={0} />
      </LinearGradient></Defs>
      <Rect x={0} y={0} width={w} height={h} fill="url(#todayWash)" />
    </Svg>
  </View>;
}

/** The card's full-width button (`.btn.go`, `.btn.sec`): 52 pt, sinking a touch while held. */
function HeroButton({ label, onPress, kind, w, c, mode, still, style }: {
  label: string; w: number; onPress?: () => void; kind: 'go' | 'sec'; c: ThemeColors; mode: ThemeMode; still: boolean; style?: object;
}) {
  const go = kind === 'go';
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} testID="today-card-start"
    style={({ pressed }) => [{ width: w, height: 52, borderRadius: 16, transform: [{ scale: pressed && !still ? 0.98 : 1 }] }, go ? null : { backgroundColor: c['surface-2'] }, style]}>
    {go ? <TileSurface spec={raised(c.training, mode, 16)} width={w} height={52} /> : null}
    <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 16 }}>
      <Icon name="play" size={16} color={go ? c['on-accent'] : c.text} />
      <T w={700} s={16} lh={1.2} c={go ? c['on-accent'] : c.text}>{label}</T>
    </View>
  </Pressable>;
}
