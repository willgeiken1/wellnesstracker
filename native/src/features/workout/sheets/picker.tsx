import { useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Badge } from '@/components/badge';
import { Chip } from '@/components/chip';
import { Icon } from '@/components/icon';
import { KitText } from '@/components/themed-text';
import { SurfaceContext, alpha, capitals, font, useKit } from '@/components/kit-style';
import { PinnedHeader, SheetHeader } from '@/components/sheet';
import { SearchField } from '@/components/text-field';
import { Tappable } from '@/components/tappable';
import type { Exercise } from '@/core/workout/library';
import { filterExercises } from '@/core/workout/exercise-rules';
import { showToast } from '@/features/shell/toast';
import { MUSCLE_GROUPS, equipmentName, muscleGroup, type MuscleGroup } from '../training-data';
import { tr } from '../tr';
import { useWorkout } from '../use-workout';
import { exLabel } from '../logger/model';
import { trainingRoutes } from '../nav';
import { dayRows, writeDay } from '../screens/plan';
import { noteAdd } from '@/features/splits/notes';

export type PickerMode = 'add' | 'replace' | 'routine' | 'browse';
const EQUIPMENT_KINDS = ['Barbell', 'Dumbbell', 'Machine', 'Cable', 'Bodyweight', 'Other'] as const;
const groupsOf = (e: Exercise) => [e.main, ...e.helpers].map(m => muscleGroup(m)).filter(Boolean) as MuscleGroup[];

/** The exercise picker sheet (`exercise-picker`): search, muscle chips, Recent and every exercise; tick several to add.
 * Adding goes to the workout named by `session` (the one the logger shows, which may be a past day or a finished
 * workout being edited), or to the live workout when none is named. */
