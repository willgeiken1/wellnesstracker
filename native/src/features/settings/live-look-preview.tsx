import { useState, type ReactNode } from 'react';
import { Pressable, Text, View, type TextStyle, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop, SvgXml } from 'react-native-svg';
import { SvgText } from '@/components/svg-text';
import { tokens } from '@/design/tokens';
import { LOOKS, type LookCase, type LookColors, type LookSpec } from '@/features/workout/live-looks';
import { st } from './copy';

/*
 * The workout's Live Activity as Settings shows it: the Lock Screen card and the Dynamic Island in one of the fifteen looks
 * (features/workout/live-looks.ts), drawn from a sample workout. The same shapes and sizes as the widget
 * (modules/insight-live-activity/ios/widget/WorkoutLooks.swift) and the mockup (lastyles.js); the card is always dark.
 */

export type LookMoment = 'lift' | 'rest' | 'ready' | 'done';
export type LookAction = 'log' | 'skip' | 'add' | 'w-' | 'w+' | 'r-' | 'r+';

/** A sample workout for previews: Legs A, 24 minutes in, set 3 of 4 of back squats, a 90 second rest 26 seconds in. */
export interface LookSample { moment: LookMoment; w: number; r: number; unit: 'lb' | 'kg'; left: number }
export function lookSample(moment: LookMoment, unit: 'lb' | 'kg' = 'lb'): LookSample {
  return { moment, w: unit === 'kg' ? 85 : 185, r: 8, unit, left: 64 };
}
const REST_TOTAL = 90, SET_NO = 3, SET_OF = 4;
const groupNum = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const clockOf = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.max(0, Math.round(sec % 60))).padStart(2, '0')}`;

/* ---------- shapes (lastyles.js), as SVG for SvgXml ---------- */
const f1 = (n: number) => String(Math.round(n * 10) / 10);
type Pt = [number, number];
let uid = 0;
function ridgePts(w: number, base: number, amp: number, seed: number, step = 4): Pt[] {
  const pk = (v: number, e: number) => Math.pow(1 - Math.abs(Math.sin(v)), e), out: Pt[] = [];
  for (let x = -4; x <= w + 4; x += step) {
    const t = x / w;
    out.push([x, base - amp * (0.55 * pk(t * 4.1 + seed, 1.6) + 0.3 * pk(t * 9.3 + seed * 2.1, 2) + 0.15 * (0.5 + 0.5 * Math.sin(t * 21 + seed * 0.7)))]);
  }
  return out;
}
const pathOf = (p: Pt[]) => p.map((q, i) => `${i ? 'L' : 'M'}${f1(q[0])} ${f1(q[1])}`).join('');
const topOf = (p: Pt[]) => p.reduce((a, b) => (b[1] < a[1] ? b : a));
const gRidge = (id: string, C: LookColors) => `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${C.tr}"/><stop offset=".5" stop-color="${C.fo}"/><stop offset="1" stop-color="${C.sl}"/></linearGradient>`;
const gAir = (id: string, C: LookColors) => `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${C.ac}"/><stop offset="1" stop-color="${C.air2}"/></linearGradient>`;
/** The share of a mark still to go, as a clip from the left (the widget masks with the live timer the same way). */
const clip = (id: string, w: number, h: number, fr: number) => `<clipPath id="${id}"><rect x="-10" y="-10" width="${f1(10 + w * fr)}" height="${h + 20}"/></clipPath>`;

