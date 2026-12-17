import { useMemo, useState, type ReactNode } from 'react';
import { ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { Icon, type IconName } from '@/components/icon';
import { KitText } from '@/components/themed-text';
import { SurfaceContext, alpha, capitals, font, mix } from '@/components/kit-style';
import { Tappable } from '@/components/tappable';
import { useSelectionHaptic } from '@/components/selection-haptic';
import { showToast } from '@/features/shell/toast';
import { actionSheet } from '../workout/action-sheet';
import { equipmentName, muscleGroup, type MuscleGroup } from '../workout/training-data';
import { exLabel } from '../workout/logger/model';
import { tr, trCount } from '../workout/tr';
import { useWorkout } from '../workout/use-workout';
import { ABtn, Bdg, lastLine, useA } from './a-ui';
import { SheetTitle, type SheetSpec } from './a-sheet';
import { lastLogs, type LastLog } from './last';
import { noteAdd, swapInWorkout } from './notes';
import { SPLIT_PRESETS, presetSizes, sizedPreset } from './presets';
import { exercisesOf, type SplitStore, type SplitView } from './store';
import { isSwapChanged } from '@/data/workout/store';
import { safely, undoToast, weekdayNames } from './ui';
import { musLine } from './a-lines';

/*
 * What the split editor's sheets hold, direction A (split-editor-final SHEETS): Swap, Add exercises, a weekday and New
 * split. Each is a SheetSpec, so the same sheet shows inside the editor (ASheet) and as the workout's form sheet
 * (SheetPage). A split day's sheet changes the day; a workout's changes today only, and the workout then offers the day.
 */

export interface Ex { name: string; label: string; m: MuscleGroup | null; mName: string; eq: string; last?: LastLog; /** Place in the library, whose common lifts come first. */ rank?: number }

/** The library with each exercise's muscle, equipment and last log, read once per sheet. */
export function useLibrary(): Ex[] {
  const { store } = useWorkout();
  return useMemo(() => {
    if (!store) return [];
    const lib = store.preferences().library(), last = lastLogs(store, lib.map(e => e.name));
    return lib.map((e, rank) => {
      const m = muscleGroup(e.main);
      return { name: e.name, label: exLabel(e.name), m, mName: m ?? tr('trainingOther'), eq: equipmentName(e.equipment), last: last.get(e.name), rank };
    }).sort((a, b) => a.label.localeCompare(b.label));
  }, [store]);
}

/** The Add sheet's muscle filters, and which muscles each holds (`FILTERS`, `GROUP`). */
export const FILTERS = ['All', 'Chest', 'Back', 'Shoulders', 'Arms', 'Legs', 'Core'] as const;
export type Filter = typeof FILTERS[number];
const groupOf = (m: MuscleGroup | null): Filter | null => !m ? null : m === 'Biceps' || m === 'Triceps' ? 'Arms'
  : m === 'Quads' || m === 'Hamstrings' || m === 'Glutes' || m === 'Calves' ? 'Legs' : m as Filter;
const filterLabel = (f: Filter) => f === 'All' ? tr('saAll') : f === 'Arms' ? tr('saArms') : f === 'Legs' ? tr('saLegs') : f;
/** A new exercise's name from the search, its first letter capitalised. */
const newName = (q: string) => q.trim().replace(/^./, c => c.toLocaleUpperCase());
const matches = (e: Ex, q: string) => e.label.toLowerCase().includes(q) || e.mName.toLowerCase().includes(q) || e.eq.toLowerCase().includes(q);

/** The kind of movement an exercise is, from its name ("press", "fly", "row"), so a press is swapped for another press first. */
const MOVES = ['press', 'fly', 'flye', 'row', 'curl', 'raise', 'squat', 'lunge', 'deadlift', 'pulldown', 'pull', 'pushdown', 'extension', 'dip', 'push', 'crossover', 'pullover', 'thrust', 'bridge', 'crunch'];
const moveOf = (name: string) => { const w = name.toLowerCase().split(/[^a-z]+/); return MOVES.find(m => w.includes(m) || w.includes(`${m}s`)) ?? null; };

/** The closest swaps for an exercise (`suggest`): its muscle first, then its group's; the same movement, lifts logged before and
 * the same equipment rank higher, then the common lifts (the library lists them first) ahead of the rare ones. */
export function suggest(lib: readonly Ex[], me: Pick<Ex, 'name' | 'm' | 'eq'>, excl: readonly string[]): Ex[] {
  const ok = (e: Ex) => e.name !== me.name && !excl.includes(e.name);
  let out = lib.filter(e => ok(e) && !!me.m && e.m === me.m);
  if (out.length < 5) out = out.concat(lib.filter(e => ok(e) && e.m !== me.m && !!me.m && groupOf(e.m) === groupOf(me.m)));
  const move = moveOf(me.name);
  const score = (e: Ex) => (e.m === me.m ? 0 : 8) + (move && moveOf(e.name) === move ? 0 : 2) + (e.last ? 0 : 2) + (e.eq === me.eq ? 0 : 1);
  return out.map((e, i) => ({ e, i })).sort((a, b) => score(a.e) - score(b.e) || (a.e.rank ?? 1e6) - (b.e.rank ?? 1e6) || a.i - b.i).slice(0, 6).map(x => x.e);
}

/* ---------- pieces ---------- */
export function SearchBox({ value, onChange, placeholder, testID }: { value: string; onChange: (q: string) => void; placeholder: string; testID?: string }) {
  const a = useA(), [focus, setFocus] = useState(false);
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 46, paddingHorizontal: 12, borderRadius: 13, backgroundColor: a.fill,
    boxShadow: focus ? `inset 0px 0px 0px 2px ${a.accent}` : undefined }}>
    <Icon name="search" size={18} color={a.muted} />
    <TextInput value={value} onChangeText={onChange} placeholder={placeholder} accessibilityLabel={placeholder} accessibilityRole="search" testID={testID}
      autoCorrect={false} autoComplete="off" spellCheck={false} returnKeyType="search" clearButtonMode="while-editing"
      onFocus={() => setFocus(true)} onBlur={() => setFocus(false)} placeholderTextColor={a.muted} selectionColor={a.accent} cursorColor={a.accent}
      style={[font(600, 16), { flex: 1, minWidth: 0, height: '100%', padding: 0, color: a.text }]} />
  </View>;
}
/** A small capital heading in a sheet (`.ssec`). */
export function SSec({ children }: { children: string }) {
  return <KitText weight={700} size={12} lineHeight={1.3} tracking={0.06} color="text-muted" accessibilityRole="header" style={[capitals, { paddingTop: 8, paddingBottom: 6, paddingHorizontal: 6 }]}>{children}</KitText>;
}
export function SNote({ children }: { children: string }) {
  return <KitText weight={500} size={12.5} lineHeight={1.45} color="text-muted" style={{ paddingTop: 12, paddingHorizontal: 8 }}>{children}</KitText>;
}
function SNone({ children }: { children: string }) {
  return <KitText weight={600} size={14} color="text-muted" style={{ paddingVertical: 28, paddingHorizontal: 12, textAlign: 'center' }}>{children}</KitText>;
}
/** A list in a sheet (`.olist`). */
export function OList({ children, testID, label, radio }: { children: ReactNode; testID?: string; label?: string; radio?: boolean }) {
  const a = useA();
  return <View testID={testID} accessibilityRole={radio ? 'radiogroup' : undefined} accessibilityLabel={label}
    style={{ borderRadius: 20, backgroundColor: a.sgrp, boxShadow: a.depthSm, overflow: 'hidden' }}>{children}</View>;
}
/** One row of a sheet's list (`.opt`): a lead (icon, check or badge), two lines and a trail. */
export function Opt({ lead, title, tag, sub, trail, on, disabled, first, inset, onPress, testID, role, label }: {
  lead: ReactNode; title: string; tag?: string; sub: string; trail?: ReactNode; on?: boolean; disabled?: boolean; first?: boolean; inset: number;
  onPress: () => void; testID?: string; role: 'button' | 'radio' | 'checkbox'; label?: string;
}) {
  const a = useA();
  return <Tappable dim="none" accessibilityRole={role} accessibilityLabel={label ?? `${title}${tag ? `, ${tag}` : ''}, ${sub}`}
    accessibilityState={role === 'button' ? { disabled } : { checked: !!on, disabled }} disabled={disabled} onPress={onPress} testID={testID}
    style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 9, paddingHorizontal: 14,
      backgroundColor: on ? mix(a.accent, a.sgrp, 0.1) : pressed ? a.fill : 'transparent' })}>
    {first ? null : <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: inset, right: 0, height: 1, backgroundColor: a.hair }} />}
    <View style={{ opacity: disabled ? 0.45 : 1 }}>{lead}</View>
    <View style={{ flex: 1, minWidth: 0, gap: 2, opacity: disabled ? 0.45 : 1 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 2 }}>
        <KitText weight={700} size={15.5} lineHeight={1.25} style={{ flexShrink: 1 }}>{title}</KitText>
        {tag ? <View style={{ height: 19, paddingHorizontal: 6, borderRadius: 999, justifyContent: 'center', backgroundColor: alpha(a.accent, 0.15) }}>
          <KitText weight={700} size={9.5} lineHeight={1} tracking={0.05} style={[capitals, { color: a.accent }]}>{tag}</KitText>
        </View> : null}
      </View>
      <KitText weight={600} size={12.5} lineHeight={1.35} style={{ color: on ? a.pickedSub : a.muted }}>{sub}</KitText>
    </View>
    {trail}
  </Tappable>;
}
function Oic({ icon = 'workouts', accent }: { icon?: IconName; accent?: boolean }) {
  const a = useA();
  return <View style={{ width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: accent ? alpha(a.accent, 0.13) : a.fill }}>
    <Icon name={icon} size={19} color={accent ? a.accent : a.muted} />
  </View>;
}
/** A round tick (`.ock` 28, `.rad` 24): filled in the accent when on. */
export function Tick({ on, size = 28 }: { on: boolean; size?: number }) {
  const a = useA();
  return <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center',
    backgroundColor: on ? a.accent : 'transparent', boxShadow: on ? undefined : `inset 0px 0px 0px 2px ${a.hair2}` }}>
    {on ? <Icon name="check" size={14} color={a.onAccent} /> : null}
  </View>;
}
const chev = (a: ReturnType<typeof useA>) => <View style={{ opacity: 0.7 }}><Icon name="chevron-right" size={16} color={a.muted} /></View>;

