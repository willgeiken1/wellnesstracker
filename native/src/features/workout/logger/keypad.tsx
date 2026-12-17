import { useEffect } from 'react';
import { Pressable, View, type LayoutChangeEvent } from 'react-native';
import Animated, { SlideInDown, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { alpha, mix } from '@/components/kit-style';
import { Tappable } from '@/components/tappable';
import { useTheme } from '@/design/theme-provider';
import { tr } from '../tr';
import { sideName, type ExerciseView, type SetField, type SetView } from './model';
import { Glyph } from './glyph';
import { LT, num, wr, type LoggerColors } from './parts';

/** The number pad's place: which set and which box the typing goes into, and what has been typed so far. */
export type PadState = { entryId: string; index: number; field: SetField; buf: string; /** Set once a key changes the box, so a box cleared to nothing reads as cleared. */ edited?: boolean };
export type PadKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '.' | 'backspace';

const isWeight = (f: SetField) => f === 'weight' || f === 'rightWeight';
const right = (f: SetField) => f === 'rightWeight' || f === 'rightReps';
/** What a box shows: typed digits, the set's own value, or last time (or the suggestion) in gray. */
export function boxValue(s: SetView, f: SetField, pad: PadState | null) {
  if (pad && pad.field === f && pad.buf !== '') return { text: pad.buf, ghost: false, state: 'typing' as const };
  // A box cleared on the pad shows its suggestion again, as it will once the clear is saved.
  const own = pad && pad.field === f && pad.edited ? '' : s.draft[f] ?? '';
  if (own !== '') return { text: own, ghost: false, state: 'set' as const };
  const hint = f === 'weight' ? s.weightHint : f === 'reps' ? s.repsHint : f === 'rightWeight' ? s.rightWeightHint : s.rightRepsHint;
  const last = f === 'weight' ? s.lastW : f === 'reps' ? s.lastR : f === 'rightWeight' ? s.lastRW ?? s.lastW : s.lastRR ?? s.lastR;
  return { text: hint, ghost: true, state: last != null && hint !== '' && Number(hint) === last ? 'last' as const : 'suggested' as const };
}
/** The number a step key moves from: the digits being typed, else the box's value. */
export const padValue = (s: SetView, f: SetField, pad: PadState | null) => Number(boxValue(s, f, pad).text) || 0;
/** The box after this one: weight to reps, then done. Each side of a unilateral set is its own set, so it ends at its reps too. */
export function nextField(_e: ExerciseView, f: SetField): SetField | null {
  if (f === 'weight') return 'reps';
  if (f === 'rightWeight') return 'rightReps';
  return null;
}
/** Whether the side the pad types into is logged: the set itself for a bilateral exercise. */
export const padSideDone = (e: ExerciseView, s: SetView, f: SetField) => !e.unilateral ? s.done : right(f) ? s.right : s.left;
/** Last time for the side the pad types into. */
export const padLastOf = (s: SetView, f: SetField) => right(f) && s.lastRW != null && s.lastRR != null ? { w: s.lastRW, r: s.lastRR } : s.lastW != null && s.lastR != null ? { w: s.lastW, r: s.lastR } : null;

/** The number pad (`.sht.kp`): the set's two big readouts, last time, a calculator grid with step keys and a tall Log key. */
export function Keypad({ e, s, pad, steps, col, bottom, onKey, onField, onStep, onLast, onNext, onLog, onClose, onHeight }: {
  e: ExerciseView; s: SetView; pad: PadState; steps: { up: number; down: number }; col: LoggerColors; bottom: number;
  onKey: (k: PadKey) => void; onField: (f: SetField) => void; onStep: (dir: 1 | -1) => void; onLast: () => void; onNext: () => void;
  onLog: () => void; onClose: () => void; onHeight: (h: number) => void;
}) {
  const { c, go } = col, { reduceMotion } = useTheme();
  const side = right(pad.field), wf: SetField = side ? 'rightWeight' : 'weight', rf: SetField = side ? 'rightReps' : 'reps';
  const total = e.sets.length;
  const setLine = s.warm ? tr('wkKpWarm', { total }) : s.failure ? tr('wkKpFail', { total }) : tr('wkKpSet', { n: s.num, total });
  const next = nextField(e, pad.field), unit = isWeight(pad.field) ? ` ${e.unit}` : '';
  const last = padLastOf(s, pad.field), logged = padSideDone(e, s, pad.field);
  const nextLabel = !next ? tr('trainingDone') : tr('wkReps');
  const sideLine = e.unilateral ? tr('wkKpSide', { set: setLine, side: sideName(side ? 'right' : 'left', e.limb) }) : setLine;
  return <Animated.View entering={reduceMotion ? undefined : SlideInDown.duration(280)} testID="number-pad" accessibilityViewIsModal={false}
    accessibilityLabel={tr('wkKpFor', { name: e.label })} onLayout={(ev: LayoutChangeEvent) => onHeight(ev.nativeEvent.layout.height)}
    style={{ position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 30, borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: col.sheet,
      paddingTop: 8, paddingHorizontal: 14, paddingBottom: bottom, boxShadow: col.dark ? undefined : `0px -1px 0px ${c.hair}` }}>
    <View style={{ width: 36, height: 5, borderRadius: 3, backgroundColor: c['hair-2'], alignSelf: 'center', marginBottom: 10 }} />
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 6, paddingRight: 4 }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <LT w={700} s={17} tr={-0.01} lines={2} color={c.text}>{e.label}</LT>
        <LT w={600} s={13} num color={s.warm ? c.warning : s.failure ? c.danger : c['text-muted']}>{sideLine}</LT>
      </View>
      <Tappable dim="fill" accessibilityRole="button" accessibilityLabel={tr('wkCloseKp')} onPress={onClose} hitSlop={6}
        style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: col.key, boxShadow: col.ring }}>
        <Glyph name="x" size={18} weight={2.4} color={c['text-muted']} />
      </Tappable>
    </View>
    <View style={{ flexDirection: 'row', gap: 8, marginTop: 14, marginBottom: 10 }}>
      {([wf, rf] as const).map(f => <Readout key={f} f={f} s={s} pad={pad} unit={isWeight(f) ? e.unit : tr('trainingRepsUnit')} col={col} onPress={() => onField(f)} />)}
    </View>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 }}>
      <View style={{ flex: 1, minWidth: 0, alignItems: 'flex-start' }}>
        {last && <Tappable dim="fill" accessibilityRole="button" accessibilityLabel={tr('wkUseLast', { set: wr(last.w, last.r) })} onPress={onLast}
          style={{ maxWidth: '100%', height: 36, borderRadius: 18, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, backgroundColor: col.key, boxShadow: col.ring }}>
          <Glyph name="redo" size={15} weight={2.2} color={c['text-muted']} />
          <LT w={700} s={13} color={c['text-muted']} style={{ flexShrink: 1 }}>{`${tr('wkLastTime')} `}<LT w={700} s={13} num color={c.text}>{wr(last.w, last.r)}</LT></LT>
        </Tappable>}
      </View>
      <Tappable dim="fill" accessibilityRole="button" accessibilityLabel={nextLabel} onPress={onNext}
        style={{ height: 36, borderRadius: 18, flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 16, paddingRight: next ? 10 : 16, backgroundColor: col.key, boxShadow: col.ring }}>
        <LT w={700} s={13} color={go}>{nextLabel}</LT>
        {next && <Glyph name="right" size={16} weight={2.4} color={go} />}
      </Tappable>
    </View>
    <View style={{ flexDirection: 'row', gap: 7 }}>
      <View style={{ flexGrow: 3, flexBasis: 14, gap: 7 }}>
        {[['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], [isWeight(pad.field) ? '.' : '', '0', 'backspace']].map((row, i) =>
          <View key={i} style={{ flexDirection: 'row', gap: 7 }}>{row.map((k, j) => k === ''
            ? <View key={j} style={{ flex: 1, height: 52 }} />
            : <Key key={k} col={col} label={k === 'backspace' ? tr('wkDelete') : k} onPress={() => onKey(k as PadKey)}>
              {k === 'backspace' ? <Glyph name="del" size={24} weight={1.9} color={c.text} /> : <LT w={600} s={25} color={c.text}>{k}</LT>}
            </Key>)}</View>)}
      </View>
      <View style={{ flexGrow: 1.05, flexBasis: 0, gap: 7 }}>
        <Key col={col} tint label={tr('wkAddStep', { n: num(steps.up), unit })} onPress={() => onStep(1)}><LT w={700} s={17} num color={go}>{`+${num(steps.up)}`}</LT></Key>
        <Key col={col} tint label={tr('wkTakeStep', { n: num(steps.down), unit })} onPress={() => onStep(-1)}><LT w={700} s={17} num color={go}>{`−${num(steps.down)}`}</LT></Key>
        <Pressable testID="pad-log" accessibilityRole="button" accessibilityLabel={logged ? tr('trainingSave') : s.warm ? tr('trainingLogWarm') : tr('trainingLogSet')} onPress={logged ? onClose : onLog}
          style={({ pressed }) => ({ height: 52 * 2 + 7, borderRadius: 15, alignItems: 'center', justifyContent: 'center', gap: 6,
            backgroundColor: pressed ? mix(go, '#000000', 0.85) : go, boxShadow: `0px 6px 18px ${alpha(go, 0.35)}` })}>
          <Glyph name="check" size={26} weight={2.6} color={c['on-accent']} />
          <LT w={700} s={13} lh={1.15} lines={2} color={c['on-accent']} style={{ textAlign: 'center', paddingHorizontal: 4 }}>
            {logged ? tr('trainingSave') : s.warm ? tr('trainingLogWarm') : tr('trainingLogSet')}
          </LT>
        </Pressable>
      </View>
    </View>
  </Animated.View>;
}

