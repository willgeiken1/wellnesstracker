import { useEffect } from 'react';
import { Text, View, type GestureResponderEvent } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { DragGrip } from '@/components/drag-grip';
import { useDragRow } from '@/components/drag-list';
import { Icon } from '@/components/icon';
import { InlineTray } from '@/components/inline-actions';
import { alpha, font, mix, tabular } from '@/components/kit-style';
import { Tappable } from '@/components/tappable';
import type { WorkoutStore } from '@/data/workout/store';
import type { Side } from '@/core/workout/sides';
import { useTheme } from '@/design/theme-provider';
import { clock, fmt } from '../training-data';
import { tr, trCount, trNames } from '../tr';
import { boxValue, type PadState } from './keypad';
import type { WkRest } from './look';
import { setMark, sideName, type ExerciseView, type LoggerView, type SetField, type SetView } from './model';
import { Glyph } from './glyph';
import { FIT_SCALE, LT, NoteField, Pill, PrBadge, RpeRow, wr, type LoggerColors } from './parts';
import { RestInline, RestMini, useRestControls, type RestNow } from './rest';

/** What a set row and its card can do, handed down from the screen. */
export interface RowActs {
  box: (e: ExerciseView, s: SetView, f: SetField, pageY: number) => void;
  num: (e: ExerciseView, s: SetView) => void;
  /** Log or unlog a set, or with a side, that side of a unilateral set. */
  log: (e: ExerciseView, s: SetView, side?: Side) => void;
  tag: (e: ExerciseView, s: SetView, tag: 'warmup' | 'failure') => void;
  remove: (e: ExerciseView, s: SetView) => void;
  rpe: (e: ExerciseView, s: SetView, v: number) => void;
}
export interface CardActs extends RowActs {
  more: (e: ExerciseView) => void; addSet: (e: ExerciseView) => void; warm: (e: ExerciseView) => void;
  /** The exercise's actions, as the tray its ⋯ opens under its title (mockup v35, inline), and whether it is open. */
  tray: (e: ExerciseView) => React.ReactNode; trayOpen: (e: ExerciseView) => boolean;
  note: (e: ExerciseView, text: string) => void; noteLeft: (e: ExerciseView, text: string) => void; info: (e: ExerciseView) => void;
}
/** Where the rest countdown sits in this card, if anywhere: on the Log button, or between sets. */
export type RowRest = { store: WorkoutStore; sessionId: string; mode: WkRest } | null;

export const setLabel = (e: ExerciseView, s: SetView) => s.warm ? tr('trainingWarmSet', { name: e.label }) : tr(s.failure ? 'trainingSetFailure' : 'trainingSetLabel', { name: e.label, n: s.num });

/** A soft wash of the training colour that fades out over .85 s when a set is logged (`.just`). */
export function Flash({ col, radius }: { col: LoggerColors; radius: number }) {
  const { reduceMotion } = useTheme(), o = useSharedValue(1);
  useEffect(() => { o.value = withTiming(0, { duration: reduceMotion ? 0 : 850 }); }, [o, reduceMotion]);
  const style = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: radius, backgroundColor: alpha(col.go, 0.28) }, style]} />;
}

/** A weight or reps box (`.pf`): its value, gray while it is last time, ringed while the number pad types into it. */
export function Box({ e, s, f, pad, target, col, onPress, testID, label, big }: {
  e: ExerciseView; s: SetView; f: SetField; pad: PadState | null; target: boolean; col: LoggerColors; onPress: (y: number) => void; testID: string; label: string; big?: boolean;
}) {
  const { c, go } = col, on = !!pad && pad.entryId === e.entry.id && pad.index === s.index && pad.field === f;
  const v = boxValue(s, f, on ? pad : null), weight = f === 'weight' || f === 'rightWeight';
  // A unilateral set's box reads as logged once its own side is.
  const done = !e.unilateral ? s.done : weight ? (f === 'weight' ? s.left : s.right) : f === 'reps' ? s.left : s.right;
  const ring = on ? `inset 0px 0px 0px 2px ${go}` : target && !done ? `inset 0px 0px 0px 1.5px ${alpha(go, 0.55)}` : undefined;
  return <Tappable dim="fill" testID={testID} accessibilityRole="button" accessibilityLabel={label}
    accessibilityValue={{ text: v.text ? `${v.text}${v.ghost ? `, ${tr(v.state === 'last' ? 'wkLastTime' : 'wkSuggested').toLowerCase()}` : ''}` : '' }} accessibilityState={{ selected: on }}
    onPress={(ev: GestureResponderEvent) => onPress(ev.nativeEvent.pageY)}
    style={{ flex: 1, minWidth: 0, height: big ? 58 : 48, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3,
      backgroundColor: done && !on ? 'transparent' : col.field, boxShadow: ring }}>
    {/* A long number (101.25 kg) shrinks to fit the box on a narrow phone, never cut off. */}
    <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={FIT_SCALE} style={{ flexShrink: 1 }}>
      <Text style={[font(v.ghost ? 600 : 700, big ? 24 : 19), tabular, { color: v.ghost ? col.sug : done ? c['text-muted'] : c.text }]}>{v.text}</Text>
      <Text style={[font(600, 12), { color: c['text-muted'] }]}>{` ${weight ? e.unit : tr('trainingRepsUnit')}`}</Text>
    </Text>
  </Tappable>;
}