/** A sideways row that fades out at its right edge, so there is clearly more to scroll to (`.fch`). */
function FadeRow({ children, label }: { children: ReactNode; label: string }) {
  const a = useA();
  return <View style={{ marginHorizontal: -16 }}>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="tablist" accessibilityLabel={label} keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ gap: 4, paddingTop: 6, paddingLeft: 16, paddingRight: 36 }}>{children}</ScrollView>
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, right: 0, width: 32 }}>
      <Svg width={32} height="100%">
        <Defs><LinearGradient id="fadeR" x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor={a.sheetBg} stopOpacity={0} /><Stop offset="1" stopColor={a.sheetBg} stopOpacity={1} /></LinearGradient></Defs>
        <Rect x={0} y={0} width={32} height="100%" fill="url(#fadeR)" />
      </Svg>
    </View>
  </View>;
}

/* ---------- Swap ---------- */
/** What is being swapped: a split day's exercise (by its place), or an exercise in a workout (today only). */
export type SwapTarget = { routineId: string; index: number } | { entryId: string };

export function useSwapSheet(target: SwapTarget | null, store: SplitStore | null, close: () => void): SheetSpec | null {
  const a = useA(), { store: workout } = useWorkout(), lib = useLibrary();
  const key = !target ? '' : 'entryId' in target ? `e:${target.entryId}` : `d:${target.routineId}:${target.index}`;
  // The search starts empty for each exercise the sheet is about.
  const [st, setSt] = useState({ key, q: '' });
  if (st.key !== key) setSt({ key, q: '' });
  const q = st.key === key ? st.q : '', setQ = (x: string) => setSt({ key, q: x });
  if (!target || !workout) return null;
  const repo = workout.repo;
  const row = 'entryId' in target ? repo.get('entries', target.entryId) : undefined;
  const sessionId = row ? String(row.data.session_id) : '';
  const dayRows = 'routineId' in target && store ? store.rowsOf(target.routineId) : [];
  const cur = row ? String(row.data.exercise) : dayRows['index' in target ? target.index : -1]?.exercise ?? '';
  if (!cur) return null;
  const pref = workout.preferences().exercise(cur);
  const me: Ex = lib.find(e => e.name === cur) ?? { name: cur, label: exLabel(cur), m: muscleGroup(pref.main), mName: muscleGroup(pref.main) ?? tr('trainingOther'), eq: equipmentName(pref.equipment) };
  const have = row ? workout.entries(sessionId).map(e => String(e.data.exercise)) : dayRows.map(r => r.exercise);
  const dayName = 'routineId' in target && store ? store.dayName(target.routineId) : '';
  const pick = (n: string) => {
    if (row) {
      const session = repo.get('sessions', sessionId);
      if (!session || session.deleted_at !== null || row.deleted_at !== null) return;
      // While logging, the swap is for this workout only. With sets logged it asks first: keep them on the exercise
      // they were done on, or throw them away. One side logged of a unilateral set counts as a logged set. The answer is
      // pinned to the sets it showed.
      const going = session.data.finished_at == null, loggedSetIds = workout.sets(row.id).map(x => x.id);
      const halfSlots = going ? workout.halfSlots(row.id) : [], logged = loggedSetIds.length + halfSlots.length;
      const swap = (keepLogged: boolean) => {
        let next: ReturnType<typeof swapInWorkout> | undefined;
        try { next = swapInWorkout(repo, workout, row.id, n, going ? { sourceExercise: cur, loggedSetIds, halfSlots, keepLogged } : undefined); }
        catch (e) {
          // The workout moved on while the question was up: say so, and close, so the swap is asked again from what is there now.
          if (isSwapChanged(e)) { close(); showToast(tr('sxSwapChanged'), { color: 'warning' }); }
          else showToast(tr('trainingSaveError'), { color: 'warning' });
          return;
        }
        close();
        if (!next.day) showToast(tr('trainingReplacedWith', { name: exLabel(n) }), { color: 'training' });
      };
      if (!going || logged === 0) swap(true);
      else actionSheet({
        title: tr('sxSwapLoggedTitle'),
        message: trCount('sxSwapLoggedBody', logged, { from: exLabel(cur), to: exLabel(n) }),
        cancel: tr('sxCancel'),
        actions: [
          { label: tr('sxSwapKeepLogged'), run: () => swap(true) },
          { label: trCount('sxSwapDiscardLogged', logged), destructive: true, run: () => swap(false) },
        ],
      });
      return;
    }
    if (!store || !('routineId' in target)) return;
    const undo = safely(() => store.swapExercise(target.routineId, target.index, n));
    close();
    undoToast(tr('sxSwapped', { a: exLabel(cur), b: exLabel(n) }), undo);
  };
  const ql = q.trim().toLowerCase();
  const opt = (e: Ex, i: number, tag?: string) => <Opt key={e.name} first={i === 0} inset={66} role="button" lead={<Oic />} title={e.label} tag={tag}
    sub={`${e.mName} · ${e.eq} · ${lastLine(e.last)}`} trail={chev(a)} onPress={() => pick(e.name)} testID={`split-swap-${e.name}`} />;
  let body: ReactNode;
  if (ql) {
    const res = lib.filter(e => e.name !== cur && !have.includes(e.name) && matches(e, ql)).slice(0, 20);
    const create = !lib.some(e => e.label.toLowerCase() === ql);
    body = <>
      <SSec>{tr('sxResults')}</SSec>
      {res.length ? <OList testID="split-swap-results">{res.map((e, i) => opt(e, i))}</OList> : <SNone>{tr('saNothingTry', { q: q.trim() })}</SNone>}
      {create ? <View style={{ marginTop: 12 }}><OList><Opt first inset={66} role="button" lead={<Oic icon="plus" accent />} title={tr('trainingCreate', { name: newName(q) })}
        sub={tr('trainingCreateSub')} trail={chev(a)} onPress={() => pick(newName(q))} testID="split-picker-create" /></OList></View> : null}
    </>;
  } else {
    const list = suggest(lib, me, have);
    body = <>
      <SSec>{tr('saSuggestedFor', { m: (me.m ?? tr('saThese')).toLowerCase() })}</SSec>
      <OList testID="split-swap-suggested">{list.map((e, i) => opt(e, i, e.m === me.m && e.eq === me.eq ? tr('saSameKit') : undefined))}</OList>
      <SNote>{tr('saSwapNote')}</SNote>
    </>;
  }
  const label = tr('sxSwapTitle', { name: me.label });
  return {
    kind: 'swap', half: 482, pass: true, target: key, label,
    head: <View style={{ gap: 0 }}>
      <SheetTitle title={label} close={tr('sxDone')} onClose={close} testID="split-swap-done"
        sub={row ? tr('saSwapSubToday', { m: me.mName, e: me.eq }) : tr('saSwapSub', { m: me.mName, e: me.eq, day: dayName })} />
      <SearchBox value={q} onChange={setQ} placeholder={tr('sxSearchAll')} testID="split-picker-search" />
    </View>,
    body: <View testID="split-swap">{body}</View>,
  };
}

