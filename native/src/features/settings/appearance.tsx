import { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Linking, Platform, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, ClipPath, Defs, G, Path, Polygon, Rect, SvgXml } from 'react-native-svg';
import { router } from 'expo-router';
import { Icon, KitText, List, ListFooter, SegmentedControl, Tappable as Pressable, alpha, useKit } from '@/components/kit';
import { useMapPrefs } from '@/features/home/hero/prefs';
import { LOOKS, type LookCase } from '@/features/workout/live-looks';
import { useTheme } from '@/design/theme-provider';
import { createTheme, palettes, tokens, type Palette, type ThemeOverride } from '@/design/tokens';
import { PAGE_KEYS } from '@/features/shell/pages';
import { useShellPrefs } from '@/features/shell/prefs';
import { APP_ICONS, applyAppIcon, iconArt, iconId, iconsSupported } from './app-icon';
import { st } from './copy';
import { useSettingsPrefs, type AppIconId, type Density } from './prefs';
import { Cl, H, ListRow, Panel, SetPage } from './ui';
import { MapSection, homeMapArt, homeMapName, homeMapOf } from './map-section';
import { LiveSection, useLiveLook } from './live-section';

/** `.st-tp`: a 78 x 128 pt phone in one look, drawn in the palette's colours for that look. */
function MiniPhone({ palette, look, half, selected }: { palette: Palette; look: 'dark' | 'light' | 'system'; half?: boolean; selected: boolean }) {
  const k = useKit();
  const draw = (mode: 'dark' | 'light') => {
    const c = createTheme(mode, palette);
    return <>
      <Rect x={0} y={0} width={78} height={128} fill={c.bg} />
      <Circle cx={21} cy={21} r={11} stroke={c.accent} strokeWidth={4} fill="none" />
      <Rect x={40} y={13} width={16} height={5} rx={2.5} fill={c.training} />
      <Rect x={40} y={23} width={12} height={5} rx={2.5} fill={c.food} />
      <Rect x={8} y={30} width={62} height={44} rx={9} fill={c.surface} />
      <Rect x={8} y={80} width={62} height={38} rx={9} fill={c.surface} />
      <Rect x={16} y={90} width={30} height={5} rx={2.5} fill={c.recovery} />
      <Rect x={16} y={101} width={20} height={5} rx={2.5} fill={c['hair-2']} />
    </>;
  };
  const edge = look === 'light' ? createTheme('light', palette)['hair-2'] : createTheme('dark', palette)['hair-2'];
  return <View style={{ width: 78, height: 128, borderRadius: 16, overflow: 'hidden',
    boxShadow: selected ? `0px 0px 0px 2.5px ${k.c.accent}` : `0px 0px 0px 1px ${edge}` }}>
    <Svg width={78} height={128} viewBox="0 0 78 128">
      {half ? <>
        <Defs><ClipPath id="st-half"><Polygon points="78,0 78,128 0,128" /></ClipPath></Defs>
        {draw('dark')}
        <G clipPath="url(#st-half)">{draw('light')}</G>
      </> : draw(look === 'light' ? 'light' : 'dark')}
    </Svg>
  </View>;
}

function ThemeOption({ value, label, selected, onPress, art }: { value: ThemeOverride; label: string; selected: boolean; onPress: () => void; art: React.ReactNode }) {
  const k = useKit();
  return <Pressable dim="none" testID={`appearance-theme-${value}`} accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ checked: selected }}
    onPress={onPress} style={{ flex: 1, alignItems: 'center', gap: 8, paddingVertical: 6, borderRadius: 16 }}>
    {art}
    <KitText weight={600} size={14}>{label}</KitText>
    <View style={{ width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center',
      borderWidth: 2, borderColor: selected ? k.c.accent : k.c['hair-2'], backgroundColor: selected ? k.c.accent : 'transparent' }}>
      {selected ? <Icon name="check" size={13} color={k.c['on-accent']} /> : null}
    </View>
  </Pressable>;
}

const PILLARS = ['training', 'food', 'recovery', 'sleep', 'water'] as const;

/** `.st-pdots`: the five pillar colours as short bars. */
function PillarDots({ c, style }: { c: Record<string, string>; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ flexDirection: 'row', gap: 5 }, style]}>
    {PILLARS.map(key => <View key={key} style={{ width: 16, height: 6, borderRadius: 3, backgroundColor: c[key] }} />)}
  </View>;
}