export function ExercisePickerSheet({ mode = 'add', entry, routine, session }: { mode?: PickerMode; entry?: string; routine?: string; session?: string }) {
  const k = useKit(), { store } = useWorkout();
  const [q, setQ] = useState(''), [muscle, setMuscle] = useState<MuscleGroup | 'All'>('All'), [sel, setSel] = useState<string[]>([]);
  const [equip, setEquip] = useState<string | null>(null);
  const single = mode === 'replace' || mode === 'browse';
  const library = useMemo(() => store?.preferences().library() ?? [], [store]);
  const named = session ? store?.repo.get('sessions', session) : undefined;
  const active = session ? (named && named.deleted_at === null ? named : undefined) : store?.active();
  const inNow = new Set(mode === 'routine' && routine && store ? store.templateExercises(routine).map(e => String(e.data.exercise))
    : mode === 'add' && active && store ? store.entries(active.id).map(e => String(e.data.exercise)) : []);
  const recentNames = [...new Set(store?.preferences().recent() ?? [])].slice(0, 6);
  const byName = new Map(library.map(e => [e.name.toLowerCase(), e]));
  const recent = recentNames.map(n => byName.get(n.toLowerCase()) ?? { name: n, helpers: [], equipment: 'other' as const });
  const names = filterExercises(library, q, '', '').filter(e => (muscle === 'All' || groupsOf(e).includes(muscle)) && (!equip || equipmentName(e.equipment) === equip))
    .sort((a, b) => exLabel(a.name).localeCompare(exLabel(b.name)));
  const filtered = !!q.trim() || muscle !== 'All' || !!equip;
  const title = tr(mode === 'replace' ? 'trainingReplace' : mode === 'browse' ? 'trainingExercises' : 'trainingAddExercise');

  const commit = (chosen: string[]) => {
    // An exercise already in the workout or day can't be added a second time from here (it shows Added and can't be ticked).
    const picked = single ? chosen : chosen.filter(n => !inNow.has(n));
    if (!store || !picked.length) return;
    try {
      if (mode === 'browse') { router.back(); router.push({ pathname: trainingRoutes.exercise, params: { name: picked[0] } }); return; }
      if (mode === 'replace' && entry) { store.replaceExercise(entry, picked[0], 'replace'); showToast(tr('trainingReplacedWith', { name: exLabel(picked[0]) }), { color: 'training' }); }
      else if (mode === 'routine' && routine) {
        const row = store.repo.get('routines', routine);
        // The rows already there keep their rep ranges and supersets, as the plan editor saves them.
        writeDay(store, routine, [...dayRows(store, routine), ...picked.map(exercise => ({ exercise, target_sets: 3, target_reps: 10, rep_min: 8, rep_max: 12 }))]);
        showToast(tr('trainingAddedTo', { n: picked.length, name: String(row?.data.name ?? '') }), { color: 'training' });
      } else if (active) {
        // In a split day's workout each added exercise is for today only, until the person keeps it in the day.
        const repo = store.repo, id = active.id;
        repo.atomic(() => { for (const n of picked) { const e = store.addExercise(id, n, 3); noteAdd(repo, id, e.id); } });
        showToast(picked.length === 1 ? tr('trainingAddedOne', { name: exLabel(picked[0]) }) : tr('trainingAddedMany', { n: picked.length }), { color: 'training' });
      } else if (mode === 'add') {
        // The workout is gone (ended or deleted elsewhere): keep the picks on screen and say so, rather than drop them.
        showToast(tr('trainingSaveError'), { color: 'warning' }); return;
      }
      router.back();
    } catch { showToast(tr('trainingSaveError'), { color: 'warning' }); }
  };
  const press = (name: string) => single ? commit([name]) : inNow.has(name) ? undefined : setSel(s => s.includes(name) ? s.filter(x => x !== name) : [...s, name]);
  const cardBg = k.dark ? k.c['surface-2'] : k.c.surface;

  const row = (e: Exercise, i: number, list: string) => {
    const has = !single && inNow.has(e.name), on = !has && sel.includes(e.name), label = exLabel(e.name), group = groupsOf(e)[0];
    const initial = label.charAt(0).toUpperCase();
    return <Tappable key={`${list}-${e.name}`} dim="row" accessibilityRole="button" disabled={has} accessibilityState={single ? undefined : { selected: on, disabled: has }}
      accessibilityLabel={`${label}, ${group ?? tr('trainingOther')}, ${equipmentName(e.equipment)}${inNow.has(e.name) ? `, ${tr('trainingAdded')}` : ''}`}
      onPress={() => press(e.name)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 59, paddingLeft: 16, paddingRight: 16 }}>
      <View style={{ width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? k.c.training : alpha(k.c.training, 0.14) }}>
        <KitText weight={700} size={14} color={on ? 'on-accent' : 'training'}>{initial}</KitText>
      </View>
      <View style={{ flex: 1, minWidth: 0, paddingVertical: 8, borderTopWidth: 0 }}>
        <KitText weight={600} size={15.5} lineHeight={1.25} tracking={-0.01} color="text" numberOfLines={1}>{label}</KitText>
        <KitText weight={500} size={13} lineHeight={1.35} color="text-muted" numberOfLines={1} style={{ marginTop: 2 }}>{`${group ?? tr('trainingOther')} · ${equipmentName(e.equipment)}`}</KitText>
      </View>
      {inNow.has(e.name) && <View style={{ alignSelf: 'center' }}><Badge label={tr('trainingAdded')} color="training" /></View>}
      {has ? null : single ? <View style={{ marginHorizontal: -4 }}><Icon name="chevron-right" size={16} color={k.c.ghost} /></View>
        : <View style={{ width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? k.c.training : 'transparent',
          boxShadow: on ? undefined : `inset 0px 0px 0px 2px ${k.c['hair-2']}` }}>{on && <Icon name="check" size={15} color={k.c['on-accent']} />}</View>}
      {i > 0 && <View style={{ position: 'absolute', top: 0, left: 64, right: 0, height: 1, backgroundColor: k.c.hair }} />}
    </Tappable>;
  };
  const list = (items: Exercise[], key: string) => <View style={{ borderRadius: 20, overflow: 'hidden', backgroundColor: cardBg, boxShadow: k.cardEdge }}>{items.map((e, i) => row(e, i, key))}</View>;
  const group = (label: string) => <Text style={[font(700, 11, undefined, 0.12), capitals, { color: k.c['text-muted'], marginTop: 20, marginHorizontal: 4, marginBottom: 8 }]}>{label}</Text>;
  const custom = q.trim().replace(/^./, c => c.toUpperCase());

  return <SurfaceContext.Provider value="sheet"><View style={{ flex: 1, backgroundColor: k.sheetBg }}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 40 }} stickyHeaderIndices={[0]}>
      <PinnedHeader inset={0}>
        <SheetHeader title={title} right={single ? undefined : sel.length ? tr('trainingAddN', { n: sel.length }) : tr('trainingAddShort')} rightDisabled={!sel.length}
          onRight={() => commit(sel)} />
      </PinnedHeader>
      <View style={{ paddingHorizontal: 16 }}>
        <SearchField placeholder={tr('trainingSearchExercises')} value={q} onChangeText={setQ} testID="exercise-picker-search" />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16, paddingTop: 12 }}
        accessibilityLabel={tr('trainingFilterMuscle')}>
        {(['All', ...MUSCLE_GROUPS] as const).map(m => <Chip key={m} label={m === 'All' ? tr('trainingAll') : m} selected={muscle === m} color="training" onPress={() => setMuscle(m)} />)}
      </ScrollView>
      {/* The bank's equipment (Insight Mockup v21): any, or one kind, chosen in the training colour like the muscle chips. The mockup
          sets these pills in a 36 pt row (its chip min-height), so each 30 pt pill keeps 3 pt above and below: the rows sit 44.5 pt apart. */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16, paddingTop: 11, paddingBottom: 3 }}
        accessibilityLabel={tr('splitFilterEquipment')} testID="exercise-picker-equipment">
        {[null, ...EQUIPMENT_KINDS].map(m => <Chip key={m ?? 'any'} label={m ?? tr('splitAllEquipment')} selected={equip === m} small color="training" onPress={() => setEquip(m)} />)}
      </ScrollView>
      <View style={{ paddingHorizontal: 16 }}>
        {!filtered && recent.length > 0 && <>{group(tr('trainingRecent'))}{list(recent, 'r')}</>}
        {group(filtered ? tr(names.length === 1 ? 'trainingResults_one' : 'trainingResults_other', { n: names.length }) : tr('splitAllExercises', { n: names.length.toLocaleString('en-US') }))}
        {names.length ? list(names, 'a') : null}
        {/* A name the library doesn't have exactly can be added as typed, even beside longer names that contain it. */}
        {custom && !byName.has(custom.toLowerCase()) ? <View style={{ borderRadius: 20, overflow: 'hidden', backgroundColor: cardBg, boxShadow: k.cardEdge }}>
          <Tappable dim="row" accessibilityRole="button" accessibilityLabel={tr('trainingCreate', { name: custom })} onPress={() => commit([custom])}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 10, paddingHorizontal: 16 }}>
            <View style={{ width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: alpha(k.c.training, 0.16) }}><Icon name="plus" size={18} color={k.c.training} /></View>
            <View style={{ flex: 1 }}>
              <KitText weight={600} size={15.5} lineHeight={1.25} tracking={-0.01} color="text">{tr('trainingCreate', { name: custom })}</KitText>
              <KitText weight={500} size={13} lineHeight={1.35} color="text-muted" style={{ marginTop: 2 }}>{tr('trainingCreateSub')}</KitText>
            </View>
          </Tappable>
        </View> : null}
      </View>
    </ScrollView>
  </View></SurfaceContext.Provider>;
}
