import { useCallback, useEffect, useRef, useSyncExternalStore, type ComponentRef } from 'react';
import { ScrollView, View } from 'react-native';
import Animated, { useAnimatedRef } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { SvgText } from '@/components/svg-text';
import { useIsFocused } from 'expo-router';
import { Button, Card, EmptyState, Icon, IconButton, KitText, List, ListFooter, ListRow, PageHeader, StackGapContext, Tappable, mix, useKit, useLayoutMotion, useSelectionHaptic, type IconName } from '@/components/kit';
import { InlineTray, useInlineTray } from '@/components/inline-actions';
import { capitals } from '@/components/kit-style';
import type { Repository } from '@/data/repository';
import { pageEndSpace } from '@/features/shell/geometry';
import { useQuickActions, useShellEditMode } from '@/features/shell/registry';
import { showToast } from '@/features/shell/toast';
import { TileGrid, tileEdit, useTileEdit } from '@/features/tiles';
import { tokens } from '@/design/tokens';
import { useClockUnit } from '@/features/settings/prefs';
import { t } from '@/i18n/en';
import { fill } from '../tiles/ui';
import { toggleDone } from './actions';
import {
  TICK, addDays, byType, daysLeft, daysWord, fmt, h12, isDone, markOf, nextItem, peptides, routineOf, supplies, tileHeadKey, weekdayOf,
  type Item, type ItemType, type Now, type RoutinesState,
} from './model';
import { routinesRoutes, routinesTab, type RoutinesTab } from './nav';
import { TypeField } from './route-parts';
import { routinesStoreFor, useRoutines, type RoutinesStore } from './store';
import { routinesTabs, rowIcon, tabName } from './type-tabs';

const useTab = () => useSyncExternalStore(routinesTab.subscribe, routinesTab.get, routinesTab.get);

const longDate = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

/**
 * The Routines tab: the date and title with History and Add item, the text tabs (Routines, Supplements, Peptides,
 * Medications, Other), then the page of Routines tiles or the list for the picked tab.
 */
export function RoutinesTabPage({ repo }: { repo: Repository }) {
  const k = useKit(), insets = useSafeAreaInsets(), scrollRef = useAnimatedRef<Animated.ScrollView>();
  const focused = useIsFocused(), store = routinesStoreFor(repo), { s, n } = useRoutines(store), picked = useTab(), c24 = useClockUnit() === '24';
  // A type's tab goes with its last item, and is back when that is undone: until then the tab shows Routines.
  const tabs = routinesTabs(s), tab = tabs.includes(picked) ? picked : 'routines';
  const { editing } = useTileEdit('routines');
  useShellEditMode('routines', editing, () => tileEdit.end());
  useEffect(() => { if (!focused) tileEdit.set('routines', false); }, [focused]);
  const nx = nextItem(s, n);
  useQuickActions('routines', {
    add: { run: () => routinesRoutes.add() },
    due: { run: () => { if (nx) toggleDone(store, nx.id); else routinesRoutes.history(); }, hint: nx ? `${nx.name}, ${h12(nx.h, c24)}` : t('routinesAllDoneToday'),
      hints: nx ? [`${nx.name}, ${h12(nx.h, c24)}`, nx.name] : undefined },
    conv: { run: () => routinesRoutes.converter() },
    order: { run: () => routinesRoutes.reorder() },
    pause: { run: () => routinesRoutes.pause() },
    hist: { run: () => routinesRoutes.history() },
    tiles: { run: () => { routinesTab.set('routines'); tileEdit.set('routines', true); } },
  });
  const pick = (next: RoutinesTab) => { if (tileEdit.get()) tileEdit.set('routines', false); routinesTab.set(next); };
  const eyebrow = tab === 'routines' ? longDate(n.day) : subFor(s, tab);
  // The tiles' headers say the counts and the next item: they are worked out again when those change.
  const gridKey = tileHeadKey(s, n);
  return <Animated.ScrollView ref={scrollRef} style={{ flex: 1, backgroundColor: k.c.bg }} testID="routines-tab"
    contentContainerStyle={{ paddingTop: insets.top, paddingHorizontal: 16, paddingBottom: pageEndSpace(insets.bottom) }}>
    <StackGapContext.Provider value={0}>
      <PageHeader eyebrow={eyebrow} title={t('routinesTitle')}
        right={<>
          <IconButton icon="history" label={t('routinesHistoryLabel')} onPress={() => routinesRoutes.history()} />
          <IconButton icon="plus" label={t('routinesAddItem')} onPress={() => routinesRoutes.add()} />
        </>} />
    </StackGapContext.Provider>
    <TextTabs tabs={tabs.map(id => ({ id, label: tabName(s, id) }))} tab={tab} onPick={pick} />
    <View accessibilityRole="none">
      {tab === 'routines' ? <TileGrid refresh={gridKey} page="routines" scrollRef={scrollRef} />
        : tab === 'supplements' ? <Supplements s={s} n={n} c24={c24} />
          : tab === 'peptides' ? <Peptides s={s} n={n} c24={c24} />
            : tab === 'medications' ? <Medications s={s} n={n} c24={c24} />
              : tab === 'other' ? <Other s={s} n={n} c24={c24} />
                : <TypeTab key={tab} tab={tab} s={s} n={n} c24={c24} store={store} />}
    </View>
    {/* Peptides, medications and the converter sit here, so every section ends on the same plain note (App Store 1.4.1). Hidden while tiles are being arranged. */}
    {editing ? null : <View testID="routines-disclaimer" style={{ marginTop: 20 }}><ListFooter>{t('routinesDisclaimer')}</ListFooter></View>}
  </Animated.ScrollView>;
}

