import { useMemo, useState } from 'react';
import { FlatList, View } from 'react-native';
import { router } from 'expo-router';
import { SurfaceContext, useKit } from '@/components/kit-style';
import { SheetHeader } from '@/components/sheet';
import { SearchField } from '@/components/text-field';
import { KitText } from '@/components/themed-text';
import { showToast } from '@/features/shell/toast';
import { equipmentName, muscleGroup, MUSCLE_GROUPS, type MuscleGroup } from '../workout/training-data';
import { exLabel } from '../workout/logger/model';
import { tr } from '../workout/tr';
import { useWorkout } from '../workout/use-workout';
import { lastLogs, lastText, type LastLog } from './last';
import { noteAdd, noteSwap, splitDayOf } from './notes';
import { useSplit } from './tile';
import { Gl, Gr, GroupHead, dayMuscles, safely, undoToast } from './ui';

/*
 * The split editor's exercise sheets (Split Editor mockup, final): Swap (`swap`), the closest matches first, same muscle
 * and equipment, then the rest for that muscle, with search for anything else; and Add (`pick`), grouped by muscle with
 * the day's own muscles first. A day's sheet changes the day; a workout's changes today's workout only, and its card then
 * offers to keep the change in the split day.
 */

interface Ex { name: string; label: string; m: MuscleGroup | null; mName: string; eq: string; last?: LastLog }
type Item = { kind: 'group'; key: string; title: string; rows: Ex[] } | { kind: 'note'; key: string; text: string } | { kind: 'create'; key: string; name: string };

/** The library with each exercise's muscle, equipment and last log, read once per sheet. */
function useLibrary(): Ex[] {
  const { store } = useWorkout();
  return useMemo(() => {
    if (!store) return [];
    const lib = store.preferences().library(), last = lastLogs(store, lib.map(e => e.name));
    return lib.map(e => {
      const m = muscleGroup(e.main);
      return { name: e.name, label: exLabel(e.name), m, mName: m ?? tr('trainingOther'), eq: equipmentName(e.equipment), last: last.get(e.name) };
    }).sort((a, b) => a.label.localeCompare(b.label));
  }, [store]);
}
/** A new exercise's name from the search, its first letter capitalised. */
const newName = (q: string) => q.trim().replace(/^./, c => c.toLocaleUpperCase());
const matches = (e: Ex, q: string) => e.label.toLowerCase().includes(q) || e.mName.toLowerCase().startsWith(q);

function SheetFrame({ title, right, q, setQ, placeholder, items, render, onCreate, testID }: {
  title: string; right: string; q: string; setQ: (q: string) => void; placeholder: string; items: Item[]; render: (e: Ex, i: number) => React.ReactNode;
  onCreate?: (name: string) => void; testID?: string;
}) {
  const k = useKit();
  return <SurfaceContext.Provider value="sheet"><View testID={testID} style={{ flex: 1, backgroundColor: k.sheetBg }}>
    <View style={{ paddingHorizontal: 16 }}>
      <SheetHeader title={title} left={null} right={right} />
      <SearchField placeholder={placeholder} value={q} onChangeText={setQ} testID="split-picker-search" />
    </View>
    <FlatList data={items} keyExtractor={x => x.key} keyboardShouldPersistTaps="handled" initialNumToRender={3} windowSize={7}
      contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40 }}
      renderItem={({ item }) => item.kind === 'note' ? <KitText weight={500} size={13} color="text-muted" style={{ marginTop: 14, marginHorizontal: 2 }}>{item.text}</KitText>
        : item.kind === 'create' ? <View style={{ marginTop: 16 }}><Gl><Gr first title={tr('trainingCreate', { name: item.name })} sub={tr('trainingCreateSub')} trail="plus"
          testID="split-picker-create" onPress={() => onCreate?.(item.name)} /></Gl></View>
        : <View><GroupHead>{item.title}</GroupHead><View style={{ height: 8 }} /><Gl>{item.rows.map(render)}</Gl></View>} />
  </View></SurfaceContext.Provider>;
}