/* ---------- Add exercises ---------- */
/** Where exercises are added: a split day, or today's workout. */
export type AddTarget = { routineId: string } | { sessionId: string };

export function useAddSheet(target: AddTarget | null, store: SplitStore | null, close: () => void): SheetSpec | null {
  const a = useA(), { store: workout } = useWorkout(), lib = useLibrary(), haptic = useSelectionHaptic();
  const key = !target ? '' : 'routineId' in target ? `d:${target.routineId}` : `s:${target.sessionId}`;
  // Each time the sheet opens for a day or a workout it starts clear: no search, All, nothing picked.
  const [st, setSt] = useState<{ key: string; q: string; f: Filter; sel: string[] }>({ key, q: '', f: 'All', sel: [] });
  if (st.key !== key) setSt({ key, q: '', f: 'All', sel: [] });
  const cur = st.key === key ? st : { key, q: '', f: 'All' as Filter, sel: [] as string[] };
  const { q, f, sel } = cur;
  const setQ = (x: string) => setSt({ ...cur, q: x }), setF = (x: Filter) => setSt({ ...cur, f: x });
  const setSel = (fn: (s: string[]) => string[]) => setSt(c => ({ ...c, sel: fn(c.sel) }));
  if (!target || !workout) return null;
  const repo = workout.repo;
  const have = 'routineId' in target ? (store ? store.rowsOf(target.routineId).map(r => r.exercise) : []) : workout.entries(target.sessionId).map(e => String(e.data.exercise));
  const ql = q.trim().toLowerCase();
  // What is in it already leads (ticked and greyed, so it reads as done), then what was logged, then the common lifts.
  const order = (e: Ex) => (have.includes(e.name) ? 0 : 2e6) + (e.last ? 0 : 1e6) + (e.rank ?? 9e5);
  const res = lib.filter(e => (f === 'All' || groupOf(e.m) === f) && (!ql || matches(e, ql))).sort((x, y) => order(x) - order(y));
  const extra = ql && !lib.some(e => e.label.toLowerCase() === ql) ? newName(q) : null;
  const made = sel.filter(n => !lib.some(e => e.name === n));
  const toggle = (n: string) => { haptic(); setSel(s => s.includes(n) ? s.filter(x => x !== n) : [...s, n]); };
  const add = () => {
    if (!sel.length) return;
    const names = sel.slice();
    if ('routineId' in target) {
      if (!store) return;
      const undo = safely(() => store.addExercises(target.routineId, names));
      close();
      undoToast(tr('saAddedName', { name: names.length === 1 ? exLabel(names[0]) : trCount('sxEx', names.length) }), undo);
      return;
    }
    const batch = names.length > 1 ? `b${Date.now().toString(36)}` : undefined;
    safely(() => repo.atomic(() => { for (const n of names) { const e = workout.addExercise(target.sessionId, n, 3); noteAdd(repo, target.sessionId, e.id, batch); } }));
    close();
  };
  const dayName = 'routineId' in target && store ? store.dayName(target.routineId) : '';
  const row = (e: { name: string; label: string; sub: string }, i: number) => {
    const on = sel.includes(e.name), inIt = have.includes(e.name);
    return <Opt key={e.name} first={i === 0} inset={56} role="checkbox" on={on} disabled={inIt} lead={<Tick on={on} />} title={e.label}
      sub={inIt ? tr('saAlreadyIn') : e.sub} onPress={() => toggle(e.name)} testID={`split-add-${e.name}`} />;
  };
  const rows = [...made.map(n => ({ name: n, label: n, sub: tr('trainingCreateSub') })), ...res.map(e => ({ name: e.name, label: e.label, sub: `${e.mName} · ${e.eq}` }))];
  return {
    kind: 'add', half: 0, pass: false, target: key, label: tr('saAddExercises'),
    head: <View>
      <SheetTitle title={tr('saAddExercises')} sub={'routineId' in target ? tr('saToDay', { name: dayName }) : tr('saToToday')} close={tr('sxCancel')} onClose={close} testID="split-add-cancel" />
      <SearchBox value={q} onChange={setQ} placeholder={tr('saSearchExercises')} testID="split-picker-search" />
      <FadeRow label={tr('saMuscle')}>
        {FILTERS.map(x => {
          const on = x === f;
          return <Tappable key={x} dim="fill" accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={filterLabel(x)} onPress={() => { if (!on) { haptic(); setF(x); } }}
            testID={`split-filter-${x}`} style={{ height: 44, justifyContent: 'center' }}>
            <View style={{ height: 34, paddingHorizontal: 13, borderRadius: 999, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: on ? a.text : a.fill }}>
              {on ? <Icon name="check" size={13} color={a.bg} /> : null}
              <KitText weight={700} size={14} style={{ color: on ? a.bg : a.muted }}>{filterLabel(x)}</KitText>
            </View>
          </Tappable>;
        })}
      </FadeRow>
    </View>,
    body: <View testID="split-add" style={{ paddingTop: 6 }}>
      {extra ? <View style={{ marginBottom: 12 }}><OList><Opt first inset={56} role="button" lead={<Oic icon="plus" accent />} title={tr('trainingCreate', { name: extra })}
        sub={tr('trainingCreateSub')} onPress={() => { haptic(); setSt({ ...cur, q: '', sel: cur.sel.includes(extra) ? cur.sel : [...cur.sel, extra] }); }} testID="split-picker-create" /></OList></View> : null}
      {rows.length ? <OList testID="split-add-list">{rows.map(row)}</OList> : <SNone>{tr('saNothing', { q: q.trim() })}</SNone>}
    </View>,
    foot: <ABtn kind="go" label={sel.length ? trCount('saAddCount', sel.length) : tr('saPickToAdd')} disabled={!sel.length} onPress={add} testID="split-add-go" />,
  };
}