function subFor(s: RoutinesState, tab: RoutinesTab) {
  const nOf = (ty: Item['type']) => byType(s, ty).length;
  const count = (ty: Item['type'], one: string, many: string) => (nOf(ty) === 1 ? one : fill(many, { n: nOf(ty) }));
  if (tab === 'supplements') return count('Supplement', t('routinesOneSupplement'), t('routinesNSupplements'));
  if (tab === 'peptides') return count('Peptide', t('routinesOnePeptide'), t('routinesNPeptides'));
  if (tab === 'medications') return nOf('Medication') ? count('Medication', t('routinesOneMedication'), t('routinesNMedications')) : t('routinesNoneYet');
  if (tab === 'other') return count('Other', t('routinesOneHabit'), t('routinesNHabits'));
  if (tab === 'boosters') return count('Enhancer', t('routinesOneBooster'), t('routinesNBoosters'));
  const own = tab === 'routines' ? 0 : nOf(tab);
  return own === 1 ? t('routinesOneItem') : fill(t('routinesNItemsCount'), { n: own });
}

/** How far the last tab clears the right edge, so the fade never covers it. */
const FADE = 48;
/** The text tabs (`.rt-tabs`): a scrolling row, the picked one in text colour with a 2 pt underline, fading at the right. The picked tab is always scrolled into view. */
function TextTabs({ tabs, tab, onPick }: { tabs: { id: RoutinesTab; label: string }[]; tab: RoutinesTab; onPick: (t: RoutinesTab) => void }) {
  const k = useKit(), haptic = useSelectionHaptic(), ref = useRef<ComponentRef<typeof ScrollView>>(null);
  const at = useRef(new Map<string, { x: number; w: number }>()), view = useRef({ x: 0, w: 0 }), reduce = k.reduceMotion;
  /** Scrolls the picked tab clear of the edge and the fade, only when it is not already. */
  const show = useCallback((id: string) => {
    const p = at.current.get(id), v = view.current;
    if (!p || !v.w) return;
    const x = p.x - 16 < v.x ? p.x - 16 : p.x + p.w + FADE > v.x + v.w ? p.x + p.w + FADE - v.w : v.x;
    if (x !== v.x) ref.current?.scrollTo({ x: Math.max(0, x), animated: !reduce });
  }, [reduce]);
  useEffect(() => { show(tab); }, [tab, show]);
  return <View style={{ marginTop: -6, marginHorizontal: -16, marginBottom: 14, borderBottomWidth: 1, borderBottomColor: k.c.hair }}>
    <ScrollView ref={ref} horizontal showsHorizontalScrollIndicator={false} accessibilityRole="tablist" accessibilityLabel={t('routinesSections')} scrollEventThrottle={32}
      onScroll={e => { view.current.x = e.nativeEvent.contentOffset.x; }} onLayout={e => { view.current.w = e.nativeEvent.layout.width; show(tab); }}
      contentContainerStyle={{ paddingLeft: 16, paddingRight: FADE, gap: 20 }}>
      {tabs.map(({ id, label }) => {
        const on = id === tab;
        return <Tappable key={id} dim="text" accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={label}
          onLayout={e => { const { x, width: w } = e.nativeEvent.layout; at.current.set(id, { x, w }); if (id === tab) show(id); }}
          onPress={() => { if (!on) haptic(); onPick(id); }}
          style={{ minHeight: 44, justifyContent: 'center', borderBottomWidth: 2, borderBottomColor: on ? k.c.text : 'transparent', marginBottom: -1 }}>
          <KitText weight={600} size={15} tracking={0.01} color={on ? 'text' : 'text-muted'}>{label}</KitText>
        </Tappable>;
      })}
    </ScrollView>
    <View pointerEvents="none" style={{ position: 'absolute', right: 0, top: 0, bottom: 1, width: FADE }}>
      <Svg width="100%" height="100%"><Defs><LinearGradient id="rtfade" x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor={k.c.bg} stopOpacity={0} /><Stop offset="1" stopColor={k.c.bg} stopOpacity={1} /></LinearGradient></Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#rtfade)" /></Svg>
    </View>
  </View>;
}

