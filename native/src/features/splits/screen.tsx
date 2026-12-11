import { View } from 'react-native';
import { router } from 'expo-router';
import { Button } from '@/components/button';
import { EmptyState } from '@/components/empty-state';
import { Icon } from '@/components/icon';
import { NavBar, NavButton } from '@/components/nav-bar';
import { Tappable } from '@/components/tappable';
import { KitText } from '@/components/themed-text';
import { mix } from '@/components/kit-style';
import { showToast } from '@/features/shell/toast';
import { trainingNav } from '../workout/nav';
import { Page } from '../workout/screens/page';
import { tr, trCount } from '../workout/tr';
import { APage, useRevealer, useSheetState } from './a-page';
import { useState } from 'react';
import { useNewSplitSheet, useWeekdaySheet, Tick } from './a-sheets';
import { SortList, type AItem } from './a-list';
import { ABtn, Bdg, Foot, Grp, Hair, NameField, Sec, Seg, Stp, Tag, useA } from './a-ui';
import type { SplitStore, SplitView } from './store';
import { useSplit } from './tile';
import { safely, undoToast, weekdayNames, weekdayOfToday } from './ui';
import { dayLine, restName, runLine, upIndex } from './a-lines';
import { splitMenu } from './menu';

/*
 * Edit split (split-editor-final, direction A `edA`): the split's name edited in place, its days in an inset list that
 * drags to reorder and swipes to rest or delete, how it runs, and your splits. A weekday and New split open as sheets
 * here, over the page.
 */
