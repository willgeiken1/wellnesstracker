import { useMemo, useRef, useState, type ComponentRef } from 'react';
import { ScrollView, TextInput, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { router } from 'expo-router';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Chip, Chips } from '@/components/chip';
import { Icon } from '@/components/icon';
import { alpha, font, useKit } from '@/components/kit-style';
import { List, ListFooter, ListRow } from '@/components/list-row';
import { FlowHeader, Sheet, SheetHeader } from '@/components/sheet';
import { Stepper } from '@/components/stepper';
import { Switch } from '@/components/switch';
import { Tappable } from '@/components/tappable';
import { TextField } from '@/components/text-field';
import { KitText } from '@/components/themed-text';
import { useTheme } from '@/design/theme-provider';
import { showToast } from '@/features/shell/toast';
import { trainingNav } from '../workout/nav';
import { MUSCLE_GROUPS, type MuscleGroup } from '../workout/training-data';
import { tr, trCount } from '../workout/tr';
import { timesPerWeek, weeklySets, type SplitMode } from './model';
import { ControlRow, CoverageCard, DayNumber, ModeControl, PerWeekStepper, SheetEyebrow, WeekdayChips } from './parts';
import { LIBRARY_PRESETS, spreadWeek, type SplitPreset } from './presets';
import { presetFor, type DayDraft, type SplitStore, type SplitView, type Undo } from './store';
import { useSplit } from './tile';

/** Close every sheet back to Training; with `then`, open the Split screen once they have gone. */
function closeAll(reduceMotion: boolean, then?: () => void) {
  if (router.canDismiss()) router.dismissAll(); else router.back();
  if (then) setTimeout(then, reduceMotion ? 0 : 320);
}
/** "Push Pull Legs is your split. Push A is up today." with Undo when it replaced another split. */
function chosenToast(store: SplitStore, had: boolean, undo: Undo) {
  const v = store.view();
  if (!v) return;
  const t = v.now, name = v.days[t.focus]?.name ?? '';
  const text = t.kind === 'planned' ? tr('splitToastChosenToday', { split: v.def.name, name }) : tr('splitToastChosenNext', { split: v.def.name, name });
  showToast(text, { color: 'training', ms: 3400, action: had ? { label: tr('splitUndo'), onAction: undo } : undefined });
}

/* ---------- Change split: the library (Flow Fit, mockup v33) ---------- */
/** Your split's line in the library: "6 days · in order · 5 a week", with " and 1 rest" after the days when it has rest days,
 * or "4 days · set weekdays · 4 a week". */
export function libraryMeta(v: Pick<SplitView, 'def' | 'days'>) {
  const n = v.days.filter(d => !d.rest).length, r = v.days.length - n, days = trCount('splitDays', n);
  return v.def.mode === 'rotate'
    ? tr('splitLibMetaRotate', { days, rest: r ? tr('splitLibMetaRest', { n: r }) : '', n: v.def.perWeek })
    : tr('splitLibMetaWeekdays', { days, n: v.def.week.filter(w => w >= 0).length });
}
/** The preset a split was made from: Push Pull Legs comes as six days and as three, so it is the one with as many days. */
function isCurrent(v: Pick<SplitView, 'def' | 'days'>, p: SplitPreset) {
  const family = (key: string) => key === 'ppl3' ? 'ppl' : key;
  if (family(v.def.key) !== family(p.key)) return false;
  return family(p.key) !== 'ppl' || v.days.filter(d => !d.rest).length === p.days.length;
}
type Jump = 'your' | 'build' | 'presets';
/** Which section the list is in: the last one whose top has reached the pinned header (24 pt of slack), or Presets once
 * the list is at its end. `tops` are the sections' tops in the list, under the header. */
