import type { ReactNode } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { KitText, ListFooter, Tappable, alpha, mix, useKit } from '@/components/kit';
import type { MessageKey } from '@/i18n/en';
import { WK_DEFAULTS, WK_KEYS, WK_OPTIONS, lookChanged, readWorkoutLook, type WorkoutLook } from '@/features/workout/logger/look';
import { Glyph } from '@/features/workout/logger/glyph';
import { st } from './copy';
import { useSettingsPrefs } from './prefs';
import { H } from './ui';

type Ink = { bg: string; card: string; cardLine?: string; sheet: string; line: string; pale: string; go: string; on: string; ring: string; stroke: string };

/** The little phone for each choice (`.mp`): a 60 × 100 sketch of the logger in that layout. */
function Mini({ id, ink }: { id: string; ink: Ink }) {
  const out: ReactNode[] = [];
  let n = 0;
  const r = (x: number, y: number, w: number, h: number, rx: number, fill: string, extra: object = {}) =>
    out.push(<Rect key={n++} x={x} y={y} width={w} height={h} rx={rx} fill={fill} {...extra} />);
  const line = (x: number, y: number, w: number, h = 3) => r(x, y, w, h, h / 2, ink.line);
  const card = (x: number, y: number, w: number, h: number, dim = false) =>
    r(x, y, w, h, 5, ink.card, { opacity: dim ? 0.55 : 1, ...(ink.cardLine ? { stroke: ink.cardLine, strokeWidth: 0.7 } : {}) });
  const rows = (x: number, y: number, count: number, gap: number, hi = -1) => {
    for (let i = 0; i < count; i++) { line(x + 4, y + i * gap, 22); r(x + 32, y + i * gap - 1.5, 10, 6, 3, hi === i ? ink.go : ink.pale); }
  };
  const dot = (cx: number, cy: number, rad: number, fill: string, extra: object = {}) => out.push(<Circle key={n++} cx={cx} cy={cy} r={rad} fill={fill} {...extra} />);
  const path = (d: string, accent = false) => out.push(<Path key={n++} d={d} fill="none" stroke={accent ? ink.go : ink.stroke} strokeWidth={accent ? 2 : 1.6}
    strokeLinecap="round" strokeLinejoin="round" />);
  const top = () => line(8, 7, 18);
  if (id === 'list') { top(); card(6, 15, 48, 8); line(10, 18, 16, 2.4); card(6, 27, 48, 42); rows(6, 35, 3, 10); card(6, 73, 48, 22, true); line(10, 79, 20); }
  else if (id === 'swipe') { top(); card(-3, 22, 6, 58, true); card(57, 22, 6, 58, true); card(9, 16, 42, 70); rows(5, 30, 4, 11);
    dot(24, 93, 1.7, ink.pale); dot(30, 93, 1.7, ink.go); dot(36, 93, 1.7, ink.pale); }
  else if (id === 'jump') { card(6, 6, 48, 9); path('M10 9h6M10 11.5h6'); line(20, 9, 18); card(6, 19, 48, 50); rows(6, 30, 3, 11); card(6, 73, 48, 22, true); line(10, 79, 20); }
  else if (id === 'pages') { top(); card(4, 15, 52, 66); rows(4, 28, 4, 11); path('M26 89l4-3 4 3'); line(19, 93, 22); }
  else if (id === 'rail') { top(); r(12, 18, 2, 76, 1, ink.pale); dot(13, 21, 3, ink.pale); dot(13, 33, 3, ink.pale); dot(13, 51, 3.6, ink.go);
    dot(13, 76, 3, ink.bg, { stroke: ink.ring, strokeWidth: 1.4 }); line(20, 19.5, 24); line(20, 31.5, 20); card(19, 41, 36, 20); line(23, 46, 18);
    r(43, 49, 9, 6, 3, ink.go); line(20, 74.5, 22); }
  else if (id === 'float') { top(); card(6, 15, 48, 52); rows(6, 24, 4, 11); r(9, 80, 42, 12, 6, ink.go); dot(16, 86, 3, ink.on, { opacity: 0.85 }); }
  else if (id === 'log') { top(); card(6, 15, 48, 52); rows(6, 24, 4, 11, 2); r(16, 73, 28, 6, 3, ink.pale); }
  else if (id === 'inline') { top(); card(6, 15, 48, 60); rows(6, 24, 2, 11); r(10, 40, 40, 9, 4.5, ink.go); rows(6, 56, 2, 11); }
  else if (id === 'header') { r(8, 6.5, 22, 4, 2, ink.go); r(6, 13, 48, 2, 1, ink.pale); r(6, 13, 30, 2, 1, ink.go); card(6, 19, 48, 52); rows(6, 28, 4, 11); }
  else if (id === 'sheet') { top(); card(6, 15, 48, 52); rows(6, 24, 4, 11);
    out.push(<Path key={n++} d="M0 82a8 8 0 018-8h44a8 8 0 018 8v18H0z" fill={ink.sheet} {...(ink.cardLine ? { stroke: ink.cardLine, strokeWidth: 0.7 } : {})} />);
    r(26, 77, 8, 2, 1, ink.pale); line(8, 84, 24); r(8, 91, 14, 4, 2, ink.go); }
  else if (id === 'stretch') { card(3, 5, 54, 92); r(26, 8.5, 8, 2, 1, ink.pale); line(8, 16, 22, 3.5); r(8, 24, 16, 5, 2.5, ink.go);
    path('M9 64l9-5 9 3 9-9 9 2 7-8', true); line(8, 74, 40); line(8, 82, 30); }
  return <Svg width={40} height={66} viewBox="0 0 60 100">
    <Rect width={60} height={100} fill={ink.bg} />
    {out}
  </Svg>;
}