export function SplitScreen() {
  const split = useSplit();
  const nav = <NavBar back={tr('sxTraining')} title={tr('saEditSplit')} right={<NavButton label={tr('sxDone')} onPress={() => router.back()} testID="split-done" />} />;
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

export { upIndex };

type Open = { t: 'wday'; wd: number } | { t: 'new' } | null;

function SplitBody({ store, v, nav }: { store: SplitStore; v: SplitView; nav: React.ReactNode }) {
  const a = useA(), rotate = v.def.mode === 'rotate', up = upIndex(v);
  const sh = useSheetState<NonNullable<Open>>(), open = sh.cur, close = sh.close, setOpen = sh.show, reveal = useRevealer();
  const wday = useWeekdaySheet(open?.t === 'wday' ? open.wd : null, store, v, close);
  const newSplit = useNewSplitSheet(open?.t === 'new', store, close);
  const sheet = wday ?? newSplit;
  // Manage: Move earlier, Move later and Remove on every day as buttons (drag and swipe stay as shortcuts).
  const [managing, setManaging] = useState(false);

  let n = 0;
  const items: AItem[] = v.days.map((d, i) => {
    if (!d.rest) n++;
    const name = d.rest ? restName(d.name) : d.name, sub = dayLine(store, v, d), today = i === up;
    return {
      key: d.routineId, testID: `split-day-${i}`, name,
      label: [name, today ? tr('saToday') : '', sub].filter(Boolean).join(', '),
      onPress: () => { close(); trainingNav.splitDay(d.routineId); },
      removeId: 'del',
      // `.mgx`: in Manage the badge is plain (no Today mark) and every name reads alike.
      manage: <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 8, paddingRight: 4 }}>
        <Bdg n={n} on={false} rest={d.rest} />
        <KitText weight={700} size={15.5} lineHeight={1.25} style={{ flex: 1, minWidth: 0 }}>{name}</KitText>
      </View>,
      content: <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 66, paddingVertical: 8, paddingLeft: 4, paddingRight: 12 }}>
        <Bdg n={n} on={today} rest={d.rest} />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <KitText weight={700} size={16} lineHeight={1.25} style={{ color: d.rest ? a.muted : a.text }}>{name}</KitText>
          <KitText weight={600} size={13} lineHeight={1.35} color="text-muted">{sub}</KitText>
        </View>
        {today ? <Tag text={tr('saToday')} go /> : null}
        <View style={{ opacity: 0.7 }}><Icon name="chevron-right" size={17} color={a.muted} /></View>
      </View>,
      actions: [
        { id: 'rest', kind: 'rs', label: d.rest ? tr('saTrain') : tr('saRest'), icon: d.rest ? 'workouts' : 'moon',
          run: () => undoToast(tr(d.rest ? 'saIsTraining' : 'saIsRest', { name }), safely(() => store.setRest(store.dayIndex(d.routineId), !d.rest, d.rest ? tr('sxNewDayName', { n: n + 1 }) : ''))) },
        { id: 'del', kind: 'del', label: tr('saRemove'), icon: 'trash', run: () => undoToast(tr('saRemovedName', { name }), safely(() => store.removeDay(store.dayIndex(d.routineId)))) },
      ],
    };
  });
  const add = (rest: boolean) => {
    const train = v.days.filter(d => !d.rest).map(d => d.name);
    let name = tr('sxNewDayName', { n: train.length + 1 }), k = 2;
    while (train.includes(name)) name = `${tr('sxNewDayName', { n: train.length + 1 })} ${k++}`;
    const r = safely(() => store.addDayWithUndo(rest, name));
    if (r && r.index >= 0) undoToast(tr(rest ? 'saAddedRest' : 'saAddedDay'), r.undo);
  };
  const today = weekdayOfToday(v.today), names = weekdayNames();
  const splits = store.splits();

  return <APage testID="split-screen" nav={nav} sheet={sheet} open={sh.open} onCloseSheet={close} onClosed={sh.closed}
    reveal={reveal} focus={sh.open && open?.t === 'wday' ? `wd:${open.wd}` : undefined}
    opener={open?.t === 'wday' ? `wd:${open.wd}` : open?.t === 'new' ? 'new' : undefined}>
    <NameField value={v.def.name} sub={runLine(v.def)} label={tr('saSplitName')} testID="split-name"
      onCommit={name => safely(() => store.rename(name))} />
    {/* Today's day, and the Change menu (swap, skip or freestyle today), which the tile no longer carries as a button of its own. */}
    {/* Always there once the split has days (`.tdr`): a weekday with no day on it reads Today, Rest day, and Change today
        still opens the rest-day menu (train today, change the next day). */}
    {v.days.length ? <Grp style={{ marginTop: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 8, paddingLeft: 16, paddingRight: 10 }}>
        <View accessible style={{ flex: 1, minWidth: 0, gap: 1 }}>
          <KitText weight={700} size={12} lineHeight={1.3} color="text-muted">
            {tr(v.now.kind === 'live' ? 'splitInProgress' : 'saToday')}</KitText>
          <KitText weight={700} size={16} lineHeight={1.3} testID="split-today-name">{v.now.kind === 'live' ? v.live?.name || v.days[v.now.focus]?.name || ''
            : up < 0 ? tr('sxRestDay') : v.days[up].rest ? restName(v.days[up].name) : v.days[up].name}</KitText>
        </View>
        {/* `.chg`: a quiet pill, its icon in the accent. */}
        <Tappable dim="fill" accessibilityRole="button" accessibilityLabel={tr('splitChangeLabel')} onPress={() => { close(); splitMenu(store.repo, a.k.reduceMotion); }}
          testID="split-change" style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 14, borderRadius: 999, backgroundColor: a.fill }}>
          <Icon name="swap" size={16} color={a.accent} />
          <KitText weight={700} size={14} lineHeight={1.2}>{tr('saChangeToday')}</KitText>
        </Tappable>
      </View>
    </Grp> : null}

    <Sec title={tr('sxDays')} hint={v.days.length > 1 ? tr(v.def.mode === 'rotate' ? 'saRunsTopToBottom' : 'saHoldToReorder') : undefined} action={v.days.length ? { label: tr(managing ? 'saManageDone' : 'saManage'), a11y: tr(managing ? 'saManageDoneLabel' : 'saManageDays'),
      onPress: () => { close(); setManaging(m => !m); }, testID: 'split-manage', on: managing } : undefined} />
    {v.days.length ? <Grp><SortList items={items} inset={62} testID="split-days" managing={managing && v.days.length > 0}
      onMove={(from, to) => safely(() => store.moveDay(from, to))} /></Grp>
      : <Grp><View style={{ paddingVertical: 24, paddingHorizontal: 18, alignItems: 'center', gap: 4 }}>
        <KitText weight={700} size={15}>{tr('saNoDays')}</KitText>
        <KitText weight={500} size={13} color="text-muted" style={{ textAlign: 'center' }}>{tr('saNoDaysBody')}</KitText>
      </View></Grp>}
    <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
      <ABtn kind="card" icon="plus" label={tr('sxAddDay')} onPress={() => add(false)} testID="split-add-day" style={{ flex: 1 }} />
      <ABtn kind="card" quiet icon="moon" label={tr('sxAddRestDay')} onPress={() => add(true)} testID="split-add-rest" style={{ flex: 1 }} />
    </View>
    <Foot>{tr(managing ? 'saFootManage' : 'saFootDays')}</Foot>

    <Sec title={tr('sxHowItRuns')} />
    <Grp style={{ padding: 8 }}>
      <Seg value={v.def.mode} label={tr('sxHowItRuns')} testID="split-mode" onChange={m => safely(() => store.setMode(m))}
        options={[{ value: 'rotate', label: tr('saRotate'), icon: 'loop' }, { value: 'weekdays', label: tr('sxSetWeekdays'), icon: 'cal' }]} />
      {/* What a missed day does in this mode, right under the choice. */}
      <KitText weight={600} size={13} lineHeight={1.4} color="text-muted" testID="split-miss-line" style={{ paddingTop: 10, paddingHorizontal: 6, paddingBottom: rotate ? 0 : 4 }}>
        {tr(rotate ? 'saMissRotate' : 'saMissWeekdays')}</KitText>
      {rotate ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 12, paddingRight: 6, paddingBottom: 6, paddingLeft: 10 }}>
        <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
          <KitText weight={700} size={15}>{tr('saSessions')}</KitText>
          <KitText weight={500} size={12.5} lineHeight={1.35} color="text-muted">{tr('saSessionsSub')}</KitText>
        </View>
        <Stp value={v.def.perWeek} min={1} max={7} label={tr('saSessions')} less={tr('saFewerSessions')} more={tr('saMoreSessions')} testID="split-per-week"
          onChange={x => safely(() => store.setPerWeek(x))} />
      </View> : null}
    </Grp>
    {rotate ? null : <Grp style={{ marginTop: 10 }} testID="split-week">
      {names.map((w, k) => {
        const di = v.def.week[k] ?? -1, d = di >= 0 ? v.days[di] : undefined, on = !!d && !d.rest, sel = sh.open && open?.t === 'wday' && open.wd === k;
        const val = on ? d!.name : tr('sxRestName');
        return <Tappable key={k} dim="none" accessibilityRole="button" accessibilityLabel={`${w}, ${val}${k === today ? `, ${tr('saToday')}` : ''}`}
          accessibilityState={sel ? { selected: true } : undefined} onPress={() => setOpen({ t: 'wday', wd: k })} testID={`sx-wd-${k}`} ref={reveal.ref(`wd:${k}`)}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 16,
            backgroundColor: sel ? mix(a.accent, a.card, 0.13) : pressed ? mix(a.text, a.card, 0.05) : 'transparent' })}>
          {k ? <Hair left={16} /> : null}
          {sel ? <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 10, bottom: 10, width: 4, borderTopRightRadius: 3, borderBottomRightRadius: 3, backgroundColor: a.accent }} /> : null}
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <KitText weight={700} size={15.5}>{w}</KitText>
            {k === today ? <Tag text={tr('saToday')} go /> : null}
          </View>
          <KitText weight={on ? 700 : 600} size={15} style={{ color: sel ? a.pickedSub : on ? a.text : a.muted, flexShrink: 1 }}>{val}</KitText>
          <View style={{ opacity: 0.7 }}><Icon name="chevron-right" size={16} color={a.muted} /></View>
        </Tappable>;
      })}
    </Grp>}
    <Foot>{tr(rotate ? 'saFootRotate' : 'saFootWeekdays')}</Foot>

    <Sec title={tr('sxYourSplits')} />
    <Grp testID="split-list">
      <View accessibilityRole="radiogroup" accessibilityLabel={tr('sxYourSplits')}>
        {splits.map((x, i) => {
          const sub = tr('saSplitRow', { how: x.mode === 'rotate' ? tr('saSplitRotates') : tr('sxSetWeekdays'), days: trCount('sxDayCount', x.days) });
          const main = <Tappable dim="none" accessibilityRole="radio" accessibilityState={{ checked: x.active }} accessibilityLabel={`${x.name}, ${sub}`}
            testID={`split-use-${i}`} onPress={() => {
              if (x.active) return;
              close();
              undoToast(tr('saSwitchedTo', { name: x.name }), safely(() => store.switchTo(x.id)));
            }}
            style={({ pressed }) => ({ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 66, paddingVertical: 8, paddingRight: 12,
              backgroundColor: pressed && !x.active ? mix(a.text, a.card, 0.05) : 'transparent' })}>
            <Tick on={x.active} size={24} />
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <KitText weight={700} size={16} lineHeight={1.25}>{x.name}</KitText>
              <KitText weight={600} size={13} lineHeight={1.35} style={{ color: x.active ? a.pickedSub : a.muted }}>{sub}</KitText>
            </View>
            {x.active ? <Tag text={tr('saInUse')} picked /> : null}
          </Tappable>;
          const del = () => undoToast(tr('saDeleted', { name: x.name }), safely(() => store.removeSaved(x.id)));
          return <View key={x.id} style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: 14, paddingRight: 4 }}>
            {i ? <Hair left={16} /> : null}
            {main}
            {x.active ? null : <Tappable dim="fill" accessibilityRole="button" accessibilityLabel={tr('saDeleteName', { name: x.name })} onPress={del} testID={`split-del-${i}`}
              style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: a.fill }}>
              <Icon name="trash" size={18} color={a.muted} />
            </Tappable>}
          </View>;
        })}
      </View>
      <Tappable dim="row" accessibilityRole="button" accessibilityLabel={tr('sxNewSplit')} onPress={() => setOpen({ t: 'new' })} testID="split-new" ref={reveal.ref('new')}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, paddingHorizontal: 16 }}>
        <Hair left={16} />
        <Icon name="plus" size={20} color={a.accent} />
        <KitText weight={700} size={15.5} style={{ color: a.accent }}>{tr('sxNewSplit')}</KitText>
      </Tappable>
    </Grp>
    <Foot>{tr('saFootSwitch')}</Foot>
  </APage>;
}