/** The five fifths of a 34 pt disc from the top, clockwise (`conic-gradient(from -90deg …)`). */
const SLICES = PILLARS.map((_, i) => {
  const at = (f: number) => { const a = (f * 2 - 0.5) * Math.PI; return `${(17 + 17 * Math.cos(a)).toFixed(2)} ${(17 + 17 * Math.sin(a)).toFixed(2)}`; };
  return `M17 17L${at(i / 5)}A17 17 0 0 1 ${at((i + 1) / 5)}Z`;
});

/** `.st-sw button`: one palette as a swatch, its accent in the middle and its five pillar colours round it. */
function Swatch({ id, selected, onPress }: { id: Palette; selected: boolean; onPress: () => void }) {
  const k = useKit(), { mode, reduceMotion } = useTheme();
  const p = tokens.palettes[id], c = p[mode] as unknown as Record<string, string>, isDefault = id === palettes[0];
  return <Pressable dim="none" testID={`appearance-palette-${id}`} accessibilityRole="radio" accessibilityState={{ checked: selected }}
    accessibilityLabel={p.name + (isDefault ? `, ${st('settingsDefaultLower')}` : '')} onPress={onPress}
    style={({ pressed }) => ({ width: `${100 / 6}%` as `${number}%`, height: 50, borderRadius: 14, alignItems: 'center', justifyContent: 'center', transform: [{ scale: pressed && !reduceMotion ? 0.92 : 1 }] })}>
    <View style={{ width: 34, height: 34, borderRadius: 17, boxShadow: selected ? `0px 0px 0px 2.5px ${k.cardBg}, 0px 0px 0px 4.5px ${k.c.text}` : undefined }}>
      <Svg width={34} height={34} viewBox="0 0 34 34">
        {SLICES.map((d, i) => <Path key={i} d={d} fill={c[PILLARS[i]]} />)}
        <Circle cx={17} cy={17} r={12} fill={k.cardBg} />
        <Circle cx={17} cy={17} r={11} fill={c.accent} />
      </Svg>
    </View>
  </Pressable>;
}

/** `.st-icons`: the three app icons, each drawn in the current palette and look. */
function IconOption({ id, name, selected, onPress }: { id: AppIconId; name: string; selected: boolean; onPress: () => void }) {
  const k = useKit(), { palette, mode } = useTheme();
  return <Pressable dim="none" testID={`appearance-icon-${id}`} accessibilityRole="radio" accessibilityLabel={name} accessibilityState={{ checked: selected }}
    onPress={onPress} style={{ flex: 1, alignItems: 'center', gap: 9, paddingVertical: 4, borderRadius: 14 }}>
    <View style={{ width: 62, height: 62, borderRadius: 15, overflow: 'hidden',
      boxShadow: selected ? `0px 0px 0px 2.5px ${k.c.bg}, 0px 0px 0px 5px ${k.c.accent}` : `0px 0px 0px 1px ${k.c['hair-2']}` }}>
      <Image source={iconArt(id, palette, mode)} style={{ width: 62, height: 62 }} accessible={false} />
    </View>
    <KitText weight={600} size={13} color={selected ? 'text' : 'text-muted'}>{name}</KitText>
  </Pressable>;
}

const DENSITY_PAD: Record<Density, number> = { airy: 14, balanced: 10, dense: 6 };

/** `.st-look`: your look at a glance, the map on Home, the palette, the theme and the Live Activity look. */
function LookCard() {
  const k = useKit(), { palette, mode, override, colors } = useTheme();
  const [m] = useMapPrefs();
  const live = useLiveLook();
  const p = tokens.palettes[palette], now = st(mode === 'dark' ? 'settingsDark' : 'settingsLight');
  const theme = override === 'system' ? st('settingsLookSystemNow', { now }) : now;
  const map = homeMapOf(m), line2 = m.hero ? st('settingsLookOnHome', { map: homeMapName(map) }) : st('settingsLookNoMap');
  const look = st(LOOKS[live.kind][live.pick].name);
  const pictured = m.hero ? map : 'plain';
  const art = useMemo(() => homeMapArt(pictured, colors, mode), [pictured, colors, mode]);
  return <View testID="appearance-look" accessible accessibilityLabel={st('settingsLookAria', { palette: p.name, theme, map: line2, look })}
    style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, paddingLeft: 12, paddingRight: 14, marginTop: 4, marginBottom: 2,
      backgroundColor: k.cardBg, borderRadius: 20, boxShadow: k.cardEdge }}>
    <View style={{ width: 104, height: 68, borderRadius: 13, overflow: 'hidden', boxShadow: `0px 0px 0px 1px ${k.c['hair-2']}` }}>
      <SvgXml xml={art} width={104} height={68} />
    </View>
    <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
      <KitText weight={700} size={18} lineHeight={1.2} tracking={-0.015}>{p.name}</KitText>
      <KitText weight={500} size={13.5} lineHeight={1.3} color="text-muted">{`${theme} · ${line2}`}</KitText>
      <KitText weight={500} size={13.5} lineHeight={1.3} color="text-muted">{st('settingsLookLive', { look })}</KitText>
      <PillarDots c={tokens.palettes[palette][mode] as unknown as Record<string, string>} style={{ marginTop: 4 }} />
    </View>
  </View>;
}

