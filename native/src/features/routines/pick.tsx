import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Button, Icon, KitText, SearchField, SegmentedControl, Tappable, useKit, useSelectionHaptic } from '@/components/kit';
import { capitals } from '@/components/kit-style';
import { ICONS } from '@/components/icon-data';
import { ICON_STROKE } from '@/components/icon';
import { showToast } from '@/features/shell/toast';
import { t } from '@/i18n/en';
import { fill } from '../tiles/ui';
import { LIBRARY, itemNamed, pickKey, type Picked } from './library';
import { rById, type BuiltInType, type Item, type ItemType } from './model';
import { closeRoutines, type PickAsk } from './nav';
import { RtSheet, SheetTitle } from './route-parts';
import { useRoutines, type RoutinesStore } from './store';
import { routinesTabs, tabName, tabOf } from './type-tabs';

/*
 * The pick sheet: the person's own items (Your tabs) and the library, for a new routine (any number) or for Add item (one
 * name from the library). Its rows and its button are the split editor's Add exercises. A star saves a name to its own tab
 * without a routine, and a second tap takes it back.
 */

/** A star, filled once the name is saved. */
function Star({ on, color }: { on: boolean; color: string }) {
  const el = ICONS.star[0];
  return <Svg width={20} height={20} viewBox="0 0 24 24" style={on ? { transform: [{ scale: 1.08 }] } : undefined}>
    {el?.t === 'path' ? <Path d={el.d} fill={on ? color : 'none'} stroke={color} strokeWidth={ICON_STROKE} strokeLinecap="round" strokeLinejoin="round" /> : null}
  </Svg>;
}

export function PickItems({ store, ask }: { store: RoutinesStore; ask: PickAsk }) {
  const { s } = useRoutines(store), haptic = useSelectionHaptic(), one = ask.kind === 'one';
  const [seg, setSeg] = useState<'mine' | 'library'>(ask.kind === 'many' ? ask.from : 'library'), [q, setQ] = useState('');
  const [sel, setSel] = useState<Picked[]>(ask.kind === 'many' ? [...ask.picked] : []);
  const was = ask.kind === 'many' ? ask.picked.length : 0, k = sel.length;
  const want = q.trim().toLowerCase(), hit = (name: string) => !want || name.toLowerCase().includes(want);

  const pick = (p: Picked) => {
    if (ask.kind === 'one') { closeRoutines(); ask.done(p.name, p.type); return; }
    haptic();
    const key = pickKey(s, p);
    setSel(xs => (xs.some(x => pickKey(s, x) === key) ? xs.filter(x => pickKey(s, x) !== key) : [...xs, p]));
  };
  const save = () => { if (ask.kind !== 'many') return; closeRoutines(); ask.done(sel); };
  const star = (name: string, type: BuiltInType, saved?: Item) => {
    if (saved) {
      const undo = store.removeItem(saved.id);
      showToast(fill(t('routinesItemRemoved'), { name }), { color: 'sleep', action: { label: t('routinesUndo'), onAction: undo } });
      return;
    }
    store.addItem({ name, type, kind: 'check', amt: null, unit: '', routines: [], time: null, hand: '', mixed: '', note: null });
    showToast(fill(t('routinesSavedTo'), { name, tab: tabName(s, tabOf(type)) }), { color: 'sleep' });
  };

  const row = (p: Picked, i: number, sub: string, fav?: { on: boolean; onPress: () => void; label: string }) => {
    const key = pickKey(s, p);
    return <PickRow key={key} first={i === 0} title={p.name} sub={sub} check={one ? null : sel.some(x => pickKey(s, x) === key)} onPress={() => pick(p)} star={fav} />;
  };
  const inRoutine = (i: Item) => { const r = rById(s, i.routines[0]); return r ? fill(t('routinesInRoutine'), { name: r.name }) : i.routines.length ? '' : t('routinesNotInRoutine'); };
  const groups = seg === 'mine'
    ? routinesTabs(s).slice(1).map(tab => ({ key: tab as string, label: tabName(s, tab),
      rows: s.items.filter(i => tabOf(i.type) === tab && hit(i.name)).map((i, j) => row({ id: i.id, name: i.name, type: i.type }, j, [i.kind === 'dose' ? i.dose : '', inRoutine(i)].filter(Boolean).join(' · '))) }))
    : LIBRARY.map(g => ({ key: g.type as string, label: g.type === 'Other' ? t('routinesHabits') : tabName(s, tabOf(g.type)),
      rows: g.names.filter(hit).map((name, j) => {
        // A name the person has already is that item: in a routine it says which, and on a tab alone its star is filled.
        const mine = itemNamed(s, name), saved = mine && !mine.routines.length ? mine : undefined, type: ItemType = mine?.type ?? g.type, tab = tabName(s, tabOf(type));
        return row({ id: mine?.id, name, type }, j, saved ? fill(t('routinesSavedIn'), { name: tab }) : mine ? inRoutine(mine) : '',
          mine && !saved ? undefined : { on: !!saved, onPress: () => star(name, g.type, saved), label: fill(t(saved ? 'routinesUnsaveFrom' : 'routinesSaveTo'), { name, tab }) });
      }) }));
  const shown = groups.filter(g => g.rows.length);
  return <RtSheet testID="routines-pick" gap={0} header={<SheetTitle title={t(one ? 'routinesLibrary' : 'routinesAddItems')} onClose={closeRoutines} />}
    footer={one ? undefined : <Button full color="sleep" testID="routines-pick-save" disabled={!k && !was} onPress={save}
      label={k === 1 ? t('routinesAddOneItem') : k ? fill(t('routinesAddNItems'), { n: k }) : was ? t('routinesDoneBtn') : t('routinesPickToAdd')} />}>
    {one ? null : <SegmentedControl label={t('routinesPickFrom')} value={seg} onChange={setSeg} options={[{ value: 'mine', label: t('routinesYourTabs') }, { value: 'library', label: t('routinesLibrary') }]} />}
    <View style={{ marginTop: 12 }}><SearchField testID="routines-pick-search" placeholder={t('routinesSearch')} accessibilityLabel={t('routinesSearchItems')} value={q} onChangeText={setQ} /></View>
    {/* A steady height, so a short result does not pull the sheet up under the finger. */}
    <View style={{ minHeight: 440 }}>
      {shown.length ? shown.map(g => <PickGroup key={g.key} label={g.label}>{g.rows}</PickGroup>)
        : <KitText weight={500} size={14} lineHeight={1.45} color="text-muted" style={{ textAlign: 'center', paddingVertical: 24, paddingHorizontal: 8 }}>{t(want ? 'routinesNoMatch' : 'routinesNoneOnTabs')}</KitText>}
    </View>
  </RtSheet>;
}

