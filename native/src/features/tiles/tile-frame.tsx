import { Component, createContext, memo, useContext, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { WithColors } from '@/design/theme-provider';
import { tokens, type ThemeColors, type ThemeMode } from '@/design/tokens';
import { gridTile, studioTile, type DepthShadow } from './depth';
import { BODY_TOP, FRAMES, HEAD_H, PAD } from './geometry';
import { optionValues, styleOf } from './model';
import { isPending } from './pending';
import { TILE_UNITS, TINT_KEY, tileUnits, tintedColors } from './look';
import { UNIT_KEYS, UnitOverrideContext } from '@/features/settings/unit-override';
import { TileIcon } from './tile-icon';
import { TileSurface } from './tile-surface';
import { reportCrash } from '@/telemetry/sdk';
import type { LayoutEntry, TileCover, TileDef, TilePageConfig, TilePageId, TileRender, TileRenderer, TileRenderProps, TileSize } from './types';

/** What a page's tile headers depend on (TileGrid's `refresh`). When it changes each tile works out its header again in
 * place: the tiles and their views stay as they are. */
export const TileRefreshContext = createContext('');

const noSubscribe = () => () => {};

function rendererFor(render: TileRender, size: TileSize): TileRenderer | null {
  if (typeof render === 'function') return render;
  return render[size] ?? render.M ?? render.S ?? render.L ?? null;
}

/** Catches a tile body that throws while it draws or in its effects, which the try around `render` can't: the tile keeps
 *  its frame and header with an empty body, and the rest of the page keeps working. It tries again when `reset` changes
 *  (the page's data, or the tile's size or style). */
export class TileCatch extends Component<{ reset: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  // Reported like any crash, so a tile that keeps failing shows up (scrubbed, and only while crash reports are on).
  componentDidCatch(error: Error) { try { reportCrash(error); } catch { /* reporting never adds a second failure */ } }
  componentDidUpdate(prev: { reset: string }) { if (this.state.failed && prev.reset !== this.props.reset) this.setState({ failed: false }); }
  render() { return this.state.failed ? null : this.props.children; }
}

export interface TileFrameProps {
  /** The configuration of the tab the tile comes from, and its catalogue entry there. */
  cfg: TilePageConfig;
  def: TileDef;
  /** The page the tile is placed on, when that is not its own tab. */
  host?: TilePageId;
  /** The page's cover over the tile's figures, drawn here when the tile's own body does not draw it (see TileCover.overlay). */
  cover?: TileCover;
  entry: Pick<LayoutEntry, 'size' | 'style' | 'options'>;
  colors: ThemeColors;
  mode: ThemeMode;
  reduceMotion: boolean;
  editing?: boolean;
  preview?: boolean;
  /** The lifted tile's deeper shadow while it is dragged. */
  lift?: readonly DepthShadow[];
}

/**
 * One tile: the frame's depth (Skia), the header (icon in the tile's colour, title, meta) and the body the tile's
 * renderer draws. Home's tiles use Home's own frame and draw their own header; a tile still on its pending stub gets
 * the engine's header so it reads as itself until its packet builds it.
 */
export const TileFrame = memo(function TileFrame({ cfg, def, host, cover, entry, colors: theme, mode, reduceMotion, editing = false, preview = false, lift }: TileFrameProps) {
  // The tile's own colour and units (the tile editor): its colour tokens swapped, its units in force for what it draws.
  const tintKey = entry.options[TINT_KEY], unitKey = UNIT_KEYS.map(k => entry.options[`u.${k}`] ?? '').join('|');
  const colors = useMemo(() => tintedColors(cfg, def, theme, tintKey), [cfg, def, theme, tintKey]);
  const offered = TILE_UNITS[`${cfg.id}:${def.id}` as keyof typeof TILE_UNITS];
  const units = useMemo(() => tileUnits(entry.options, offered), [unitKey, offered]); // eslint-disable-line react-hooks/exhaustive-deps
  const f = FRAMES[entry.size] ?? FRAMES.S;
  const v = styleOf(def, entry.style);
  const render = rendererFor(v.render, entry.size);
  const pending = !render || isPending(render);
  const head = def.head !== false || pending, refresh = useContext(TileRefreshContext);
  // A page's cover over a tile from another tab (Home's Hide numbers): drawn here, with the figures under it kept from VoiceOver.
  // The header's figure (Food's kcal left) goes too while covered, since the cover starts below the header.
  const opts = optionValues(def, v.key, entry.options);
  const coverOn = () => !!cover?.overlay && cover.covered(opts);
  const masked = useSyncExternalStore(cover?.overlay ? cover.subscribe : noSubscribe, coverOn, coverOn);
  const tint = (colors[def.color] as string | undefined) ?? colors.accent;
  const body = { w: f.w - PAD * 2, h: f.h - (head ? BODY_TOP + PAD : PAD * 2) };
  const props: TileRenderProps = {
    page: cfg.id, id: def.id, ...(host && host !== cfg.id ? { host } : null), size: entry.size, style: v.key, options: opts,
    frame: f, body, colors, tint, mode, reduceMotion, editing, preview, refresh,
  };
  let content: ReactNode = null, meta = '';
  try {
    content = render ? render(props) : null;
    const m = v.meta ?? def.meta;
    if (m && (entry.size !== 'S' || def.metaS)) meta = m(props) || '';
  } catch {
    // One tile failing to draw leaves the rest of the page working; it shows its frame and header only.
    content = null;
  }
  // Bodies that read the theme themselves (useTheme, useKit) draw in the tile's own colour too.
  const tinted = (n: ReactNode) => colors === theme ? n : <WithColors colors={colors}>{n}</WithColors>;
  const spec = cfg.variant === 'home' ? studioTile(colors, mode) : gridTile(colors, mode);
  return <View style={{ width: f.w, height: f.h }}>
    <TileSurface spec={spec} width={f.w} height={f.h} extraShadows={lift} />
    <View style={[styles.clip, { width: f.w, height: f.h }]}>
      {head ? <View style={styles.head}>
        <TileIcon name={def.icon} size={18} color={tint} />
        <Text numberOfLines={1} style={[styles.title, { color: colors.text }]}>{def.title}</Text>
        {meta && !masked ? <Text numberOfLines={1} style={[styles.meta, { color: colors['text-muted'] }]}>{meta}</Text> : null}
      </View> : null}
      <View pointerEvents={editing || preview ? 'none' : 'box-none'} accessibilityElementsHidden={masked}
        importantForAccessibility={masked ? 'no-hide-descendants' : 'auto'} style={[styles.body, { top: head ? BODY_TOP : PAD, width: body.w, height: body.h }]}>
        <TileCatch reset={`${refresh}\u0000${entry.size}\u0000${v.key}`}>
          {tinted(units ? <UnitOverrideContext.Provider value={units}>{content}</UnitOverrideContext.Provider> : content)}</TileCatch></View>
      {masked && cover?.overlay ? cover.overlay({ colors, w: f.w, h: f.h }) : null}
    </View>
  </View>;
});

const styles = StyleSheet.create({
  clip: { position: 'absolute', left: 0, top: 0, borderRadius: 20, overflow: 'hidden' },
  head: { position: 'absolute', left: PAD, top: PAD, right: PAD, height: HEAD_H, flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { flexShrink: 1, minWidth: 0, fontFamily: tokens.font.bodyStrong, fontSize: 14, lineHeight: 20 },
  meta: { marginLeft: 'auto', flexShrink: 0, paddingLeft: 4, fontFamily: tokens.font.body, fontSize: 13, lineHeight: 20 },
  body: { position: 'absolute', left: PAD },
});