function ridgeLine(C: LookColors, w: number, h: number, y: number, amp: number, seed: number, fr: number, o: { sw?: number; glow?: number; summit?: boolean }) {
  const id = `lxg${++uid}`, p = ridgePts(w, y, amp, seed), d = pathOf(p), s = topOf(p), sw = o.sw ?? 1.5, part = fr < 1 ? ` clip-path="url(#c${id})"` : '';
  let g = `<defs>${gRidge(id, C)}${clip(`c${id}`, w, h, fr)}</defs>`;
  if (fr < 1) g += `<path d="${d}" fill="none" stroke="#FFFFFF" stroke-opacity=".1" stroke-width="${sw}"/>`;
  // The soft glow under the line: a wider, fainter stroke.
  g += `<g${part}><path d="${d}" fill="none" stroke="url(#${id})" stroke-width="4" stroke-opacity="${f1((o.glow ?? 0.5) * 0.5)}" stroke-linecap="round"/>` +
    `<path d="${d}" fill="none" stroke="url(#${id})" stroke-width="${sw}" stroke-linecap="round"/></g>`;
  if (o.summit && fr >= 1) g += `<circle cx="${f1(s[0])}" cy="${f1(s[1])}" r="6" fill="none" stroke="${C.fo}" stroke-opacity=".45" stroke-width=".8"/><circle cx="${f1(s[0])}" cy="${f1(s[1])}" r="2.6" fill="${C.fo}"/>`;
  return g;
}
function limb(C: LookColors, w: number, h: number, lift: number, fr: number) {
  const id = `lxl${++uid}`, R = 620, cx = w / 2, cy = h - lift + R, yA = (x: number) => cy - Math.sqrt(R * R - (x - cx) * (x - cx)), x0 = -6, x1 = w + 6;
  const d = `M${x0} ${f1(yA(x0))}A${R} ${R} 0 0 1 ${x1} ${f1(yA(x1))}`, part = fr < 1 ? ` clip-path="url(#c${id})"` : '';
  let g = `<defs>${gAir(id, C)}<radialGradient id="r${id}" cx="50%" cy="100%" r="70%"><stop offset="0" stop-color="${C.ac}" stop-opacity=".22"/><stop offset="1" stop-color="${C.ac}" stop-opacity="0"/></radialGradient>${clip(`c${id}`, w, h, fr)}</defs>`;
  g += `<rect x="0" y="${f1(h - lift - 46)}" width="${w}" height="${f1(lift + 46)}" fill="url(#r${id})"/><path d="${d}L${x1} ${h}L${x0} ${h}Z" fill="#0C0B10"/>`;
  if (fr < 1) g += `<path d="${d}" fill="none" stroke="#FFFFFF" stroke-opacity=".1" stroke-width="1.5"/>`;
  return g + `<g${part}><path d="${d}" fill="none" stroke="url(#${id})" stroke-width="5" stroke-opacity=".3"/><path d="${d}" fill="none" stroke="url(#${id})" stroke-width="1.5" stroke-linecap="round"/></g>`;
}
interface DecoState { rest: boolean; fr: number; sf: number; ended: boolean; island: boolean }
function deco(C: LookColors, o: LookSpec, k: DecoState, w: number, h: number): string {
  switch (o.deco) {
    case 'horizon': return ridgeLine(C, w, h, h - 6, 11, 1.1, k.rest ? k.fr : 1, { summit: !k.rest, glow: 0.45 });
    case 'rule': return ridgeLine(C, w, h, k.island ? 40 : 38, 7, 3.3, k.rest ? k.fr : 1, { sw: 1.2, glow: 0.35 });
    case 'ranges': {
      const a = ridgePts(w, 40, 22, 2.2), b = ridgePts(w, 48, 16, 4.1), id = `lxm${++uid}`;
      return `<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="0"><stop offset=".4" stop-color="#FFFFFF" stop-opacity="0"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="1"/></linearGradient>` +
        `<linearGradient id="f${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.sl}" stop-opacity=".14"/><stop offset=".22" stop-color="${C.sl}" stop-opacity="0"/></linearGradient>` +
        `<mask id="k${id}"><rect width="${w}" height="${h}" fill="url(#${id})"/></mask></defs>` +
        `<g mask="url(#k${id})"><path d="${pathOf(a)}L${w + 4} ${h}L-4 ${h}Z" fill="url(#f${id})"/><path d="${pathOf(b)}L${w + 4} ${h}L-4 ${h}Z" fill="url(#f${id})"/>` +
        `<path d="${pathOf(a)}" fill="none" stroke="${C.sl}" stroke-opacity=".4" stroke-width="1"/><path d="${pathOf(b)}" fill="none" stroke="${C.tr}" stroke-opacity=".4" stroke-width="1"/></g>`;
    }
    case 'limb': return limb(C, w, h, 10, k.rest ? k.fr : 1);
    case 'edge': {
      const id = `lxe${++uid}`;
      return `<defs>${gAir(id, C)}<linearGradient id="v${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.ac}" stop-opacity=".16"/><stop offset="1" stop-color="${C.ac}" stop-opacity="0"/></linearGradient></defs>` +
        `<rect width="${w}" height="40" fill="url(#v${id})"/><rect width="${w}" height="1.5" fill="url(#${id})"/>`;
    }
    case 'contours': {
      if (k.ended || k.rest) return '';
      const cx = w - (k.island ? 51 : 45), cy = h - (k.island ? 41 : 43);
      let g = '';
      for (let i = 0; i < 4; i++) g += `<ellipse cx="${cx}" cy="${cy}" rx="${42 + i * 15}" ry="${26 + i * 9}" fill="none" stroke="${i % 2 ? C.air2 : C.ac}" stroke-opacity="${(0.22 - i * 0.045).toFixed(3)}" stroke-width="1"/>`;
      return g;
    }
    case 'night': return ([[h * 1.3, 0.07], [h * 0.9, 0.05]] as const).map(([q, op]) =>
      `<ellipse cx="${w / 2}" cy="${f1(h + q * 0.55)}" rx="${f1(w * 0.9)}" ry="${f1(q)}" fill="none" stroke="${C.air}" stroke-opacity="${op}" stroke-width="1"/>`).join('');
    case 'accent': {
      const f = k.rest ? k.fr : k.ended ? 1 : k.sf;
      return `<rect x="0" y="0" width="3" height="${h}" fill="#FFFFFF" fill-opacity=".08"/><rect x="0" y="${f1(h * (1 - f))}" width="3" height="${f1(h * f)}" fill="${C.tr}"/>`;
    }
    default: return '';
  }
}
/** The look's backdrop: Night tint's colour (on the card), then its mark. */
function backdrop(C: LookColors, o: LookSpec, k: DecoState, w: number, h: number) {
  const id = `lxn${++uid}`;
  const bg = o.bg === 'night' && !k.island
    ? `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.night}"/><stop offset="1" stop-color="${C.card}"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#${id})"/>` : '';
  const mark = deco(C, o, k, w, h);
  return bg || mark ? `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${bg}${mark}</svg>` : null;
}

