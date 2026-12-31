import { Children, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Platform, ScrollView, Share, TextInput, View, type GestureResponderEvent } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Circle, G, Line, Path } from 'react-native-svg';
import { SvgText } from '@/components/svg-text';
import { Chip, EmptyState, Icon, type IconName, KitText, List, ListRow, SegmentedControl, SheetHeader, Tappable, font, mix, useKit, useLayoutMotion } from '@/components/kit';
import { InlineTray, useInlineTray } from '@/components/inline-actions';
import { capitals } from '@/components/kit-style';
import { tokens } from '@/design/tokens';
import { showToast } from '@/features/shell/toast';
import { useClockUnit } from '@/features/settings/prefs';
import { actionSheet } from '@/features/settings/sheet-actions';
import { t } from '@/i18n/en';
import { fill } from '../tiles/ui';
import {
  addDays, convert, CONVERT_UNITS, dateOf, MAX_ON_HAND, fnum, h12, hax, IU_FOR, ITEM_TYPES, itemById, needsVitamin, NO_TIME, pretty, rById, rItems, rng, ROUTINE_COLORS, sameWord, shortDate, typeByName, UNITS,
  type ConvertUnit, type Item, type ItemKind, type ItemType, type RoutineColor, type RoutinesState, type Vitamin,
} from './model';
import { pickKey, splitPicks, type Picked } from './library';
import { closeRoutines, routinesRoutes, routinesTab } from './nav';
import { Blk, ClearPill, Cta, DoseCard, Gauge, Help, Lbx, Nudges, Readout, RtSheet, SheetTitle, TypeField, UnitSeg, useRt } from './route-parts';
import { useRoutines, type NewItem, type RoutinesStore } from './store';
import { routinesTabs, tabOf, typeIcon, typeLetter, typeName } from './type-tabs';

/* The four Routines sheets: Add item, Unit converter, Pause routine and New routine. */

/** Digits the On hand field takes: enough for MAX_ON_HAND. */
const HAND_DIGITS = String(MAX_ON_HAND).length;

/** The open Add item sheet takes a note from the converter it opened. */
let noteSink: ((note: string) => void) | null = null;

/** Width of a view once laid out. */
function useWidth() {
  const [w, setW] = useState(0);
  return [w, (e: { nativeEvent: { layout: { width: number } } }) => setW(e.nativeEvent.layout.width)] as const;
}

/** How far a finger moves sideways, in points, before it drags rather than taps or scrolls. */
const SLOP = 6;

/**
 * Touch handlers that report the x of a tap or a sideways drag, in the view's own points. Nothing is reported until the
 * finger lifts where it landed or moves sideways: a finger that lands here to scroll the sheet leaves the time alone, as
 * the scroll view then takes the touch away. A hook, so the handlers it is given (which may read refs) are known to run
 * on touches only, never while rendering.
 */
function usePressX(onX: (x: number, start: boolean) => void, onEnd?: () => void) {
  const touch = useRef<{ x: number; pageX: number; pageY: number; mode: 'wait' | 'drag' | 'scroll' } | null>(null);
  const end = () => { touch.current = null; onEnd?.(); };
  return {
    onStartShouldSetResponder: () => true, onMoveShouldSetResponder: () => true, onResponderTerminationRequest: () => false,
    onResponderGrant: (e: GestureResponderEvent) => { const n = e.nativeEvent; touch.current = { x: n.locationX, pageX: n.pageX, pageY: n.pageY, mode: 'wait' }; },
    onResponderMove: (e: GestureResponderEvent) => {
      const at = touch.current, n = e.nativeEvent;
      if (!at) return;
      if (at.mode === 'wait') {
        const dx = Math.abs(n.pageX - at.pageX), dy = Math.abs(n.pageY - at.pageY);
        if (Math.max(dx, dy) < SLOP) return;
        at.mode = dx >= dy ? 'drag' : 'scroll';
        if (at.mode === 'drag') onX(at.x, true);
      }
      if (at.mode === 'drag') onX(n.locationX, false);
    },
    onResponderRelease: () => { if (touch.current?.mode === 'wait') onX(touch.current.x, true); end(); },
    onResponderTerminate: end,
  };
}

/* ---------- Add item ---------- */

/** The Add item sheet's time arc: 300 x 122, 5 AM to 11 PM. */
const apt = (h: number): [number, number] => { const a = Math.PI * (1 - (h - 5) / 18); return [150 + 130 * Math.cos(a), 100 - 80 * Math.sin(a)]; };
const aseg = (a: number, b: number) => { const p = apt(a), q = apt(b); return `M${p[0].toFixed(1)} ${p[1].toFixed(1)} A130 80 0 0 1 ${q[0].toFixed(1)} ${q[1].toFixed(1)}`; };

/** Fills the sheet with an item as it is. A time shows only where it is not simply its first routine's start, or the time of an item that was never given one. */
function draftOf(s: RoutinesState, i: Item): NewItem {
  const start = i.routines.length ? rById(s, i.routines[0])?.from : NO_TIME;
  return { name: i.name, type: i.type, kind: i.kind, amt: i.amt, unit: i.unit, routines: [...i.routines], time: i.h !== start ? i.h : null,
    hand: i.left != null ? String(Math.floor(i.left)) : '', mixed: i.mixed ?? '', note: i.note ?? null };
}

/** Add item, or with `edit` the same sheet filled with an item: Save changes it, and Remove item takes it away. */
export function AddItem({ store, type, routine, edit }: { store: RoutinesStore; type?: string; routine?: string; edit?: string }) {
  const { s } = useRoutines(store), [was] = useState(() => (edit ? itemById(s, edit) ?? undefined : undefined));
  if (edit && !was) return <RtSheet testID="routines-edit-gone" header={<SheetTitle title={t('routinesEditItem')} onClose={closeRoutines} />}>
    <EmptyState icon="routines" color="sleep" title={t('routinesItemGone')} />
  </RtSheet>;
  return <ItemSheet store={store} type={type} routine={routine} was={was} />;
}

