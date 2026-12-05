import { View } from 'react-native';
import { Icon } from '@/components/icon';
import { KitText } from '@/components/themed-text';
import { alpha, mix, useKit } from '@/components/kit-style';
import { Tappable } from '@/components/tappable';
import { tr, trCount } from '../workout/tr';
import type { SplitDef } from './model';
import type { SplitStore, SplitView } from './store';

/* Small pieces the split editor's screens and sheets share (Split Editor mockup, final). */

/** A day's muscles in the order its exercises bring them, from the exercises alone: they fill in as exercises are added. */
export function dayMuscles(store: SplitStore, names: readonly string[]): string[] {
  const out: string[] = [];
  for (const n of names) { const m = store.muscles(n).main; if (m && !out.includes(m)) out.push(m); }
  return out;
}
/** "Chest, Shoulders, Triceps · 5 exercises", or "No exercises yet". */
export function daySub(store: SplitStore, names: readonly string[]): string {
  const m = dayMuscles(store, names);
  return names.length ? `${m.length ? m.join(', ') : tr('sxNoExercisesYet')} · ${trCount('sxEx', names.length)}` : tr('sxNoExercisesYet');
}
/** "3 days, in order, 3 a week, 1 rest" or "4 days, on set weekdays". */
export function metaLine(def: Pick<SplitDef, 'mode' | 'perWeek' | 'days'>): string {
  const n = def.days.filter(d => !d.rest).length, r = def.days.length - n, days = trCount('sxDayCount', n);
  return def.mode === 'rotate' ? tr('sxMetaRotate', { days, per: def.perWeek }) + (r ? tr('sxMetaRest', { n: r }) : '') : tr('sxMetaWeekdays', { days });
}
/** The weekday names, Monday first. */
export const weekdayNames = () => tr('splitWeekdayLong').split(',');
/** Today's weekday, Monday 0. */
export const weekdayOfToday = (today: string) => (new Date(`${today}T12:00:00`).getDay() + 6) % 7;

/** A day's place in the order, or a moon for a rest day (`.num`). */
export function DayNum({ n, rest }: { n: number; rest?: boolean }) {
  const k = useKit();
  return <View style={{ width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: rest ? k.c['surface-2'] : alpha(k.c.training, 0.16) }}>
    {rest ? <Icon name="moon" size={17} color={k.c['text-muted']} /> : <KitText weight={700} size={14} color="training">{String(n)}</KitText>}
  </View>;
}

/** Monday to Sunday with what runs on each (`.week`): a day's name on a tinted cell, Rest on a plain one, today outlined. */
export function WeekStrip({ v, onCell, onSurface }: { v: Pick<SplitView, 'def' | 'days' | 'today'>; onCell?: (wd: number) => void; onSurface?: boolean }) {
  const k = useKit(), names = weekdayNames(), letters = 'MTWTFSS', today = weekdayOfToday(v.today);
  const plain = onSurface ? k.c['surface-2'] : k.c.surface;
  return <View style={{ flexDirection: 'row', gap: 5 }}>
    {v.def.week.map((di, i) => {
      const d = di >= 0 ? v.days[di] : undefined, on = !!d && !d.rest;
      const cell = <View style={{ minHeight: 66, borderRadius: 12, paddingVertical: 8, paddingHorizontal: 2, alignItems: 'center', gap: 3,
        backgroundColor: on ? alpha(k.c.training, 0.16) : plain, boxShadow: i === today ? `inset 0px 0px 0px 2px ${k.c.training}` : undefined }}>
        <KitText weight={700} size={13}>{letters[i]}</KitText>
        <KitText weight={700} size={11} lineHeight={1.15} color={on ? 'training' : 'text-muted'} style={{ textAlign: 'center' }}>{on ? d!.name : tr('sxRestName')}</KitText>
      </View>;
      const label = `${names[i]}, ${on ? d!.name : tr('sxRestName')}`;
      return <View key={i} style={{ flex: 1, minWidth: 0 }}>
        {onCell ? <Tappable dim="row" accessibilityRole="button" accessibilityLabel={label} onPress={() => onCell(i)} testID={`sx-wd-${i}`}>{cell}</Tappable>
          : <View accessible accessibilityLabel={label}>{cell}</View>}
      </View>;
    })}
  </View>;
}

/** Colours of the swipe actions (`.a-dup`, `.a-swap`, `.a-del`). */
export const swipeColors = (k: ReturnType<typeof useKit>) => ({ dup: mix(k.c['text-muted'], k.c.text, 0.85), swap: k.c.water, del: k.c.danger });