/** A 300 unit wide mark stretched to `w` points (the mockup's wideSvg): its x values are scaled, its strokes are not. */
function wide(inner: (k: number) => string, w: number, h: number) {
  return `<svg width="${f1(w)}" height="${h}" viewBox="0 0 ${f1(w)} ${h}">${inner(w / 300)}</svg>`;
}
function arcGauge(C: LookColors, w: number, n: number, of: number, fr: number, rest: boolean) {
  const id = `lxa${++uid}`, R = 520, cx = 150, cy = 26 + R, yA = (x: number) => cy - Math.sqrt(R * R - (x - cx) * (x - cx));
  return wide(k => {
    const A = (a: number, b: number) => {
      let d = '';
      for (let x = a; x < b; x += 2) d += `${d ? 'L' : 'M'}${f1(x * k)} ${f1(yA(x))}`;
      return `${d}L${f1(b * k)} ${f1(yA(b))}`;
    };
    let g = `<defs>${gAir(id, C)}${clip(`c${id}`, w, 30, fr)}</defs>`;
    if (rest) g += `<path d="${A(2, 298)}" fill="none" stroke="#FFFFFF" stroke-opacity=".12" stroke-width="2.4" stroke-linecap="round"/><path d="${A(2, 298)}" fill="none" stroke="url(#${id})" stroke-width="2.4" stroke-linecap="round" clip-path="url(#c${id})"/>`;
    else {
      const gap = 6, sw = (296 - gap * (of - 1)) / of;
      for (let i = 0; i < of; i++) {
        const a = 2 + i * (sw + gap);
        g += `<path d="${A(a, a + sw)}" fill="none" stroke="${i < n ? C.ac : i === n ? C.air2 : '#FFFFFF'}" stroke-opacity="${i < n ? 1 : i === n ? 0.7 : 0.12}" stroke-width="2.4" stroke-linecap="round"/>`;
      }
    }
    return g;
  }, w, 30);
}
function ridgeBar(C: LookColors, w: number, fr: number) {
  const id = `lxg${++uid}`;
  return wide(k => {
    const d = pathOf(ridgePts(300, 13, 10, 0.9, 4).map(([x, y]) => [x * k, y] as Pt));
    return `<defs>${gRidge(id, C)}${clip(`c${id}`, w, 16, fr)}</defs><path d="${d}" fill="none" stroke="#FFFFFF" stroke-opacity=".12" stroke-width="2"/>` +
      `<path d="${d}" fill="none" stroke="url(#${id})" stroke-width="2" stroke-linecap="round" clip-path="url(#c${id})"/>`;
  }, w, 16);
}
function tickBar(C: LookColors, w: number, fr: number) {
  return wide(k => `<line x1="${f1(k)}" y1="12" x2="${f1(298 * k)}" y2="12" stroke="#FFFFFF" stroke-opacity=".12" stroke-width="2" stroke-linecap="round"/>` +
    `<line x1="${f1(k)}" y1="12" x2="${f1(298 * k * fr)}" y2="12" stroke="${C.tr}" stroke-width="2" stroke-linecap="round"/>` +
    `<line x1="${f1(298 * k)}" y1="4" x2="${f1(298 * k)}" y2="12" stroke="${C.mu}" stroke-width="1"/><line x1="${f1(292 * k)}" y1="3.5" x2="${f1(298.5 * k)}" y2="3.5" stroke="${C.mu}" stroke-width="1.4"/>` +
    `<circle cx="${f1(298 * k * fr)}" cy="12" r="3.5" fill="${C.tr}"/>`, w, 18);
}
function peaks(C: LookColors, n: number, of: number, lit: boolean) {
  const W = of * 16 + 2;
  let d = '', dots = '';
  for (let i = 0; i < of; i++) {
    const a = i * 16 + 1, m = a + 8, b = a + 16;
    d += `<path d="M${a} 14 L${m} 3 L${b} 14" fill="none" stroke="${i < n ? C.fo : '#4A4B4E'}" stroke-width="1.6" stroke-linejoin="round"/>`;
    if (i < n) dots += `<circle cx="${m}" cy="3" r="2" fill="${C.fo}"/>`;
    if (i === n && lit) dots += `<line x1="${m}" y1="5" x2="${m}" y2="14" stroke="${C.ac}" stroke-width="1" stroke-dasharray="1.5 2"/><line x1="${m - 3}" y1="3" x2="${m + 3}" y2="3" stroke="${C.ac}" stroke-width="1.3" stroke-linecap="round"/>`;
  }
  return { xml: `<svg width="${W}" height="16" viewBox="0 0 ${W} 16">${d}${dots}</svg>`, width: W };
}
export function ridgeGlyph(C: LookColors) {
  const id = `lxq${++uid}`;
  return `<svg width="24" height="14" viewBox="0 0 24 14"><defs>${gRidge(id, C)}</defs><path d="M1 12 L6 6 L9 9 L13 3 L17 8 L19 6 L23 12" fill="none" stroke="url(#${id})" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="13" cy="3" r="2" fill="${C.fo}"/></svg>`;
}
export function limbGlyph(C: LookColors) {
  const id = `lxq${++uid}`;
  return `<svg width="24" height="14" viewBox="0 0 24 14"><defs>${gAir(id, C)}</defs><path d="M1 12 A26 26 0 0 1 23 12" fill="none" stroke="url(#${id})" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="5.2" r="1.8" fill="${C.air}"/></svg>`;
}