export function currentJump(tops: Partial<Record<Jump, number>>, offset: number, atEnd: boolean, order: readonly Jump[]): Jump {
  if (atEnd) return order[order.length - 1];
  let cur = order[0];
  for (const id of order) { const y = tops[id]; if (y != null && y <= offset + 24) cur = id; }
  return cur;
}
/** The three jump buttons under the title: they scroll the list to a section and follow the list as it scrolls. */
function JumpRow({ order, current, onJump }: { order: readonly Jump[]; current: Jump; onJump: (id: Jump) => void }) {
  const k = useKit();
  const label: Record<Jump, string> = { your: tr('splitYourSplit'), build: tr('splitJumpBuild'), presets: tr('splitPresets') };
  return <View accessibilityRole="tablist" accessibilityLabel={tr('splitJumpTo')} style={{ flexDirection: 'row', gap: 6 }}>
    {order.map(id => {
      const on = id === current;
      return <Tappable key={id} dim="fill" accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => onJump(id)} testID={`split-jump-${id}`}
        style={{ flex: 1, minWidth: 0, minHeight: 36, paddingHorizontal: 8, borderRadius: 999, alignItems: 'center', justifyContent: 'center',
          backgroundColor: on ? alpha(k.c.training, 0.18) : undefined,
          boxShadow: `inset 0px 0px 0px 1px ${on ? alpha(k.c.training, 0.4) : k.c['hair-2']}` }}>
        <KitText weight={600} size={14} lineHeight={1.15} tracking={-0.005} color={on ? 'training' : 'text'} numberOfLines={1}>{label[id]}</KitText>
      </Tappable>;
    })}
  </View>;
}

/**
 * Change split (or Choose a split, before there is one): a tall sheet. Its title, close button and three jump buttons (Your
 * split, Build, Presets) stay pinned; the list under them scrolls, and the jump buttons follow the scroll. Start blank opens
 * its own step with a back arrow; a preset opens its setup.
 */