/* ---------- a weekday ---------- */
export function useWeekdaySheet(wd: number | null, store: SplitStore, v: SplitView, close: () => void): SheetSpec | null {
  const haptic = useSelectionHaptic();
  if (wd == null) return null;
  const name = weekdayNames()[wd] ?? '', cur = v.def.week[wd] ?? -1;
  const train = v.days.filter(d => !d.rest);
  const set = (i: number) => { if (i !== cur) { haptic(); safely(() => store.setWeekday(wd, i)); } };
  const opts = [...train.map((d, j) => ({ i: d.index, n: j + 1, title: d.name, sub: musLine(store, d.exercises.map(e => e.name)) || trCount('sxEx', d.exercises.length) })),
    { i: -1, n: 0, title: tr('sxRestName'), sub: tr('saNothingPlanned') }];
  return {
    kind: 'wday', half: 452, pass: true, target: `wd:${wd}`, label: name,
    head: <SheetTitle title={name} sub={tr('saWhatTrain', { day: name })} close={tr('sxDone')} onClose={close} testID="split-wday-done" />,
    body: <View testID="split-cell">
      <OList radio label={name}>
        {opts.map((o, j) => <Opt key={o.i} first={j === 0} inset={56} role="radio" on={o.i === cur} lead={<Bdg n={o.n} rest={o.i < 0} />} title={o.title} sub={o.sub}
          trail={<Tick on={o.i === cur} size={24} />} onPress={() => set(o.i)} testID={o.i < 0 ? 'split-cell-rest' : `split-cell-${o.i}`} />)}
      </OList>
      <SNote>{tr('saWeekdayNote')}</SNote>
    </View>,
  };
}