function ItemSheet({ store, type, routine, was }: { store: RoutinesStore; type?: string; routine?: string; /** The item being changed, as it was when the sheet opened. */ was?: Item }) {
  const k = useKit(), c = k.c, rt = useRt(), { s } = useRoutines(store), c24 = useClockUnit() === '24';
  const pre = (ITEM_TYPES as readonly string[]).includes(type ?? '') || s.types?.some(ty => ty.id === type) ? (type as ItemType) : '';
  const [d, setD] = useState<NewItem>(() => (was ? draftOf(s, was) : {
    name: '', type: pre, kind: pre === 'Peptide' || pre === 'Supplement' || pre === 'Medication' ? 'dose' : 'check', amt: null, unit: '',
    routines: routine && rById(s, routine) ? [routine] : [], time: null, hand: '', mixed: '', note: null,
  }));
  const set = (p: Partial<NewItem>) => setD(x => ({ ...x, ...p }));
  // Names typed under New type here. They become types when the item that has them is saved.
  const [fresh, setFresh] = useState<string[]>([]), typing = useInlineTray<'type'>(), glide = useLayoutMotion();
  const toggleTyping = () => { glide(); typing.toggle('type'); };
  const addType = (name: string) => {
    const same = typeByName(s, name), word = fresh.find(x => sameWord(x, name));
    glide(); typing.close();
    if (same) { set({ type: same, newType: undefined }); return; }
    if (!word) setFresh(xs => [...xs, name]);
    set({ type: '', newType: word ?? name });
  };
  useEffect(() => { noteSink = note => setD(x => ({ ...x, note })); return () => { noteSink = null; }; }, []);
  const [w, onW] = useWidth(), [aw, onAw] = useWidth();
  const dose = d.kind === 'dose', RL = s.routines;
  const picked = RL.filter(r => d.routines.includes(r.id));
  const setFromX = (x: number) => {
    if (aw <= 0) return;
    const vx = (x / aw) * 300, cc = Math.max(-1, Math.min(1, (vx - 150) / 130));
    const hv = Math.round((5 + 18 * (1 - Math.acos(cc) / Math.PI)) * 12) / 12;
    set({ time: Math.max(5, Math.min(23, hv)) });
  };
  let big: string, sm: string;
  if (d.time != null) {
    const inr = RL.find(r => d.time! >= r.from && d.time! <= r.to);
    big = h12(d.time, c24); sm = inr ? fill(t('routinesInName'), { name: inr.name }) : t('routinesOwnTime');
  } else if (picked.length === 1) { big = picked[0].name; sm = fill(t('routinesAtStart'), { time: h12(picked[0].from, c24) }); }
  else if (picked.length > 1) { big = fill(t('routinesNRoutines'), { n: picked.length }); sm = t('routinesEachStart'); }
  else { big = t('routinesNoRoutine'); sm = t('routinesPickBelow'); }
  const summary = d.amt != null && d.unit ? fill(t('routinesLogsEach'), { amt: pretty(d.amt), unit: d.unit }) : d.amt != null ? t('routinesPickUnit') : t('routinesTypeAmount');

  const save = () => {
    const ok = d.name.trim() && (!dose || (d.amt != null && d.unit));
    if (!ok) { showToast(dose ? t('routinesNeedDose') : t('routinesNeedName'), { color: 'warning' }); return; }
    if (was) {
      const tab = tabOf(was.type);
      // A count left as it was follows what was ticked off meanwhile, on this phone or another.
      const cur = itemById(store.read(), was.id), hand = cur && d.hand === draftOf(s, was).hand ? draftOf(s, cur).hand : d.hand;
      store.updateItem(was.id, { ...d, hand });
      const now = store.read(), item = itemById(now, was.id);
      // Its type's tab went with it: follow the item to the tab it is on now.
      if (item && routinesTab.get() === tab && !routinesTabs(now).includes(tab)) routinesTab.set(tabOf(item.type));
      closeRoutines();
      showToast(t('routinesEditedItem'), { color: 'sleep' });
      return;
    }
    const { undo } = store.addItem(d);
    closeRoutines();
    showToast(t('routinesItemAdded'), { color: 'sleep', action: { label: t('routinesUndo'), onAction: undo } });
  };
  const remove = () => {
    if (!was) return;
    const { name } = was;
    actionSheet({ title: fill(t('routinesRemoveQ'), { name }), message: t('routinesRemoveMsg'), acts: [{ label: t('routinesRemoveItem'), destructive: true, onPress: () => {
      const undo = store.removeItem(was.id);
      closeRoutines();
      showToast(fill(t('routinesItemRemoved'), { name }), { action: { label: t('routinesUndo'), onAction: undo } });
    } }] });
  };
  const pressAdd = usePressX(x => setFromX(x));
  const arcH = (aw * 122) / 300;
  const lbl = { fill: c['text-muted'], fontFamily: tokens.font.bodyStrong } as const;

  return <RtSheet testID={was ? 'routines-edit-item' : 'routines-add-item'} header={<SheetTitle title={t(was ? 'routinesEditItem' : 'routinesAddItem')} onClose={closeRoutines} />}>
    <Blk>
      <Lbx>{t('routinesName')}</Lbx>
      <TextInput testID="routines-add-name" accessibilityLabel={t('routinesName')} value={d.name} onChangeText={v => set({ name: v })} maxLength={80}
        placeholder={t('routinesWhatIsIt')} placeholderTextColor={c.ghost ?? c['text-muted']} autoComplete="off" selectionColor={c.accent} cursorColor={c.accent}
        style={[font(700, 26, undefined, -0.03), { color: c.text, borderBottomWidth: 2, borderBottomColor: c['hair-2'], paddingTop: 2, paddingBottom: 6, paddingHorizontal: 0 }]} />
    </Blk>
    {was ? null : <WellRow icon="bookmark" title={t('routinesFromLibrary')} sub={t('routinesLibrarySub')} testID="routines-add-library"
      onPress={() => routinesRoutes.pick({ kind: 'one', done: (name, picked) => set({ name, type: picked, newType: undefined }) })} />}
    <Blk>
      <Lbx right={t('routinesOptional')}>{t('routinesType')}</Lbx>
      <View>
        <TypeGrid>
          {ITEM_TYPES.map(ty => <TypeCircle key={ty} label={typeName(ty)} icon={typeIcon(ty)} on={!d.newType && d.type === ty} onPress={() => set({ type: !d.newType && d.type === ty ? '' : ty, newType: undefined })} />)}
          {(s.types ?? []).filter(ty => ty.id === d.type || s.items.some(i => i.type === ty.id)).map(ty => <TypeCircle key={ty.id} own label={ty.name} on={!d.newType && d.type === ty.id}
            onPress={() => set({ type: !d.newType && d.type === ty.id ? '' : ty.id, newType: undefined })} />)}
          {fresh.map(name => <TypeCircle key={`new:${name}`} own label={name} on={d.newType === name} onPress={() => set({ type: '', newType: d.newType === name ? undefined : name })} />)}
          <NewTypeCircle open={typing.isOpen('type')} onPress={toggleTyping} />
        </TypeGrid>
        <InlineTray open={typing.isOpen('type')} testID="routines-new-type">
          <View style={{ paddingTop: 16, gap: 8 }}>
            <TypeField testID="routines-type-name" label={t('routinesAdd')} onSave={addType} />
            <Help>{t('routinesNewTypeHelp')}</Help>
          </View>
        </InlineTray>
      </View>
    </Blk>
    <Blk>
      <Lbx>{t('routinesLogAs')}</Lbx>
      <View accessibilityRole="radiogroup" accessibilityLabel={t('routinesLogAs')} style={{ flexDirection: 'row', gap: 8 }}>
        {([['check', 'rt-checkc', t('routinesCheck'), t('routinesCheckSub')], ['dose', 'rt-vial', t('routinesDose'), t('routinesDoseSub')]] as [ItemKind, IconName, string, string][]).map(([kind, icon, title, sub]) => {
          const on = d.kind === kind;
          return <Tappable key={kind} dim="fill" accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={`${title}. ${sub}`} onPress={() => set({ kind })}
            style={{ flex: 1, borderRadius: 20, padding: 12, gap: 6, backgroundColor: on ? c.accent : rt.raised, boxShadow: on ? undefined : rt.edge }}>
            <Icon name={icon} size={22} color={on ? rt.ink : c.text} />
            <KitText weight={700} size={17} color={on ? rt.ink : 'text'}>{title}</KitText>
            <KitText weight={500} size={12} lineHeight={1.35} color={on ? rt.inkm : 'text-muted'}>{sub}</KitText>
          </Tappable>;
        })}
      </View>
    </Blk>
    {dose ? <View style={{ gap: 16 }}>
      <View onLayout={onW}>
        <DoseCard color={c.accent} label={t('routinesAmount')} right={<ClearPill label={t('routinesClearAmount')} disabled={d.amt == null} onPress={() => set({ amt: null })} />}>
          <Readout testID="routines-add-amount" label={t('routinesAmount')} value={d.amt} unit={d.unit || null} onChange={amt => set({ amt })} />
          <UnitSeg units={UNITS} value={d.unit as (typeof UNITS)[number] | ''} onChange={unit => set({ unit })} label={t('routinesUnit')} cardColor={c.accent} />
          <Nudges caps value={d.amt} onChange={amt => set({ amt })} cardColor={c.accent} />
          <Gauge value={d.amt} width={Math.max(0, w - 28)} />
          <KitText weight={d.amt != null && d.unit ? 700 : 600} size={13} color={d.amt != null && d.unit ? rt.ink : rt.inkm} accessibilityLiveRegion="polite">{summary}</KitText>
        </DoseCard>
      </View>
      <Help>{t('routinesDoseHelp')}</Help>
      <WellRow icon="rt-calc" title={t('routinesUnitConverter')} sub={d.note ? d.note : t('routinesConvSub')}
        onPress={() => routinesRoutes.converter({ from: 'add-item', amt: d.amt != null ? String(d.amt) : undefined, unit: d.unit || undefined })} />
    </View> : null}
    <Blk>
      <Lbx>{t('routinesRoutinesAndTime')}</Lbx>
      <View style={{ backgroundColor: rt.well, borderRadius: 22, paddingTop: 10, paddingHorizontal: 8, paddingBottom: 12, gap: 10, boxShadow: rt.edge }}>
        <View onLayout={onAw} accessible accessibilityRole="adjustable" accessibilityLabel={t('routinesArcLabel')}
          accessibilityValue={{ text: d.time != null ? h12(d.time, c24) : t('routinesRoutineStart') }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={e => { const v = d.time ?? 7; set({ time: e.nativeEvent.actionName === 'increment' ? Math.min(23, v + 0.25) : Math.max(5, v - 0.25) }); }}
          {...pressAdd} style={{ height: arcH || 1 }}>
          {aw > 0 ? <Svg width={aw} height={arcH} viewBox="0 0 300 122" pointerEvents="none">
            <Path d="M20 100 A130 80 0 0 1 280 100" fill="none" stroke={c['hair-2']} strokeWidth={2} strokeDasharray="1 6" strokeLinecap="round" />
            {RL.map(r => { const on = d.routines.includes(r.id); return <Path key={r.id} d={aseg(r.from, Math.min(23, r.to))} fill="none" stroke={c[r.color]} strokeLinecap="round" strokeWidth={on ? 9 : 4} opacity={on ? 1 : 0.4} />; })}
            {d.time != null ? (() => { const q = apt(d.time); return <>
              <Line x1={q[0]} y1={100} x2={q[0]} y2={q[1]} stroke={c.text} strokeWidth={1.4} strokeDasharray="2 3" />
              <Circle cx={q[0]} cy={q[1]} r={8} fill="#FFFDF2" stroke="#141414" strokeWidth={3} />
            </>; })() : null}
            <Line x1={10} y1={100} x2={290} y2={100} stroke={c['text-muted']} strokeWidth={1.3} />
            {[[20, 5], [85, 11], [150, 14], [215, 17], [280, 23]].map(([x, h]) => <SvgText key={h} x={x} y={116} textAnchor="middle" fontSize={11} {...lbl}>{hax(h, c24)}</SvgText>)}
            <SvgText x={150} y={84} textAnchor="middle" fill={c['text-muted']} fontFamily={tokens.font.bodyStrong} fontSize={11}>{sm}</SvgText>
          </Svg> : null}
          {aw > 0 ? <ArcNumber size={21} baseline={66} scale={aw / 300}>{big}</ArcNumber> : null}
        </View>
        <View accessibilityRole="none" accessibilityLabel={t('routinesTitle')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 4 }}>
          {RL.map(r => {
            const on = d.routines.includes(r.id);
            return <Tappable key={r.id} dim="fill" accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={r.name}
              onPress={() => set({ routines: on ? d.routines.filter(x => x !== r.id) : [...d.routines, r.id] })}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 38, borderWidth: 1.5, borderColor: on ? c.text : c['hair-2'], borderRadius: 999, paddingLeft: 9, paddingRight: 12 }}>
              <View style={{ width: 16, height: 16, borderRadius: 8, borderWidth: 1.6, borderColor: on ? 'transparent' : c['hair-2'], alignItems: 'center', justifyContent: 'center' }}>
                <View style={{ width: on ? 16 : 6, height: on ? 16 : 6, borderRadius: 8, backgroundColor: c[r.color] }} />
              </View>
              <KitText weight={600} size={13.5} color={on ? 'text' : 'text-muted'}>{r.name}</KitText>
            </Tappable>;
          })}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4 }}>
          <KitText weight={600} size={13} color="text-muted">{t('routinesTime')}</KitText>
          <KitText weight={d.time != null ? 700 : 500} size={13} numeric color={d.time != null ? 'text' : (c.ghost ? 'ghost' : 'text-muted')}>{d.time != null ? h12(d.time, c24) : t('routinesRoutineStart')}</KitText>
          {d.time != null ? <Tappable dim="fill" accessibilityRole="button" accessibilityLabel={t('routinesClearTime')} onPress={() => set({ time: null })} hitSlop={{ top: 9, bottom: 9, left: 4, right: 4 }}
            style={{ marginLeft: 'auto', borderWidth: 1, borderColor: c['hair-2'], borderRadius: 999, paddingVertical: 4, paddingHorizontal: 11 }}>
            <KitText weight={600} size={12.5} color="text-muted">{t('routinesClear')}</KitText>
          </Tappable> : null}
        </View>
      </View>
      <Help>{d.type || d.newType ? t('routinesHelpTyped') : t('routinesHelpMulti')}</Help>
    </Blk>
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <MiniField label={t('routinesOnHand')} placeholder={t('routinesHiddenPh')} value={d.hand} numeric maxLength={HAND_DIGITS}
          onChange={v => { const n = v.replace(/\D/g, ''); set({ hand: n && Number(n) > MAX_ON_HAND ? String(MAX_ON_HAND) : n }); }} />
        {dose ? <MiniField label={t('routinesMixedOn')} placeholder={t('routinesNotMixed')} value={d.mixed} onChange={v => set({ mixed: v })} /> : null}
      </View>
      <Help>{dose ? t('routinesHelpDose') : t('routinesHelpCheck')}</Help>
    </View>
    <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
      <Icon name="info" size={16} color={c['text-muted']} />
      <KitText weight={500} size={12.5} color="text-muted" style={{ flex: 1 }}>{t('routinesCustomItem')}</KitText>
    </View>
    <Cta testID="routines-add-save" label={t(was ? 'routinesSave' : 'routinesAddItem')} onPress={save} />
    {was ? <Tappable dim="text" testID="routines-remove-item" accessibilityRole="button" accessibilityLabel={t('routinesRemoveItem')} onPress={remove}
      style={{ alignSelf: 'center', minHeight: 44, paddingHorizontal: 18, justifyContent: 'center' }}>
      <KitText weight={600} size={15} color="danger">{t('routinesRemoveItem')}</KitText>
    </Tappable> : null}
  </RtSheet>;
}

