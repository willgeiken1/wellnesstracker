import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { Icon, KitText, List, ListFooter, SegmentedControl, Tappable, useKit } from '@/components/kit';
import { useTheme } from '@/design/theme-provider';
import { MAP_DEFAULTS, useMapPrefs, type MapPrefs, type MapStyle } from '@/features/home/hero/prefs';
import { ridgeColors, ridgeScene, type RidgeState } from '@/features/home/hero/ridge-scene';
import { tones } from '@/features/home/hero/tones';
import { st } from './copy';
import { Cl, H, ListRow, Panel } from './ui';

const f1 = (n: number) => String(Math.round(n * 10) / 10);

/** The Aurora option's picture (mockup `heroStylePreview(0)`): the night limb with its three pillar gauges, a ring of
 * contours on each hill and the score above. Drawn in the current palette and look. */
export function auroraPreview(c: Record<string, string>, mode: 'dark' | 'light') {
  const T = tones(c, mode), dk = mode !== 'light', W = 120, H = 78, cx = 60, R = 170, cy = 36 + R;
  const limbY = (x: number) => cy - Math.sqrt(R * R - (x - cx) * (x - cx));
  const arc = (x0: number, x1: number) => `M${f1(x0)} ${f1(limbY(x0))}A${R} ${R} 0 0 1 ${f1(x1)} ${f1(limbY(x1))}`;
  const col: Record<string, string> = { training: c.training, food: c.food, sleep: c.sleep }, fg = dk ? '#FFFFFF' : c.text;
  const hills: [number, number, string][] = [[34, 54, 'training'], [86, 52, 'food'], [61, 64, 'sleep']];
  let o = `<defs><clipPath id="pvc"><circle cx="${cx}" cy="${cy}" r="${R}"/></clipPath>` +
    `<linearGradient id="pvg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${T.limb}"/><stop offset=".35" stop-color="${T.base}"/></linearGradient></defs>` +
    `<rect width="${W}" height="${H}" fill="${c.bg}"/>`;
  if (dk) o += `<path d="${arc(-20, 140)}" fill="none" stroke="${T.air}" stroke-opacity=".18" stroke-width="6"/>`;
  o += `<circle cx="${cx}" cy="${cy}" r="${R}" fill="url(#pvg)"/><g clip-path="url(#pvc)">`;
  for (const [x, y, k] of hills) for (let q = 0; q < 3; q++) {
    const rx = 15 - q * 4.5, ry = 5.4 - q * 1.6, yy = y - q * 2.4;
    o += `<ellipse cx="${x}" cy="${f1(yy)}" rx="${f1(rx)}" ry="${f1(ry)}" fill="none" stroke="${col[k]}" stroke-opacity="${dk ? 0.22 : 0.16}" stroke-width="3"/>` +
      `<ellipse cx="${x}" cy="${f1(yy)}" rx="${f1(rx)}" ry="${f1(ry)}" fill="none" stroke="${dk ? '#FFFFFF' : col[k]}" stroke-opacity="${dk ? 0.8 : 0.9}" stroke-width=".8"/>`;
  }
  o += '</g>';
  // The limb gauge: Training, Sleep, Food in screen order.
  o += `<path d="${arc(-20, 140)}" fill="none" stroke="${T.air}" stroke-opacity="${dk ? 0.5 : 0.35}" stroke-width=".7"/>`;
  for (const [a, b, k, v] of [[9, 40, 'training', 0.4], [44, 76, 'sleep', 0.86], [80, 111, 'food', 0.62]] as const) {
    o += `<path d="${arc(a, b)}" fill="none" stroke="${fg}" stroke-opacity=".16" stroke-width="1.4" stroke-linecap="round"/>` +
      `<path d="${arc(a, a + (b - a) * v)}" fill="none" stroke="${col[k]}" stroke-width="1.8" stroke-linecap="round"/>`;
  }
  o += `<text x="60" y="${f1(limbY(60) - 8)}" text-anchor="middle" font-family="PlusJakartaSans_700Bold" font-size="15" letter-spacing="-.5" fill="${fg}">63</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice">${o}</svg>`;
}