/** A tab's note under its list (`.rt-note`). */
function Note({ children }: { children: string }) {
  return <KitText weight={500} size={13} lineHeight={1.45} color="text-muted" style={{ marginTop: 12, marginHorizontal: 6 }}>{children}</KitText>;
}
/** The small supply bar at a row's right (`ui.bar` at 64 x 5). */
function MiniBar({ frac, color }: { frac: number; color: string }) {
  const k = useKit(), f = Math.max(0, Math.min(1, frac));
  return <View style={{ width: 64, height: 5, borderRadius: 3, overflow: 'hidden', backgroundColor: mix(color, k.c['surface-2'], 0.18) }}>
    <View style={{ width: `${f * 100}%`, height: '100%', borderRadius: 3, backgroundColor: color }} />
  </View>;
}

/** An item in no routine: saved in the library, or added without one. It sits last in its list and opens like the rest. */
function freeRow(i: Item) {
  return <ListRow key={i.id} icon={rowIcon(i.type)} color="sleep" title={i.name} sub={i.kind === 'dose' ? `${i.dose} · ${t('routinesNotInRoutine')}` : t('routinesNotInRoutine')} onPress={() => routinesRoutes.edit(i.id)} />;
}

function Supplements({ s, n, c24 }: { s: RoutinesState; n: Now; c24: boolean }) {
  const k = useKit(), list = byType(s, 'Supplement'), low = supplies(s).find(x => x.i.type === 'Supplement');
  return <View>
    {list.length ? <List>{list.map(i => {
      if (!i.routines.length) return freeRow(i);
      const r = routineOf(s, i), days = daysLeft(i), lw = days != null && days <= 10;
      const spoken = [i.name, i.dose, i.left != null ? `${fmt(i.left)} ${i.sup ?? ''} on hand` : '', days != null ? `about ${days} days left` : ''].filter(Boolean).join(', ');
      return <ListRow key={i.id} icon="rt-pill" color="sleep" title={i.name} sub={`${i.dose} · ${r ? `${r.name} ${h12(i.h, c24)}` : t('routinesNoRoutine')}`} chevron={false}
        accessibilityLabel={spoken} onPress={() => routinesRoutes.edit(i.id)}
        right={days == null ? undefined : <View style={{ alignItems: 'flex-end', gap: 5, minWidth: 74 }}>
          <KitText weight={700} size={14} numeric color={lw ? 'warning' : 'text'}>{fill(t('routinesNDays'), { n: days })}</KitText>
          <MiniBar frac={days / 60} color={lw ? k.c.warning : k.c.sleep} />
        </View>} />;
    })}</List> : <Card><EmptyState icon="rt-pill" color="sleep" title={t('routinesNoSupplements')} description={t('routinesNoSupplementsBody')} /></Card>}
    <Note>{low ? `${t('routinesSupNote')} ${fill(t('routinesRunsOutIn'), { name: low.i.name, n: low.days })}` : t('routinesSupNote')}</Note>
    <View style={{ marginTop: 14 }}><Button full variant="secondary" color="sleep" icon="plus" label={t('routinesAddSupplement')} onPress={() => routinesRoutes.add({ type: 'Supplement' })} /></View>
  </View>;
}