function Key({ col, tint, label, onPress, children }: { col: LoggerColors; tint?: boolean; label: string; onPress: () => void; children: React.ReactNode }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
    style={({ pressed }) => ({ flex: 1, height: 52, borderRadius: 15, alignItems: 'center', justifyContent: 'center',
      backgroundColor: tint ? mix(col.go, pressed ? col.keyDown : col.key, 0.12) : pressed ? col.keyDown : col.key,
      boxShadow: col.dark ? undefined : `0px 1px 0px ${col.c['hair-2']}, 0px 0px 0px 1px ${col.c.hair}` })}>
    {children}
  </Pressable>;
}

/** One big readout (`.kd`): its label, the value (gray while it is last time) with a blinking cursor in the box being typed, and what the value is. */
function Readout({ f, s, pad, unit, col, onPress }: { f: SetField; s: SetView; pad: PadState; unit: string; col: LoggerColors; onPress: () => void }) {
  const { c, go } = col, on = pad.field === f, v = boxValue(s, f, pad);
  const label = isWeight(f) ? tr('wkWeight') : tr('wkReps');
  const sub = v.ghost ? (v.state === 'last' ? tr('wkLastTime') : tr('wkSuggested')) : v.state === 'typing' ? tr('wkTyping') : tr('wkThisSet');
  const shown = v.text === '' ? '0' : v.text;
  return <Tappable dim="none" testID={`pad-${f}`} accessibilityRole="button" accessibilityState={{ selected: on }}
    accessibilityLabel={tr(v.ghost ? 'wkKpBoxLast' : 'wkKpBox', { field: label, value: `${shown} ${unit}` })} onPress={onPress}
    style={{ flex: 1, minWidth: 0, gap: 2, paddingTop: 11, paddingHorizontal: 14, paddingBottom: 10, borderRadius: 20,
      backgroundColor: on ? mix(go, col.dark ? col.sheet : c.bg, col.dark ? 0.13 : 0.09) : col.key,
      boxShadow: on ? `inset 0px 0px 0px 2px ${go}` : col.ring }}>
    <LT w={700} s={12} color={on ? go : c['text-muted']}>{label}</LT>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, minWidth: 0 }}>
      <LT w={v.ghost ? 600 : 700} s={38} lh={1.05} tr={-0.03} num color={v.ghost ? col.padGhost : c.text} style={{ flexShrink: 1 }}>{shown}</LT>
      {on && <Cursor col={col} />}
      <LT w={600} s={14} color={c['text-muted']} style={{ alignSelf: 'flex-end', marginBottom: 6 }}>{unit}</LT>
    </View>
    <LT w={600} s={11} color={alpha(c['text-muted'], 0.8)}>{sub}</LT>
  </Tappable>;
}

function Cursor({ col }: { col: LoggerColors }) {
  const { reduceMotion } = useTheme(), o = useSharedValue(1);
  useEffect(() => {
    if (reduceMotion) return;
    o.value = withRepeat(withSequence(withTiming(1, { duration: 525 }), withTiming(0, { duration: 0 }), withTiming(0, { duration: 525 }), withTiming(1, { duration: 0 })), -1);
  }, [o, reduceMotion]);
  const style = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View style={[{ width: 2.5, height: 30, marginLeft: -3, borderRadius: 2, backgroundColor: col.go }, style]} />;
}
