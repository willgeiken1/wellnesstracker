import { useState, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EmptyState } from '@/components/empty-state';
import { Icon } from '@/components/icon';
import { SurfaceContext, font, tabular, useKit } from '@/components/kit-style';
import { SheetHeader } from '@/components/sheet';
import { Tappable } from '@/components/tappable';
import type { Row } from '@/data/rows';
import type { WorkoutStore } from '@/data/workout/store';
import { showToast } from '@/features/shell/toast';
import { exLabel } from '../logger/model';
import { clock } from '../training-data';
import { tr } from '../tr';
import { useWorkout } from '../use-workout';

/** The stepper's range and step (mockup v36 `drawRestEdit`): 15 seconds a step, from 0:15 to 10:00. */
export const REST_EDIT = { step: 15, min: 15, max: 600 } as const;
/** Saved timers can exceed the editor limit. An increment must never shorten one. */
export function stepRest(v: number, dir: 1 | -1) {
  if ((dir > 0 && v >= REST_EDIT.max) || (dir < 0 && v <= REST_EDIT.min)) return v;
  return Math.max(REST_EDIT.min, Math.min(REST_EDIT.max, v + dir * REST_EDIT.step));
}

/**
 * One exercise's rest (mockup v36 `rest-edit`, Will Dec 15), opened from the exercise tray's Rest: its name, a big clock
 * between a round minus and plus, and a line on what it covers. Done keeps it for that exercise in every workout (the app
 * keeps rest per exercise, `store.setRest`); Cancel leaves it as it was. The running rest timer is its own sheet.
 */
export function RestEditSheet({ entry }: { entry?: string }) {
  const { store } = useWorkout();
  const row = store && entry ? store.repo.get('entries', entry) : undefined;
  if (!store || !row || row.deleted_at !== null) return <Frame left={tr('trainingClose')}>
    <View style={{ paddingVertical: 12 }}><EmptyState icon="timer" color="training" title={tr('wkRestNoExercise')} description={tr('wkRestNoExerciseSub')} /></View>
  </Frame>;
  return <RestEditBody store={store} row={row} />;
}

function Frame({ left, onDone, children }: { left?: string; onDone?: () => void; children: ReactNode }) {
  const k = useKit(), insets = useSafeAreaInsets();
  // As tall as what it holds (`.layer.sheet-l.medium .sheet`), with the sheet's own room under it (`.sheet > .scroll`).
  return <SurfaceContext.Provider value="sheet">
    <View testID="rest-edit" style={{ flexShrink: 1, backgroundColor: k.sheetBg, paddingHorizontal: 16, paddingBottom: insets.bottom + 40 }}>
      <SheetHeader title={tr('wkTrayRest')} left={left} right={onDone ? tr('trainingDone') : undefined} onRight={onDone} testID="rest-edit-head" />
      {children}
    </View>
  </SurfaceContext.Provider>;
}

function RestEditBody({ store, row }: { store: WorkoutStore; row: Row }) {
  const k = useKit(), c = k.c;
  const name = String(row.data.exercise), label = exLabel(name), inSuperset = !!store.supersetGroup(row);
  const [v, setV] = useState(() => store.rest(name).seconds);
  const time = clock(v * 1000), atMin = v <= REST_EDIT.min, atMax = v >= REST_EDIT.max;
  const step = (dir: 1 | -1) => setV(x => stepRest(x, dir));
  const done = () => {
    try { store.setRest(name, { ...store.rest(name), seconds: v }); } catch { showToast(tr('trainingSaveError'), { color: 'warning' }); return; }
    router.back();
    showToast(tr('wkRestSaved', { name: label, time }), { color: 'training' });
  };
  // `.tr-rx .st .r`: a 56 pt round button, on the raised fill in dark and the surface with a hairline in light.
  const round = (dir: 1 | -1, off: boolean) => <Tappable dim="fill" disabled={off} accessibilityRole="button" accessibilityState={{ disabled: off }}
    accessibilityLabel={tr(dir < 0 ? 'trainingLess15' : 'trainingMore15')} testID={dir < 0 ? 'rest-edit-less' : 'rest-edit-more'} onPress={() => step(dir)}
    style={{ width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center',
      backgroundColor: k.dark ? c['surface-2'] : c.surface, boxShadow: k.dark ? undefined : `0px 0px 0px 1px ${c.hair}` }}>
    <Icon name={dir < 0 ? 'minus' : 'plus'} size={20} color={off ? c.ghost : c.text} />
  </Tappable>;
  return <Frame onDone={done}>
    <View style={{ alignItems: 'center', paddingTop: 6, paddingBottom: 8 }}>
      <Text style={[font(600, 15, 1.3), { color: c['text-muted'], textAlign: 'center', marginBottom: 14 }]}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 22 }}>
        {round(-1, atMin)}
        {/* The clock is the stepper for VoiceOver too: swipe up or down to change it by 15 seconds. */}
        <Text testID="rest-edit-clock" accessible accessibilityRole="adjustable" accessibilityLabel={tr('trainingRestLength')} accessibilityValue={{ text: time }}
          accessibilityLiveRegion="polite" accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={ev => step(ev.nativeEvent.actionName === 'increment' ? 1 : -1)}
          style={[font(700, 52, 1, -0.04), tabular, { minWidth: 124, textAlign: 'center', color: c.text }]}>{time}</Text>
        {round(1, atMax)}
      </View>
      <Text style={[font(500, 13.5, 1.4), { color: c['text-muted'], textAlign: 'center', marginTop: 16, marginHorizontal: 16 }]}>
        {inSuperset ? tr('wkRestEditFootSuperset', { name: label }) : tr('wkRestEditFoot', { name: label })}</Text>
    </View>
  </Frame>;
}
