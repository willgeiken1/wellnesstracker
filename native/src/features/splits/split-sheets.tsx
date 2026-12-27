import { useEffect, useRef, useState } from 'react';
import { TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { Card } from '@/components/card';
import { Icon } from '@/components/icon';
import { SegmentedControl } from '@/components/segmented-control';
import { Sheet, SheetHeader } from '@/components/sheet';
import { Stepper } from '@/components/stepper';
import { Tappable } from '@/components/tappable';
import { KitText } from '@/components/themed-text';
import { alpha, font, useKit } from '@/components/kit-style';
import { useTheme } from '@/design/theme-provider';
import { showToast } from '@/features/shell/toast';
import { equipmentName } from '../workout/training-data';
import { exLabel } from '../workout/logger/model';
import { trainingNav } from '../workout/nav';
import { tr } from '../workout/tr';
import { lastLogs } from './last';
import type { SplitMode } from './model';
import { SPLIT_PRESETS, presetSizes, sizedPreset, type SplitPreset } from './presets';
import { exercisesOf, type DayDraft, type SplitStore, type SplitView } from './store';
import { useSplit } from './tile';
import { Btn, FitSheet, GroupHead, Gl, Gr, WeekStrip, daySub, metaLine, safely, undoToast, weekdayNames } from './ui';

/* The split's sheets (Split Editor mockup, final): Split, a weekday, New split, Train a different day, and one exercise. */

type SheetView =
  | { t: 'split' }
  | { t: 'cell'; w: number; back: boolean }
  | { t: 'new'; step: 'choose' | 'tpl' | 'scratch' };

/** After a sheet closes, so the next one rises over the page and not over the closing sheet. */
const after = (reduceMotion: boolean, go: () => void) => { router.back(); setTimeout(go, reduceMotion ? 0 : 320); };

/** A name field (`.fld`) that saves when editing ends. */
function NameField({ value, placeholder, onCommit, onChange, testID }: { value: string; placeholder?: string; onCommit?: (v: string) => void; onChange?: (v: string) => void; testID?: string }) {
  const k = useKit();
  // What is typed is saved when editing ends, and also when the sheet closes mid-edit, which never ends the editing.
  // It goes through the save as it stood when it was typed, since the sheet may be showing another split by then.
  const typed = useRef<{ text: string; onCommit?: (v: string) => void } | null>(null);
  useEffect(() => () => { const x = typed.current; if (x) x.onCommit?.(x.text); }, []);
  return <View style={{ gap: 8 }}>
    <KitText weight={700} size={14} color="text-muted" style={{ marginHorizontal: 2, marginTop: 6 }}>{tr('sxName')}</KitText>
    <TextInput defaultValue={value} placeholder={placeholder} placeholderTextColor={k.c.ghost} accessibilityLabel={tr('sxName')} maxLength={60} returnKeyType="done"
      autoComplete="off" autoCorrect={false} testID={testID} onChangeText={text => { typed.current = { text, onCommit }; onChange?.(text); }}
      onEndEditing={e => { typed.current = null; onCommit?.(e.nativeEvent.text); }}
      style={[font(600, 17), { color: k.c.text, backgroundColor: k.cardBg, borderRadius: 14, paddingVertical: 11, paddingHorizontal: 14 }]} />
  </View>;
}
/** A stepper row with its label (`.strow`). */
function StepRow({ title, sub, value, min, max, onChange, testID }: { title: string; sub: string; value: number; min: number; max: number; onChange: (n: number) => void; testID?: string }) {
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
    <View style={{ flex: 1, minWidth: 0 }}>
      <KitText weight={700} size={16}>{title}</KitText>
      <KitText weight={500} size={13} color="text-muted" style={{ marginTop: 2 }}>{sub}</KitText>
    </View>
    <Stepper value={value} min={min} max={max} label={title} lessLabel={tr('sxFewer')} moreLabel={tr('sxMore')} onChange={onChange} testID={testID} />
  </View>;
}
const modeOptions = () => [{ value: 'rotate' as const, label: tr('sxInOrder') }, { value: 'weekdays' as const, label: tr('sxSetWeekdays') }];

/** How the split runs (`sched` editing): In order with days a week, or Set weekdays with the week to tap. */
function HowItRuns({ store, v, onCell }: { store: SplitStore; v: SplitView; onCell: (w: number) => void }) {
  const wk = v.def.mode === 'weekdays';
  return <Card style={{ padding: 16, gap: 14 }}>
    <SegmentedControl label={tr('sxHowRunsLabel')} value={v.def.mode} options={modeOptions()} testID="split-mode"
      onChange={(m: SplitMode) => safely(() => store.setMode(m))} />
    {wk ? <>
      <WeekStrip v={v} onCell={onCell} inSheet />
      <KitText weight={500} size={13} color="text-muted" style={{ marginTop: -6 }}>{tr('sxTapDay')}</KitText>
    </> : <StepRow title={tr('sxDaysAWeek')} sub={tr('sxInOrderBody')} value={v.def.perWeek} min={1} max={7} testID="split-per-week"
      onChange={n => safely(() => store.setPerWeek(n))} />}
  </Card>;
}

/** The split's sheet, pulled up from its name on the Training page. */
export function SplitSheet({ start }: { start?: SheetView }) {
  const split = useSplit();
  const [view, setView] = useState<SheetView>(start ?? { t: 'split' });
  if (!split) return <Sheet header={<SheetHeader left={null} right={tr('sxDone')} />}><View /></Sheet>;
  const { store, view: v } = split;
  if (view.t === 'new' || !v) return <NewSplit store={store} step={view.t === 'new' ? view.step : 'choose'} current={v?.def.name ?? null}
    onStep={step => setView({ t: 'new', step })} onBack={start?.t === 'new' || !v ? undefined : () => setView({ t: 'split' })} />;
  if (view.t === 'cell') return <WeekdaySheet store={store} v={v} w={view.w} onBack={view.back ? () => setView({ t: 'split' }) : undefined} />;
  const splits = store.splits();
  return <Sheet testID="split-sheet" header={<SheetHeader title={tr('sxSplit')} left={null} right={tr('sxDone')} />}>
    <NameField value={v.def.name} testID="split-sheet-name" onCommit={name => {
      // Only the split that was being named: picking another one mid-edit makes that one the split in use first.
      if (name.trim() && name.trim() !== v.def.name && store.def()?.id === v.def.id) safely(() => store.rename(name));
    }} />
    <GroupHead>{tr('sxHowItRuns')}</GroupHead>
    <HowItRuns store={store} v={v} onCell={w => setView({ t: 'cell', w, back: true })} />
    <GroupHead>{tr('sxYourSplits')}</GroupHead>
    <Gl testID="split-list">
      {splits.map((x, i) => <Gr key={x.id} first={i === 0} title={x.name} sub={metaLine({ mode: x.mode, perWeek: x.perWeek, days: Array.from({ length: x.days }, () => ({ routineId: '', focus: null })) })}
        trail={x.active ? 'check' : null} testID={`split-use-${i}`} onPress={() => {
          if (x.active) { router.back(); return; }
          const undo = safely(() => store.switchTo(x.id));
          router.back();
          undoToast(tr('sxSwitchedTo', { name: x.name }), undo);
        }} />)}
    </Gl>
    <Btn icon="plus" label={tr('sxNewSplit')} onPress={() => setView({ t: 'new', step: 'choose' })} testID="split-new" />
    <KitText weight={500} size={13} color="text-muted" style={{ marginHorizontal: 2 }}>{tr('sxSwitchNote')}</KitText>
  </Sheet>;
}

/** What runs on one weekday (`cell`): a training day, or Rest. */
function WeekdaySheet({ store, v, w, onBack }: { store: SplitStore; v: SplitView; w: number; onBack?: () => void }) {
  const cur = v.def.week[w] ?? -1, name = weekdayNames()[w];
  const set = (i: number) => { safely(() => store.setWeekday(w, i)); if (onBack) onBack(); else router.back(); };
  const list = <Gl testID="split-cell">
    {v.days.filter(d => !d.rest).map((d, j) => <Gr key={d.routineId} first={j === 0} title={d.name} sub={daySub(store, d.exercises.map(e => e.name))}
      trail={cur === d.index ? 'check' : null} onPress={() => set(d.index)} testID={`split-cell-${d.index}`} />)}
    <Gr title={tr('sxRestName')} sub={tr('sxNoWorkoutDay')} trail={cur < 0 ? 'check' : null} onPress={() => set(-1)} testID="split-cell-rest" />
  </Gl>;
  if (onBack) return <Sheet header={<SheetHeader left={tr('sxSplit')} onLeft={onBack} right={tr('sxDone')} />}>
    <KitText weight={700} size={24} tracking={-0.02} style={{ marginHorizontal: 2 }} accessibilityRole="header">{name}</KitText>
    {list}
  </Sheet>;
  return <Sheet header={<SheetHeader title={name} left={null} right={tr('sxDone')} />}>{list}</Sheet>;
}

/** New split: from a template (sized where it comes in sizes) or from scratch. The split in use stays saved. */
function NewSplit({ store, step, current, onStep, onBack }: { store: SplitStore; step: 'choose' | 'tpl' | 'scratch'; current: string | null; onStep: (s: 'choose' | 'tpl' | 'scratch') => void; onBack?: () => void }) {
  const k = useKit();
  const [sel, setSel] = useState<SplitPreset['key']>('ppl');
  const [size, setSize] = useState<number>(presetSizes('ppl')[0] ?? 3);
  const [n, setN] = useState(3), [m, setM] = useState<SplitMode>('rotate'), [name, setName] = useState('');
  const make = (input: { key: string; name: string; mode: SplitMode; perWeek: number; week?: number[]; days: DayDraft[] }, toast: string) => {
    const undo = safely(() => store.choose({ ...input, start: 0 }));
    if (!undo) return;
    router.back();
    undoToast(toast, undo);
  };
  const back = <SheetHeader left={tr('sxNewSplit')} onLeft={() => onStep('choose')} right={tr('sxCancel')} />;
  if (step === 'tpl') return <Sheet testID="split-templates" header={back}>
    <KitText weight={700} size={24} tracking={-0.02} style={{ marginHorizontal: 2 }} accessibilityRole="header">{tr('sxTemplates')}</KitText>
    {SPLIT_PRESETS.map(p => {
      const on = sel === p.key, sizes = presetSizes(p.key), z = on && sizes.includes(size) ? size : sizes[0], sized = sizedPreset(p, z);
      return <View key={p.key} style={{ borderRadius: 16, overflow: 'hidden', backgroundColor: k.cardBg, boxShadow: on ? `inset 0px 0px 0px 2px ${k.c.training}` : k.cardEdge }}>
        <Tappable dim="row" accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`${p.name}, ${tr('sxSizes', { sizes: sizes.join(tr('sxOr')), blurb: p.blurb })}`}
          onPress={() => { setSel(p.key); setSize(sizes[0]); }} testID={`split-tpl-${p.key}`}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 12, paddingHorizontal: 14 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <KitText weight={700} size={16}>{p.name}</KitText>
            <KitText weight={500} size={13} color="text-muted">{tr('sxSizes', { sizes: sizes.join(tr('sxOr')), blurb: p.blurb })}</KitText>
          </View>
          {on ? <Icon name="check" size={20} color={k.c.training} /> : null}
        </Tappable>
        {on ? <View style={{ paddingHorizontal: 14, paddingBottom: 14 }}>
          {sizes.length > 1 ? <SegmentedControl label={tr('sxDays')} value={String(z)} testID="split-tpl-size"
            options={sizes.map(s => ({ value: String(s), label: tr('sxNDays', { n: s }) }))} onChange={s => setSize(Number(s))} /> : null}
          <KitText weight={500} size={13} color="text-muted" style={{ marginTop: 10, marginBottom: 12, marginHorizontal: 2 }}>{sized.days.map(d => d.name).join(' · ')}</KitText>
          <Btn kind="pri" label={tr('sxUseTemplate', { name: p.name, n: z })} testID="split-tpl-use" onPress={() => {
            const taken = store.splits().some(x => x.name === p.name);
            const nm = taken ? tr('sxTplName', { name: p.name, n: z }) : p.name;
            // Fresh days of its own, so editing this split never changes another saved one.
            const days: DayDraft[] = sized.days.map(d => ({ name: d.name, focus: d.focus ? [...d.focus] : null, exercises: exercisesOf(d.ex) }));
            make({ key: p.key, name: nm, mode: 'rotate', perWeek: Math.min(sized.perWeek, 7), week: [...sized.week], days }, tr('sxReadyTpl', { name: nm }));
          }} />
        </View> : null}
      </View>;
    })}
    <KitText weight={500} size={13} color="text-muted" style={{ marginHorizontal: 2 }}>{tr('sxCanChange')}</KitText>
  </Sheet>;
  if (step === 'scratch') return <Sheet testID="split-scratch" header={back}>
    <KitText weight={700} size={24} tracking={-0.02} style={{ marginHorizontal: 2 }} accessibilityRole="header">{tr('sxFromScratch')}</KitText>
    <NameField value={name} placeholder={tr('sxMySplit')} onChange={setName} testID="split-scratch-name" />
    <Card style={{ padding: 14 }}>
      <StepRow title={tr('sxDays')} sub={tr('sxAddLater')} value={n} min={1} max={7} onChange={setN} testID="split-scratch-days" />
    </Card>
    <KitText weight={700} size={14} color="text-muted" style={{ marginHorizontal: 2, marginTop: 6 }}>{tr('sxRuns')}</KitText>
    <SegmentedControl label={tr('sxRuns')} value={m} options={modeOptions()} onChange={setM} testID="split-scratch-mode" />
    <KitText weight={500} size={13} color="text-muted" style={{ marginHorizontal: 2 }}>{Array.from({ length: n }, (_, i) => tr('sxDayN', { n: i + 1 })).join(' · ')}</KitText>
    <Btn kind="pri" label={tr('sxCreate')} testID="split-scratch-create" onPress={() => {
      const nm = name.trim() || tr('sxMySplit');
      make({ key: 'custom', name: nm, mode: m, perWeek: Math.min(n, 6), days: Array.from({ length: n }, (_, i) => ({ name: tr('sxDayN', { n: i + 1 }), focus: null, exercises: [] })) },
        tr('sxReadyScratch', { name: nm }));
    }} />
  </Sheet>;
  const big = (icon: 'copy' | 'edit', title: string, sub: string, go: () => void, testID: string) =>
    <Tappable dim="row" accessibilityRole="button" accessibilityLabel={`${title}. ${sub}`} onPress={go} testID={testID}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 18, backgroundColor: k.cardBg, boxShadow: k.cardEdge }}>
      <View style={{ width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: alpha(k.c.training, 0.16) }}>
        <Icon name={icon} size={20} color={k.c.training} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <KitText weight={700} size={17}>{title}</KitText>
        <KitText weight={500} size={13} color="text-muted" style={{ marginTop: 1 }}>{sub}</KitText>
      </View>
      <Icon name="chevron-right" size={18} color={k.c.ghost} />
    </Tappable>;
  return <Sheet testID="split-new-choose" header={<SheetHeader title={tr('sxNewSplit')} left={onBack ? tr('sxSplit') : null} onLeft={onBack} right={tr('sxCancel')} />}>
    {big('copy', tr('sxFromTemplate'), tr('sxFromTemplateSub'), () => onStep('tpl'), 'split-new-tpl')}
    {big('edit', tr('sxFromScratch'), tr('sxFromScratchSub'), () => onStep('scratch'), 'split-new-scratch')}
    {current ? <KitText weight={500} size={13} color="text-muted" style={{ marginHorizontal: 2 }}>{tr('sxStaysSaved', { name: current })}</KitText> : null}
  </Sheet>;
}