export function SplitLibrarySheet() {
  const split = useSplit(), k = useKit(), { reduceMotion } = useTheme();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [tops, setTops] = useState<Partial<Record<Jump, number>>>({});
  const [current, setCurrent] = useState<Jump>('your'), [lined, setLined] = useState(false);
  const jumping = useRef<ReturnType<typeof setTimeout> | null>(null);
  const v = split?.view ?? null;
  const order: readonly Jump[] = v ? ['your', 'build', 'presets'] : ['build', 'presets'];
  const shown = order.includes(current) ? current : order[0];
  const title = v ? tr('splitLibraryTitle') : tr('splitChooseASplit');
  const header = <View testID="split-library-top" style={{ paddingBottom: 10, marginBottom: 6, marginHorizontal: -16, paddingHorizontal: 16, backgroundColor: k.sheetBg,
    boxShadow: lined ? `0px 1px 0px ${k.c.hair}` : undefined }}>
    <FlowHeader title={title} testID="split-library-head" />
    <JumpRow order={order} current={shown} onJump={id => {
      setCurrent(id);
      if (jumping.current) clearTimeout(jumping.current);
      jumping.current = setTimeout(() => { jumping.current = null; }, reduceMotion ? 30 : 600);
      scroll.current?.scrollTo({ y: Math.max(0, (tops[id] ?? 0) - 6), animated: !reduceMotion });
    }} />
  </View>;
  if (!split) return <Sheet header={header}><View /></Sheet>;
  const at = (id: Jump) => (e: LayoutChangeEvent) => { const y = e.nativeEvent.layout.y; setTops(t => t[id] === y ? t : { ...t, [id]: y }); };
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent, y = contentOffset.y;
    setLined(y > 2);
    if (jumping.current) return;
    setCurrent(currentJump(tops, y, y + layoutMeasurement.height >= contentSize.height - 2, order));
  };
  return <Sheet testID="split-library" scrollRef={scroll} showsVerticalScrollIndicator={false} onScroll={onScroll} scrollEventThrottle={32} header={header}>
    {v ? <View onLayout={at('your')} testID="split-section-your" style={{ gap: 8 }}>
      <SheetEyebrow first>{tr('splitYourSplit')}</SheetEyebrow>
      <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 16 }}>
        <View style={{ width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: alpha(k.c.training, 0.15) }}>
          <Icon name="sp-split" size={20} color={k.c.training} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <KitText weight={700} size={16} lineHeight={1.2} tracking={-0.01} numberOfLines={1}>{v.def.name}</KitText>
          <KitText weight={500} size={12.5} lineHeight={1.3} color="text-muted" style={{ marginTop: 2 }} testID="split-library-meta">{libraryMeta(v)}</KitText>
        </View>
        <Button label={tr('splitEdit')} size="sm" variant="quiet" onPress={() => closeAll(reduceMotion, () => trainingNav.plan())} />
      </Card>
    </View> : null}
    <View onLayout={at('build')} testID="split-section-build" style={{ gap: 8 }}>
      <SheetEyebrow first={!v}>{tr('splitBuildOwn')}</SheetEyebrow>
      <List>
        <ListRow icon="plus" color="training" title={tr('splitStartBlank')} sub={tr('splitStartBlankSub')} onPress={() => trainingNav.splitNew(true)} testID="split-start-blank" />
        <ListRow icon="copy" color="training" title={tr('splitFromPreset')} sub={tr('splitFromPresetSub')} chevron={false} onPress={() => {
          setCurrent('presets'); scroll.current?.scrollTo({ y: Math.max(0, (tops.presets ?? 0) - 6), animated: !reduceMotion });
        }} />
      </List>
    </View>
    <View onLayout={at('presets')} testID="split-section-presets" style={{ gap: 10 }}>
      <SheetEyebrow>{tr('splitPresets')}</SheetEyebrow>
      {LIBRARY_PRESETS.map(p => <PresetRow key={p.key} preset={p} current={!!v && isCurrent(v, p)} />)}
    </View>
    <ListFooter>{tr('splitLibraryFoot')}</ListFooter>
  </Sheet>;
}
/** A preset's badge (`.ff-badge`): its number of days, or Current in the training colour. */
function PresetBadge({ label, on }: { label: string; on: boolean }) {
  const k = useKit();
  return <View style={{ height: 24, paddingHorizontal: 9, borderRadius: 8, justifyContent: 'center', backgroundColor: on ? alpha(k.c.training, 0.15) : alpha(k.c.text, 0.08) }}>
    <KitText weight={600} size={12} color={on ? 'training' : 'text-muted'}>{label}</KitText>
  </View>;
}
function PresetRow({ preset, current }: { preset: SplitPreset; current: boolean }) {
  const k = useKit(), days = trCount('splitDays', preset.days.length);
  return <Tappable dim="row" accessibilityRole="button" onPress={() => trainingNav.splitSetup(preset.key)} testID={`split-preset-${preset.key}`}
    accessibilityLabel={`${preset.name}, ${days}. ${preset.blurb}`}>
    <Card style={{ padding: 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
        <KitText weight={700} size={17} lineHeight={1.2} tracking={-0.015} style={{ flex: 1, minWidth: 0 }}>{preset.name}</KitText>
        <PresetBadge label={current ? tr('splitCurrent') : days} on={current} />
      </View>
      <KitText weight={500} size={13} lineHeight={1.4} color="text-muted" style={{ marginTop: 5, marginBottom: 12 }}>{preset.blurb}</KitText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
        {preset.days.map(d => <View key={d.name} style={{ minHeight: 26, paddingVertical: 4, paddingHorizontal: 10, borderRadius: 8, justifyContent: 'center', backgroundColor: alpha(k.c.training, 0.12) }}>
          <KitText weight={600} size={12} lineHeight={1.2} color="training">{d.name}</KitText>
        </View>)}
      </View>
      <View testID={`split-preset-meta-${preset.key}`} style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 4, marginTop: 12 }}>
        <KitText weight={600} size={12} lineHeight={1.3} color="text-muted">{tr('splitSessionsAWeek', { n: preset.perWeek })}</KitText>
        <KitText weight={600} size={12} lineHeight={1.3} color="text-muted">{days}</KitText>
      </View>
    </Card>
  </Tappable>;
}