/**
 * Settings › Appearance (Dec 6): your look at a glance, then the big choices first: Theme, Colours, Home map and the Live
 * Activity that follows the map. Then App icon, Layout (tab bar, density) and Accessibility. Every choice shows its own
 * preview and saves at once, with no message over the screen.
 */
export default function Appearance() {
  const k = useKit();
  const { override, setOverride, palette, setPalette, mode, trueBlack, setTrueBlack, persistenceError } = useTheme();
  const [prefs, setPref] = useSettingsPrefs();
  const [shell] = useShellPrefs();
  const [peek, setPeek] = useState<LookCase | null>(null);
  const icon = iconId(prefs.look.icon);
  const now = st(mode === 'dark' ? 'settingsDark' : 'settingsLight');
  const shown = PAGE_KEYS.filter(key => !shell.hidden[key]).length, all = PAGE_KEYS.length;
  const showIcons = Platform.OS === 'web' || iconsSupported();
  const pal = tokens.palettes[palette], isDefault = palette === palettes[0];

  // The home screen icon changes once, as the person leaves, and only if the icon, the palette or the look moved here.
  const latest = useRef({ icon, palette, mode }), start = useRef(`${icon}|${palette}|${mode}`);
  useEffect(() => { latest.current = { icon, palette, mode }; });
  useEffect(() => () => {
    const { icon: i, palette: p, mode: m } = latest.current;
    if (`${i}|${p}|${m}` !== start.current) void applyAppIcon(i, p, m);
  }, []);

  const dp = DENSITY_PAD[prefs.look.density];
  const rows: [string, string, string][] = [['training', 'Legs A', '24 min'], ['food', st('settingsLunch'), '618 kcal'], ['sleep', st('settingsNightRoutine'), '9:30 PM']];
  return <SetPage back={st('settings')} title={st('appearance')} testID="settings-appearance">
    <LookCard />

    <H>{st('settingsTheme')}</H>
    <Panel>
      <View accessibilityRole="radiogroup" accessibilityLabel={st('settingsTheme')} style={{ flexDirection: 'row', gap: 10, paddingTop: 16, paddingHorizontal: 12, paddingBottom: 14 }}>
        <ThemeOption value="system" label={st('settingsSystem')} selected={override === 'system'} onPress={() => setOverride('system')}
          art={<MiniPhone palette={palette} look="system" half selected={override === 'system'} />} />
        <ThemeOption value="dark" label={st('settingsDark')} selected={override === 'dark'} onPress={() => setOverride('dark')}
          art={<MiniPhone palette={palette} look="dark" selected={override === 'dark'} />} />
        <ThemeOption value="light" label={st('settingsLight')} selected={override === 'light'} onPress={() => setOverride('light')}
          art={<MiniPhone palette={palette} look="light" selected={override === 'light'} />} />
      </View>
      <Cl><ListRow testID="appearance-true-black" title={st('settingsTrueBlack')} sub={st(mode === 'dark' ? 'settingsTrueBlackSub' : 'settingsTrueBlackOnlyDark')}
        toggle={trueBlack} onToggle={setTrueBlack} /></Cl>
    </Panel>
    <ListFooter>{override === 'system' ? st('settingsThemeFootSystem', { now }) : st('settingsThemeFootFixed', { now })}</ListFooter>

    <H>{st('settingsColours')}</H>
    <Panel testID="appearance-palettes">
      <View accessibilityRole="radiogroup" accessibilityLabel={st('settingsPalette')} style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 4, paddingTop: 12, paddingHorizontal: 8, paddingBottom: 2 }}>
        {palettes.map(id => <Swatch key={id} id={id} selected={palette === id} onPress={() => setPalette(id)} />)}
      </View>
      <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 8,
        paddingTop: 8, paddingHorizontal: 16, paddingBottom: 14, borderTopWidth: 1, borderTopColor: k.c.hair }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', flexShrink: 1, minWidth: 0 }}>
          <KitText testID="appearance-colour-name" weight={600} size={15.5} lineHeight={1.2} style={{ flexShrink: 1 }}>{pal.name}</KitText>
          {isDefault ? <KitText weight={500} size={13} color="text-muted" style={{ marginLeft: 6 }}>{st('settingsDefault')}</KitText> : null}
        </View>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"><PillarDots c={pal[mode] as unknown as Record<string, string>} /></View>
      </View>
    </Panel>
    <ListFooter>{st('settingsColoursFoot')}</ListFooter>

    <MapSection onPick={() => setPeek(null)} />

    <LiveSection peek={peek} setPeek={setPeek} />

    {showIcons && <>
      <H>{st('settingsAppIcon')}</H>
      <Panel testID="appearance-icons">
        <View accessibilityRole="radiogroup" accessibilityLabel={st('settingsAppIcon')} style={{ flexDirection: 'row', gap: 8, paddingTop: 18, paddingHorizontal: 10, paddingBottom: 14 }}>
          {APP_ICONS.map(item => <IconOption key={item.id} id={item.id} name={item.name} selected={icon === item.id} onPress={() => setPref('look.icon', item.id)} />)}
        </View>
      </Panel>
      <ListFooter>{st('settingsAppIconFoot')}</ListFooter>
    </>}

    <H>{st('settingsLayout')}</H>
    <List footer={st(shown < all ? 'settingsTabBarFootHidden' : 'settingsTabBarFoot')}>
      <ListRow testID="appearance-tab-bar" title={st('settingsTabsOnBar')} value={st('settingsNofM', { n: shown, m: all })} chevron onPress={() => router.push('/tab-bar')} />
    </List>
    <Panel style={{ marginTop: 12 }}>
      <View style={{ paddingTop: 12, paddingHorizontal: 16, paddingBottom: 14 }}>
        <KitText weight={600} size={15.5} style={{ marginBottom: 10 }}>{st('settingsDensity')}</KitText>
        <SegmentedControl label={st('settingsDensity')} value={prefs.look.density} onChange={v => setPref('look.density', v)}
          options={[{ value: 'airy', label: st('settingsAiry') }, { value: 'balanced', label: st('settingsBalanced') }, { value: 'dense', label: st('settingsDense') }]} />
        <View accessible={false} importantForAccessibility="no-hide-descendants" style={{ marginTop: 12, borderRadius: 14, overflow: 'hidden', backgroundColor: k.dark ? k.c['surface-2'] : k.c.bg }}>
          {rows.map(([color, label, value], i) => <View key={label} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: dp, paddingHorizontal: 12,
            borderTopWidth: i ? 1 : 0, borderTopColor: k.c.hair }}>
            <View style={{ width: 22, height: 22, borderRadius: 7, backgroundColor: alpha(k.tok(color), 0.22) }} />
            <KitText weight={600} size={13.5} style={{ flex: 1 }}>{label}</KitText>
            <KitText weight={700} size={13} color="text-muted" numeric>{value}</KitText>
          </View>)}
        </View>
      </View>
    </Panel>
    <ListFooter>{st('settingsDensitySpacingFoot')}</ListFooter>

    <H>{st('settingsAccessibility')}</H>
    <List footer={st('settingsReduceTransparencyFoot')}>
      <ListRow testID="appearance-reduce-transparency" title={st('settingsReduceTransparency')} value={st('settingsIosSettings')} chevron={false}
        right={<View style={{ marginHorizontal: -4 }}><Icon name="ext" size={16} color={k.c.ghost} /></View>} onPress={() => { void Linking.openSettings().catch(() => {}); }} />
    </List>
    {persistenceError && <KitText weight={500} size={13} color="danger" accessibilityRole="alert" style={{ marginTop: 12, marginHorizontal: 16 }}>{st('preferenceError')}</KitText>}
  </SetPage>;
}