/* ---------- text and controls ---------- */
const FONT = { 600: tokens.font.bodyStrong, 700: tokens.font.heading } as const;
/** One line of the card's text. The card is a picture of the Live Activity: it keeps its own size, like the real one. */
function T({ w = 700, size, color, track = 0, lh, children, style }: { w?: 600 | 700; size: number; color: string; track?: number; lh?: number; children: ReactNode; style?: TextStyle }) {
  return <Text allowFontScaling={false} numberOfLines={1}
    style={[{ fontFamily: FONT[w], fontSize: size, color, letterSpacing: track * size, lineHeight: lh ? Math.round(size * lh) : undefined, fontVariant: ['tabular-nums'] }, style]}>{children}</Text>;
}
/** A control: pressable in the Try it views, a plain shape in the previews. */
function Ctl({ act, onAct, label, style, children }: { act: LookAction; onAct?: (a: LookAction) => void; label: string; style: ViewStyle; children: ReactNode }) {
  if (!onAct) return <View style={style}>{children}</View>;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => onAct(act)}
    style={({ pressed }) => [style, pressed && { transform: [{ scale: 0.95 }] }]}>{children}</Pressable>;
}
function Check({ size = 22 }: { size?: number }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24"><Path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="#111111" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" /></Svg>;
}
function Ring({ z, sw, f, color, children }: { z: number; sw: number; f: number; color: string; children?: ReactNode }) {
  const r = (z - sw) / 2, L = 2 * Math.PI * r;
  return <Svg width={z} height={z} viewBox={`0 0 ${z} ${z}`}>
    <Circle cx={z / 2} cy={z / 2} r={r} fill="none" stroke="#2C2C2F" strokeWidth={sw} />
    <Circle cx={z / 2} cy={z / 2} r={r} fill="none" stroke={color} strokeWidth={sw} strokeLinecap="round" strokeDasharray={`${L}`}
      strokeDashoffset={L * (1 - Math.max(0, Math.min(1, f)))} transform={`rotate(-90 ${z / 2} ${z / 2})`} />
    {children}
  </Svg>;
}