/** A row on the well that opens another sheet (`.rt-calc`): an icon, a title with a line under it, and a chevron. */
function WellRow({ icon, title, sub, onPress, testID }: { icon: IconName; title: string; sub: string; onPress: () => void; testID?: string }) {
  const c = useKit().c, rt = useRt();
  return <Tappable dim="fill" testID={testID} accessibilityRole="button" accessibilityLabel={title} accessibilityHint={sub} onPress={onPress}
    style={{ backgroundColor: rt.well, borderRadius: 16, paddingVertical: 12, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, boxShadow: rt.edge }}>
    <Icon name={icon} size={20} color={c.sleep} />
    <View style={{ flex: 1, gap: 1 }}>
      <KitText weight={700} size={14}>{title}</KitText>
      <KitText weight={600} size={12} color="text-muted">{sub}</KitText>
    </View>
    <Icon name="chevron-right" size={16} color={c['text-muted']} />
  </Tappable>;
}

/** Circles in a row of six in the design. */
const TYPE_COLUMNS = 6;
/** The type circles, six to a row (`.rt-types`): the app's own, the person's own, then New type. */
function TypeGrid({ children }: { children: ReactNode }) {
  const cells = Children.toArray(children), rows: ReactNode[][] = [];
  for (let i = 0; i < cells.length; i += TYPE_COLUMNS) rows.push(cells.slice(i, i + TYPE_COLUMNS));
  return <View accessibilityRole="radiogroup" accessibilityLabel={t('routinesType')} style={{ gap: 12 }}>
    {rows.map((row, i) => <View key={i} style={{ flexDirection: 'row', gap: 2 }}>
      {row}
      {Array.from({ length: TYPE_COLUMNS - row.length }, (_, j) => <View key={`space${j}`} style={{ flex: 1 }} />)}
    </View>)}
  </View>;
}
/** One type: its icon, or a type of the person's own by its first letter. */
function TypeCircle({ label, icon, own, on, onPress }: { label: string; icon?: IconName; own?: boolean; on: boolean; onPress: () => void }) {
  const c = useKit().c, rt = useRt(), ink = on ? rt.ink : c['text-muted'];
  return <Tappable dim="fill" accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={label} onPress={onPress} style={{ flex: 1, minWidth: 0, alignItems: 'center', gap: 6 }}>
    <View style={{ width: 44, height: 44, borderRadius: 22, borderWidth: 1.5, borderColor: on ? c.sleep : c['hair-2'], backgroundColor: on ? c.sleep : 'transparent',
      alignItems: 'center', justifyContent: 'center', boxShadow: on ? 'inset 0 -3px 0 rgba(20,20,20,0.12)' : undefined }}>
      {icon ? <Icon name={icon} size={20} color={ink} /> : <KitText weight={700} size={17} color={ink}>{typeLetter(label)}</KitText>}
    </View>
    {/* As `.rt-type`, one of the app's names may run wider than its column ("Supplement"): it sits centred in a box wider than the column. A name the person typed wraps inside it. */}
    <View style={{ width: own ? '100%' : 80, alignSelf: 'center', alignItems: 'center' }}>
      <KitText weight={600} size={11} lineHeight={1.2} color={on ? 'text' : 'text-muted'} numberOfLines={own ? undefined : 1} style={{ textAlign: 'center', width: own ? '100%' : 80 }}>{label}</KitText>
    </View>
  </Tappable>;
}
/** New type, last in the row: its plus turns into a close mark while the name field under the circles is open. */
function NewTypeCircle({ open, onPress }: { open: boolean; onPress: () => void }) {
  const k = useKit(), c = k.c, turn = useSharedValue(0);
  useEffect(() => { turn.set(k.reduceMotion ? (open ? 45 : 0) : withTiming(open ? 45 : 0, { duration: 320, easing: Easing.bezier(0.2, 0.8, 0.2, 1) })); }, [open, k.reduceMotion, turn]);
  const spin = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.get()}deg` }] }));
  return <Tappable dim="fill" testID="routines-new-type-button" accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={t('routinesNewType')} onPress={onPress} style={{ flex: 1, minWidth: 0, alignItems: 'center', gap: 6 }}>
    <View style={{ width: 44, height: 44, borderRadius: 22, borderWidth: 1.5, borderStyle: 'dashed', borderColor: c['hair-2'], alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={spin}><Icon name="plus" size={20} color={open ? c.text : c['text-muted']} /></Animated.View>
    </View>
    <KitText weight={600} size={11} lineHeight={1.2} color={open ? 'text' : 'text-muted'} numberOfLines={1} style={{ textAlign: 'center' }}>{t('routinesNewType')}</KitText>
  </Tappable>;
}

/** A small labelled field on the well (`.rt-mini`). */
function MiniField({ label, placeholder, value, onChange, numeric, maxLength }: {
  label: string; placeholder: string; value: string; onChange: (v: string) => void; numeric?: boolean; maxLength?: number;
}) {
  const k = useKit(), rt = useRt();
  return <View style={{ flex: 1, backgroundColor: rt.well, borderRadius: 16, paddingVertical: 9, paddingHorizontal: 12, gap: 2, minHeight: 56, boxShadow: rt.edge }}>
    <KitText weight={600} size={11} color="text-muted">{label}</KitText>
    <TextInput accessibilityLabel={label} value={value} onChangeText={onChange} placeholder={placeholder} autoComplete="off" maxLength={maxLength}
      keyboardType={numeric ? 'number-pad' : 'default'} inputMode={numeric ? 'numeric' : 'text'}
      placeholderTextColor={k.c.ghost ?? k.c['text-muted']} selectionColor={k.c.accent} cursorColor={k.c.accent}
      style={[font(600, 15), { color: k.c.text, padding: 0, fontVariant: ['tabular-nums'] }]} />
  </View>;
}

/* ---------- Unit converter ---------- */

export function Converter({ from, amt, unit }: { from?: string; amt?: string; unit?: string }) {
  const k = useKit(), c = k.c, rt = useRt(), fromAI = from === 'add-item';
  const [C, setC] = useState(() => {
    const f: ConvertUnit = (CONVERT_UNITS as readonly string[]).includes(unit ?? '') ? (unit as ConvertUnit) : 'mcg';
    const a = amt != null && amt !== '' && Number.isFinite(Number(amt)) ? Number(amt) : 250;
    return { amt: a as number | null, from: f, to: (f === 'mg' || f === 'IU' ? 'mcg' : f === 'mL' ? 'mL' : 'mg') as ConvertUnit, vit: 'd3' as Vitamin };
  });
  const set = (p: Partial<typeof C>) => setC(x => ({ ...x, ...p }));
  const r = convert(C), iu = needsVitamin(C.from, C.to);
  const lad: ConvertUnit[] = C.from === 'mL' || C.to === 'mL' ? ['mL'] : ['mcg', 'mg', ...(iu || C.from === 'IU' ? ['IU' as const] : [])];
  const result = r.ok && r.v != null ? `${fnum(r.v)} ${C.to}` : '';
  const copy = async () => {
    if (!r.ok) { showToast(t('routinesNothingToCopy'), { color: 'warning' }); return; }
    const nav = (globalThis as { navigator?: { clipboard?: { writeText(s: string): Promise<void> } } }).navigator;
    if (Platform.OS === 'web' && nav?.clipboard) { await nav.clipboard.writeText(result); showToast(fill(t('routinesCopied'), { v: result }), { color: 'sleep' }); return; }
    await Share.share({ message: result });
  };
  const saveNote = () => {
    if (!r.ok || r.v == null || C.amt == null) { showToast(t('routinesNeedUnits'), { color: 'warning' }); return; }
    noteSink?.(`${fnum(C.amt)} ${C.from} = ${fnum(r.v)} ${C.to}`);
    closeRoutines();
    showToast(t('routinesNoteSaved'), { color: 'sleep' });
  };
  return <RtSheet testID="routines-converter" header={<SheetTitle title={t('routinesUnitConverter')} size={22} onClose={closeRoutines}
    back={fromAI ? t('routinesAddItem') : undefined} top />}>
    <Help>{t('routinesConvHelp')}</Help>
    <DoseCard small color={c.sleep} label={t('routinesAmount')} right={<ClearPill label={t('routinesClearAmount')} disabled={C.amt == null} onPress={() => set({ amt: null })} />}>
      <Readout small testID="routines-conv-amount" label={t('routinesAmount')} value={C.amt} unit={C.from} onChange={a => set({ amt: a })} />
      <UnitSeg units={CONVERT_UNITS} value={C.from} onChange={u => set({ from: u })} label={t('routinesFromUnit')} cardColor={c.sleep} />
      <Nudges value={C.amt} onChange={a => set({ amt: a })} cardColor={c.sleep} />
    </DoseCard>
    <DoseCard small color={c.accent} label={t('routinesConvertTo')}>
      <UnitSeg units={CONVERT_UNITS} value={C.to} onChange={u => set({ to: u })} label={t('routinesToUnit')} cardColor={c.accent} />
      {iu ? <View style={{ gap: 6 }}>
        <KitText weight={700} size={11} tracking={0.14} color={rt.inkm} style={capitals}>{t('routinesIuFor')}</KitText>
        <View accessibilityRole="radiogroup" accessibilityLabel={t('routinesIuForLabel')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {(Object.keys(IU_FOR) as Vitamin[]).map(v => { const on = C.vit === v; return <Tappable key={v} dim="fill" accessibilityRole="radio" accessibilityState={{ selected: on }}
            accessibilityLabel={IU_FOR[v].n} onPress={() => set({ vit: v })}
            style={{ minHeight: 36, paddingHorizontal: 12, borderRadius: 999, justifyContent: 'center', backgroundColor: on ? rt.ink : rt.glass }}>
            <KitText weight={600} size={13} color={on ? (k.dark ? '#ffffff' : c.accent) : rt.ink}>{IU_FOR[v].n}</KitText>
          </Tappable>; })}
        </View>
      </View> : null}
    </DoseCard>
    <View accessibilityLiveRegion="polite" style={{ backgroundColor: rt.well, borderRadius: 22, padding: 14, gap: 12, boxShadow: rt.edge }}>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
          <KitText weight={700} size={11} tracking={0.14} color="text-muted" style={capitals}>{t('routinesConverted')}</KitText>
          <KitText testID="routines-conv-result" weight={700} size={30} tracking={-0.03} numeric numberOfLines={1} color={r.ok ? 'text' : 'ghost'}>
            {r.ok && r.v != null ? fnum(r.v) : '–'}{r.ok ? <KitText weight={600} size={15} tracking={0} color="text-muted">{` ${C.to}`}</KitText> : null}
          </KitText>
        </View>
        <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
          <KitText weight={700} size={11} tracking={0.14} color="text-muted" style={capitals}>{t('routinesRate')}</KitText>
          <KitText weight={700} size={17} tracking={-0.01} numeric numberOfLines={1} color={r.ok ? 'text' : 'ghost'} style={{ paddingTop: 12.5 }}>{r.ok ? r.rate : '–'}</KitText>
        </View>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        {lad.map((u, i) => {
          const f = u === C.from, to = u === C.to && C.to !== C.from;
          return <View key={u} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {i ? <KitText weight={600} size={11} color="text-muted">{u === 'mg' ? '× 1,000' : u === 'IU' ? '⇄' : ''}</KitText> : null}
            <View style={{ paddingVertical: 5, paddingHorizontal: 10, borderRadius: 999, borderWidth: 1.5, borderColor: to ? c.accent : f ? c.sleep : c['hair-2'], backgroundColor: to ? c.accent : 'transparent' }}>
              <KitText weight={700} size={12} color={to ? c['on-accent'] : f ? c.sleep : 'text-muted'}>{u}</KitText>
            </View>
          </View>;
        })}
      </View>
      <View style={{ gap: 3, borderTopWidth: 1, borderTopColor: c.hair, paddingTop: 10 }}>
        {r.detail ? <KitText weight={500} size={12.5} lineHeight={1.4} color="text-muted">{r.detail}</KitText> : null}
        {r.lines.map(l => <KitText key={l} weight={500} size={12.5} lineHeight={1.4} numeric>{l}</KitText>)}
      </View>
      <KitText weight={700} size={12.5} color="text-muted">{t('routinesConvNote')}</KitText>
    </View>
    {fromAI ? <>
      <Cta label={t('routinesSaveNote')} onPress={saveNote} />
      <Help style={{ marginTop: -8 }}>{t('routinesSaveNoteHelp')}</Help>
    </> : <Cta label={t('routinesCopyResult')} onPress={() => { void copy(); }} />}
  </RtSheet>;
}

/* ---------- Pause routine ---------- */

const WHY = [t('routinesWhyTravel'), t('routinesWhyBreak'), t('routinesWhyUnwell')];
const UNTIL: [number, string][] = [[3, t('routines3Days')], [7, t('routines1Week')], [14, t('routines2Weeks')]];

export function PauseRoutine({ store, routine }: { store: RoutinesStore; routine?: string }) {
  const k = useKit(), c = k.c, rt = useRt(), { s, n } = useRoutines(store);
  const [rid, setRid] = useState(() => (routine && rById(s, routine) ? routine : (rById(s, 'night') ? 'night' : s.routines[0]?.id ?? '')));
  const [why, setWhy] = useState<string | null>(WHY[0]), [days, setDays] = useState(7), [remind, setRemind] = useState(true);
  const strip = useRef<ComponentRef<typeof ScrollView>>(null);
  const r = rById(s, rid);
  const back = addDays(n.day, days), backLabel = shortDate(back);
  const [stripW, setStripW] = useState(0), placed = useRef(false);
  useEffect(() => {
    // Like the mockup's scrollIntoView: the chosen day moves to the middle, and the strip opens unscrolled while it fits.
    if (!stripW) return;
    const fits = 16 + days * 54 - 6 <= stripW, wasPlaced = placed.current;
    placed.current = true;
    if (!wasPlaced && fits) return;
    strip.current?.scrollTo({ x: Math.max(0, 16 + (days - 1) * 54 + 24 - stripW / 2), animated: wasPlaced });
  }, [days, stripW]);
  if (!r) return null;
  const go = () => {
    const undo = store.pause(r.id, back, why);
    closeRoutines();
    showToast(fill(t('routinesPausedToast'), { name: r.name, date: backLabel }), { color: 'sleep', action: { label: t('routinesUndo'), onAction: undo } });
  };
  const nItems = rItems(s, r.id, n, true).length;
  return <RtSheet testID="routines-pause" header={<SheetHeader title={t('routinesPauseRoutine')} left={t('routinesCancel')} onLeft={closeRoutines} right={t('routinesPause')} onRight={go} />}>
    <Help size={14} style={{ marginTop: -6 }}>{t('routinesPauseIntro')}</Help>
    <Blk>
      <Lbx>{t('routinesRoutineWord')}</Lbx>
      <SegmentedControl label={t('routinesRoutineToPause')} options={s.routines.map(x => ({ value: x.id, label: x.name }))} value={r.id} onChange={setRid} />
    </Blk>
    <Blk>
      <Lbx right={t('routinesOptional')}>{t('routinesWhy')}</Lbx>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {WHY.map(w => <Chip key={w} label={w} color="sleep" selected={why === w} onPress={() => setWhy(why === w ? null : w)} />)}
      </View>
    </Blk>
    <Blk>
      <Lbx>{t('routinesUntil')}</Lbx>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {UNTIL.map(([d, l]) => <Chip key={d} label={l} color="sleep" selected={days === d} onPress={() => setDays(d)} />)}
      </View>
      <ScrollView ref={strip} horizontal showsHorizontalScrollIndicator={false} accessibilityLabel={t('routinesPickBack')} onLayout={e => setStripW(e.nativeEvent.layout.width)}
        style={{ marginHorizontal: -16, flexGrow: 0 }} contentContainerStyle={{ gap: 6, paddingHorizontal: 16, paddingVertical: 2 }}>
        {Array.from({ length: 14 }, (_, i) => {
          const d = i + 1, day = addDays(n.day, d), on = d === days, inside = d < days, dt = dateOf(day);
          return <Tappable key={d} dim="fill" accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={fill(t('routinesBackOnDay'), { date: shortDate(day) })}
            onPress={() => setDays(d)} style={{ width: 48, minHeight: 62, borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 2,
              backgroundColor: on ? c.sleep : inside ? mix(c.sleep, rt.raised, 0.22) : rt.raised, boxShadow: on ? undefined : `0 0 0 1px ${c.hair}` }}>
            <KitText weight={700} size={10.5} tracking={0.06} color={on ? rt.inkm : 'text-muted'} style={capitals}>{dt.toLocaleDateString('en-US', { weekday: 'short' })}</KitText>
            <KitText weight={700} size={18} numeric color={on ? rt.ink : 'text'}>{String(dt.getDate())}</KitText>
          </Tappable>;
        })}
      </ScrollView>
    </Blk>
    <View style={{ backgroundColor: rt.well, borderRadius: 18, paddingVertical: 12, paddingHorizontal: 14, flexDirection: 'row', gap: 12, alignItems: 'center', boxShadow: `0 0 0 1px ${c.hair}` }}>
      <View style={{ width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: mix(c.sleep, 'transparent', 0.16) }}>
        <Icon name="pause" size={18} color={c.sleep} />
      </View>
      <KitText weight={500} size={14} lineHeight={1.4} style={{ flex: 1 }}>
        <KitText weight={700} size={14}>{fill(t('routinesPausesTonight'), { name: r.name })}</KitText>{fill(t('routinesBackOnRest'), { date: backLabel, n: nItems })}
      </KitText>
    </View>
    <List>
      <ListRow title={t('routinesRemOff')} sub={t('routinesRemOffSub')} toggle={remind} onToggle={setRemind} />
    </List>
    <Cta testID="routines-pause-go" label={fill(t('routinesPauseUntil'), { name: r.name, date: backLabel })} color={c.sleep} ink={rt.ink} onPress={go} />
  </RtSheet>;
}

/* ---------- New routine ---------- */

/** The New routine arc: 260 x 132, 5 AM to 11 PM. */
const P2 = (h: number): [number, number] => { const x = 16 + ((h - 5) * 228) / 18, d = (x - 130) / 114; return [x, 112 - 84 * Math.sqrt(Math.max(0, 1 - d * d))]; };
const nseg = (a: number, b: number) => { const p = P2(a), q = P2(b); return `M${p[0].toFixed(1)} ${p[1].toFixed(1)} A114 84 0 0 1 ${q[0].toFixed(1)} ${q[1].toFixed(1)}`; };
const DAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const DAY_NAMES = [t('routinesMonday'), t('routinesTuesday'), t('routinesWednesday'), t('routinesThursday'), t('routinesFriday'), t('routinesSaturday'), t('routinesSunday')];
const COLOR_NAME: Record<RoutineColor, string> = { warning: t('routinesColAmber'), sleep: t('routinesColViolet'), recovery: t('routinesColMint'), food: t('routinesColGold'), training: t('routinesColCoral') };

export function NewRoutine({ store }: { store: RoutinesStore }) {
  const k = useKit(), c = k.c, rt = useRt(), { s } = useRoutines(store), c24 = useClockUnit() === '24';
  const dragCaps = t('routinesDragEither').toUpperCase(); // SVG text has no text transform.
  const [name, setName] = useState(''), [from, setFrom] = useState(15), [to, setTo] = useState(17);
  const [days, setDays] = useState([1, 1, 1, 1, 1, 0, 0]), [color, setColor] = useState<RoutineColor>('food'), [picked, setPicked] = useState<Picked[]>([]);
  const [aw, onAw] = useWidth(), drag = useRef<'from' | 'to' | null>(null);
  const pickFrom = (side: 'mine' | 'library') => routinesRoutes.pick({ kind: 'many', from: side, picked, done: setPicked });
  /** One item to offer before anything is picked: Fish oil in the demo, else the first supplement, else the first item. */
  const suggest = useMemo(() => s.items.find(i => i.id === 'fish') ?? s.items.find(i => i.type === 'Supplement') ?? s.items[0] ?? null, [s.items]);
  const hourAt = (x: number) => { const vx = (x / aw) * 260, h = 5 + ((vx - 16) * 18) / 228; return Math.max(5, Math.min(23, Math.round(h * 4) / 4)); };
  const onX = (x: number, start: boolean) => {
    if (aw <= 0) return;
    const h = hourAt(x);
    if (start) drag.current = Math.abs(h - from) <= Math.abs(h - to) ? 'from' : 'to';
    if (drag.current === 'from') setFrom(Math.min(h, to - 0.5)); else setTo(Math.max(h, from + 0.5));
  };
  const save = () => {
    const nm = name.trim();
    if (!nm) { showToast(t('routinesNeedName'), { color: 'warning' }); return; }
    store.addRoutine({ name: nm, from, to, color, days: days.flatMap((on, i) => (on ? [(i + 1) % 7] : [])), ...splitPicks(s, picked) });
    closeRoutines();
    showToast(fill(t('routinesSaved'), { name: nm }), { color: 'sleep' });
  };
  const pressNew = usePressX(onX, () => { drag.current = null; });
  const h = (aw * 132) / 260;
  return <RtSheet testID="routines-new" header={<SheetTitle title={t('routinesNewRoutine')} onClose={closeRoutines} closeLabel={t('routinesCancel')} />}>
    <Blk>
      <Lbx>{t('routinesName')}</Lbx>
      <TextInput testID="routines-new-name" accessibilityLabel={t('routinesName')} value={name} onChangeText={setName} placeholder={t('routinesNamePh')} autoComplete="off"
        placeholderTextColor={c['text-muted']} selectionColor={c.accent} cursorColor={c.accent}
        style={[font(600, 16), { color: c.text, backgroundColor: rt.raised, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 14, boxShadow: `0 0 0 1px ${c.hair}` }]} />
    </Blk>
    <Blk>
      <Lbx>{t('routinesWhen')}</Lbx>
      <View style={{ backgroundColor: rt.well, borderRadius: 22, paddingTop: 10, paddingHorizontal: 8, paddingBottom: 12, boxShadow: rt.edge }}>
        <View onLayout={onAw} accessible accessibilityRole="adjustable" accessibilityLabel={t('routinesWindowArc')} accessibilityValue={{ text: rng(from, to, c24) }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={e => { const d = e.nativeEvent.actionName === 'increment' ? 0.5 : -0.5; setTo(x => Math.max(from + 0.5, Math.min(23, x + d))); }}
          {...pressNew} style={{ height: h || 1 }}>
          {aw > 0 ? <Svg width={aw} height={h} viewBox="0 0 260 132" pointerEvents="none">
            <Path d="M16 112 A114 84 0 0 1 244 112" fill="none" stroke={c['hair-2']} strokeWidth={2} strokeDasharray="1 6" strokeLinecap="round" />
            {s.routines.map(r => <Path key={r.id} d={nseg(r.from, Math.min(23, r.to))} fill="none" stroke={c[r.color]} strokeWidth={6} opacity={0.3} strokeLinecap="round" />)}
            <Path d={nseg(from, to)} fill="none" stroke={c[color]} strokeWidth={9} strokeLinecap="round" />
            {[from, to].map((x, i) => { const p = P2(x); return <G key={i}>
              <Line x1={p[0]} y1={112} x2={p[0]} y2={p[1]} stroke={c['hair-2']} strokeWidth={1.4} />
              <Circle cx={p[0]} cy={p[1]} r={9} fill="#FFFDF2" stroke="#141414" strokeWidth={3} />
            </G>; })}
            <Line x1={16} y1={112} x2={244} y2={112} stroke={c['text-muted']} strokeWidth={1.3} />
            {[5, 8, 11, 14, 17, 20, 23].map(x => <SvgText key={x} x={P2(x)[0]} y={128} textAnchor="middle" fill={c['text-muted']} fontFamily={tokens.font.bodyStrong} fontSize={11}>{hax(x, c24)}</SvgText>)}
            <SvgText x={130} y={97} textAnchor="middle" fill={c['text-muted']} fontFamily={tokens.font.bodyStrong} fontSize={11} letterSpacing={0.9}>{dragCaps}</SvgText>
          </Svg> : null}
          {aw > 0 ? <ArcNumber size={17} baseline={80} scale={aw / 260}>{rng(from, to, c24)}</ArcNumber> : null}
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {[[from, t('routinesStarts')], [to, t('routinesEnds')]].map(([v, l]) => <View key={String(l)} accessible accessibilityLabel={`${l}, ${h12(v as number, c24)}`}
          style={{ flex: 1, backgroundColor: rt.raised, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 14, alignItems: 'center', boxShadow: `0 0 0 1px ${c.hair}` }}>
          <KitText weight={600} size={16} numeric>{h12(v as number, c24)}</KitText>
        </View>)}
      </View>
    </Blk>
    <Blk>
      <Lbx>{t('routinesDaysLbl')}</Lbx>
      <View style={{ flexDirection: 'row', gap: 4 }}>
        {DAY_LETTERS.map((l, i) => { const on = !!days[i]; return <Tappable key={i} dim="fill" accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={DAY_NAMES[i]}
          onPress={() => setDays(ds => ds.map((x, j) => (j === i ? (x ? 0 : 1) : x)))}
          style={{ flex: 1, minHeight: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.sleep : rt.raised }}>
          <KitText weight={700} size={13} color={on ? rt.ink : 'text-muted'}>{l}</KitText>
        </Tappable>; })}
      </View>
    </Blk>
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 14 }}>
      <Lbx>{t('routinesColor')}</Lbx>
      <View accessibilityRole="radiogroup" accessibilityLabel={t('routinesColor')} style={{ flexDirection: 'row', gap: 6 }}>
        {ROUTINE_COLORS.map(col => { const on = col === color; return <Tappable key={col} dim="fill" accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={COLOR_NAME[col]}
          onPress={() => setColor(col)} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: c[col], boxShadow: on ? `0 0 0 2px ${k.sheetBg}, 0 0 0 4px ${c.text}` : undefined }} />
        </Tappable>; })}
      </View>
    </View>
    <Blk>
      <Lbx>{t('routinesItemsLbl')}</Lbx>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {picked.length ? picked.map(p => <Chip key={pickKey(s, p)} icon="close" color="sleep" selected label={p.name} accessibilityLabel={fill(t('routinesTakeOut'), { name: p.name })}
          onPress={() => setPicked(xs => xs.filter(x => x !== p))} />)
          : suggest ? <Chip icon="plus" label={suggest.name} onPress={() => setPicked([{ id: suggest.id, name: suggest.name, type: suggest.type }])} /> : null}
        <Chip icon="plus" testID="routines-new-from-tabs" label={t('routinesFromTabs')} onPress={() => pickFrom('mine')} />
        <Chip icon="plus" testID="routines-new-from-library" label={t('routinesFromLibrary')} onPress={() => pickFrom('library')} />
      </View>
    </Blk>
    <Cta testID="routines-new-save" label={t('routinesSaveRoutine')} color={c.text} ink={c.bg} onPress={save} />
  </RtSheet>;
}

/** The big time inside an arc (`.rt-arc .big`), drawn as text over the drawing so its figures keep one width and its
 * tracking, which drawn-in text cannot. `baseline` and `size` are in the drawing's own units. */
function ArcNumber({ children, size, baseline, scale }: { children: string; size: number; baseline: number; scale: number }) {
  return <KitText weight={700} size={size * scale} tracking={-0.02} numeric numberOfLines={1} allowFontScaling={false} pointerEvents="none"
    style={{ position: 'absolute', left: 0, right: 0, top: (baseline - size * 1.04) * scale, textAlign: 'center' }}>{children}</KitText>;
}
