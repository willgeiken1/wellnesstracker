import { memo, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { font } from '@/components/kit-style';
import type { ThemeColors, ThemeMode } from '@/design/tokens';
import { t } from '@/i18n/en';
import { rgba } from './depth';
import { EdGlyph } from './editor/glyphs';
import { StageGlow } from './editor/stage';
import { FRAMES } from './geometry';
import { sizesOf, stylesOf } from './model';
import { TileFrame } from './tile-frame';
import type { TrayPick } from './tray-card';
import type { PlacedTile } from './registry';
import type { TilePageConfig } from './types';
import { fill, sheetCard } from './ui';

/* ---------- previews are mounted a few a frame ----------
   A card draws its stage at once and its live tile a moment later: two tiles a frame, top of the sheet first. Opening Add a
   tile then never waits on every tile at once, so the sheet slides up without a stutter (the cause of the old tray's hitch). */
const waiting: (() => void)[] = [];
let pumping = false;
const nextFrame = (fn: () => void) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : setTimeout(fn, 16));
function pump() {
  for (let i = 0; i < 2 && waiting.length; i++) waiting.shift()!();
  if (waiting.length) nextFrame(pump); else pumping = false;
}
/** True once this card's turn to draw its tile has come. */
export function usePreviewSlot(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    const go = () => { if (live) setReady(true); };
    waiting.push(go);
    if (!pumping) { pumping = true; nextFrame(pump); }
    return () => { live = false; const i = waiting.indexOf(go); if (i >= 0) waiting.splice(i, 1); };
  }, []);
  return ready;
}

/** The tile fades in as it mounts (Reduce Motion: a shorter linear fade). */
function FadeIn({ rm, children }: { rm: boolean; children: React.ReactNode }) {
  const v = useSharedValue(0);
  useEffect(() => { v.value = withTiming(1, { duration: rm ? 150 : 280, easing: rm ? Easing.linear : Easing.bezier(0.2, 0.8, 0.2, 1) }); }, [rm, v]);
  const style = useAnimatedStyle(() => ({ opacity: v.value, transform: rm ? [] : [{ scale: 0.96 + 0.04 * v.value }] }));
  return <Animated.View pointerEvents="none" style={style}>{children}</Animated.View>;
}

export interface LibraryCardProps {
  /** The page the library adds to. */
  cfg: TilePageConfig;
  /** The tile as the page would hold it: its own, or another tab's. */
  tile: PlacedTile;
  /** The tab a tile from another tab comes from, for its small tag ('' for the page's own). */
  origin: string;
  /** The card's colour (see cardTint). */
  tint: string;
  pick: TrayPick;
  /** Already on the page: a check in place of +, and a tap opens its editor. */
  on: boolean;
  /** A wide card (Suggested for you): a bigger preview and what the tile shows under its name. */
  wide?: boolean;
  /** In a grid row, the card takes its share of the row instead of a fixed width. */
  cell?: boolean;
  onOpen: () => void;
  onAdd: () => void;
  colors: ThemeColors;
  mode: ThemeMode;
  rm: boolean;
}

/**
 * One tile in the library: the tile itself, drawn small on a soft stage in its colour, its name and one short line.
 * + puts it on the page as it is and the sheet stays open; a tile on the page shows a check. A tap opens its preview
 * (or, on the page, its editor).
 */