interface Ctx { C: LookColors; o: LookSpec; s: LookSample; island: boolean; onAct?: (a: LookAction) => void; width: number }
const H44 = (island: boolean) => (island ? 40 : 44);

function Stepper({ c, kind }: { c: Ctx; kind: 'w' | 'r' }) {
  const { C, s, island, onAct } = c, h = H44(island);
  const glyph = (t: string, act: LookAction, label: string) =>
    <Ctl act={act} onAct={onAct} label={label} style={{ width: 32, height: h, alignItems: 'center', justifyContent: 'center' }}><T w={600} size={20} color={C.mu}>{t}</T></Ctl>;
  return <View style={{ flex: 1, minWidth: 0, height: h, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.08)', flexDirection: 'row', alignItems: 'center' }}>
    {glyph('−', kind === 'w' ? 'w-' : 'r-', st(kind === 'w' ? 'liveLessWeight' : 'liveFewerReps'))}
    <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center' }}>
      <T size={18} color={C.tx}>{kind === 'w' ? groupNum(s.w) : s.r}</T>
      <T w={600} size={12} color={C.mu} style={{ marginLeft: 2 }}>{kind === 'w' ? s.unit : st('liveReps')}</T>
    </View>
    {glyph('+', kind === 'w' ? 'w+' : 'r+', st(kind === 'w' ? 'liveMoreWeight' : 'liveMoreReps'))}
  </View>;
}
function Go({ c, round }: { c: Ctx; round?: boolean }) {
  const { C, o, s, island, onAct } = c, ready = s.moment === 'ready';
  const w = round ? 48 : 56, h = round ? 48 : H44(island);
  const glow = ready ? `0px 0px 16px ${C.ok}73` : o.check === 'air' ? `0px 0px 14px ${C.ac}66` : undefined;
  return <Ctl act="log" onAct={onAct} label={st('liveLog')} style={{ width: w, height: h, borderRadius: h / 2, alignItems: 'center', justifyContent: 'center',
    backgroundColor: ready ? C.ok : o.check === 'air' ? undefined : C.tr, boxShadow: glow, overflow: o.check === 'air' && !ready ? 'hidden' : 'visible' }}>
    {o.check === 'air' && !ready ? <Svg width={w} height={h} style={{ position: 'absolute' }}>
      <Defs><LinearGradient id="go" x1="0" y1="0" x2="1" y2="1"><Stop offset="0" stopColor={C.ac} /><Stop offset="1" stopColor={C.air2} /></LinearGradient></Defs>
      <Rect width={w} height={h} fill="url(#go)" />
    </Svg> : null}
    <Check />
  </Ctl>;
}
function RestButtons({ c, small }: { c: Ctx; small?: boolean }) {
  const { C, island, onAct } = c;
  const b = (label: string, act: LookAction, a11y: string) =>
    <Ctl act={act} onAct={onAct} label={a11y} style={small ? { height: 32, paddingHorizontal: 16, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.09)', alignItems: 'center', justifyContent: 'center' }
      : { flex: 1, height: island ? 40 : 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.09)', alignItems: 'center', justifyContent: 'center' }}>
      <T size={15} color={C.tx}>{label}</T>
    </Ctl>;
  return <View style={{ flexDirection: 'row', gap: 8, marginTop: 8, justifyContent: small ? 'flex-end' : 'flex-start' }}>
    {b(st('liveAddRest'), 'add', st('liveAddRest'))}{b(st('liveSkip'), 'skip', st('liveSkip'))}
  </View>;
}
function Bar({ fill, fr }: { fill: string | [string, ...string[]]; fr: number }) {
  const id = `lxb${++uid}`, stops = Array.isArray(fill) ? fill : [fill];
  return <View style={{ height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
    <View style={{ width: `${Math.round(fr * 1000) / 10}%` as `${number}%`, height: 5, borderRadius: 3, overflow: 'hidden' }}>
      <Svg width="100%" height={5}><Defs><LinearGradient id={id} x1="0" y1="0" x2="1" y2="0">
        {stops.map((s, i) => <Stop key={i} offset={stops.length > 1 ? i / (stops.length - 1) : 0} stopColor={s} />)}
      </LinearGradient></Defs><Rect width="100%" height={5} fill={`url(#${id})`} /></Svg>
    </View>
  </View>;
}
function RestMark({ c, fr }: { c: Ctx; fr: number }) {
  const { C, o, width } = c;
  switch (o.rest) {
    case 'none': case 'ring': return null;
    case 'ridge': return <SvgXml xml={ridgeBar(C, width, fr)} width={width} height={16} />;
    case 'tick': return <SvgXml xml={tickBar(C, width, fr)} width={width} height={18} />;
    case 'arc': return <SvgXml xml={arcGauge(C, width, 0, 0, fr, true)} width={width} height={30} />;
    case 'grad': return <Bar fill={[C.tr, C.fo, C.sl]} fr={fr} />;
    case 'air': return <Bar fill={[C.ac, C.air2]} fr={fr} />;
    default: return <Bar fill={C.tr} fr={fr} />;
  }
}

/** Everything under the header, laid out as the look has it (lastyles.js body()). */
function Body({ c }: { c: Ctx }) {
  const { C, o, s } = c;
  const done = s.moment === 'done', rest = s.moment === 'rest', ready = s.moment === 'ready';
  const fr = s.left / REST_TOTAL, n = SET_NO - 1, setLong = st('liveSetOf', { n: SET_NO, of: SET_OF });
  const name = (ready ? `${st('liveRestDone')} · ` : '') + st('settingsLiveSampleExercise'), nameColor = ready ? C.ok : C.tx;
  const next = `${st('liveNext')} · ${setLong}`, wr = `${groupNum(s.w)} ${s.unit} × ${s.r}`, txt = clockOf(s.left);
  if (done) {
    const stat = (v: string, l: string) => <View><T size={22} color={C.tx} track={-0.01}>{v}</T><T w={600} size={12} color={C.mu}>{l}</T></View>;
    return <View>
      <T size={20} color={C.tx} track={-0.02} lh={1.2} style={{ marginTop: 8 }}>{st('liveAllLogged')}</T>
      <T w={600} size={14} color={C.mu} lh={1.3}>{st('liveAllLoggedHint')}</T>
      <View style={{ flexDirection: 'row', gap: 20, marginTop: 10 }}>
        {stat('52:40', st('liveTime'))}{stat('16', st('liveSets'))}{stat(groupNum(s.unit === 'kg' ? 8590 : 18940), st('liveLifted', { unit: s.unit }))}
      </View>
    </View>;
  }
  const sub = (text: string) => <T w={600} size={14} color={C.mu} lh={1.3}>{text}</T>;
  const load = (text: string) => <T size={15} color={C.tx} lh={1.3}>{text}</T>;
  if (o.layout === 'ring' || (rest && o.rest === 'ring')) {
    const col = o.layout === 'ring' ? C.tr : C.ac;
    if (rest) return <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 }}>
        <Ring z={56} sw={5} f={fr} color={col}><SvgText x={28} y={33} textAnchor="middle" fill={C.tx} fontSize={14} fontFamily={FONT[700]}>{txt}</SvgText></Ring>
        <View style={{ flex: 1, minWidth: 0 }}>{sub(next)}{load(`${st('settingsLiveSampleExercise')} · ${wr}`)}</View>
      </View>
      <RestButtons c={c} />
    </View>;
    return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12 }}>
      <Ring z={62} sw={6} f={ready ? 1 : n / SET_OF} color={ready ? C.ok : C.tr}>
        {ready ? <Path d="M20 31l8 8 14-15" fill="none" stroke={C.ok} strokeWidth={4.5} strokeLinecap="round" strokeLinejoin="round" />
          : <SvgText x={31} y={36} textAnchor="middle" fill={C.tx} fontSize={18} fontFamily={FONT[700]}>{`${SET_NO}/${SET_OF}`}</SvgText>}
      </Ring>
      <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
        <T size={17} color={nameColor} track={-0.01} lh={1.2}>{name}</T>
        <View style={{ flexDirection: 'row', gap: 6 }}><Stepper c={c} kind="w" /><Stepper c={c} kind="r" /></View>
      </View>
      <Go c={c} />
    </View>;
  }
  if (o.layout === 'big') {
    if (rest) return <View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 14, marginTop: 10 }}>
        <T size={50} color={C.tx} track={-0.04} lh={1}>{txt}</T>
        <View style={{ flex: 1, minWidth: 0, paddingBottom: 4 }}>{sub(next)}{load(wr)}</View>
      </View>
      <View style={{ marginTop: 10 }}><Bar fill={C.tr} fr={fr} /></View>
      <RestButtons c={c} small />
    </View>;
    const num = (v: string, unit: string | null, kind: 'w' | 'r') => {
      const g = (t: string, act: LookAction, label: string) => <Ctl act={act} onAct={c.onAct} label={label}
        style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: '#242527', alignItems: 'center', justifyContent: 'center' }}><T w={600} size={17} color={C.mu}>{t}</T></Ctl>;
      return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
        {g('−', kind === 'w' ? 'w-' : 'r-', st(kind === 'w' ? 'liveLessWeight' : 'liveFewerReps'))}
        <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
          <T size={34} color={C.tx} track={-0.03} lh={1}>{v}</T>{unit ? <T w={600} size={12} color={C.mu} style={{ marginLeft: 2 }}>{unit}</T> : null}
        </View>
        {g('+', kind === 'w' ? 'w+' : 'r+', st(kind === 'w' ? 'liveMoreWeight' : 'liveMoreReps'))}
      </View>;
    };
    return <View>
      <Text allowFontScaling={false} numberOfLines={1} style={{ marginTop: 9, fontFamily: FONT[600], fontSize: 14, lineHeight: 18, color: nameColor }}>
        {`${name} · `}<Text style={{ color: C.mu }}>{setLong}</Text>
      </Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 12 }}>
        {num(groupNum(s.w), s.unit, 'w')}<T size={22} color={C.mu}>×</T>{num(String(s.r), null, 'r')}<Go c={c} round />
      </View>
    </View>;
  }
  if (rest) return <View>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: o.pad ? 6 : 10 }}>
      <T size={40} color={C.tx} track={-0.03} lh={1}>{txt}</T>
      <View style={{ flex: 1, minWidth: 0 }}>{sub(next)}{load(wr)}</View>
    </View>
    {o.rest === 'none' ? <View style={{ height: 8 }} /> : <View style={{ marginTop: 8 }}><RestMark c={c} fr={fr} /></View>}
    <RestButtons c={c} />
  </View>;
  const chip = <T size={13} color={C.mu}>{setLong}</T>;
  const nameRow = (mark: ReactNode, top: number) => <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: top }}>
    <T size={17} color={nameColor} track={-0.01} lh={1.2} style={{ flexShrink: 1 }}>{name}</T>{mark}
  </View>;
  let top: ReactNode;
  if (o.set === 'segs') {
    top = <>
      <View style={{ flexDirection: 'row', gap: 4, marginTop: 9 }}>
        {Array.from({ length: SET_OF }, (_, i) => <View key={i} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i < n ? C.tr : i === n ? C.ac : '#2A2B2E' }} />)}
      </View>
      {nameRow(chip, 8)}
    </>;
  } else if (o.set === 'arc') {
    top = <>
      <View style={{ marginTop: 2, marginBottom: -10 }}><SvgXml xml={arcGauge(C, c.width, n, SET_OF, 0, false)} width={c.width} height={30} /></View>
      {nameRow(chip, 0)}
    </>;
  } else if (o.set === 'peaks') {
    const p = peaks(C, n, SET_OF, !ready);
    top = nameRow(<SvgXml xml={p.xml} width={p.width} height={16} />, o.pad ? 4 : 9);
  } else if (o.set === 'ticks') {
    top = nameRow(<View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 5 }}>
      {Array.from({ length: SET_OF }, (_, i) => <View key={i} style={{ width: 2, borderRadius: 1, height: i === n ? 14 : 10, backgroundColor: i < n ? C.tr : i === n ? C.tx : '#3A3B3E' }} />)}
    </View>, o.pad ? 4 : 9);
  } else top = nameRow(chip, o.pad ? 4 : 9);
  return <View>
    {top}
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: o.set === 'segs' || o.set === 'arc' ? 8 : 12 }}>
      <Stepper c={c} kind="w" /><Stepper c={c} kind="r" /><Go c={c} />
    </View>
  </View>;
}

