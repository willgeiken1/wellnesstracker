import { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { Icon } from '@/components/icon';
import { NavBar, NavButton } from '@/components/nav-bar';
import { Tappable } from '@/components/tappable';
import { KitText } from '@/components/themed-text';
import { alpha, mix } from '@/components/kit-style';
import { exLabel } from '../workout/logger/model';
import { Page } from '../workout/screens/page';
import { tr, trCount } from '../workout/tr';
import { APage, useRevealer, useSheetState } from './a-page';
import { useAddSheet, useSwapSheet } from './a-sheets';
import { SortList, type AItem } from './a-list';
import { ABtn, Foot, Grp, Hair, NameField, Sec, Toggle, lastLine, useA } from './a-ui';
import { lastLogs } from './last';
import { startSplitDay } from './menu';
import { restName, whenLine } from './a-lines';
import type { SplitStore, SplitView } from './store';
import { useSplit } from './tile';
import { safely, undoToast } from './ui';

/*
 * A split day (split-editor-final, direction A `dayA`): its name edited in place, when it is next and how long it runs,
 * its exercises (drag to reorder, swipe or tap to swap or remove, one side at a time), adding several at once, and the
 * day itself (a rest day, delete). No sets or reps to plan: each exercise shows what was last logged.
 */
/**
 * A rest day added on its own has no routine of its own (`rest:…`). Making it a training day gives it a new routine id,
 * and Undo takes that id away again. The page was opened with one of the two, so it follows the day through either.
 */
const sameDay = new Map<string, string>();
export function SplitDayScreen({ routineId }: { routineId?: string }) {
  const split = useSplit();
  const nav = <NavBar back={tr('saEditSplit')} right={<NavButton label={tr('sxDone')} onPress={() => router.back()} testID="split-day-done" />} />;
  const v = split?.view, store = split?.store;
  const find = (id?: string) => id ? v?.days.find(d => d.routineId === id) : undefined;
  const day = find(routineId) ?? find(routineId ? sameDay.get(routineId) : undefined);
  if (!store || !v || !day || !routineId) return <Page nav={nav}><View /></Page>;
  return <DayBody key={routineId} store={store} v={v} day={day} nav={nav} />;
}

type Sheet = { t: 'swap'; index: number } | { t: 'add' } | null;

function DayBody({ store, v, day, nav }: { store: SplitStore; v: SplitView; day: SplitView['days'][number]; nav: React.ReactNode }) {
  const a = useA(), routineId = day.routineId, index = day.index;
  const sh = useSheetState<NonNullable<Sheet>>(), sheet = sh.cur, setSheet = sh.show, close = sh.close, reveal = useRevealer();
  const [expanded, setExpanded] = useState<string | null>(null);
  // Manage: Move earlier, Move later and Remove on every exercise as buttons (drag and swipe stay as shortcuts).
  const [managing, setManaging] = useState(false);
  const swapping = sh.open && sheet?.t === 'swap';
  const swap = useSwapSheet(sheet?.t === 'swap' ? { routineId, index: sheet.index } : null, store, close);
  const add = useAddSheet(sheet?.t === 'add' ? { routineId } : null, store, close);
  const rows = day.rest && routineId.startsWith('rest:') ? [] : store.rowsOf(routineId);
  const names = rows.map(r => r.exercise), last = lastLogs(store.workout, names);
  const live = v.now.kind === 'live', name = day.rest ? restName(day.name) : day.name;
  const own = !routineId.startsWith('rest:');
  const sub = day.rest ? tr('saDayRestSub', { when: whenLine(v, index) })
    : tr('saDaySub', { when: whenLine(v, index), ex: trCount('sxEx', names.length), min: day.min });

  const items: AItem[] = rows.map((r, i) => {
    const key = r.id ?? `${i}:${r.exercise}`, label = exLabel(r.exercise);
    const one = !!r.id && store.repo.localGet<boolean>(`routineUnilateral:${r.id}`) === true;
    const open = expanded === key, sel = swapping && sheet?.t === 'swap' && sheet.index === i;
    const line = lastLine(last.get(r.exercise), one);
    const doSwap = () => setSheet({ t: 'swap', index: i });
    const doRemove = () => { if (open) setExpanded(null); undoToast(tr('saRemovedName', { name: label }), safely(() => store.removeExercise(routineId, store.exerciseIndex(routineId, r)))); };
    return {
      key, testID: `split-ex-${i}`, name: label, selected: sel, removeId: 'del',
      manage: <View ref={reveal.ref(`ex:${i}`)} style={{ minHeight: 56, justifyContent: 'center', paddingVertical: 8, paddingRight: 4 }}>
        <KitText weight={700} size={15.5} lineHeight={1.25}>{label}</KitText>
      </View>,
      label: tr('saExpand', { name: label, sub: one ? `${line}, ${tr('saOneSideTag')}` : line }),
      // With Swap open, another exercise becomes what it swaps; otherwise a tap opens the exercise's settings.
      onPress: () => { if (swapping) setSheet({ t: 'swap', index: i }); else setExpanded(open ? null : key); },
      content: <View ref={reveal.ref(`ex:${i}`)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 66, paddingVertical: 9, paddingLeft: 4, paddingRight: 10 }}>
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <KitText weight={700} size={15.5} lineHeight={1.25}>{label}</KitText>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 4 }}>
            <KitText weight={600} size={12.5} lineHeight={1.3} numeric style={{ color: sel ? a.pickedSub : a.muted }}>{line}</KitText>
            {one ? <View style={{ height: 18, paddingHorizontal: 6, borderRadius: 6, justifyContent: 'center', backgroundColor: alpha(a.accent, 0.15) }}>
              <KitText weight={700} size={10.5} lineHeight={1} tracking={0.03} style={{ color: a.accent }}>{tr('saOneSideTag')}</KitText>
            </View> : null}
          </View>
        </View>
        <View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }], opacity: open ? 1 : 0.7 }}>
          <Icon name="down" size={18} color={open ? a.accent : a.muted} />
        </View>
      </View>,
      below: open ? <View style={{ paddingTop: 4, paddingHorizontal: 12, paddingBottom: 14, gap: 10 }}>
        <View style={{ paddingHorizontal: 2 }}>
          <Toggle title={tr('saOneSide')} sub={tr('saOneSideSub')} value={one} testID={`split-one-${i}`}
            onChange={x => { if (r.id) store.repo.localSave(`routineUnilateral:${r.id}`, x); }} />
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <XBtn icon="swap" label={tr('sxSwap')} onPress={doSwap} testID={`split-ex-${i}-xswap`} picked={sel} />
          <XBtn icon="trash" label={tr('sxRemove')} onPress={doRemove} testID={`split-ex-${i}-xdel`} danger />
        </View>
      </View> : undefined,
      actions: [
        { id: 'swap', kind: 'swp', label: tr('sxSwap'), icon: 'swap', run: doSwap },
        { id: 'del', kind: 'del', label: tr('sxRemove'), icon: 'trash', run: doRemove },
      ],
    };
  });
  const setRest = (rest: boolean) => {
    close();
    const undo = safely(() => store.setRest(index, rest, tr('sxNewDayName', { n: v.days.filter(d => !d.rest).length + 1 })));
    const now = store.def()?.days[index]?.routineId;
    if (now && now !== routineId) { sameDay.set(routineId, now); sameDay.set(now, routineId); }
    undoToast(tr(rest ? 'saIsRest' : 'saIsTraining', { name }), undo);
  };
  const remove = () => {
    const undo = safely(() => store.removeDay(index));
    router.back();
    undoToast(tr('saRemovedName', { name }), undo);
  };

  return <APage testID="split-day" nav={nav} sheet={swap ?? add} open={sh.open} onCloseSheet={close} onClosed={sh.closed}
    reveal={reveal} focus={swapping && sheet?.t === 'swap' ? `ex:${sheet.index}` : undefined}
    opener={sheet?.t === 'swap' ? `ex:${sheet.index}` : sheet?.t === 'add' ? 'add' : undefined}>
    <NameField value={name} sub={sub} label={tr('saDayName')} testID="split-day-name" editable={own}
      onCommit={x => safely(() => store.renameDay(index, x))} />
    {day.rest ? <View style={{ marginTop: 24 }}><Grp>
      <View style={{ alignItems: 'center', gap: 6, paddingTop: 28, paddingHorizontal: 22, paddingBottom: 22 }} testID="split-rest-art">
        <View style={{ width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', marginBottom: 6, backgroundColor: alpha(a.accent, 0.13) }}>
          <Icon name="moon" size={30} color={a.accent} />
        </View>
        <KitText weight={700} size={17}>{tr('saRestTitle')}</KitText>
        <KitText weight={500} size={14} lineHeight={1.45} color="text-muted" style={{ textAlign: 'center', maxWidth: 280 }}>
          {tr(v.def.mode === 'rotate' ? 'saRestRotate' : 'saRestWeekdays')}</KitText>
        <ABtn kind="sec" icon="workouts" label={tr('saMakeTraining')} onPress={() => setRest(false)} testID="split-make-training"
          style={{ height: 46, paddingHorizontal: 18, marginTop: 10 }} />
      </View>
    </Grp></View> : <>
      <Sec title={tr('sxExercises')} hint={names.length > 1 ? tr('saHoldToReorder') : undefined} action={names.length ? { label: tr(managing ? 'saManageDone' : 'saManage'), a11y: tr(managing ? 'saManageDone' : 'saManage'),
        onPress: () => { close(); setExpanded(null); setManaging(m => !m); }, testID: 'split-ex-manage', on: managing } : undefined} />
      {names.length ? <Grp><SortList items={items} inset={52} testID="split-exercises" managing={managing} onMove={(from, to) => safely(() => store.moveExercise(routineId, from, to))} /></Grp>
        : <Grp><View style={{ paddingVertical: 24, paddingHorizontal: 18, alignItems: 'center', gap: 4 }}>
          <KitText weight={700} size={15}>{tr('sxNoExercisesYet')}</KitText>
          <KitText weight={500} size={13} color="text-muted" style={{ textAlign: 'center' }}>{tr('saNoExBody')}</KitText>
        </View></Grp>}
      <View ref={reveal.ref('add')} style={{ marginTop: 10 }}>
        <ABtn kind="addx" icon="plus" label={tr('sxAddExercise')} onPress={() => setSheet({ t: 'add' })} testID={`split-add-exercise-${index}`} />
      </View>
      <Foot>{tr('saFootDay')}</Foot>
    </>}

    <Sec title={tr('saThisDay')} />
    <Grp>
      <View style={{ paddingHorizontal: 16 }}>
        <Toggle title={tr('saMakeRest')} sub={tr('saRestDaySub')} value={day.rest} onChange={setRest} testID="split-rest-toggle" />
      </View>
      {day.rest ? null : <Tappable dim="row" accessibilityRole="button" accessibilityLabel={tr('sxDuplicateDay')} testID="split-dup-day"
        onPress={() => undoToast(tr('sxDuplicated', { name }), safely(() => store.duplicateDay(index, tr('sxCopyName', { name }))))}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, paddingHorizontal: 16 }}>
        <Hair left={16} />
        <Icon name="copy" size={19} color={a.muted} />
        <KitText weight={700} size={15}>{tr('sxDuplicateDay')}</KitText>
      </Tappable>}
      <Tappable dim="row" accessibilityRole="button" accessibilityLabel={tr('saRemoveFromSplit', { name })} accessibilityHint={tr('saRemoveDaySub')} onPress={remove} testID="split-remove-day"
        style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 60, paddingVertical: 8, paddingHorizontal: 16 }}>
        <Hair left={16} />
        <Icon name="trash" size={19} color={a.danger} />
        <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
          <KitText weight={700} size={15} style={{ color: a.danger }}>{tr('saRemoveFromSplit', { name })}</KitText>
          <KitText weight={500} size={12.5} lineHeight={1.35} color="text-muted">{tr('saRemoveDaySub')}</KitText>
        </View>
      </Tappable>
    </Grp>
    {!day.rest && names.length && !live ? <ABtn kind="go" icon="play" label={tr('sxStartDay', { name })} testID="split-day-start" style={{ marginTop: 20 }}
      onPress={() => safely(() => startSplitDay(store.repo, routineId))} /> : null}
  </APage>;
}

/** An open exercise's button (`.xb`): Swap on a fill, Remove in the danger colour. */
function XBtn({ icon, label, onPress, danger, picked, testID }: { icon: 'swap' | 'trash'; label: string; onPress: () => void; danger?: boolean; picked?: boolean; testID?: string }) {
  const a = useA(), ink = danger ? mix(a.danger, a.text, 0.72) : picked ? a.pickedSub : a.text;
  return <Tappable dim="fill" accessibilityRole="button" accessibilityLabel={label} onPress={onPress} testID={testID}
    style={{ flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 12, borderRadius: 13,
      backgroundColor: danger ? alpha(a.danger, 0.12) : a.fill }}>
    <Icon name={icon} size={18} color={danger ? ink : a.text} />
    <KitText weight={700} size={14} style={{ color: ink }}>{label}</KitText>
  </Tappable>;
}