export const LibraryCard = memo(function LibraryCard({ cfg, tile, origin, tint, pick, on, wide, cell, onOpen, onAdd, colors, mode, rm }: LibraryCardProps) {
  const def = tile.def, key = tile.key, tag = on ? '' : origin;
  const ready = usePreviewSlot();
  const [held, setHeld] = useState(false);
  const [stageW, setStageW] = useState(wide ? 254 : 136);
  const f = FRAMES[pick.size] ?? FRAMES.M;
  const k = Math.min((stageW - 16) / f.w, (wide ? 120 : 88) / f.h, 1);
  const n = stylesOf(def).length, sizes = sizesOf(def, pick.style).length;
  const meta = on ? fill(t('tilesTrayOn'), { page: cfg.label })
    : n > 1 ? fill(t('tilesTrayStyles'), { n }) : sizes > 1 ? fill(t('tilesTraySizes'), { n: sizes }) : t('tilesLibOneStyle');
  const line = wide && !on && def.sub ? def.sub : meta;
  const from = tag ? fill(t('tilesLibFromTab'), { page: tag }) : '';
  const label = on ? fill(t('tilesLibOpenOn'), { title: def.title, page: cfg.label })
    : fill(t('tilesTrayOpen'), { title: from ? `${def.title}, ${from}` : def.title, sub: def.sub ? `${def.sub}.` : '', meta });
  return <View testID={`tray-card-${key}`} style={[s.card, wide ? s.wide : cell ? s.cell : s.narrow, sheetCard(colors, mode),
    mode === 'dark' && { backgroundColor: colors['surface-2'] }, held && !rm && { transform: [{ scale: 0.97 }] }]}>
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onOpen}
      onPressIn={() => setHeld(true)} onPressOut={() => setHeld(false)} style={({ pressed }) => pressed && !rm && s.down}>
      <View testID={`tray-stage-${key}`} onLayout={e => setStageW(e.nativeEvent.layout.width)} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        style={[s.pv, wide && s.pvWide, { boxShadow: `inset 0 0 0 1px ${colors.hair}` }]}>
        <StageGlow tint={tint} colors={colors} dark={mode === 'dark'} />
        {ready ? <FadeIn rm={rm}>
          <View style={{ width: f.w * k, height: f.h * k }}>
            <View style={{ width: f.w, height: f.h, transform: [{ scale: k }], transformOrigin: 'left top' }}>
              <TileFrame cfg={tile.cfg} def={def} host={cfg.id} cover={tile.cover} entry={pick} colors={colors} mode={mode} reduceMotion={rm} preview />
            </View>
          </View>
        </FadeIn> : null}
      </View>
      <Text style={[s.title, wide && s.titleWide, { color: colors.text }]}>{def.title}</Text>
      {tag ? <View style={s.lineRow}>
        <View testID={`tray-origin-${key}`} style={[s.tag, { backgroundColor: rgba(colors.text, 0.09) }]}>
          <Text style={[s.tagT, { color: colors.text }]}>{tag}</Text>
        </View>
        <Text style={[s.line, s.lineIn, { color: colors['text-muted'] }]}>{line}</Text>
      </View> : <Text style={[s.line, { color: on ? colors.success : colors['text-muted'] }]}>{line}</Text>}
    </Pressable>
    {on
      ? <View style={[s.badge, { backgroundColor: rgba(colors.success, 0.16) }]} pointerEvents="none"><EdGlyph name="check" size={16} color={colors.success} /></View>
      : <Pressable accessibilityRole="button" accessibilityLabel={fill(t('tilesTrayAddAsIs'), { title: def.title, page: cfg.label })} onPress={onAdd} hitSlop={7}
        style={({ pressed }) => [s.badge, { backgroundColor: colors.accent, boxShadow: `0 6px 14px -8px ${rgba(colors.accent, 0.8)}` }, pressed && !rm && { transform: [{ scale: 0.9 }] }]}>
        <EdGlyph name="plus" size={16} color={colors['on-accent']} />
      </Pressable>}
  </View>;
});

const s = StyleSheet.create({
  down: { opacity: 0.94 },
  card: { paddingTop: 6, paddingHorizontal: 6, paddingBottom: 11, borderRadius: 20 },
  narrow: { width: 148 },
  wide: { width: 266 },
  cell: { flex: 1, minWidth: 0 },
  pv: { height: 104, alignItems: 'center', justifyContent: 'center', borderRadius: 15, overflow: 'hidden' },
  pvWide: { height: 138 },
  title: { marginTop: 9, marginHorizontal: 5, ...font(600, 14, 1.25) },
  titleWide: { fontSize: 15 },
  line: { marginTop: 3, marginHorizontal: 5, ...font(500, 12, 1.35) },
  // The tab a tile from another tab comes from (`.tlb-org`): a small tinted label before the card's line.
  lineRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 5, marginTop: 3, marginHorizontal: 5 },
  lineIn: { flexShrink: 1, marginTop: 0, marginHorizontal: 0 },
  tag: { flexShrink: 0, borderRadius: 6, paddingHorizontal: 6, paddingTop: 1, paddingBottom: 1.5 },
  tagT: font(600, 11, 1.3),
  badge: { position: 'absolute', top: 12, right: 12, width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
});