/** A tab's or a kind's rows on one card, with its name in caps above. */
function PickGroup({ label, children }: { label: string; children: ReactNode }) {
  const k = useKit();
  return <View>
    <KitText weight={700} size={11} tracking={0.15} color="text-muted" accessibilityRole="header" style={[capitals, { marginTop: 18, marginHorizontal: 4, marginBottom: 8 }]}>{label}</KitText>
    <View style={{ borderRadius: 20, overflow: 'hidden', backgroundColor: k.dark ? k.c['surface-2'] : k.c.surface, boxShadow: k.cardEdge }}>{children}</View>
  </View>;
}

/** One name (`.rt-pr`): a round tick, the name and where it is, and the star. */
function PickRow({ title, sub, check, first, onPress, star }: {
  title: string; sub: string; /** null where one tap picks and closes. */ check: boolean | null; first: boolean; onPress: () => void; star?: { on: boolean; onPress: () => void; label: string };
}) {
  const k = useKit(), c = k.c;
  return <View style={{ flexDirection: 'row', alignItems: 'center' }}>
    {first ? null : <View pointerEvents="none" style={{ position: 'absolute', top: 0, right: 0, left: 16, height: 1, backgroundColor: c.hair }} />}
    <Tappable dim="row" accessibilityRole={check == null ? 'button' : 'checkbox'} accessibilityState={check == null ? undefined : { checked: check }} accessibilityLabel={[title, sub].filter(Boolean).join(', ')}
      onPress={onPress} style={{ flex: 1, minWidth: 0, minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, paddingLeft: 16, paddingRight: 14 }}>
      {check == null ? null : <View style={{ width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: check ? c.sleep : 'transparent', borderWidth: check ? 0 : 1.5, borderColor: c['hair-2'] }}>
        {check ? <Icon name="check" size={14} color={c['on-accent']} /> : null}
      </View>}
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <KitText weight={600} size={15.5} lineHeight={1.25} tracking={-0.01}>{title}</KitText>
        {sub ? <KitText weight={500} size={13} lineHeight={1.35} color="text-muted">{sub}</KitText> : null}
      </View>
    </Tappable>
    {star ? <Tappable dim="fill" accessibilityRole="button" accessibilityState={{ selected: star.on }} accessibilityLabel={star.label} onPress={star.onPress}
      style={{ width: 52, minHeight: 56, alignItems: 'center', justifyContent: 'center' }}>
      <Star on={star.on} color={star.on ? c.sleep : c.ghost ?? c['text-muted']} />
    </Tappable> : null}
  </View>;
}