/** The sample day both previews show (the mockup's SAMPLE): 63, training at 40%, food at 62%, sleep met. */
const SAMPLE: RidgeState = {
  v: [0.4, 0.62, 1], met: [0, 0, 1], rest: [false, false, false],
  tok: [[['24', 'v', 0], ['min', 'u', 2.5]], [['1,364', 'v', 0], ['kcal', 'u', 2.5]], [['8', 'v', 0], ['h', 'u', 0.5]]],
  of: ['', '', ''], label: ['Training', 'Food', 'Sleep'], pct: '63', cap: '', r: 1, ta: 1, f: [1, 1, 1],
};
/** The Ridgeline option's picture: the Home ridge scene, cropped to its peaks, with lines drawn 2.2 times as thick so they read small. */
export function ridgePreview(c: Record<string, string>, mode: 'dark' | 'light') {
  const K = ridgeColors(c, mode), W = 402, H = 352;
  const scene = ridgeScene(W, H, SAMPLE, K, { uid: 'pvr', detail: 1, labels: false, glow: 0.6 })
    .replace(/stroke-width="([\d.]+)"/g, (_, w: string) => `stroke-width="${f1(Number(w) * 2.2)}"`);
  return `<svg viewBox="0 44 ${W} 262" preserveAspectRatio="xMidYMid slice"><rect x="0" y="0" width="${W}" height="${H}" fill="${K.bg}"/>${scene}</svg>`;
}

/** The Numbers only option's picture (mockup `plainArt`): the day score and the three pillar bars, no artwork. */
export function plainPreview(c: Record<string, string>) {
  const fill = [0.8, 0.62, 0.9];
  const bars = (['training', 'food', 'sleep'] as const).map((k, i) => {
    const x = 9 + i * 26;
    return `<rect x="${x}" y="42" width="22" height="3.5" rx="1.75" fill="${c.text}" fill-opacity=".1"/><rect x="${x}" y="42" width="${(22 * fill[i]).toFixed(1)}" height="3.5" rx="1.75" fill="${c[k]}"/>`;
  }).join('');
  return `<svg viewBox="0 0 92 60" preserveAspectRatio="xMidYMid slice"><rect width="92" height="60" fill="${c['surface-2']}"/>` +
    `<text x="9" y="31" font-family="PlusJakartaSans_700Bold" font-size="22" letter-spacing="-1" fill="${c.text}">82</text>` +
    `<text x="39" y="31" font-family="PlusJakartaSans_600SemiBold" font-size="7" fill="${c['text-muted']}">${esc(st('settingsMapPlainToday'))}</text>${bars}</svg>`;
}
const esc = (v: string) => v.replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);

/** What Home shows at the top: one of the two maps, or the numbers alone. */
export type HomeMap = MapStyle | 'plain';
const MAPS: { id: HomeMap; name: 'settingsMapAurora' | 'settingsMapRidge' | 'settingsMapNumbers' }[] = [
  { id: 'aurora', name: 'settingsMapAurora' }, { id: 'ridge', name: 'settingsMapRidge' }, { id: 'plain', name: 'settingsMapNumbers' },
];
export const homeMapOf = (m: Pick<MapPrefs, 'map' | 'style'>): HomeMap => (m.map ? m.style : 'plain');
export const homeMapName = (id: HomeMap) => st(MAPS.find(x => x.id === id)!.name);
/** The picture of a Home map option, in the current palette and look. */
export function homeMapArt(id: HomeMap, c: Record<string, string>, mode: 'dark' | 'light') {
  return id === 'aurora' ? auroraPreview(c, mode) : id === 'ridge' ? ridgePreview(c, mode) : plainPreview(c);
}

/** `.st-maps button`: the picture (92 by 60 in proportion), its name under it, a ring round the one in use. */
function MapCard({ id, name, xml, selected, dim, onPress }: { id: HomeMap; name: string; xml: string; selected: boolean; dim: boolean; onPress: () => void }) {
  const k = useKit();
  return <Tappable dim="none" testID={`appearance-map-pick-${id}`} accessibilityRole="radio" accessibilityLabel={name} accessibilityState={{ checked: selected }}
    onPress={onPress} style={{ flex: 1, minWidth: 0, alignItems: 'center', gap: 8, borderRadius: 14 }}>
    <View style={{ width: '100%', aspectRatio: 92 / 60, borderRadius: 12, overflow: 'hidden', opacity: dim ? 0.45 : 1,
      boxShadow: selected ? `0px 0px 0px 2.5px ${k.cardBg}, 0px 0px 0px 4.5px ${k.c.accent}` : `0px 0px 0px 1px ${k.c['hair-2']}` }}>
      <SvgXml xml={xml} width="100%" height="100%" />
    </View>
    <KitText weight={selected ? 700 : 600} size={13.5} color={selected ? 'text' : 'text-muted'} style={{ textAlign: 'center' }}>{name}</KitText>
  </Tappable>;
}