function Tool({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const k = useKit();
  return <Tappable dim="row" accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={{ flex: 1, alignItems: 'center', gap: 8, paddingVertical: 4, paddingHorizontal: 2 }}>
    <View style={{ width: 56, height: 56, borderRadius: 28, borderWidth: 1.5, borderColor: k.c.sleep, alignItems: 'center', justifyContent: 'center' }}><Icon name={icon} size={24} color={k.c.sleep} /></View>
    <KitText weight={600} size={13} lineHeight={1.25} style={{ textAlign: 'center' }}>{label}</KitText>
  </Tappable>;
}

function Peptides({ s, n, c24 }: { s: RoutinesState; n: Now; c24: boolean }) {
  const ps = peptides(s, n, c24).filter(p => p.i.routines.length), free = byType(s, 'Peptide').filter(i => !i.routines.length);
  return <View>
    <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14 }}>
      <Tool icon="rt-conv" label={t('routinesUnitConverter')} onPress={() => routinesRoutes.converter()} />
      <Tool icon="plus" label={t('routinesAddPeptide')} onPress={() => routinesRoutes.add({ type: 'Peptide' })} />
    </View>
    <View style={{ gap: 12 }}>{ps.map(p => <VialCard key={p.i.id} p={p} s={s} n={n} c24={c24} />)}</View>
    {free.length ? <View style={{ marginTop: ps.length ? 12 : 0 }}><List>{free.map(freeRow)}</List></View> : null}
    <Note>{t('routinesPepNote')}</Note>
  </View>;
}

/** A peptide's card (`.rt-gcard`): doses left in the vial as a ring when a count was entered, its routine and days, and the next dose. */
function VialCard({ p, s, n, c24 }: { p: ReturnType<typeof peptides>[number]; s: RoutinesState; n: Now; c24: boolean }) {
  const k = useKit(), i = p.i, r = p.r, counted = i.left != null, left = i.left ?? 0, vial = i.vial ?? Math.max(left, 1), C = 2 * Math.PI * 24, frac = Math.max(0, Math.min(1, left / vial));
  const done = isDone(s, n, i), monday = addDays(n.day, -((n.wd + 6) % 7));
  const next = i.days ? p.when.split(' ')[0] === 'Today' ? h12(i.h, c24) : p.when.split(' ')[0] : done ? t('routinesTomorrow') : h12(i.h, c24);
  const week = ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, j) => {
    const day = addDays(monday, j), wd = weekdayOf(day), on = !i.days || i.days.includes(wd);
    return { d, y: on && (day !== n.day || done), today: day === n.day };
  });
  return <Tappable dim="row" accessibilityRole="button" onPress={() => routinesRoutes.edit(i.id)}
    accessibilityLabel={counted ? fill(t('routinesVialLabel'), { name: i.name, dose: i.dose, left, vial, next }) : `${i.name}, ${i.dose}. ${t('routinesNext')} ${next}`}
    style={{ backgroundColor: k.c.surface, borderRadius: 22, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 14, boxShadow: k.cardEdge }}>
    {counted ? <Svg width={68} height={68} viewBox="0 0 64 64">
      <Circle cx={32} cy={32} r={24} strokeWidth={6} stroke={k.c['surface-2']} fill="none" />
      <Circle cx={32} cy={32} r={24} strokeWidth={6} strokeLinecap="round" stroke={k.c.sleep} fill="none" rotation={-90} origin="32, 32" strokeDasharray={`${(C * frac).toFixed(1)} ${C.toFixed(1)}`} />
      <SvgText x={32} y={34} fill={k.c.text} fontFamily={tokens.font.heading} fontSize={18} textAnchor="middle">{left}</SvgText>
      <SvgText x={32} y={46} fill={k.c['text-muted']} fontFamily={tokens.font.bodyStrong} fontSize={11} textAnchor="middle">{`of ${vial}`}</SvgText>
    </Svg> : null}
    <View style={{ flex: 1, minWidth: 0, gap: 7 }}>
      <KitText weight={700} size={10.5} tracking={0.12} color="sleep" numberOfLines={1} style={capitals}>{`${r?.name ?? t('routinesNoRoutine')} · ${i.days ? daysWord(i.days) : t('routinesDaily')} · ${h12(i.h, c24)}`}</KitText>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginTop: -2 }}>
        <KitText weight={700} size={19} tracking={-0.02} numberOfLines={1} style={{ flexShrink: 1 }}>{i.name}</KitText>
        <KitText weight={600} size={13} color="text-muted">{i.dose}</KitText>
      </View>
      <View style={{ flexDirection: 'row', gap: 3 }}>{week.map((w, j) => <View key={j} style={{ flex: 1, paddingVertical: 4, borderRadius: 6, alignItems: 'center',
        backgroundColor: w.y ? k.c.sleep : k.c['surface-2'], borderWidth: w.today ? 1.5 : 0, borderColor: k.c.text }}>
        <KitText weight={700} size={11} color={w.y ? 'on-accent' : 'text-muted'}>{w.d}</KitText>
      </View>)}</View>
      <KitText weight={500} size={12.5} color="text-muted">{t('routinesNext')} <KitText weight={600} size={12.5}>{next}</KitText></KitText>
    </View>
  </Tappable>;
}