/* ---------- one preset, set up before it is used ---------- */
export function SplitSetupSheet({ presetKey }: { presetKey?: string }) {
  const split = useSplit(), k = useKit(), { reduceMotion } = useTheme();
  const splitStore = split?.store;
  const ready = useMemo(() => splitStore ? presetFor(splitStore, presetKey ?? 'ul') ?? presetFor(splitStore, 'ul') : null, [splitStore, presetKey]);
  const [mode, setMode] = useState<SplitMode>('rotate');
  const [perWeek, setPerWeek] = useState<number | null>(null);
  const [week, setWeek] = useState<number[] | null>(null);
  const [start, setStart] = useState<number | null>(null);
  if (!split || !ready) return <Sheet header={<SheetHeader title={tr('splitTitle')} />}><View /></Sheet>;
  const { preset, drafts } = ready, store = split.store;
  const pw = perWeek ?? preset.perWeek, wk = week ?? [...preset.week], first = start ?? ready.start;
  const days = drafts.map(d => d.exercises.map(e => ({ name: e.exercise, sets: e.target_sets })));
  const coverage = weeklySets(days, timesPerWeek({ mode, perWeek: pw, week: wk }, drafts.length), store.muscles);
  const abbr = tr('splitWeekdayAbbr').split(',');
  const use = (custom: boolean) => {
    try {
      const had = store.chosen();
      const undo = store.choose({ key: preset.key, name: preset.name, mode, perWeek: mode === 'rotate' ? pw : wk.filter(x => x >= 0).length, week: wk, days: drafts, start: first });
      closeAll(reduceMotion, custom ? () => trainingNav.plan() : undefined);
      chosenToast(store, had, undo);
    } catch { showToast(tr('trainingSaveError'), { color: 'warning' }); }
  };
  return <Sheet testID="split-setup" header={<SheetHeader title={preset.name} right={tr('splitUse')} onRight={() => use(false)} testID="split-setup-head" />}>
    <KitText weight={500} size={14.5} lineHeight={1.45} color="text-muted" style={{ marginTop: 4, marginHorizontal: 4 }}>{preset.blurb}</KitText>
    <SheetEyebrow>{tr('splitHowItRuns')}</SheetEyebrow>
    <ModeControl value={mode} onChange={setMode} />
    {mode === 'rotate' ? <>
      <List><ControlRow title={tr('splitDaysPerWeek')} sub={tr('splitWeeklyTarget')}><PerWeekStepper value={pw} onChange={setPerWeek} /></ControlRow></List>
      <ListFooter>{tr('splitSetupFootRotate')}</ListFooter>
    </> : <>
      <WeekdayChips on={wk.map(x => x >= 0)} onToggle={i => { const on = wk.map(x => x >= 0); on[i] = !on[i]; setWeek(spreadWeek(on, drafts.length)); }} />
      <ListFooter>{tr('splitSetupFootWeekdays', { n: wk.filter(x => x >= 0).length })}</ListFooter>
    </>}
    <SheetEyebrow>{tr('splitStartWith')}</SheetEyebrow>
    <Chips testID="split-start-with">
      {drafts.map((d, i) => <Chip key={d.name} label={d.name} selected={i === first} color="training" onPress={() => setStart(i)} />)}
    </Chips>
    <SheetEyebrow>{tr('splitTheDays')}</SheetEyebrow>
    <Card style={{ padding: 0 }}>
      {drafts.map((d, i) => {
        const when = mode === 'weekdays' ? wk.map((y, j) => y === i ? abbr[j] : null).filter(Boolean).join(', ') : '';
        return <View key={d.name} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 12, paddingHorizontal: 16, borderTopWidth: i ? 1 : 0, borderTopColor: k.c.hair }}>
          <DayNumber n={i + 1} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <KitText weight={700} size={15} lineHeight={1.25}>{d.name}</KitText>
            <KitText weight={500} size={12.5} lineHeight={1.4} color="text-muted" style={{ marginTop: 2 }}>{d.exercises.map(e => e.exercise).join(', ')}</KitText>
          </View>
          {when ? <KitText weight={600} size={12.5} color="training" style={{ paddingTop: 2 }}>{when}</KitText> : null}
        </View>;
      })}
    </Card>
    <SheetEyebrow>{tr('splitSetsPerMuscle')}</SheetEyebrow>
    <CoverageCard coverage={coverage} />
    <View style={{ gap: 10, marginTop: 10 }}>
      <Button label={tr('splitUseName', { name: preset.name })} full color="training" onPress={() => use(false)} testID="split-use" />
      <Button label={tr('splitCustomize')} full variant="quiet" icon="edit" onPress={() => use(true)} testID="split-customize" />
    </View>
    <ListFooter>{tr('splitSetupFoot')}</ListFooter>
  </Sheet>;
}

/* ---------- New split: a template or from scratch (mockup v33, split-new) ---------- */
type NewStep = 'choose' | 'tpl' | 'build';
/** One of the chooser's two big options (`.spx-opt`): an icon in a 44 pt tinted square, a title and a line under it, on the plain
 * surface colour as the mockup draws it (the sheet's own colour in dark, so only the card edge shows in light). */