/** Swap one exercise: in a split day (`routine` and `index`), or in a workout (`entry`) for today. */
export function SplitSwapSheet({ routine, index, entry }: { routine?: string; index?: string; entry?: string }) {
  const split = useSplit(), { store: workout } = useWorkout(), lib = useLibrary();
  const [q, setQ] = useState('');
  const repo = workout?.repo;
  const row = entry && repo ? repo.get('entries', entry) : undefined;
  const sessionId = row ? String(row.data.session_id) : '';
  const i = Number(index);
  const dayRows = routine && split ? split.store.rowsOf(routine) : [];
  const cur = row ? String(row.data.exercise) : dayRows[i]?.exercise ?? '';
  if (!workout || !repo || !cur) return <SheetFrame title={tr('trainingReplace')} right={tr('sxCancel')} q={q} setQ={setQ} placeholder={tr('sxSearchAll')} items={[]} render={() => null} />;
  const have = row ? workout.entries(sessionId).map(e => String(e.data.exercise)) : dayRows.map(r => r.exercise);
  const me = lib.find(e => e.name === cur) ?? { name: cur, label: exLabel(cur), m: muscleGroup(workout.preferences().exercise(cur).main), mName: '', eq: equipmentName(workout.preferences().exercise(cur).equipment) };
  const mName = me.m ?? tr('trainingOther'), ql = q.trim().toLowerCase();
  const others = lib.filter(e => e.name !== cur);
  let items: Item[];
  if (ql) {
    const r = others.filter(e => matches(e, ql));
    items = r.length ? [{ kind: 'group', key: 'r', title: tr('sxResults'), rows: r }] : [{ kind: 'note', key: 'none', text: tr('sxNothingCalled', { q: q.trim() }) }];
    if (!lib.some(e => e.label.toLowerCase() === ql)) items.push({ kind: 'create', key: 'new', name: newName(q) });
  } else {
    const a = others.filter(e => e.m === me.m && e.eq === me.eq), b = others.filter(e => e.m === me.m && e.eq !== me.eq);
    items = [
      ...(a.length ? [{ kind: 'group' as const, key: 'a', title: tr('sxClosest', { m: mName, e: me.eq }), rows: a }] : []),
      ...(b.length ? [{ kind: 'group' as const, key: 'b', title: tr('sxAlsoWorks', { m: mName }), rows: b }] : []),
      { kind: 'note', key: 'n', text: tr('sxSearchToSwap') },
    ];
  }
  const pick = (n: string) => {
    if (row) {
      const day = splitDayOf(repo, sessionId);
      // A split day's workout changes today only, and its card offers the day. Another template's workout swaps there too.
      const next = safely(() => repo.atomic(() => {
        const r = workout.replaceExercise(row.id, n, day || !row.data.session_id || !repo.get('sessions', sessionId)?.data.routine_id ? 'swap' : 'replace');
        if (day) noteSwap(repo, sessionId, row.id, r.id, cur);
        return r;
      }));
      router.back();
      if (next && !day) showToast(tr('trainingReplacedWith', { name: exLabel(n) }), { color: 'training' });
      return;
    }
    if (!routine || !split) return;
    const undo = safely(() => split.store.swapExercise(routine, i, n));
    router.back();
    undoToast(tr('sxSwapped', { a: exLabel(cur), b: exLabel(n) }), undo);
  };
  const render = (e: Ex, j: number) => {
    const has = have.includes(e.name);
    return <Gr key={e.name} first={j === 0} title={e.label} trail="swap" disabled={has} testID={`split-swap-${e.name}`} onPress={() => pick(e.name)}
      sub={[e.mName, e.eq].filter(Boolean).join(' · ') + (has ? ` · ${tr('sxAlreadyIn')}` : e.last ? ` · ${tr('sxLoggedBefore')}` : '')} />;
  };
  return <SheetFrame testID="split-swap" title={tr('sxSwapTitle', { name: exLabel(cur) })} right={tr('sxCancel')} q={q} setQ={setQ} placeholder={tr('sxSearchAll')}
    items={items} render={render} onCreate={pick} />;
}

/** Add exercises: to a split day (`routine`, the sheet stays open to add more), or to a workout (`session`) for today. */
export function SplitAddSheet({ routine, session }: { routine?: string; session?: string }) {
  const split = useSplit(), { store: workout } = useWorkout(), lib = useLibrary();
  const [q, setQ] = useState('');
  const repo = workout?.repo;
  const live = session ? repo?.get('sessions', session) : workout?.active();
  const sessionId = live && live.deleted_at === null ? live.id : '';
  const dayId = routine ?? (sessionId && repo ? splitDayOf(repo, sessionId)?.routineId : undefined);
  const dayName = dayId && split ? split.store.dayName(dayId) : '';
  if (!workout || !repo || (!routine && !sessionId)) return <SheetFrame title={tr('trainingAddExercise')} right={tr('sxDone')} q={q} setQ={setQ} placeholder={tr('trainingSearchExercises')} items={[]} render={() => null} />;
  const have = routine ? (split ? split.store.rowsOf(routine).map(r => r.exercise) : []) : workout.entries(sessionId).map(e => String(e.data.exercise));
  const dayNames = dayId && split ? split.store.rowsOf(dayId).map(r => r.exercise) : [];
  const pri = split ? dayMuscles(split.store, dayNames) as MuscleGroup[] : [];
  const ql = q.trim().toLowerCase(), list = ql ? lib.filter(e => matches(e, ql)) : lib;
  const order: (MuscleGroup | null)[] = [...pri, ...MUSCLE_GROUPS.filter(m => !pri.includes(m)), null];
  const items: Item[] = order.flatMap(m => {
    const rows = list.filter(e => e.m === m);
    return rows.length ? [{ kind: 'group' as const, key: m ?? 'other', title: (m ?? tr('trainingOther')) + (m && pri.includes(m) ? ` · ${tr('sxInThisDay')}` : ''), rows }] : [];
  });
  if (ql && !lib.some(e => e.label.toLowerCase() === ql)) items.push({ kind: 'create', key: 'new', name: newName(q) });
  const pick = (n: string) => {
    if (routine) {
      if (!split) return;
      safely(() => split.store.addExercises(routine, [n]));
      return;
    }
    safely(() => repo.atomic(() => { const e = workout.addExercise(sessionId, n, 3); noteAdd(repo, sessionId, e.id); }));
    router.back();
  };
  const render = (e: Ex, j: number) => {
    const has = have.includes(e.name);
    return <Gr key={e.name} first={j === 0} title={e.label} trail={has ? 'check' : 'plus'} disabled={has} testID={`split-add-${e.name}`} onPress={() => pick(e.name)}
      sub={`${e.eq} · ${e.last ? tr('sxLast', { v: lastText(e.last) }) : tr('sxNewShort')}`} />;
  };
  return <SheetFrame testID="split-add" title={routine ? tr('sxAddToTitle', { name: dayName }) : tr('trainingAddExercise')} right={tr('sxDone')} q={q} setQ={setQ}
    placeholder={tr('trainingSearchExercises')} items={items} render={render} onCreate={pick} />;
}
