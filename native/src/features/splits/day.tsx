import { useState } from 'react';
import { TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { Card } from '@/components/card';
import { Icon } from '@/components/icon';
import { NavBar } from '@/components/nav-bar';
import { Tappable } from '@/components/tappable';
import { KitText } from '@/components/themed-text';
import { alpha, font, useKit } from '@/components/kit-style';
import { exLabel } from '../workout/logger/model';
import { trainingNav } from '../workout/nav';
import { Page } from '../workout/screens/page';
import { tr } from '../workout/tr';
import { EditList, type EditItem } from './edit-list';
import { lastLogs, lastText } from './last';
import { startSplitDay } from './menu';
import { useSplit } from './tile';
import { Btn, Foot, RowText, SecTitle, dayMuscles, safely, swipeColors, undoToast } from './ui';

/*
 * A split day's own page (Split Editor mockup, final, `dayScr` editing in place): its name with a pencil, its muscles
 * from its exercises, Start, and the exercises, which drag to reorder and swipe to swap or remove. No sets or reps to
 * plan: Insight learns them from what is logged.
 */
export function SplitDayScreen({ routineId }: { routineId?: string }) {
  const split = useSplit(), k = useKit(), col = swipeColors(k);
  const [renaming, setRenaming] = useState(false);
  const nav = <NavBar back={tr('sxTraining')} />;
  const v = split?.view, store = split?.store;
  const day = v?.days.find(d => d.routineId === routineId && !d.rest);
  if (!store || !v || !day || !routineId) return <Page nav={nav}><View /></Page>;
  const index = day.index, rows = store.rowsOf(routineId), names = rows.map(r => r.exercise), muscles = dayMuscles(store, names);
  const last = lastLogs(store.workout, names), live = v.now.kind === 'live';
  const rename = (name: string) => { setRenaming(false); if (name.trim() && name.trim() !== day.name) safely(() => store.renameDay(index, name.trim())); };
  const items: EditItem[] = names.map((name, i) => {
    const label = exLabel(name), l = last.get(name), m = store.muscles(name).main;
    const sub = [m, l ? tr('sxLast', { v: lastText(l) }) : tr('sxNewLearns')].filter(Boolean).join(' · ');
    return {
      key: rows[i].id ?? `${i}:${name}`, testID: `split-ex-${i}`, label: `${label}, ${sub}`,
      onPress: () => trainingNav.splitExercise(routineId, name),
      content: <RowText title={label} sub={sub} />,
      actions: [
        { id: 'swap', label: tr('sxSwap'), icon: 'swap', color: col.swap, run: () => trainingNav.picker({ mode: 'swap', routine: routineId, index: String(i) }) },
        { id: 'del', label: tr('sxRemove'), icon: 'trash', color: col.del, run: () =>
          undoToast(tr('sxRemovedFrom', { name: label, day: day.name }), safely(() => store.removeExercise(routineId, store.exerciseIndex(routineId, rows[i])))) },
      ],
    };
  });

  return <Page testID="split-day" nav={nav}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 48 }}>
      {renaming ? <TextInput autoFocus defaultValue={day.name} onEndEditing={e => rename(e.nativeEvent.text)} onSubmitEditing={e => rename(e.nativeEvent.text)}
        accessibilityLabel={tr('sxDayName')} maxLength={60} returnKeyType="done" selectTextOnFocus testID="split-day-name"
        style={[font(700, 22), { flex: 1, minWidth: 0, color: k.c.text, backgroundColor: k.c.surface, borderWidth: 2, borderColor: k.c.training, borderRadius: 14,
          paddingVertical: 6, paddingHorizontal: 12, marginVertical: 2 }]} /> : <>
        <KitText weight={700} size={30} lineHeight={1.15} tracking={-0.02} accessibilityRole="header" style={{ flexShrink: 1 }}>{day.name}</KitText>
        <Tappable dim="text" accessibilityRole="button" accessibilityLabel={tr('sxRenameDay')} onPress={() => setRenaming(true)} testID="split-rename-day"
          style={{ width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="edit" size={20} color={k.c['text-muted']} />
        </Tappable>
      </>}
    </View>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: -4 }}>
      {muscles.length ? muscles.map(m => <View key={m} style={{ paddingVertical: 5, paddingHorizontal: 10, borderRadius: 999, backgroundColor: alpha(k.c.training, 0.16) }}>
        <KitText weight={700} size={12} color="training">{m}</KitText>
      </View>) : <KitText weight={500} size={13} color="text-muted">{tr('sxMusclesFill')}</KitText>}
    </View>
    {names.length && !live ? <Btn kind="pri" icon="play" label={tr('sxStartDay', { name: day.name })} testID="split-day-start"
      onPress={() => safely(() => startSplitDay(store.repo, routineId))} /> : null}

    <SecTitle title={tr('sxExercises')} />
    {names.length ? <EditList items={items} inset={16} testID="split-exercises" onMove={(from, to) => safely(() => store.moveExercise(routineId, from, to))} />
      : <Card style={{ paddingVertical: 22, paddingHorizontal: 16 }}><KitText weight={500} size={15} color="text-muted" style={{ textAlign: 'center' }}>{tr('sxNoExercises')}</KitText></Card>}
    <Btn icon="plus" label={tr('sxAddExercise')} testID={`split-add-exercise-${index}`} onPress={() => trainingNav.picker({ mode: 'routine', routine: routineId })} />
    <Foot>{`${names.length ? tr('sxHintEx') + ' ' : ''}${tr('sxFootLearn')}`}</Foot>
    <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
      <Btn icon="copy" label={tr('sxDuplicateDay')} flex={1} testID="split-dup-day"
        onPress={() => undoToast(tr('sxDuplicated', { name: day.name }), safely(() => store.duplicateDay(index, tr('sxCopyName', { name: day.name }))))} />
      <Btn icon="trash" danger label={tr('sxRemoveDay')} flex={1} testID="split-remove-day" onPress={() => {
        const undo = safely(() => store.removeDay(index));
        router.back();
        undoToast(tr('sxRemoved', { name: day.name }), undo);
      }} />
    </View>
  </Page>;
}