function Medications({ s, n, c24 }: { s: RoutinesState; n: Now; c24: boolean }) {
  const list = byType(s, 'Medication');
  if (list.length) return <List>{list.map(i => {
    if (!i.routines.length) return freeRow(i);
    const r = routineOf(s, i), days = daysLeft(i);
    return <ListRow key={i.id} icon="rt-med" color="sleep" title={i.name} sub={`${i.dose} · ${r ? `${r.name} ${h12(i.h, c24)}` : t('routinesNoRoutine')}`} chevron={false}
      value={days != null ? fill(t('routinesNDays'), { n: days }) : markOf(s, n.day, i.id) === 'd' ? t('routinesDone') : undefined}
      onPress={() => routinesRoutes.edit(i.id)} />;
  })}</List>;
  return <Card style={{ marginTop: 4 }}>
    <EmptyState icon="rt-med" color="sleep" title={t('routinesNoMeds')} description={t('routinesNoMedsBody')}
      action={{ label: t('routinesAddMed'), onPress: () => routinesRoutes.add({ type: 'Medication' }) }} />
  </Card>;
}

/** Things ticked once a day, by time, the ones in no routine last. A row whose item has no amount says just its routine. */
function TickList({ list, s, n, c24 }: { list: Item[]; s: RoutinesState; n: Now; c24: boolean }) {
  return <List>{list.map(i => {
    if (!i.routines.length) return freeRow(i);
    const r = routineOf(s, i), m = markOf(s, n.day, i.id);
    return <ListRow key={i.id} icon={rowIcon(i.type)} color={r ? r.color : 'sleep'} title={i.name} sub={i.dose === TICK && r ? r.name : `${i.dose} · ${r ? `${r.name}, ${h12(i.h, c24)}` : t('routinesNoRoutine')}`}
      value={m === 'd' ? t('routinesDone') : m === 's' ? t('routinesSkipped') : h12(i.h, c24)} chevron onPress={() => routinesRoutes.edit(i.id)} />;
  })}</List>;
}

function Other({ s, n, c24 }: { s: RoutinesState; n: Now; c24: boolean }) {
  return <View>
    <TickList list={byType(s, 'Other')} s={s} n={n} c24={c24} />
    <Note>{t('routinesOtherNote')}</Note>
  </View>;
}

/** Boosters, or a type of the person's own: its items, a button to add one, and Rename for their own. */
function TypeTab({ tab, s, n, c24, store }: { tab: RoutinesTab; s: RoutinesState; n: Now; c24: boolean; store: RoutinesStore }) {
  const own = s.types?.find(ty => ty.id === tab), type: ItemType = own?.id ?? 'Enhancer', name = tabName(s, tab);
  const naming = useInlineTray<'name'>(), glide = useLayoutMotion(), open = naming.isOpen('name');
  const toggle = () => { glide(); naming.toggle('name'); };
  const rename = (next: string) => {
    if (!own) return;
    if (!store.renameType(own.id, next)) { showToast(fill(t('routinesTypeTaken'), { name: next }), { color: 'warning' }); return; }
    glide(); naming.close();
    showToast(fill(t('routinesRenamedTo'), { name: next }), { color: 'sleep' });
  };
  return <View>
    <TickList list={byType(s, type)} s={s} n={n} c24={c24} />
    <View style={{ marginTop: 14 }}><Button full variant="secondary" color="sleep" icon="plus" label={own ? fill(t('routinesAddTo'), { name }) : t('routinesAddBooster')} onPress={() => routinesRoutes.add({ type })} /></View>
    {own ? <>
      <InlineTray open={open} testID="routines-rename-type"><View style={{ paddingTop: 16 }}><TypeField testID="routines-rename" initial={name} label={t('routinesSave')} onSave={rename} /></View></InlineTray>
      <Tappable dim="text" testID="routines-rename-button" accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={toggle} accessibilityLabel={open ? t('routinesCancel') : fill(t('routinesRenameType'), { name })}
        style={{ alignSelf: 'center', minHeight: 44, marginTop: 16, paddingHorizontal: 14, justifyContent: 'center' }}>
        <KitText weight={600} size={14.5} color="text-muted">{open ? t('routinesCancel') : fill(t('routinesRenameType'), { name })}</KitText>
      </Tappable>
    </> : null}
  </View>;
}