/** The Log pill on the set to do next (`.logp`); with rest on the Log button it counts down and drains. */
function LogPill({ e, col, now, onPress, testID, label }: { e: ExerciseView; col: LoggerColors; now: RestNow | null; onPress: () => void; testID: string; label: string }) {
  const { c, go } = col;
  return <Tappable dim="fill" testID={testID} accessibilityRole="button" accessibilityLabel={label} accessibilityHint={e.label} onPress={onPress}
    style={{ height: 48, paddingLeft: 13, paddingRight: 16, borderRadius: 999, overflow: 'hidden', backgroundColor: go, justifyContent: 'center',
      boxShadow: `0px 6px 18px -6px ${alpha(go, 0.7)}` }}>
    {now && <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${now.part * 100}%`, backgroundColor: alpha(c['on-accent'], 0.18) }} />}
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      <Glyph name="check" size={18} weight={2.8} color={c['on-accent']} />
      {now ? <View>
        {/* A little more than one line height, so the g of Log keeps its tail. */}
        <LT w={700} s={15} lh={1.15} color={c['on-accent']}>{tr('wkLog')}</LT>
        <LT w={700} s={11} lh={1.15} num color={alpha(c['on-accent'], 0.85)}>{now.text}</LT>
      </View> : <LT w={700} s={15} color={c['on-accent']}>{tr('wkLog')}</LT>}
    </View>
  </Tappable>;
}
function CountingLogPill(p: Omit<Parameters<typeof LogPill>[0], 'now'> & { rest: NonNullable<RowRest> }) {
  const now = useRestControls(p.rest.store, p.rest.sessionId);
  return <LogPill {...p} now={now} />;
}

/** One set row (`.sr`): its number (tap to tag it), weight × reps, and its check or Log. A unilateral set is two rows,
 * one per side ("Left arm", "Right arm"), each with its own boxes and its own check, logged like a set of its own. */
export function SetRow({ e, s, ei, target, pad, open, flash, plates, rest, col, acts }: {
  e: ExerciseView; s: SetView; ei: number; target: boolean; pad: PadState | null; open: boolean; flash: boolean; plates: string | null;
  rest: RowRest; col: LoggerColors; acts: RowActs;
}) {
  const { c, go } = col, label = setLabel(e, s);
  const unitName = e.unit === 'kg' ? tr('trainingKilograms') : tr('trainingPounds');
  const tone = s.warm ? c.warning : s.failure ? c.danger : null;
  const x = <LT w={500} s={14} color={c['text-muted']} style={{ width: 12, textAlign: 'center' }}>×</LT>;
  /** The check, or Log on the set (or side) up next. */
  const action = (done: boolean, up: boolean, l: string, id: string, side?: Side) => {
    const checkLabel = tr(done ? 'trainingUncheck' : 'trainingCheckOff', { label: l }), press = () => acts.log(e, s, side);
    return done
      ? <Tappable dim="fill" testID={id} accessibilityRole="button" accessibilityState={{ checked: true }} accessibilityLabel={checkLabel} onPress={press}
        style={{ width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: go }}>
        <Glyph name="check" size={18} weight={2.6} color={c['on-accent']} />
        {s.pr && side !== 'left' && <View style={{ position: 'absolute', top: -6, right: -8 }}><PrBadge col={col} edge={col.card} /></View>}
      </Tappable>
      : up ? (rest?.mode === 'log' ? <CountingLogPill e={e} col={col} rest={rest} testID={id} label={checkLabel} onPress={press} />
        : <LogPill e={e} col={col} now={null} testID={id} label={checkLabel} onPress={press} />)
        : <Tappable dim="fill" testID={id} accessibilityRole="button" accessibilityState={{ checked: false }} accessibilityLabel={checkLabel} onPress={press}
          style={{ width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: col.field }}>
          <Glyph name="check" size={18} weight={2.2} color={c['text-muted']} />
        </Tappable>;
  };
  const numButton = <Tappable dim="text" accessibilityRole="button" accessibilityLabel={tr(s.warm ? 'wkWarmTagged' : s.failure ? 'wkFailTagged' : 'wkTagIt', { label: tr('wkSetN', { n: setMark(s) }) })}
    accessibilityState={{ expanded: open }} accessibilityHint={label} onPress={() => acts.num(e, s)} hitSlop={{ top: 9, bottom: 9, left: 4, right: 4 }}
    style={{ width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center',
      boxShadow: target ? `inset 0px 0px 0px 2px ${tone ?? c.text}` : undefined }}>
    <LT w={700} s={14} lh={1} num color={tone ?? (target ? c.text : c['text-muted'])}>{setMark(s)}</LT>
  </Tappable>;
  /** One line of boxes: the set's, or one side's. */
  const line = (side: Side | null) => {
    const r = side === 'right', wf: SetField = r ? 'rightWeight' : 'weight', rf: SetField = r ? 'rightReps' : 'reps';
    const name = side ? sideName(side, e.limb) : null, l = name ? `${label}, ${name}` : label;
    const done = side ? (r ? s.right : s.left) : s.done, up = target && (!side || s.side === side);
    const id = side === 'right' ? `set-${ei}-${s.index}-right` : `set-${ei}-${s.index}`;
    const box = (f: SetField, a11y: string, tid: string) => <Box e={e} s={s} f={f} pad={pad} target={up} col={col} testID={tid} label={a11y} onPress={y => acts.box(e, s, f, y)} />;
    return <View key={side ?? 'set'} testID={side === 'right' ? id : undefined}>
      {name && <LT w={600} s={12} lh={1.35} color={up ? c.text : c['text-muted']} style={{ paddingLeft: 40, paddingTop: side === 'left' ? 2 : 6, paddingBottom: 1 }}>{name}</LT>}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 3, paddingHorizontal: 4 }}>
        {side === 'right' ? <View style={{ width: 30 }} /> : numButton}
        {box(wf, tr('trainingWeightIn', { label: l, unit: unitName }), `${id}-weight`)}
        {x}
        {box(rf, tr('trainingRepsField', { label: l }), `${id}-reps`)}
        {action(done, up, l, `${id}-check`, side ?? undefined)}
      </View>
    </View>;
  };
  return <View testID={`set-${ei}-${s.index}`} style={e.unilateral && s.index > 0 ? { marginTop: 12 } : undefined}>
    {target && rest?.mode === 'inline' && <InlineRest rest={rest} col={col} />}
    <View style={{ borderRadius: 18 }}>
      {flash && <Flash col={col} radius={18} />}
      {e.unilateral ? <>{line('left')}{line('right')}</> : line(null)}
    </View>
    {open && <TagMenu e={e} s={s} col={col} acts={acts} />}
    {plates && <Text style={[font(500, 12.5, 1.35), tabular, { color: c['text-muted'], marginTop: 4, marginBottom: 2, marginLeft: 40, marginRight: 6 }]}>
      <Text style={[font(600, 12.5), { color: c.text }]}>{tr('trainingPlates')} </Text>{plates}
    </Text>}
    {target && rest?.mode === 'log' && <MiniRest rest={rest} col={col} />}
  </View>;
}

function InlineRest({ rest, col }: { rest: NonNullable<RowRest>; col: LoggerColors }) {
  const now = useRestControls(rest.store, rest.sessionId);
  return now ? <RestInline rest={now} col={col} /> : null;
}
function MiniRest({ rest, col }: { rest: NonNullable<RowRest>; col: LoggerColors }) {
  const now = useRestControls(rest.store, rest.sessionId);
  return now ? <View style={{ marginTop: 6 }}><RestMini rest={now} col={col} /></View> : null;
}

/** Tag a set (`.tgm`): Warm-up, Failure, Remove set, and its effort. */
export function TagMenu({ e, s, col, acts, inset = 40 }: { e: ExerciseView; s: SetView; col: LoggerColors; acts: RowActs; inset?: number }) {
  const { c } = col;
  const tag = (on: boolean, tone: string) => ({ color: tone, bg: on ? alpha(tone, 0.12) : col.field, pressed: on });
  const w = tag(s.warm, c.warning), f = tag(s.failure, c.danger);
  return <View accessibilityLabel={tr('wkTagGroup')} style={{ paddingLeft: inset, paddingRight: 4, paddingTop: 2, paddingBottom: 6, gap: 8 }}>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      <Pill label={tr('trainingWarmup')} icon="flame" color={w.color} bg={w.bg} pressed={w.pressed} onPress={() => acts.tag(e, s, 'warmup')} />
      <Pill label={tr('wkFailure')} icon="bolt" color={f.color} bg={f.bg} pressed={f.pressed} onPress={() => acts.tag(e, s, 'failure')} />
      {e.sets.length > 1 && <Pill label={tr('wkRemoveSet')} icon="x" iconWeight={2.2} color={c['text-muted']} bg={col.field} onPress={() => acts.remove(e, s)} />}
    </View>
    {!s.warm && <RpeRow value={s.rpe} last={s.lastRpe} col={col} size={36} onPick={v => acts.rpe(e, s, v)} />}
  </View>;
}

/** The card's quiet line: last time and rest, or its superset partners and rest. */
export function cardLine(e: ExerciseView) {
  const rest = tr('trainingRestShort', { time: clock(e.rest * 1000) });
  if (e.superset.length) return `${tr('trainingSupersetNames', { names: trNames(e.superset) })} · ${rest}`;
  const first = e.sets.find(s => !s.warm) ?? e.sets[0];
  const last = first && first.lastW != null && first.lastR != null ? { w: first.lastW, r: first.lastR } : e.prev;
  return last ? `${tr('trainingLastTime', { set: wr(last.w, last.r) })} · ${rest}` : rest.replace(/^./, ch => ch.toUpperCase());
}

/** One exercise as a card (`.xc`): name and last time, the set rows, Add set, Warm-ups and Done. */
export function ExerciseCard({ e, ei, target, pad, tagOpen, flash, plates, rest, info, eyebrow, strip, col, acts, solo, onClose }: {
  e: ExerciseView; ei: number; target: number; pad: PadState | null; tagOpen: number | null; flash: number | null; plates: string | null;
  rest: RowRest; info: 'sheet' | 'stretch' | null; eyebrow?: string; strip?: React.ReactNode; col: LoggerColors; acts: CardActs; solo?: boolean;
  /** In the one long list a tap on its name, or the chevron, closes it (Mockup v46). */ onClose?: () => void;
}) {
  const { c, go } = col, open = acts.trayOpen(e);
  const canWarm = !e.sets.some(s => s.warm || s.done);
  const title = <>
    {eyebrow ? <LT w={700} s={12} color={go} style={{ marginBottom: 3 }}>{eyebrow}</LT> : null}
    <LT w={700} s={20} lh={1.2} tr={-0.01} lines={3} color={c.text}>{e.label}</LT>
    <LT w={600} s={13} num lines={2} color={c['text-muted']} style={{ marginTop: 3 }}>{cardLine(e)}</LT>
  </>;
  return <View testID={`logger-card-${ei}`} accessibilityLabel={e.label}
    style={{ backgroundColor: col.card, boxShadow: col.k.cardEdge, borderRadius: 24, paddingTop: info === 'stretch' ? 6 : 16, paddingHorizontal: 14, paddingBottom: 10,
      marginBottom: solo ? 0 : 10, marginTop: solo ? 4 : 0 }}>
    {info === 'stretch' && <Tappable dim="none" accessibilityRole="button" accessibilityLabel={tr('wkPullUp', { name: e.label })} onPress={() => acts.info(e)}
      style={{ height: 22, alignItems: 'center', justifyContent: 'center', marginBottom: -4 }}>
      <View style={{ width: 40, height: 5, borderRadius: 3, backgroundColor: c['hair-2'] }} />
    </Tappable>}
    {strip}
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingLeft: 4, paddingRight: 2, paddingBottom: 12, paddingTop: info === 'stretch' ? 8 : 0 }}>
      {/* In the one long list the card in focus drags by its handle too (`.wl-xc .hd .wl-grip`), lined up with the folded rows'. */}
      <DragGrip testID={`logger-grip-${e.entry.id}`} color={c['text-muted']} width={40} height={40} style={{ marginLeft: -16, marginRight: -4, marginTop: -8 }} />
      {onClose ? <Tappable dim="text" testID={`close-${ei}`} accessibilityRole="button" accessibilityState={{ expanded: true }} accessibilityLabel={`${e.label}, ${cardLine(e)}`}
        accessibilityHint={tr('wkClose', { name: e.label })} onPress={onClose} style={{ flex: 1, minWidth: 0, marginVertical: -8, paddingVertical: 8 }}>{title}</Tappable>
        : <View style={{ flex: 1, minWidth: 0 }}>{title}</View>}
      {/* No Swap pill here (mockup v35, inline): Swap exercise is in the tray. */}
      <MoreButton name={e.label} open={open} col={col} onPress={() => acts.more(e)} testID={`more-${ei}`} />
      {/* Where a closed row's chevron sits, turned down. VoiceOver has the name for it. */}
      {onClose && <Tappable dim="text" testID={`close-chevron-${ei}`} accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" onPress={onClose}
        style={{ width: 30, height: 44, marginVertical: -4, marginLeft: -4, marginRight: -8, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ transform: [{ rotate: '90deg' }] }}><Icon name="mo-chev" size={18} color={c['text-muted']} /></View>
      </Tappable>}
    </View>
    <InlineTray open={open} tone="card" gap={12} testID={`tray-${ei}`}>{acts.tray(e)}</InlineTray>
    {e.note != null && <NoteField value={e.note} name={e.label} col={col} onSave={text => acts.note(e, text)} onLeave={text => acts.noteLeft(e, text)} />}
    <View style={{ gap: 6 }}>
      {e.sets.map(s => <SetRow key={s.index} e={e} s={s} ei={ei} target={s.index === target} pad={pad} open={tagOpen === s.index} flash={flash === s.index}
        plates={s.index === target ? plates : null} rest={s.index === target ? rest : null} col={col} acts={acts} />)}
    </View>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, paddingTop: 8, paddingBottom: 2, paddingLeft: 36 }}>
      <Pill testID={`add-set-${ei}`} label={tr('trainingAddSet')} spoken={`${e.label}, ${tr('trainingAddSet')}`} icon="plus" iconWeight={2.2} w={600} color={go} bg={alpha(go, 0.12)} onPress={() => acts.addSet(e)} />
      {canWarm && <Pill label={tr('wkWarmups')} spoken={`${e.label}, ${tr('wkWarmups')}`} icon="flame" w={600} color={c.warning} onPress={() => acts.warm(e)} />}
      {e.all && <View style={{ marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 4, paddingRight: 6 }}>
        <Glyph name="check" size={14} weight={2.6} color={go} /><LT w={700} s={13} color={go}>{tr('trainingDone')}</LT>
      </View>}
    </View>
  </View>;
}

/** A folded exercise's quiet line (`foldLine`): its sets and best once done, how far along, or its sets and the plan. */
export function foldLine(e: ExerciseView) {
  const sets = trCount('trainingSetCount', e.total);
  const first = e.sets.find(s => !s.warm) ?? e.sets[0];
  const plan = first ? (first.lastW != null && first.lastR != null ? wr(first.lastW, first.lastR)
    : first.weightHint && first.repsHint ? wr(Number(first.weightHint), Number(first.repsHint)) : '') : '';
  return e.all && e.best ? tr('wkSetsBest', { sets, set: wr(e.best.w, e.best.r) })
    : e.done ? (plan ? tr('wkSetsPart', { done: e.done, sets, set: plan }) : tr('wkSetsPartOnly', { done: e.done, sets }))
      : plan ? tr('wkSetsLine', { sets, set: plan }) : sets;
}

/** An exercise folded to one line (`.fl`): its number or a check, sets and best, and a way in. */
export function FoldLine({ e, ei, at = ei, next, col, onPress, onStep }: {
  e: ExerciseView; ei: number; /** Its place as shown (follows a drag live). */ at?: number; next?: boolean; col: LoggerColors; onPress: () => void;
  /** Move it one place earlier (-1) or later (1): VoiceOver's Move earlier and Move later, in a list that drags. */ onStep?: (d: -1 | 1) => void;
}) {
  const { c, go } = col, line = foldLine(e);
  // In the one long list each exercise drags by its handle, right in the list (mockup v35, Will Dec 13): no Reorder mode.
  const inList = !!useDragRow() && !!onStep;
  // The row opens the exercise, a chevron at its end (`.wl-fl`: `.wl-flm`, `.cv`; Swap is in the exercise's tray). In the
  // list its handle sits first (`.wl-grip`).
  return <View style={{ flexDirection: 'row', alignItems: 'center', borderRadius: 20, marginBottom: 8, paddingLeft: inList ? 2 : 0,
    backgroundColor: col.card, boxShadow: next ? [col.k.cardEdge, `inset 0px 0px 0px 1.5px ${c['hair-2']}`].filter(Boolean).join(', ') : col.k.cardEdge }}>
    {inList && <DragGrip testID={`logger-grip-${e.entry.id}`} color={c['text-muted']} width={40} />}
    <Tappable dim="row" testID={`exercise-${ei}`} accessibilityRole="button" accessibilityLabel={`${e.label}, ${line}`} accessibilityHint={tr('wkGoTo', { name: e.label })} onPress={onPress}
      accessibilityActions={inList ? [...(at > 0 ? [{ name: 'moveUp', label: tr('saMoveEarlier') }] : []), { name: 'moveDown', label: tr('saMoveLater') }] : undefined}
      onAccessibilityAction={inList ? ev => { if (ev.nativeEvent.actionName === 'moveUp') onStep?.(-1); else if (ev.nativeEvent.actionName === 'moveDown') onStep?.(1); } : undefined}
      style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, paddingLeft: inList ? 0 : 14, paddingRight: 14, borderRadius: 20 }}>
      <View style={{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: e.all ? alpha(go, 0.18) : c['surface-2'] }}>
        {e.all ? <Glyph name="check" size={14} weight={2.6} color={go} /> : <LT w={700} s={13} lh={1} num color={c.text}>{at + 1}</LT>}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <LT w={700} s={15} lines={2} color={e.all ? c['text-muted'] : c.text}>{e.label}</LT>
        <LT w={600} s={13} num lines={2} color={c['text-muted']}>{line}</LT>
      </View>
      {e.all && e.sets.some(s => s.pr) && <PrBadge col={col} />}
      <Icon name="mo-chev" size={18} color={c['text-muted']} />
    </Tappable>
  </View>;
}

/** The exercise's ⋯ (`.wl-xc .mb`): it opens and closes the exercise's tray, tinted in the accent and turned upright while
 * the tray is open. */
export function MoreButton({ name, open, col, onPress, testID }: { name: string; open: boolean; col: LoggerColors; onPress: () => void; testID?: string }) {
  const { c } = col, { reduceMotion } = useTheme(), turn = useSharedValue(open ? 1 : 0);
  useEffect(() => { turn.value = reduceMotion ? (open ? 1 : 0) : withTiming(open ? 1 : 0, { duration: 350, easing: Easing.bezier(0.2, 0.8, 0.2, 1) }); }, [open, reduceMotion, turn]);
  const glyph = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value * 90}deg` }] }));
  return <Tappable dim="fill" testID={testID} accessibilityRole="button" accessibilityLabel={tr('trainingExOptions', { name })} accessibilityState={{ expanded: open }} onPress={onPress}
    style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: open ? mix(c.accent, c['surface-2'], 0.2) : col.dark ? c['surface-2'] : alpha(c.text, 0.07) }} hitSlop={4}>
    <Animated.View style={glyph}><Glyph name="more" size={20} weight={2.6} color={open ? c.accent : c['text-muted']} /></Animated.View>
  </Tappable>;
}

/** The progress strip at the top of the list (`.sum`): a segment per set, grouped by exercise, then sets and volume. */
export function SummaryBar({ view, col }: { view: LoggerView; col: LoggerColors }) {
  const { c, go } = col;
  return <View style={{ paddingTop: 2, paddingHorizontal: 2, paddingBottom: 14 }} accessible accessibilityLabel={tr('trainingSetsDoneLabel', { done: view.done, total: view.total })}>
    <View style={{ flexDirection: 'row', gap: 6 }}>
      {view.exercises.map(e => <View key={e.entry.id} style={{ flex: Math.max(1, e.sets.length), flexDirection: 'row', gap: 2 }}>
        {e.sets.map(s => <View key={s.index} style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: s.done ? go : c['surface-2'] }} />)}
      </View>)}
    </View>
    <Text style={[font(600, 13), tabular, { color: c['text-muted'], marginTop: 9 }]}>
      <Text style={[font(700, 13), { color: c.text }]}>{view.done}</Text>{` ${tr('trainingOfSetsSmall', { total: view.total })} · `}
      {tr('wkSumVol', { vol: fmt(view.volume), unit: view.unit })}
    </Text>
  </View>;
}