function decoState(s: LookSample, island: boolean): DecoState {
  const rest = s.moment === 'rest';
  return { rest, fr: rest ? s.left / REST_TOTAL : 0, sf: s.moment === 'done' ? 1 : (SET_NO - 1) / SET_OF, ended: s.moment === 'done', island };
}

/**
 * The Live Activity is a picture at the system's fixed size: its text is laid out to the card, as the widget's is, and does
 * not grow with Dynamic Type. Pages mark it with this id so the Dynamic Type check skips it, as it does Home's hero.
 */
export const PREVIEW_ID = 'live-look-preview';

/** The Lock Screen card: 160 points tall, `width` wide (366 on a 390 point iPhone). */
export function LookCard({ kind, pick, sample, C, width = 366, onAct }: { kind: LookCase; pick: number; sample: LookSample; C: LookColors; width?: number; onAct?: (a: LookAction) => void }) {
  const o = LOOKS[kind][pick] ?? LOOKS[kind][0], H = 160, inner = width - 32;
  const back = backdrop(C, o, decoState(sample, false), width, H);
  return <View testID={PREVIEW_ID} style={{ width, height: H, borderRadius: 24, overflow: 'hidden', backgroundColor: C.card }}>
    {back ? <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0 }}><SvgXml xml={back} width={width} height={H} /></View> : null}
    <View style={{ paddingTop: 12, paddingHorizontal: 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, height: 16 }}>
        <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: C.tr }} />
        <T w={600} size={13} color={C.mu} style={{ flex: 1 }}>{st('settingsLiveSampleName')}</T>
        <T w={600} size={13} color={C.mu}>{sample.moment === 'done' ? '52:40' : '24:10'}</T>
        <Svg width={16} height={16}><Defs><LinearGradient id="app" x1="0" y1="0" x2="1" y2="1"><Stop offset="0" stopColor={C.ac} /><Stop offset="1" stopColor={C.tr} /></LinearGradient></Defs>
          <Rect width={16} height={16} rx={5} fill="url(#app)" /></Svg>
      </View>
      {o.pad ? <View style={{ height: o.pad }} /> : null}
      <Body c={{ C, o, s: sample, island: false, onAct, width: inner }} />
    </View>
  </View>;
}