function NewOption({ icon, title, sub, onPress, testID }: { icon: 'grid' | 'edit'; title: string; sub: string; onPress: () => void; testID: string }) {
  const k = useKit();
  return <Tappable dim="row" accessibilityRole="button" accessibilityLabel={`${title}. ${sub}`} onPress={onPress} testID={testID}
    style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 14, padding: 16, borderRadius: 20, backgroundColor: k.c.surface, boxShadow: k.cardEdge }}>
    <View style={{ width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: alpha(k.c.training, 0.14) }}>
      <Icon name={icon} size={22} color={k.c.training} />
    </View>
    <View style={{ flex: 1, minWidth: 0 }}>
      <KitText weight={700} size={17} lineHeight={1.25} tracking={-0.015}>{title}</KitText>
      <KitText weight={500} size={14} lineHeight={1.4} color="text-muted" style={{ marginTop: 4 }}>{sub}</KitText>
    </View>
  </Tappable>;
}
/** The chooser's note (`.spx-foot`): 10 pt under the block above it, so 2 pt back out of the sheet's 12 pt gap. */
const NewNote = ({ children }: { children: string }) =>
  <KitText weight={500} size={13} lineHeight={1.45} color="text-muted" style={{ marginTop: -2, marginHorizontal: 16 }}>{children}</KitText>;

/* ---------- build your own from blank ---------- */
interface NewDay { name: string; focus: MuscleGroup[] }
/**
 * New split. From the Training page it opens on a chooser, Start from a template or Start from scratch; the template step
 * lists the presets, and scratch is the build form, each with Back to the chooser in the same sheet. Start blank in Change
 * split opens straight on the build form, with a back arrow to the library.
 */