/** Train a different day (`dayswap`): in Rotate in order the order carries on from it; with set weekdays it's today's only. */
export function SplitPickSheet() {
  const split = useSplit(), v = split?.view;
  if (!split || !v) return <FitSheet title={tr('sxTrainDifferent')}><View /></FitSheet>;
  const rotate = v.def.mode === 'rotate', store = split.store;
  return <FitSheet title={tr('sxTrainDifferent')} right={tr('sxCancel')} testID="split-pick">
    <Gl>
      {v.days.filter(d => !d.rest).map((d, j) => <Gr key={d.routineId} first={j === 0} title={d.name} sub={daySub(store, d.exercises.map(e => e.name))} trail="chevron-right"
        testID={`split-pick-${d.index}`} onPress={() => {
          safely(() => store.pickDay(d.index));
          router.back();
          showToast(tr(rotate ? 'sxUpNextToast' : 'sxUpTodayToast', { name: d.name }), { color: 'training' });
        }} />)}
    </Gl>
    <KitText weight={500} size={13} color="text-muted" style={{ marginHorizontal: 2 }}>{tr(rotate ? 'sxOrderCarries' : 'sxJustToday')}</KitText>
  </FitSheet>;
}

/** One exercise of a split day (`ex`): what Insight learned from the logs, then Swap and Remove. */
export function SplitExerciseSheet({ routine, name }: { routine?: string; name?: string }) {
  const split = useSplit(), k = useKit(), { reduceMotion } = useTheme();
  const v = split?.view, day = v?.days.find(d => d.routineId === routine);
  if (!split || !day || !routine || !name) return <FitSheet><View /></FitSheet>;
  const store = split.store, ex = store.workout.preferences().exercise(name), m = store.muscles(name).main;
  const l = lastLogs(store.workout, [name]).get(name), label = exLabel(name);
  const index = store.rowsOf(routine).findIndex(r => r.exercise === name);
  return <FitSheet title={label} testID="split-exercise">
    <KitText weight={500} size={15} color="text-muted" style={{ marginTop: -4 }}>{[m, equipmentName(ex.equipment)].filter(Boolean).join(' · ')}</KitText>
    <View style={{ borderRadius: 16, padding: 14, backgroundColor: k.cardBg, boxShadow: k.cardEdge }}>
      <KitText weight={700} size={13} color="training">{tr('sxFromLogs')}</KitText>
      <KitText weight={700} size={20} style={{ marginVertical: 2 }}>{l ? tr('sxSetsOf', { sets: l.sets, reps: l.reps }) : tr('sxNothingLogged')}</KitText>
      <KitText weight={500} size={13} color="text-muted">{l ? (l.weight ? tr('sxLastAt', { w: `${l.weight} ${l.unit}` }) : '') + tr('sxFillsIn') : tr('sxLogOnce')}</KitText>
    </View>
    {index >= 0 ? <Gl>
      <Gr first icon="swap" title={tr('sxSwapFor')} sub={tr('sxCloseFirst')} trail="chevron-right" testID="split-exercise-swap"
        onPress={() => after(reduceMotion, () => trainingNav.picker({ mode: 'swap', routine, index: String(index) }))} />
      <Gr icon="trash" danger title={tr('sxRemoveFrom', { name: day.name })} testID="split-exercise-remove" onPress={() => {
        const undo = safely(() => store.removeExercise(routine, index));
        router.back();
        undoToast(tr('sxRemovedFrom', { name: label, day: day.name }), undo);
      }} />
    </Gl> : null}
  </FitSheet>;
}