/* ---------- New split ---------- */
const TEMPLATES = ['ppl', 'ul', 'fb', 'bro'] as const;
export function useNewSplitSheet(open: boolean, store: SplitStore, close: () => void): SheetSpec | null {
  const a = useA();
  const [size, setSize] = useState<Record<string, number>>({});
  if (!open) return null;
  const make = (input: Parameters<SplitStore['choose']>[0], toast: string) => {
    const undo = safely(() => store.choose({ ...input, start: 0 }));
    if (!undo) return;
    close();
    undoToast(toast, undo);
  };
  const taken = (n: string) => store.splits().some(x => x.name === n);
  const unique = (base: string) => { let n = base, k = 2; while (taken(n)) n = `${base} ${k++}`; return n; };
  const cards = TEMPLATES.map(key => SPLIT_PRESETS.find(p => p.key === key)).filter(p => !!p).map(p => {
    const sizes = presetSizes(p.key), z = size[p.key] ?? sizes[0], sized = sizedPreset(p, z);
    const use = () => {
      const nm = taken(p.name) ? tr('sxTplName', { name: p.name, n: z }) : p.name;
      // Fresh days of its own, so editing this split never changes another saved one.
      const days = sized.days.map(d => ({ name: d.name, focus: d.focus ? [...d.focus] : null, exercises: exercisesOf(d.ex) }));
      make({ key: p.key, name: unique(nm), mode: 'rotate', perWeek: Math.min(sized.perWeek, 7), week: [...sized.week], days }, tr('saStartedTpl', { name: unique(nm) }));
    };
    return <View key={p.key} testID={`split-tpl-${p.key}`} style={{ marginBottom: 12, paddingTop: 16, paddingHorizontal: 14, paddingBottom: 14, borderRadius: 22, backgroundColor: a.sgrp, boxShadow: a.depthSm }}>
      <View style={{ gap: 2, paddingHorizontal: 2 }}>
        <KitText weight={700} size={17} accessibilityRole="header">{p.name}</KitText>
        <KitText weight={500} size={13} lineHeight={1.4} color="text-muted">{sized.blurb}</KitText>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginVertical: 12 }}>
        {sized.days.map((d, i) => <View key={i} style={{ height: 28, paddingHorizontal: 10, borderRadius: 999, justifyContent: 'center', backgroundColor: a.fill }}>
          <KitText weight={700} size={12.5}>{d.name}</KitText>
        </View>)}
      </View>
      {sizes.length > 1 ? <View style={{ marginTop: 2, marginBottom: 12 }}>
        <SizeSeg value={z} sizes={sizes} onChange={n => setSize(s => ({ ...s, [p.key]: n }))} testID={`split-tpl-size-${p.key}`} />
      </View> : null}
      <ABtn kind="sec" label={tr('saUseTpl', { name: p.name })} onPress={use} testID={`split-tpl-use-${p.key}`} style={{ height: 48 }} />
    </View>;
  });
  const scratch = () => {
    const name = unique(tr('saMySplit'));
    make({ key: 'custom', name, mode: 'rotate', perWeek: 3, days: [{ name: tr('sxNewDayName', { n: 1 }), focus: null, exercises: [] }] }, tr('saMadeSplit', { name }));
  };
  return {
    kind: 'new', half: 0, pass: false, target: 'new', label: tr('sxNewSplit'),
    head: <SheetTitle title={tr('sxNewSplit')} sub={tr('saNewSub')} close={tr('sxCancel')} onClose={close} testID="split-new-cancel" />,
    body: <View testID="split-templates">
      {cards}
      <Tappable dim="row" accessibilityRole="button" accessibilityLabel={`${tr('saScratch')}, ${tr('saScratchSub')}`} onPress={scratch} testID="split-scratch"
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 70, paddingHorizontal: 16, borderRadius: 22, boxShadow: `inset 0px 0px 0px 2px ${a.hair2}` }}>
        <Oic icon="plus" accent />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <KitText weight={700} size={16} lineHeight={1.25}>{tr('saScratch')}</KitText>
          <KitText weight={600} size={13} lineHeight={1.35} color="text-muted">{tr('saScratchSub')}</KitText>
        </View>
        {chev(a)}
      </Tappable>
    </View>,
  };
}
/** A template's size (`.seg.sm`): its day counts on the track. */
function SizeSeg({ value, sizes, onChange, testID }: { value: number; sizes: number[]; onChange: (n: number) => void; testID?: string }) {
  const a = useA(), haptic = useSelectionHaptic();
  return <View testID={testID} accessibilityRole="radiogroup" accessibilityLabel={tr('saHowManyDays')}
    style={{ flexDirection: 'row', height: 52, padding: 4, borderRadius: 15, backgroundColor: a.track }}>
    {sizes.map(n => {
      const on = n === value;
      return <Tappable key={n} dim={on ? 'none' : 'seg'} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={tr('sxNDays', { n })}
        onPress={() => { if (!on) { haptic(); onChange(n); } }} testID={testID ? `${testID}-${n}` : undefined}
        style={{ flex: 1, minHeight: 44, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? a.thumb : 'transparent',
          boxShadow: on ? '0px 3px 8px -2px rgba(0, 0, 0, 0.28), 0px 0px 0px 0.5px rgba(0, 0, 0, 0.06)' : undefined }}>
        <KitText weight={on ? 700 : 600} size={14} style={{ color: on ? a.text : a.muted }}>{tr('sxNDays', { n })}</KitText>
      </Tappable>;
    })}
  </View>;
}

/** A sheet's spec shown as a whole form sheet (the workout's Swap and Add): its head, its list and its foot. */
export function SheetPage({ spec, testID }: { spec: SheetSpec | null; testID?: string }) {
  const a = useA(), insets = useSafeAreaInsets();
  return <SurfaceContext.Provider value="sheet">
    <View testID={testID} style={{ flex: 1, backgroundColor: a.sheetBg }}>
      {spec ? <>
        <View style={{ paddingHorizontal: 16, paddingTop: 18, paddingBottom: 6 }}>{spec.head}</View>
        <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false} style={{ flex: 1 }}
          contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: 34 + (spec.foot ? 0 : insets.bottom) }}>{spec.body}</ScrollView>
        {spec.foot ? <View style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: Math.max(34, insets.bottom + 12), borderTopWidth: 1, borderTopColor: a.hair }}>{spec.foot}</View> : null}
      </> : null}
    </View>
  </SurfaceContext.Provider>;
}