export function SplitNewSheet({ fromLibrary = false }: { fromLibrary?: boolean } = {}) {
  const split = useSplit(), k = useKit(), { reduceMotion } = useTheme();
  const [step, setStep] = useState<NewStep>(fromLibrary ? 'build' : 'choose');
  const [name, setName] = useState(''), [mode, setMode] = useState<SplitMode>('rotate'), [pw, setPw] = useState(3), [fill, setFill] = useState(false);
  const [days, setDays] = useState<NewDay[]>(() => [1, 2, 3].map(n => ({ name: tr('splitNewDay', { n }), focus: [] })));
  const [week, setWeek] = useState<number[]>([0, -1, 1, -1, 2, -1, -1]);
  if (step === 'choose') return <Sheet testID="split-new-choose" header={<SheetHeader title={tr('splitNewTitle')} left={tr('splitNewCancel')} testID="split-new-choose-head" />}>
    <View style={{ gap: 10 }}>
      <NewOption icon="grid" title={tr('splitNewFromTemplate')} sub={tr('splitNewFromTemplateSub')} onPress={() => setStep('tpl')} testID="split-new-template" />
      <NewOption icon="edit" title={tr('splitNewFromScratch')} sub={tr('splitNewFromScratchSub')} onPress={() => setStep('build')} testID="split-new-scratch" />
    </View>
    <NewNote>{tr('splitNewStays')}</NewNote>
  </Sheet>;
  if (step === 'tpl') return <Sheet testID="split-new-templates" header={<SheetHeader title={tr('splitTemplates')} left={tr('splitNewBack')} onLeft={() => setStep('choose')} testID="split-new-tpl-head" />}>
    <KitText weight={500} size={14} lineHeight={1.4} color="text-muted" style={{ marginHorizontal: 4, marginBottom: 2 }}>{tr('splitTemplatesSub')}</KitText>
    <List>
      {LIBRARY_PRESETS.map(p => <ListRow key={p.key} title={p.name} sub={p.blurb} value={trCount('splitDays', p.days.length)} chevron={false}
        onPress={() => trainingNav.splitSetup(p.key)} testID={`split-new-tpl-${p.key}`} />)}
    </List>
    <NewNote>{tr('splitNewStays')}</NewNote>
  </Sheet>;
  const head = <FlowHeader title={tr('splitNewTitle')} back={fromLibrary ? tr('splitLibraryTitle') : tr('splitNewTitle')} onBack={() => fromLibrary ? router.back() : setStep('choose')}
    onClose={() => closeAll(reduceMotion)} testID="split-new-head" />;
  if (!split) return <Sheet header={head}><View /></Sheet>;
  const store = split.store;
  const resize = (n: number) => {
    const next = days.slice(0, n);
    while (next.length < n) next.push({ name: tr('splitNewDay', { n: next.length + 1 }), focus: [] });
    setDays(next);
    setWeek(spreadWeek(week.map(x => x >= 0), n));
  };
  const create = () => {
    try {
      const had = store.chosen(), title = name.trim() || tr('splitNamePlaceholder');
      const drafts: DayDraft[] = store.blankDrafts(days.map((d, i) => ({ name: d.name.trim() || tr('splitNewDay', { n: i + 1 }), focus: d.focus })), fill);
      const undo = store.choose({ key: 'custom', name: title, mode, perWeek: mode === 'rotate' ? pw : week.filter(x => x >= 0).length, week, days: drafts, start: 0 });
      closeAll(reduceMotion, () => trainingNav.plan());
      showToast(tr('splitToastMine', { name: title }), { color: 'training', action: had ? { label: tr('splitUndo'), onAction: undo } : undefined });
    } catch { showToast(tr('trainingSaveError'), { color: 'warning' }); }
  };
  return <Sheet testID="split-new" header={head}
    footer={<Button label={tr('splitCreateSplit')} full color="training" onPress={create} testID="split-new-create" />}>
    <View style={{ marginTop: 6 }}><TextField label={tr('splitName')} placeholder={tr('splitNamePlaceholder')} value={name} onChangeText={setName} maxLength={60} testID="split-new-name" /></View>
    <List>
      <ControlRow title={tr('splitDaysIn')} sub={tr('splitRestNotDays')}>
        <Stepper value={days.length} min={1} max={7} label={tr('splitDaysIn')} onChange={resize} testID="split-new-days" />
      </ControlRow>
    </List>
    <SheetEyebrow>{tr('splitDaysTitle')}</SheetEyebrow>
    <Card style={{ padding: 0 }}>
      {days.map((d, i) => <View key={i} style={{ paddingVertical: 14, paddingHorizontal: 16, borderTopWidth: i ? 1 : 0, borderTopColor: k.c.hair }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <DayNumber n={i + 1} />
          <TextInput value={d.name} onChangeText={text => setDays(days.map((x, j) => j === i ? { ...x, name: text } : x))} maxLength={60}
            accessibilityLabel={tr('splitDayName', { n: i + 1 })} testID={`split-new-day-${i}`}
            style={[font(600, 15), { flex: 1, minWidth: 0, height: 40, borderRadius: 12, paddingHorizontal: 12, color: k.c.text, backgroundColor: k.dark ? alpha(k.c.text, 0.06) : k.c.bg }]} />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
          {MUSCLE_GROUPS.map(m => <Chip key={m} label={m} selected={d.focus.includes(m)} color="training"
            onPress={() => setDays(days.map((x, j) => j === i ? { ...x, focus: MUSCLE_GROUPS.filter(y => y === m ? !x.focus.includes(m) : x.focus.includes(y)) } : x))} />)}
        </View>
      </View>)}
    </Card>
    <SheetEyebrow>{tr('splitHowItRuns')}</SheetEyebrow>
    <ModeControl value={mode} onChange={setMode} />
    {mode === 'rotate'
      ? <List><ControlRow title={tr('splitDaysPerWeek')} sub={tr('splitWeeklyTarget')}><PerWeekStepper value={pw} onChange={setPw} /></ControlRow></List>
      : <WeekdayChips on={week.map(x => x >= 0)} onToggle={i => { const on = week.map(x => x >= 0); on[i] = !on[i]; setWeek(spreadWeek(on, days.length)); }} />}
    <List>
      <ControlRow title={tr('splitSuggest')} sub={tr('splitSuggestSub')}><Switch value={fill} onValueChange={setFill} label={tr('splitSuggest')} testID="split-new-suggest" /></ControlRow>
    </List>
    <ListFooter>{fill ? tr('splitNewFootSuggest') : tr('splitNewFootEmpty')}</ListFooter>
  </Sheet>;
}