function Seg<T extends string>({ title, sub, value, options, onChange }: { title: string; sub?: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return <ListRow title={title} sub={sub} right={<View style={{ width: 150 }}><SegmentedControl compact label={title} value={value} options={options} onChange={onChange} /></View>} />;
}

const DETAIL = [0, 1, 2] as const, GLOW = [0, 0.5, 1] as const;
const DETAIL_NAMES = ['settingsMapLight', 'settingsMapMedium', 'settingsMapRich'] as const;
const nearest = <T extends number>(list: readonly T[], v: number) => list.reduce((a, b) => Math.abs(b - v) < Math.abs(a - v) ? b : a);

/**
 * Appearance › Home map: the two maps and Numbers only as pictures, Show on Home, and the fine-tuning folded under Map
 * details. Every change saves at once and Home follows (features/home/hero/prefs); the Live Activity's looks follow it too.
 * `onPick` tells the page a map was picked (the Live Activity section stops peeking at another map's looks).
 */
export function MapSection({ onPick }: { onPick?: () => void }) {
  const k = useKit();
  const { colors, mode } = useTheme();
  const [m, set] = useMapPrefs();
  const [more, setMore] = useState(false);
  const now = homeMapOf(m);
  const xml = useMemo(() => Object.fromEntries(MAPS.map(x => [x.id, homeMapArt(x.id, colors, mode)])) as Record<HomeMap, string>,
    [colors, mode]);
  const pick = (id: HomeMap) => {
    set(id === 'plain' ? { map: false, hero: true } : { map: true, style: id, hero: true });
    onPick?.();
  };
  const tog = (title: string, key: keyof MapPrefs, sub?: string) =>
    <ListRow key={key} testID={`appearance-map-${key}`} title={title} sub={sub} toggle={m[key] as boolean} onToggle={v => set({ [key]: v })} />;
  const detailsValue = m.map ? st('settingsMapDetailValue', { detail: st(DETAIL_NAMES[m.detail]) }) : st(m.motion === 'calm' ? 'settingsMapCalm' : 'settingsMapFullMotion');
  const foot = m.hero ? `${st(now === 'plain' ? 'settingsMapFootPlain' : 'settingsMapFootMaps')} ${st('settingsMapFootFollows')}` : st('settingsMapFootOff');
  return <>
    <H>{st('settingsHomeMap')}</H>
    <Panel testID="appearance-map-styles">
      <View accessibilityRole="radiogroup" accessibilityLabel={st('settingsHomeMap')} style={{ flexDirection: 'row', gap: 10, paddingTop: 14, paddingHorizontal: 12, paddingBottom: 12 }}>
        {MAPS.map(x => <MapCard key={x.id} id={x.id} name={st(x.name)} xml={xml[x.id]} selected={now === x.id} dim={!m.hero} onPress={() => pick(x.id)} />)}
      </View>
      <Cl>{tog(st('settingsMapShow'), 'hero', st(m.hero ? 'settingsMapShowOn' : 'settingsMapHeroOff'))}</Cl>
      {m.hero ? <Cl><ListRow testID="appearance-map-details" title={st('settingsMapDetails')} value={detailsValue} expanded={more} chevron={false}
        accessibilityLabel={`${st('settingsMapDetails')}, ${detailsValue}`} onPress={() => setMore(v => !v)}
        right={<View style={{ marginHorizontal: -4, transform: [{ rotate: more ? '90deg' : '0deg' }] }}><Icon name="chevron-right" size={16} color={k.c.ghost} /></View>} /></Cl> : null}
    </Panel>
    <ListFooter>{foot}</ListFooter>
    {m.hero && more ? <View style={{ marginTop: 12 }}>
      <List testID="appearance-map-detail-rows" footer={st('settingsMapReduceMotion')}>
        {m.map ? <Seg title={st('settingsMapDetail')} value={String(m.detail) as '0' | '1' | '2'} onChange={v => set({ detail: Number(v) as 0 | 1 | 2 })}
          options={DETAIL.map(v => ({ value: String(v) as '0' | '1' | '2', label: st(DETAIL_NAMES[v]) }))} /> : null}
        {m.map ? <Seg title={st('settingsMapGlow')} value={String(nearest(GLOW, m.glow))} onChange={v => set({ glow: Number(v) })}
          options={GLOW.map((v, i) => ({ value: String(v), label: st((['settingsMapOff', 'settingsMapSoft', 'settingsMapFull'] as const)[i]) }))} /> : null}
        <Seg title={st('settingsMapMotion')} sub={st(m.motion === 'calm' ? 'settingsMapCalmSub' : 'settingsMapFullSub')} value={m.motion} onChange={v => set({ motion: v })}
          options={[{ value: 'full', label: st('settingsMapFull') }, { value: 'calm', label: st('settingsMapCalm') }]} />
        {m.map ? tog(st('settingsMapLabels'), 'labels') : null}
        {tog(st('settingsMapLines'), 'lines')}
        {tog(st('settingsMapWeek'), 'week')}
        <ListRow testID="appearance-map-reset" title={st('settingsMapResetDetails')} chevron={false}
          onPress={() => set({ ...MAP_DEFAULTS, hero: m.hero, map: m.map, style: m.style })} />
      </List>
    </View> : null}
  </>;
}
