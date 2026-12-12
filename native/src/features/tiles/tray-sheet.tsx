import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/design/theme-provider';
import { tokens, type ThemeColors } from '@/design/tokens';
import { t } from '@/i18n/en';
import { font } from '@/components/kit-style';
import { useSelectionHaptic } from '@/components/selection-haptic';
import { SearchField } from '@/components/text-field';
import { Editor } from './editor/editor-sheet';
import { extrasOf } from './look';
import { librarySearch, librarySuggest, libraryGroups, optionValues, trayStart, type TrayGroup } from './model';
import { tileRoutes } from './nav';
import { isTilePage } from './registry';
import type { TileStorage } from './store';
import { EdGlyph } from './editor/glyphs';
import { LibraryCard } from './library-card';
import { cardTint, type TrayPick } from './tray-card';
import type { TileDef, TilePageId } from './types';
import { EmptyBlock, SecHead, SheetHeader, fill, sheetBg } from './ui';
import { useTileStore } from './use-tiles';

export { isTilePage } from './registry';
const EASE = Easing.bezier(0.2, 0.8, 0.2, 1);

/** The tile's preview slides in from the side as it opens, and the tiles slide back the other way (Reduce Motion: a fade). */
function SlideIn({ from, rm, children }: { from: 1 | -1; rm: boolean; children: ReactNode }) {
  const v = useSharedValue(0);
  useEffect(() => { v.value = withTiming(1, { duration: rm ? 200 : 320, easing: rm ? Easing.linear : EASE }); }, [rm, v]);
  const style = useAnimatedStyle(() => ({ flex: 1, opacity: rm ? v.value : 0.4 + 0.6 * v.value, transform: rm ? [] : [{ translateX: 28 * from * (1 - v.value) }] }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

/**
 * Add a tile, for one page, as a form sheet: every tile not on the page yet, grouped, each drawn live as it will look.
 * Add puts one on the page as it is; tapping one opens the same preview as Edit tile, where its style, size, what it shows,
 * its units and its colour change in place, and a button at the bottom adds it as shown. Home has filter chips and a
 * footnote; the other pages end with Reset.
 */
export function TileTraySheet({ page, storage }: { page: unknown; storage?: TileStorage | null }) {
  const { colors, mode } = useTheme();
  const insets = useSafeAreaInsets();
  const close = useCallback(() => tileRoutes().close(), []);
  const bg = sheetBg(colors, mode);
  if (!isTilePage(page)) return <View style={[s.root, { backgroundColor: bg }]}>
    <View style={s.pad}><SheetHeader title={t('tilesTrayHomeTitle')} left={t('tilesDone')} onLeft={close} colors={colors} mode={mode} /></View>
    <EmptyBlock title={t('tilesNoTrayTitle')} body={t('tilesNoTrayBody')} colors={colors} />
  </View>;
  return <TrayBody page={page} storage={storage} close={close} bottom={insets.bottom} />;
}

function TrayBody({ page, storage, close, bottom }: { page: TilePageId; storage?: TileStorage | null; close: () => void; bottom: number }) {
  const { colors, mode, reduceMotion: rm } = useTheme();
  const { store, state, cfg } = useTileStore(page, storage);
  const tick = useSelectionHaptic();
  const home = cfg.variant === 'home';
  // The shelves are taken when the sheet opens, so a card keeps its place when + adds its tile.
  const [groups] = useState(() => libraryGroups(cfg, state.tiles));
  const [suggest] = useState(() => librarySuggest(groups, state.tiles));
  const [picks, setPicks] = useState<Record<string, TrayPick>>({});
  const [q, setQ] = useState('');
  const [all, setAll] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [back, setBack] = useState(false);
  const busy = useRef(false);
  // Where the library was scrolled to (and each shelf sideways), so going back from a preview lands on the same card.
  const top = useRef<Record<string, number>>({}), shelfX = useRef<Record<string, number>>({});
  const [backTo, setBackTo] = useState<Record<string, number>>({});
  const [shelfAt, setShelfAt] = useState<Record<string, number>>({});
  const onPage = useMemo(() => new Set(state.tiles.map(e => e.id)), [state.tiles]);
  const pickOf = (d: TileDef): TrayPick => picks[d.id] ?? trayStart(cfg, state.tiles, d);
  const tintFor = (d: TileDef, g: TrayGroup) => cardTint(colors, pickOf(d),
    home ? colors[g.color as keyof ThemeColors] as string : (colors[d.color] as string) ?? colors.accent);
  const optsOf = (d: TileDef, pk: TrayPick) => ({ ...optionValues(d, pk.style, pk.options), ...extrasOf(pk.options) });

  // + puts the tile on the page as the card shows it, and the library stays open for the next one.
  const quick = (d: TileDef) => {
    if (onPage.has(d.id)) return;
    const pk = pickOf(d);
    tick();
    store.add(d.id, pk.size, pk.style, optsOf(d, pk));
  };
  // Add in the preview adds the tile as picked and closes the library, so the tile can be seen landing on the page.
  const take = (d: TileDef) => {
    if (busy.current) return; busy.current = true;
    const pk = pickOf(d), opts = optsOf(d, pk);
    close(); setTimeout(() => { busy.current = false; store.add(d.id, pk.size, pk.style, opts); }, rm ? 0 : 280);
  };
  const openCard = (d: TileDef) => {
    if (busy.current) return;
    // A tile already on the page opens its own editor, as tapping it in edit mode does.
    if (onPage.has(d.id)) { busy.current = true; close(); setTimeout(() => { busy.current = false; tileRoutes().customize(page, d.id); }, rm ? 0 : 280); return; }
    setBackTo({ ...top.current }); setShelfAt({ ...shelfX.current }); setBack(false); setOpen(d.id);
  };
  const reset = () => { close(); setTimeout(() => store.reset(true), rm ? 0 : 280); };

  const openDef = open ? cfg.tiles.find(d => d.id === open) : undefined;
  if (openDef) return <View style={[s.root, { backgroundColor: sheetBg(colors, mode) }]}>
    <SlideIn from={1} rm={rm}>
      <Editor page={page} id={openDef.id} storage={storage} close={close} add={{
        def: openDef, pick: pickOf(openDef),
        onPick: p => setPicks(x => ({ ...x, [openDef.id]: p })),
        onBack: () => { setBack(true); setOpen(null); },
        onAdd: () => take(openDef),
      }} />
    </SlideIn>
  </View>;

  const card = (d: TileDef, g: TrayGroup, kind: 'wide' | 'narrow' | 'cell') => <LibraryCard key={d.id} cfg={cfg} def={d} tint={tintFor(d, g)} pick={pickOf(d)}
    on={onPage.has(d.id)} wide={kind === 'wide'} cell={kind === 'cell'} colors={colors} mode={mode} rm={rm}
    onOpen={() => openCard(d)} onAdd={() => quick(d)} />;
  const grid = (items: { def: TileDef; group: TrayGroup }[]) => {
    const rows: { def: TileDef; group: TrayGroup }[][] = [];
    for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));
    return <View style={s.grid}>{rows.map((r, i) => <View key={i} style={s.gridRow}>
      {r.map(x => card(x.def, x.group, 'cell'))}{r.length < 2 ? <View style={s.cellGap} /> : null}
    </View>)}</View>;
  };
  const shelf = (key: string, cards: ReactNode, quiet = false) => <ScrollView horizontal
    accessibilityElementsHidden={quiet} importantForAccessibility={quiet ? 'no-hide-descendants' : 'auto'} showsHorizontalScrollIndicator={false} style={s.shelf} contentContainerStyle={s.shelfIn}
    decelerationRate="fast" contentOffset={{ x: shelfAt[key] ?? 0, y: 0 }} scrollEventThrottle={32}
    onScroll={e => { shelfX.current[key] = e.nativeEvent.contentOffset.x; }}>{cards}</ScrollView>;

  const found = q.trim() ? librarySearch(groups, q) : null;
  const allGroup = all != null ? groups.find(g => g.name === all) : undefined;
  const onCount = cfg.tiles.filter(d => onPage.has(d.id)).length;
  // Each view (the shelves, a See all grid, a search) keeps its own scroll, so Back from a preview lands on the same card.
  const view = found ? `q:${q.trim().toLowerCase()}` : allGroup ? `all:${allGroup.name}` : 'shelves';
  let content: ReactNode;
  if (found) content = found.length
    ? <><Text style={[s.meta, { color: colors['text-muted'] }]}>{found.length === 1 ? t('tilesLibMatchOne') : fill(t('tilesLibMatches'), { n: found.length })}</Text>{grid(found)}</>
    : <EmptyBlock icon="grid" color={colors.accent} colors={colors} style={s.none} title={fill(t('tilesLibNoMatch'), { q: q.trim() })} body={t('tilesLibNoMatchBody')} />;
  else if (allGroup) content = <>
    <Pressable accessibilityRole="button" onPress={() => setAll(null)} hitSlop={6} style={({ pressed }) => [s.backRow, pressed && { opacity: 0.55 }]}>
      <EdGlyph name="chevron-left" size={16} color={colors.accent} />
      <Text style={[s.backT, { color: colors.accent }]}>{t('tilesLibBack')}</Text>
    </Pressable>
    <SecHead title={allGroup.title || cfg.label} aside={fill(t(allGroup.defs.length === 1 ? 'tilesTrayCountOne' : 'tilesTrayCountOther'), { n: allGroup.defs.length })} first colors={colors} />
    {grid(allGroup.defs.map(def => ({ def, group: allGroup })))}
  </>;
  else content = <>
    <Text style={[s.meta, { color: colors['text-muted'] }]}>{fill(t('tilesLibMeta'), { n: cfg.tiles.length, on: onCount, page: cfg.label })}</Text>
    {suggest.length ? <>
      <ShelfHead title={t('tilesLibSuggested')} colors={colors} />
      {/* Every suggestion is also on its group's shelf, so VoiceOver reads each tile once, on its shelf. */}
      {shelf('suggest', suggest.map(x => card(x.def, x.group, 'wide')), true)}
    </> : null}
    {groups.map(g => <View key={g.name || 'all'}>
      <ShelfHead title={g.title || cfg.label} count={g.defs.length} colors={colors} more={g.defs.length > 2 ? {
        label: fill(t('tilesLibSeeAllLabel'), { n: g.defs.length, group: g.title || cfg.label }),
        onPress: () => setAll(g.name),
      } : undefined} />
      {shelf(`g:${g.name}`, g.defs.map(d => card(d, g, 'narrow')))}
    </View>)}
    {home
      ? <Text style={[s.foot, { color: colors['text-muted'] }]}>{t('tilesTrayFoot')}</Text>
      : <>
        {cfg.intro ? <Text style={[s.foot, { color: colors['text-muted'] }]}>{cfg.intro}</Text> : null}
        <Pressable accessibilityRole="button" onPress={reset} style={({ pressed }) => [s.reset, pressed && { opacity: 0.6 }]}>
          <Text style={[s.resetText, { color: colors['text-muted'] }]}>{fill(t('tilesTrayReset'), { page: cfg.label })}</Text>
        </Pressable>
      </>}
  </>;

  const list = <ScrollView key={all ?? ''} style={{ backgroundColor: sheetBg(colors, mode) }} contentContainerStyle={[s.pad, { paddingBottom: 40 + bottom }]} stickyHeaderIndices={[0]}
    keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
    contentOffset={{ x: 0, y: backTo[view] ?? 0 }} scrollEventThrottle={32}
    onScroll={e => { top.current[view] = e.nativeEvent.contentOffset.y; }}>
    <View style={{ backgroundColor: sheetBg(colors, mode) }}>
      <SheetHeader title={home ? t('tilesTrayHomeTitle') : t('tilesTrayTitle')} left={t('tilesDone')} onLeft={close} colors={colors} mode={mode} />
      <View style={s.search}><SearchField placeholder={t('tilesLibSearch')} value={q} onChangeText={setQ} testID="tray-search" /></View>
    </View>
    <View>{content}</View>
  </ScrollView>;
  return back ? <SlideIn from={-1} rm={rm}>{list}</SlideIn> : list;
}

/** A shelf's heading with its tile count (`.tlb-sec`), and See all with its chevron on the right when the shelf has more than fits. */
function ShelfHead({ title, count, more, colors }: { title: string; count?: number; more?: { label: string; onPress: () => void }; colors: ThemeColors }) {
  return <View style={[s.shHead, more ? s.shHeadAside : null]}>
    <View style={s.shTitleRow}>
      <Text accessibilityRole="header" style={[s.shTitle, { color: colors.text }]}>{title}</Text>
      {count != null ? <Text style={[s.shCount, { color: colors['text-muted'] }]}>{count}</Text> : null}
    </View>
    {more ? <Pressable accessibilityRole="button" accessibilityLabel={more.label} onPress={more.onPress} hitSlop={8}
      style={({ pressed }) => [s.seeAll, pressed && { opacity: 0.55 }]}>
      <Text style={[s.seeAllT, { color: colors.accent }]}>{t('tilesLibSeeAll')}</Text>
      <EdGlyph name="chevron-right" size={15} color={colors.accent} />
    </Pressable> : null}
  </View>;
}

const s = StyleSheet.create({
  root: { flex: 1 },
  pad: { paddingHorizontal: 16 },
  search: { paddingBottom: 10 },
  meta: { marginHorizontal: 4, marginTop: 2, marginBottom: 0, ...font(500, 13, 1.4) },
  // The mockup's `.tlb-sec`: 26 pt above, 10 under, a 20 pt title and, with See all, a 36 pt row.
  shHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 26, marginBottom: 10, marginHorizontal: 4 },
  shHeadAside: { minHeight: 36 },
  shTitleRow: { flexDirection: 'row', alignItems: 'baseline', flexShrink: 1 },
  shTitle: { fontFamily: tokens.font.heading, fontSize: 20, lineHeight: 23, letterSpacing: -0.5, flexShrink: 1 },
  shCount: { marginLeft: 7, fontFamily: tokens.font.bodyStrong, fontSize: 14 },
  seeAll: { flexDirection: 'row', alignItems: 'center', gap: 1, minHeight: 36, paddingLeft: 8, paddingRight: 2 },
  seeAllT: { fontFamily: tokens.font.bodyStrong, fontSize: 14 },
  shelf: { marginHorizontal: -16, flexGrow: 0 },
  // `.tlb-shelf` pads 2 pt over the cards and 8 under them, so the next shelf's heading sits as far down as the mockup's.
  shelfIn: { gap: 10, paddingHorizontal: 16, paddingTop: 2, paddingBottom: 8 },
  grid: { gap: 10, marginTop: 8 },
  gridRow: { flexDirection: 'row', gap: 10 },
  cellGap: { flex: 1 },
  backRow: { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start', minHeight: 36, marginTop: 2 },
  backT: { fontFamily: tokens.font.bodyStrong, fontSize: 15 },
  none: { marginTop: 24, marginBottom: 8, paddingVertical: 36, paddingHorizontal: 24 },
  foot: { marginTop: 22, marginHorizontal: 16, ...font(500, 12.5, 1.45) },
  reset: { alignSelf: 'center', marginTop: 16, marginBottom: 4, minHeight: 44, paddingHorizontal: 16, borderRadius: 999, justifyContent: 'center' },
  resetText: { fontFamily: tokens.font.bodyStrong, fontSize: 14 },
});