/** The compact Island's two sides (left and right of the camera). */
export function compactSides(kind: LookCase, s: LookSample, C: LookColors): [ReactNode, ReactNode] {
  const word = (text: string, color: string) => <T size={14} color={color}>{text}</T>;
  const dot = (color: string) => <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: color }} />;
  const rc = kind === 'aurora' ? C.ac : C.tr;
  if (s.moment === 'done') return [dot(C.ok), word(st('liveSetsCount', { n: 16 }), C.ok)];
  if (s.moment === 'ready') return [<Ring key="r" z={20} sw={3} f={1} color={C.ok} />, word(st('liveGo'), C.ok)];
  if (s.moment === 'rest') return [<Ring key="r" z={20} sw={3} f={s.left / REST_TOTAL} color={rc} />, word(clockOf(s.left), rc)];
  const glyph = kind === 'ridge' ? <SvgXml xml={ridgeGlyph(C)} width={24} height={14} /> : kind === 'aurora' ? <SvgXml xml={limbGlyph(C)} width={24} height={14} /> : dot(C.tr);
  return [glyph, word(`${groupNum(s.w)}×${s.r}`, C.tx)];
}

/** The compact Island: a black pill with the look's mark and the set (or the rest) either side of the camera. */
export function IslandPill({ kind, sample, C, gap = 64, height = 34 }: { kind: LookCase; sample: LookSample; C: LookColors; gap?: number; height?: number }) {
  const [left, right] = compactSides(kind, sample, C);
  return <View testID={PREVIEW_ID} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap, height, minWidth: 150, paddingLeft: 11, paddingRight: 13,
    borderRadius: height / 2, backgroundColor: '#000000', alignSelf: 'center' }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>{left}</View>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>{right}</View>
  </View>;
}

