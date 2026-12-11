import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from '@/components/icon';
import { KitText } from '@/components/themed-text';
import { SurfaceContext, alpha, mix, useKit } from '@/components/kit-style';
import { SheetHeader } from '@/components/sheet';
import { Tappable } from '@/components/tappable';
import { showToast } from '@/features/shell/toast';
import { tr, trCount } from '../workout/tr';
import type { SplitDef } from './model';
import type { SplitStore, SplitView, Undo } from './store';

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
  return names.length ? (m.length ? `${m.join(', ')} · ` : '') + trCount('sxEx', names.length) : tr('sxNoExercisesYet');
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

/** Run a change; a failed save says so instead of failing quietly. */
export function safely<T>(fn: () => T): T | undefined {
  try { return fn(); } catch { showToast(tr('trainingSaveError'), { color: 'warning' }); return undefined; }
}
/** A change's toast with Undo (`toast(msg, u)`). */
export const undoToast = (text: string, undo: Undo | undefined) =>
  showToast(text, { color: 'training', action: undo ? { label: tr('sxUndo'), onAction: () => {
    // Undo takes back this change only; when it has been changed again since, that newer change stays, and says so.
    if (safely(undo) === false) showToast(tr('saUndoStale'), { color: 'warning' });
  } } : undefined });

/** Colours of the swipe actions (`.a-dup`, `.a-swap`, `.a-del`). */
export const swipeColors = (k: ReturnType<typeof useKit>) => ({ dup: mix(k.c['text-muted'], k.c.text, 0.55), swap: k.c.water, del: k.c.danger });

/** A day's place in the order, or a moon for a rest day (`.num`). */
export function DayNum({ n, rest }: { n: number; rest?: boolean }) {
  const k = useKit();
  return <View style={{ width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: rest ? k.c['surface-2'] : alpha(k.c.training, 0.16) }}>
    {rest ? <Icon name="moon" size={17} color={k.c['text-muted']} /> : <KitText weight={700} size={14} color="training" numeric>{String(n)}</KitText>}
  </View>;
}

/** A row's two lines (`.tx .t` and `.s`), with an optional badge after the title. */
export function RowText({ title, sub, badge }: { title: string; sub?: string; badge?: string }) {
  const k = useKit();
  return <View style={{ flex: 1, minWidth: 0 }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
      <KitText weight={700} size={16} lineHeight={1.3} style={{ flexShrink: 1 }}>{title}</KitText>
      {badge ? <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: alpha(k.c.training, 0.16) }}>
        <KitText weight={700} size={11} color="training">{badge}</KitText>
      </View> : null}
    </View>
    {sub ? <KitText weight={500} size={13} lineHeight={1.35} color="text-muted" style={{ marginTop: 2 }}>{sub}</KitText> : null}
  </View>;
}

/** Monday to Sunday with what runs on each (`.week`): a day's name on a tinted cell, Rest on a plain one, today outlined. */
export function WeekStrip({ v, onCell, inSheet }: { v: Pick<SplitView, 'def' | 'days' | 'today'>; onCell?: (wd: number) => void; inSheet?: boolean }) {
  const k = useKit(), names = weekdayNames(), letters = 'MTWTFSS', today = weekdayOfToday(v.today);
  const plain = inSheet ? k.c.surface : k.c['surface-2'];
  return <View style={{ flexDirection: 'row', gap: 5 }}>
    {v.def.week.map((di, i) => {
      const d = di >= 0 ? v.days[di] : undefined, on = !!d && !d.rest, label = on ? d!.name : tr('sxRestName');
      const cell = <View style={{ minHeight: 66, borderRadius: 12, paddingVertical: 8, paddingHorizontal: 2, alignItems: 'center', gap: 3,
        backgroundColor: on ? alpha(k.c.training, 0.16) : plain, boxShadow: i === today ? `inset 0px 0px 0px 2px ${k.c.training}` : undefined }}>
        <KitText weight={700} size={13}>{letters[i]}</KitText>
        <KitText weight={700} size={11} lineHeight={1.15} color={on ? 'training' : 'text-muted'} style={{ textAlign: 'center' }}>{label}</KitText>
      </View>;
      return <View key={i} style={{ flex: 1, minWidth: 0 }}>
        {onCell ? <Tappable dim="row" accessibilityRole="button" accessibilityLabel={`${names[i]}, ${label}`} onPress={() => onCell(i)} testID={`sx-wd-${i}`}>{cell}</Tappable>
          : <View accessible accessibilityLabel={`${names[i]}, ${label}`}>{cell}</View>}
      </View>;
    })}
  </View>;
}

