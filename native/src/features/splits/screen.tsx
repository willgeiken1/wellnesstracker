import { View } from 'react-native';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { EmptyState } from '@/components/empty-state';
import { Icon } from '@/components/icon';
import { NavBar } from '@/components/nav-bar';
import { Tappable } from '@/components/tappable';
import { KitText } from '@/components/themed-text';
import { mix, useKit } from '@/components/kit-style';
import { showToast } from '@/features/shell/toast';
import { trainingNav } from '../workout/nav';
import { Page } from '../workout/screens/page';
import { tr } from '../workout/tr';
import { EditList, type EditItem } from './edit-list';
import { startSplitDay, statusLine } from './menu';
import type { SplitStore, SplitView } from './store';
import { useSplit } from './tile';
import { Btn, DayNum, Foot, RowText, SecTitle, WeekStrip, daySub, metaLine, safely, swipeColors, undoToast, weekdayNames, weekdayOfToday } from './ui';

/*
 * The split on the Training page (Split Editor mockup, final, `home` with editing in place): the split's name opens its
 * sheet, today's card, the week for set weekdays, and the days, which drag to reorder and swipe to duplicate or delete.
 */
export function SplitScreen() {
  const split = useSplit();
  const nav = <NavBar back={tr('trainingTitle')} title={tr('splitTitle')} />;
  if (!split) return <Page nav={nav}><View /></Page>;
  if (!split.view) return <NoSplit store={split.store} nav={nav} />;
  return <SplitBody store={split.store} v={split.view} nav={nav} />;
}

function NoSplit({ store, nav }: { store: SplitStore; nav: React.ReactNode }) {
  const hasPlan = store.plans.read().days.length > 0;
  return <Page nav={nav} testID="split-none">
    <View style={{ marginTop: 24 }}>
      <EmptyState title={tr('splitNoneTitle')} description={tr('splitNoneBody')} icon="sp-split" color="training"
        action={{ label: tr('splitChooseASplit'), onPress: () => trainingNav.splitSheet({ view: 'new' }) }} />
    </View>
    {hasPlan ? <Button label={tr('splitKeepDays')} variant="quiet" full onPress={() => {
      const undo = store.adoptPlan(tr('splitTitle'));
      const v = store.view();
      if (undo && v) showToast(tr('splitToastMine', { name: v.def.name }), { color: 'training' });
    }} /> : null}
  </Page>;
}

/** The day marked Up next: today's, or in Rotate in order a rest day that is up. Nothing while a workout is going. */
export function upIndex(v: SplitView): number {
  const t = v.now;
  if (t.kind === 'live') return -1;
  if (t.kind === 'rest') {
    if (v.def.mode !== 'rotate' || !v.days.length) return -1;
    const at = (v.state.carry ?? v.state.ptr) % v.days.length;
    return v.days[at]?.rest ? at : t.focus;
  }
  return t.focus;
}

/** Today's card (`.next`): what's in progress, up next or today, with Start and Swap day, or a rest day. */
function NextCard({ store, v }: { store: SplitStore; v: SplitView }) {
  const k = useKit(), t = v.now, repo = store.repo, rotate = v.def.mode === 'rotate';
  const tint = mix(k.c.training, k.c.surface, 0.12);
  const card = (rest: boolean, kicker: string, title: string, body: string, buttons: React.ReactNode) =>
    <Card style={{ padding: 18, backgroundColor: rest ? k.c.surface : tint }} testID="split-today">
      <KitText weight={700} size={13} color="training">{kicker}</KitText>
      <KitText weight={700} size={28} lineHeight={1.15} tracking={-0.02} style={{ marginTop: 2 }}>{title}</KitText>
      <KitText weight={500} size={14} color="text-muted" style={{ marginTop: 2, marginBottom: buttons ? 14 : 0 }}>{body}</KitText>
      {buttons ? <View style={{ flexDirection: 'row', gap: 10 }}>{buttons}</View> : null}
    </Card>;
  const restBg = k.c['surface-2'];
  if (t.kind === 'live') {
    const n = v.live ? store.workout.entries(v.live.id).length : 0;
    return card(false, tr('sxInProgress'), v.live?.name || v.days[t.focus]?.name || tr('sxWorkout'), tr(n === 1 ? 'sxEx_one' : 'sxEx_other', { n }),
      <Btn kind="pri" icon="play" label={tr('sxResume')} flex={1} onPress={() => trainingNav.logger()} testID="split-resume" />);
  }
  if (!v.days.length) return card(true, tr('sxNoDays'), tr('sxAddFirstDay'), tr('sxAddFirstDaySub'), null);
  const lab = rotate || t.kind === 'done' || t.kind === 'skipped' ? (t.kind === 'planned' || t.kind === 'rest' ? tr('sxUpNext') : statusLine(v))
    : tr('sxTodayOn', { day: weekdayNames()[weekdayOfToday(v.today)] });
  const d = t.focus >= 0 ? v.days[t.focus] : undefined;
  if (t.kind === 'rest' || !d || d.rest) {
    const nx = d && !d.rest ? d : undefined;
    return card(true, lab, tr('sxRestDay'), nx ? tr('sxTrainAnywayStarts', { name: nx.name }) : tr('sxRecovery'), <>
      {nx ? <Btn kind="pri" label={tr('sxTrainAnyway')} flex={1.3} testID="split-train-anyway" onPress={() => safely(() => {
        store.trainToday();
        startSplitDay(repo, nx.routineId);
      })} /> : null}
      <Btn label={tr('sxPickADay')} flex={1} bg={restBg} onPress={() => trainingNav.splitPick()} testID="split-pick-day" />
    </>);
  }
  return card(false, lab, d.name, daySub(store, d.exercises.map(e => e.name)), <>
    <Btn kind="pri" icon="play" label={tr('sxStart')} accessibilityLabel={tr('sxStartDay', { name: d.name })} flex={1.3} testID="split-start"
      onPress={() => safely(() => startSplitDay(repo, d.routineId))} />
    <Btn label={tr('sxSwapDay')} flex={1} onPress={() => trainingNav.splitPick()} testID="split-swap-day" />
  </>);
}