/** The expanded Island: 371 points wide, the workout and its time on top, the card's body under them over the look's mark. */
export function IslandExpanded({ kind, pick, sample, C, onAct, width = 371 }: { kind: LookCase; pick: number; sample: LookSample; C: LookColors; onAct?: (a: LookAction) => void; width?: number }) {
  const o = LOOKS[kind][pick] ?? LOOKS[kind][0];
  const [h, setH] = useState(168);
  const back = backdrop(C, o, decoState(sample, true), width, h);
  return <View testID={PREVIEW_ID} onLayout={e => setH(Math.round(e.nativeEvent.layout.height))} style={{ width, borderRadius: 44, overflow: 'hidden', backgroundColor: '#000000', paddingTop: 12, paddingHorizontal: 20, paddingBottom: 16 }}>
    {back ? <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0 }}><SvgXml xml={back} width={width} height={h} /></View> : null}
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 24, marginBottom: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
        <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: C.tr }} />
        <T size={14} color="#F4F4F5">{st('settingsLiveSampleName')}</T>
      </View>
      <T size={14} color={C.mu}>{sample.moment === 'done' ? '52:40' : '24:10'}</T>
    </View>
    {o.pad ? <View style={{ height: o.pad - 4 }} /> : null}
    <Body c={{ C, o, s: sample, island: true, onAct, width: width - 40 }} />
  </View>;
}