/** The mockup's buttons: `.pri` (accent) and `.sec` (a plain surface), 46 tall with a 14 radius. */
export function Btn({ label, onPress, kind = 'sec', icon, flex, bg, danger, testID, accessibilityLabel }: {
  label: string; onPress: () => void; kind?: 'pri' | 'sec'; icon?: IconName; flex?: number; bg?: string; danger?: boolean; testID?: string; accessibilityLabel?: string;
}) {
  const k = useKit(), pri = kind === 'pri';
  const ink = pri ? k.c['on-accent'] : danger ? k.c.danger : k.c.text;
  return <Tappable dim="fill" accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label} onPress={onPress} testID={testID}
    style={{ flex, minHeight: 46, paddingHorizontal: 16, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
      backgroundColor: pri ? k.c.training : bg ?? k.c.surface }}>
    {icon ? <Icon name={icon} size={18} color={ink} /> : null}
    <KitText weight={700} size={15.5} color={ink} style={{ textAlign: 'center', flexShrink: 1 }}>{label}</KitText>
  </Tappable>;
}

/** A section's heading row (`.shr .sh`): 20 pt heavy, 24 above. */
export function SecTitle({ title, right }: { title: string; right?: ReactNode }) {
  return <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 30, marginTop: 12, marginBottom: -2, marginHorizontal: 2 }}>
    <KitText weight={700} size={20} tracking={-0.01} accessibilityRole="header">{title}</KitText>
    {right}
  </View>;
}
/** Small muted text under a block (`.foot`, `.note`). */
export function Foot({ children, testID }: { children: string; testID?: string }) {
  return <KitText weight={500} size={13} lineHeight={1.4} color="text-muted" style={{ marginHorizontal: 4, marginTop: -2 }} testID={testID}>{children}</KitText>;
}
/** A group's small heading in a sheet (`.gh`). */
export function GroupHead({ children }: { children: string }) {
  return <KitText weight={700} size={13} color="text-muted" style={{ marginHorizontal: 4, marginTop: 6, marginBottom: -4 }}>{children}</KitText>;
}

/** A grouped list in a sheet (`.gl`). */
export function Gl({ children, testID }: { children: ReactNode; testID?: string }) {
  const k = useKit();
  return <View testID={testID} style={{ borderRadius: 16, overflow: 'hidden', backgroundColor: k.cardBg, boxShadow: k.cardEdge }}>{children}</View>;
}
/** One row of a grouped list (`.gr`, `.xr`): a title, a muted line, and a check, chevron or action on the right. */
export function Gr({ title, sub, icon, trail, danger, first, disabled, onPress, testID }: {
  title: string; sub?: string; icon?: IconName; trail?: 'check' | 'chevron-right' | 'swap' | 'plus' | null; danger?: boolean; first?: boolean; disabled?: boolean;
  onPress: () => void; testID?: string;
}) {
  const k = useKit(), ink = danger ? k.c.danger : k.c.text;
  return <Tappable dim="row" accessibilityRole="button" accessibilityLabel={sub ? `${title}, ${sub}` : title} accessibilityState={{ selected: trail === 'check', disabled }}
    disabled={disabled} onPress={onPress} testID={testID}
    style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, paddingVertical: 10, paddingHorizontal: 14, opacity: disabled ? 0.55 : 1 }}>
    {first ? null : <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 14, right: 0, height: 1, backgroundColor: k.c.hair }} />}
    {icon ? <Icon name={icon} size={20} color={danger ? k.c.danger : k.c['text-muted']} /> : null}
    <View style={{ flex: 1, minWidth: 0 }}>
      <KitText weight={700} size={16} color={ink}>{title}</KitText>
      {sub ? <KitText weight={500} size={13} color="text-muted" style={{ marginTop: 1 }}>{sub}</KitText> : null}
    </View>
    {trail ? <Icon name={trail} size={trail === 'chevron-right' ? 18 : 20} color={trail === 'chevron-right' ? k.c.ghost : k.c.training} /> : null}
  </Tappable>;
}

/** A short sheet as tall as what it holds (the day picker, a weekday, an exercise). */
export function FitSheet({ title, left, onLeft, right, onRight, children, testID }: {
  title?: string; left?: string | null; onLeft?: () => void; right?: string; onRight?: () => void; children: ReactNode; testID?: string;
}) {
  const k = useKit(), insets = useSafeAreaInsets();
  return <SurfaceContext.Provider value="sheet">
    <View testID={testID} style={{ flexShrink: 1, backgroundColor: k.sheetBg, paddingHorizontal: 16, paddingBottom: insets.bottom + 24, gap: 12 }}>
      <SheetHeader title={title} left={left ?? null} onLeft={onLeft} right={right ?? tr('sxDone')} onRight={onRight} />
      {children}
    </View>
  </SurfaceContext.Provider>;
}