/**
 * Appearance › Workout (`.setp`): how the in-workout screen moves between exercises, where its rest timer sits and how an
 * exercise's details open. Each choice applies at once, on a workout in progress too, and syncs like the other picks.
 */
export function WorkoutSection() {
  const k = useKit(), { c } = k;
  const [prefs, setPref] = useSettingsPrefs();
  const look = readWorkoutLook(prefs.look.wk);
  const ink: Ink = {
    bg: c.bg, card: k.dark ? c['surface-2'] : '#FFFFFF', cardLine: k.dark ? undefined : c['hair-2'],
    sheet: k.dark ? mix(c.text, c['surface-2'], 0.12) : '#FFFFFF', line: alpha(c.text, 0.34), pale: alpha(c.text, 0.16),
    go: c.training, on: c['on-accent'], ring: alpha(c.text, 0.4), stroke: alpha(c.text, 0.45),
  };
  const Q: Record<keyof WorkoutLook, MessageKey> = { nav: 'wkNavQ', rest: 'wkRestQ', info: 'wkInfoQ' };
  const FOOT: Partial<Record<keyof WorkoutLook, MessageKey>> = { rest: 'wkRestFoot', info: 'wkInfoFoot' };
  const group = (key: keyof WorkoutLook, i: number) => <View key={key} style={{ marginTop: i ? 14 : 0 }}>
    <View testID={`appearance-wk-${key}`} accessibilityRole="radiogroup" accessibilityLabel={st(Q[key])}
      style={{ backgroundColor: k.cardBg, borderRadius: 20, overflow: 'hidden', boxShadow: k.cardEdge }}>
      <KitText weight={700} size={15.5} lineHeight={1.2} style={{ paddingTop: 15, paddingHorizontal: 16, paddingBottom: 4 }}>{st(Q[key])}</KitText>
      {(WK_OPTIONS[key] as readonly string[]).map((id, j) => {
        const on = look[key] === id, isDefault = WK_DEFAULTS[key] === id;
        const name = st(`wkName_${id}` as MessageKey), sub = st(`wkSub_${id}` as MessageKey);
        return <Tappable key={id} dim="row" testID={`appearance-wk-${key}-${id}`} accessibilityRole="radio" accessibilityState={{ checked: on }}
          accessibilityLabel={isDefault ? `${name}, ${st('settingsDefault')}` : name} accessibilityHint={sub} onPress={() => setPref(`look.wk.${key}`, id)}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 13, paddingVertical: 10, paddingLeft: 16, paddingRight: 14 }}>
          {j > 0 && <View style={{ position: 'absolute', top: 0, left: 69, right: 0, height: 1, backgroundColor: c.hair }} />}
          <View style={{ width: 40, height: 66, borderRadius: 9, overflow: 'hidden',
            boxShadow: on ? `0px 0px 0px 2px ${k.cardBg}, 0px 0px 0px 4px ${c.accent}` : `0px 0px 0px 1px ${c['hair-2']}` }}>
            <Mini id={id} ink={ink} />
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline' }}>
              <KitText weight={600} size={15} lineHeight={1.25} style={{ flexShrink: 1 }}>{name}</KitText>
              {isDefault ? <KitText weight={500} size={12.5} color="text-muted" style={{ marginLeft: 7 }}>{st('settingsDefault')}</KitText> : null}
            </View>
            <KitText weight={500} size={13} lineHeight={1.35} color="text-muted">{sub}</KitText>
          </View>
          <View style={{ width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center',
            backgroundColor: on ? c.accent : 'transparent', boxShadow: on ? undefined : `inset 0px 0px 0px 2px ${c['hair-2']}` }}>
            {on ? <Glyph name="check" size={13} weight={3} color={c['on-accent']} /> : null}
          </View>
        </Tappable>;
      })}
    </View>
    {FOOT[key] ? <ListFooter>{st(FOOT[key]!)}</ListFooter> : null}
  </View>;
  return <>
    <H>{st('wkSection')}</H>
    {WK_KEYS.map(group)}
    {lookChanged(look) && <View style={{ marginTop: 22, backgroundColor: k.cardBg, borderRadius: 20, overflow: 'hidden', boxShadow: k.cardEdge }}>
      <Tappable dim="row" testID="appearance-wk-reset" accessibilityRole="button" accessibilityLabel={st('wkReset')} onPress={() => setPref('look.wk', { ...WK_DEFAULTS })}
        style={{ height: 50, alignItems: 'center', justifyContent: 'center' }}>
        <KitText weight={600} size={15.5} lineHeight={1} color={c.accent}>{st('wkReset')}</KitText>
      </Tappable>
    </View>}
    <ListFooter>{st('wkEndFoot')}</ListFooter>
  </>;
}