function SplitBody({ store, v, nav }: { store: SplitStore; v: SplitView; nav: React.ReactNode }) {
  const k = useKit(), col = swipeColors(k), rotate = v.def.mode === 'rotate', up = upIndex(v);
  let n = 0;
  const items: EditItem[] = v.days.map((d, i) => {
    if (!d.rest) n++;
    const name = d.rest ? tr('sxRestName') : d.name, sub = d.rest ? tr('sxRestAndRecover') : daySub(store, d.exercises.map(e => e.name));
    const badge = i === up ? tr('sxUpNext') : undefined;
    return {
      key: d.routineId, testID: `split-day-${i}`, label: [name, badge, sub].filter(Boolean).join(', '),
      onPress: d.rest ? undefined : () => trainingNav.splitDay(d.routineId),
      content: <><DayNum n={n} rest={d.rest} /><RowText title={name} sub={sub} badge={badge} /></>,
      actions: [
        { id: 'dup', label: tr('sxDuplicate'), icon: 'copy', color: col.dup, run: () => undoToast(tr('sxDuplicated', { name }), safely(() => store.duplicateDay(store.dayIndex(d.routineId), tr('sxCopyName', { name })))) },
        { id: 'del', label: tr('sxDelete'), icon: 'trash', color: col.del, run: () => undoToast(tr('sxRemoved', { name }), safely(() => store.removeDay(store.dayIndex(d.routineId)))) },
      ],
    };
  });
  const addDay = () => safely(() => {
    const i = store.addDay(tr('sxNewDayName', { n: v.days.filter(d => !d.rest).length + 1 }));
    const def = store.def();
    if (!def || i < 0) return;
    // With set weekdays a new day takes the first free weekday, so it runs somewhere.
    if (def.mode === 'weekdays') { const free = def.week.indexOf(-1); if (free >= 0) store.setWeekday(free, i); }
    trainingNav.splitDay(def.days[i].routineId);
  });

  return <Page testID="split-screen" nav={nav}>
    <View style={{ marginTop: 4 }}>
      <Tappable dim="text" accessibilityRole="button" accessibilityLabel={`${v.def.name}, ${tr('sxSplitSettings')}`} onPress={() => trainingNav.splitSheet()}
        testID="split-name" style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, alignSelf: 'flex-start' }}>
        <KitText weight={700} size={22} lineHeight={1.2} tracking={-0.01} style={{ flexShrink: 1 }}>{v.def.name}</KitText>
        <Icon name="tr-down" size={18} color={k.c['text-muted']} />
      </Tappable>
      <KitText weight={500} size={14} color="text-muted">{metaLine(v.def)}</KitText>
    </View>

    <NextCard store={store} v={v} />

    {rotate ? null : <>
      <SecTitle title={tr('sxThisWeek')} />
      <Tappable dim="row" accessibilityRole="button" accessibilityLabel={tr('sxSetWeekdays')} onPress={() => trainingNav.splitSheet()} testID="split-week">
        <Card style={{ padding: 16 }}><WeekStrip v={v} /></Card>
      </Tappable>
    </>}

    <SecTitle title={tr('sxDays')} />
    {v.days.length ? <EditList items={items} inset={62} testID="split-days" onMove={(from, to) => safely(() => store.moveDay(from, to))} />
      : <Card style={{ paddingVertical: 22, paddingHorizontal: 16 }}><KitText weight={500} size={15} color="text-muted" style={{ textAlign: 'center' }}>{tr('sxNoDaysBody')}</KitText></Card>}
    <View style={{ flexDirection: 'row', gap: 10, marginTop: -2 }}>
      <Btn icon="plus" label={tr('sxAddDay')} flex={1} onPress={addDay} testID="split-add-day" />
      {rotate ? <Btn icon="moon" label={tr('sxAddRestDay')} flex={1} testID="split-add-rest"
        onPress={() => safely(() => { store.addRestDay(); showToast(tr('sxRestAdded'), { color: 'training' }); })} /> : null}
    </View>
    {v.days.length ? <Foot>{tr('sxHintDays')}</Foot> : null}
  </Page>;
}
