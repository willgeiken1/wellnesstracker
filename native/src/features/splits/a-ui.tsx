import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { TextInput, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Icon, type IconName } from '@/components/icon';
import { Switch } from '@/components/switch';
import { Tappable } from '@/components/tappable';
import { KitText } from '@/components/themed-text';
import { alpha, capitals, font, mix, useKit } from '@/components/kit-style';
import { useSelectionHaptic } from '@/components/selection-haptic';
import { tr } from '../workout/tr';

/** The editor's icons: the kit's, plus the mockup's loop (Rotate in order) and undo arrow. */
export type AIconName = IconName | 'loop' | 'undo';
const A_PATHS = { loop: 'M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.75 4.25v4.5h-4.5', undo: 'M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11' } as const;
export function AIcon({ name, size, color }: { name: AIconName; size: number; color: string }) {
  if (name !== 'loop' && name !== 'undo') return <Icon name={name} size={size} color={color} />;
  return <Svg width={size} height={size} viewBox="0 0 24 24" accessible={false}>
    <Path d={A_PATHS[name]} stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" fill="none" />
  </Svg>;
}

/*
 * The split editor's building blocks, direction A (Refined list, split-editor-final): iOS inset lists at the workout
 * screen's depth. Colours come from the theme: the accent for editing, Training's colour for today and Start.
 */

/** The design's colours for the current theme (split-editor-final `.ph.pt`). */
export function useA() {
  const k = useKit(), c = k.c, dark = k.dark;
  return {
    k, dark,
    bg: c.bg, card: c.surface, text: c.text, muted: c['text-muted'], hair: c.hair, hair2: c['hair-2'],
    accent: c.accent, onAccent: c['on-accent'], go: c.training, onGo: c['on-accent'], danger: c.danger, onDanger: dark ? '#111111' : '#FFFFFF',
    /** Filled controls: steppers, secondary buttons, the pencil. */
    fill: dark ? c['surface-2'] : mix(c.text, c.surface, 0.065),
    /** A list inside a sheet. */
    sgrp: dark ? c['surface-2'] : c.surface,
    sheetBg: dark ? c.surface : c.bg,
    track: dark ? c['surface-2'] : mix(c.text, c.bg, 0.08),
    thumb: dark ? mix(c.text, c['surface-2'], 0.19) : c.surface,
    depth: dark ? 'inset 0px 1px 0px rgba(255, 255, 255, 0.035), 0px 10px 26px -14px rgba(0, 0, 0, 0.75), 0px 2px 6px -2px rgba(0, 0, 0, 0.4)'
      : `0px 0px 0px 1px ${alpha(c.text, 0.06)}, 0px 10px 24px -14px ${alpha(c.text, 0.26)}, 0px 1px 2px ${alpha(c.text, 0.06)}`,
    depthSm: dark ? 'inset 0px 1px 0px rgba(255, 255, 255, 0.04), 0px 4px 12px -6px rgba(0, 0, 0, 0.6)'
      : `0px 0px 0px 1px ${alpha(c.text, 0.06)}, 0px 3px 8px -4px ${alpha(c.text, 0.16)}`,
    lift: dark ? '0px 22px 44px -10px rgba(0, 0, 0, 0.7), 0px 6px 14px rgba(0, 0, 0, 0.45)'
      : `0px 22px 40px -12px ${alpha(c.text, 0.32)}, 0px 4px 12px ${alpha(c.text, 0.12)}`,
    scrim: dark ? alpha('#000000', 0.58) : alpha(c.text, 0.34),
    /** A picked row's second line, kept at 7:1 on its tint (a plain muted line falls to about 5:1 there). */
    pickedSub: mix(c.text, c['text-muted'], 0.88),
  };
}
export type APalette = ReturnType<typeof useA>;

/** A section's heading (`.sec`): small capitals, with a hint on the right. */
export function Sec({ title, hint, first, action }: { title: string; hint?: string; first?: boolean;
  /** A quiet text button at the heading's right. The hint sits before it, and goes while the button is on (`secA`). */
  action?: { label: string; a11y: string; onPress: () => void; testID?: string; on?: boolean } }) {
  const a = useA();
  const quiet = hint && !action?.on ? <KitText weight={600} size={12.5} color="text-muted" testID={action ? 'split-sec-hint' : undefined}
    style={{ flexShrink: 1, textAlign: 'right' }}>{hint}</KitText> : null;
  return <View style={{ flexDirection: 'row', alignItems: action ? 'center' : 'baseline', justifyContent: 'space-between', gap: 12, paddingTop: first ? 4 : action ? 14 : 24,
    paddingBottom: action ? 0 : 8, paddingHorizontal: 6 }}>
    <KitText weight={700} size={12.5} lineHeight={1.3} tracking={0.06} color="text-muted" accessibilityRole="header" style={[capitals, action ? { flex: 1 } : null]}>{title}</KitText>
    {action ? quiet : null}
    {action ? <Tappable dim="text" accessibilityRole="button" accessibilityLabel={action.a11y} onPress={action.onPress} testID={action.testID}
      style={{ minHeight: 44, minWidth: 44, paddingHorizontal: 8, marginRight: -8, alignItems: 'center', justifyContent: 'center' }}>
      <KitText weight={700} size={15} style={{ color: a.accent }}>{action.label}</KitText>
    </Tappable> : quiet}
  </View>;
}
/** Small muted text under a block (`.foot`). */
export function Foot({ children, testID }: { children: string; testID?: string }) {
  return <KitText weight={500} size={13} lineHeight={1.45} color="text-muted" style={{ paddingTop: 9, paddingHorizontal: 8 }} testID={testID}>{children}</KitText>;
}
/** An inset grouped list (`.grp`): the card colour, 22 pt corners, the screen's depth. */
export function Grp({ children, style, testID, sheet }: { children: ReactNode; style?: StyleProp<ViewStyle>; testID?: string; sheet?: boolean }) {
  const a = useA();
  return <View testID={testID} style={[{ backgroundColor: sheet ? a.sgrp : a.card, borderRadius: sheet ? 20 : 22, boxShadow: sheet ? a.depthSm : a.depth, overflow: 'hidden' }, style]}>{children}</View>;
}
/** The hairline between two rows, from `left` to the right edge. */
export function Hair({ left }: { left: number }) {
  const a = useA();
  return <View pointerEvents="none" style={{ position: 'absolute', left, right: 0, top: 0, height: 1, backgroundColor: a.hair, zIndex: 3 }} />;
}
/** A small capital tag (`.tag`), in Training's colour for Today. */
export function Tag({ text, go, picked }: { text: string; go?: boolean; picked?: boolean }) {
  const a = useA();
  return <View style={{ height: 22, paddingHorizontal: 8, borderRadius: 999, justifyContent: 'center', backgroundColor: go ? alpha(a.go, 0.16) : a.fill }}>
    <KitText weight={700} size={11} lineHeight={1} tracking={0.05} style={[capitals, { color: go ? a.go : picked ? a.pickedSub : a.muted }]}>{text}</KitText>
  </View>;
}
/** A day's number in the order (`.bdg`): filled in Training's colour for today, a ring with a moon for a rest day. */
export function Bdg({ n, on, rest, size = 34 }: { n: number; on?: boolean; rest?: boolean; size?: number }) {
  const a = useA();
  return <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center',
    backgroundColor: rest ? 'transparent' : on ? a.go : a.fill, boxShadow: rest ? `inset 0px 0px 0px 1.5px ${a.hair2}` : undefined }}>
    {rest ? <Icon name="moon" size={15} color={a.muted} /> : <KitText weight={700} size={14} lineHeight={1} numeric style={{ color: on ? a.onGo : a.text }}>{String(n)}</KitText>}
  </View>;
}

/**
 * The split's or a day's name, edited in place (`.nmf`): a 31 pt title with a pencil, and a line under it. A tap anywhere
 * on the name's row, the pencil included, starts editing it there (Will, Dec 13: the pencil did nothing).
 */
export function NameField({ value, sub, label, onCommit, testID, editable = true }: {
  value: string; sub?: string; label: string; onCommit: (name: string) => void; testID?: string; /** A rest day of its own has no name to change. */ editable?: boolean;
}) {
  const a = useA(), input = useRef<ComponentRef<typeof TextInput>>(null);
  const [focus, setFocus] = useState(false), [text, setText] = useState(value), [seen, setSeen] = useState(value);
  // A rename elsewhere (Undo, another phone) shows here unless the name is being typed.
  if (value !== seen && !focus) { setSeen(value); setText(value); }
  const commit = () => { const t = text.trim(); if (t && t !== value) onCommit(t); else setText(value); };
  // Leaving the page (Done, back, a swipe) while typing never blurs the field, so a name changed on its own saves then too,
  // through the save as it stood when it was typed: by then the page may be showing another split or day.
  const typed = useRef<{ text: string; value: string; onCommit: (name: string) => void } | null>(null);
  useEffect(() => () => { const x = typed.current, t = x?.text.trim(); if (x && t && t !== x.value) x.onCommit(t); }, []);
  const row = <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 50 }}>
    {!editable ? <KitText weight={700} size={31} lineHeight={1.1} tracking={-0.02} accessibilityRole="header" testID={testID}
      style={{ flex: 1, minWidth: 0, paddingVertical: 7 }}>{value}</KitText> : <TextInput ref={input} value={text} onChangeText={t => { typed.current = { text: t, value, onCommit }; setText(t); }} onFocus={() => setFocus(true)}
      onBlur={() => { typed.current = null; setFocus(false); commit(); }} onSubmitEditing={() => { typed.current = null; commit(); }}
      accessibilityLabel={label} maxLength={40} returnKeyType="done" autoCorrect={false} autoComplete="off" spellCheck={false} testID={testID}
      style={[font(700, 31, 1.1, -0.02), { flex: 1, minWidth: 0, height: 50, padding: 0, color: a.text, borderBottomWidth: 2, borderBottomColor: focus ? a.accent : 'transparent' }]} />}
    {editable ? <View style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: focus ? a.accent : a.fill }}>
        <Icon name="edit" size={16} color={focus ? a.onAccent : a.muted} />
      </View>
    </View> : null}
  </View>;
  return <View style={{ paddingTop: 2, paddingHorizontal: 4 }}>
    {/* The TextInput takes a tap on itself; a tap anywhere else on the row (the pencil, the space beside the name) focuses it. */}
    {editable ? <Tappable dim="text" accessible={false} onPress={() => input.current?.focus()} testID={testID ? `${testID}-row` : undefined}>{row}</Tappable> : row}
    {sub ? <KitText weight={600} size={14} lineHeight={1.4} color="text-muted" style={{ paddingTop: 2 }}>{sub}</KitText> : null}
  </View>;
}

const SEG_EASE = Easing.bezier(0.3, 1.25, 0.4, 1);
/** Rotate in order or Set weekdays (`.seg`): two choices on a track, the thumb sliding to the one chosen. */
export function Seg<T extends string>({ value, options, label, onChange, testID }: {
  value: T; options: readonly { value: T; label: string; icon: AIconName }[]; label: string; onChange: (v: T) => void; testID?: string;
}) {
  const a = useA(), haptic = useSelectionHaptic();
  const [w, setW] = useState(0), at = Math.max(0, options.findIndex(o => o.value === value));
  const x = useSharedValue(at);
  useEffect(() => { x.set(a.k.reduceMotion ? at : withTiming(at, { duration: 420, easing: SEG_EASE })); }, [at, a.k.reduceMotion]); // eslint-disable-line react-hooks/exhaustive-deps
  const part = (w - 8) / options.length;
  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() * part }] }));
  return <View testID={testID} accessibilityRole="radiogroup" accessibilityLabel={label} onLayout={e => setW(e.nativeEvent.layout.width)}
    style={{ flexDirection: 'row', height: 52, padding: 4, borderRadius: 15, backgroundColor: a.track }}>
    {w ? <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: 4, bottom: 4, left: 4, width: part, borderRadius: 11, backgroundColor: a.thumb,
      boxShadow: '0px 3px 8px -2px rgba(0, 0, 0, 0.28), 0px 0px 0px 0.5px rgba(0, 0, 0, 0.06)' }, thumb]} /> : null}
    {options.map(o => {
      const on = o.value === value;
      return <Tappable key={o.value} dim={on ? 'none' : 'seg'} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={o.label}
        testID={testID ? `${testID}-${o.value}` : undefined} onPress={() => { if (!on) { haptic(); onChange(o.value); } }}
        style={{ flex: 1, minHeight: 44, borderRadius: 11, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 8 }}>
        <AIcon name={o.icon} size={16} color={on ? a.text : a.muted} />
        <KitText weight={on ? 700 : 600} size={14} lineHeight={1.2} style={{ color: on ? a.text : a.muted, flexShrink: 1 }}>{o.label}</KitText>
      </Tappable>;
    })}
  </View>;
}

/** A number with minus and plus (`.stp`): 44 pt keys on a filled pill. */
export function Stp({ value, min, max, label, less, more, onChange, testID }: {
  value: number; min: number; max: number; label: string; less: string; more: string; onChange: (n: number) => void; testID?: string;
}) {
  const a = useA(), haptic = useSelectionHaptic();
  const go = (d: -1 | 1) => { const n = Math.max(min, Math.min(max, value + d)); if (n !== value) { haptic(); onChange(n); } };
  const key = (d: -1 | 1) => {
    const off = d < 0 ? value <= min : value >= max;
    return <Tappable dim="fill" accessibilityRole="button" accessibilityLabel={d < 0 ? less : more} accessibilityState={{ disabled: off }} disabled={off}
      testID={testID ? `${testID}-${d < 0 ? 'less' : 'more'}` : undefined} onPress={() => go(d)}
      style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: off ? 0.36 : 1 }}>
      <Icon name={d < 0 ? 'minus' : 'plus'} size={18} color={a.text} />
    </Tappable>;
  };
  return <View testID={testID} style={{ flexDirection: 'row', alignItems: 'center', height: 44, borderRadius: 14, backgroundColor: a.fill }}>
    {key(-1)}
    <View accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ text: String(value) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]} onAccessibilityAction={e => go(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
      style={{ minWidth: 22 }}>
      <KitText weight={700} size={17} numeric style={{ textAlign: 'center' }}>{String(value)}</KitText>
    </View>
    {key(1)}
  </View>;
}

/** A setting that turns on and off (the mockup's `ui.toggle`): its title and line, and the kit's switch. */
export function Toggle({ title, sub, value, onChange, testID }: { title: string; sub: string; value: boolean; onChange: (v: boolean) => void; testID?: string }) {
  const a = useA();
  return <Tappable dim="none" accessibilityRole="switch" accessibilityLabel={`${title}. ${sub}`} accessibilityState={{ checked: value }} onPress={() => onChange(!value)}
    testID={testID} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 }}>
    <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
      <KitText weight={700} size={15.5} lineHeight={1.25}>{title}</KitText>
      <KitText weight={500} size={13} lineHeight={1.35} style={{ color: a.muted }}>{sub}</KitText>
    </View>
    <View accessible={false} importantForAccessibility="no-hide-descendants">
      <Switch value={value} onValueChange={onChange} label={title} />
    </View>
  </Tappable>;
}

/** The design's buttons: `go` (Training's colour), `sec` (a fill), `card` (Add day on the page) and `addx` (Add exercise, a Training tint). */
export function ABtn({ label, icon, kind, onPress, testID, accessibilityLabel, style, quiet, disabled }: {
  label: string; icon?: IconName; kind: 'go' | 'sec' | 'card' | 'addx'; onPress: () => void; testID?: string; accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>; /** A card button whose text is plain (Add rest day). */ quiet?: boolean; disabled?: boolean;
}) {
  const a = useA(), add = kind === 'card' || kind === 'addx';
  const ink = kind === 'go' ? a.onGo : kind === 'sec' || quiet ? a.text : a.go;
  // Mockup v35 `.spa-add` and `.spa-addx`: pills in Training's colour.
  const box: ViewStyle = kind === 'go' ? { height: 52, borderRadius: 16, backgroundColor: a.go, boxShadow: `0px 10px 22px -12px ${alpha(a.go, 0.8)}` }
    : kind === 'sec' ? { height: 52, borderRadius: 16, backgroundColor: a.fill }
      : kind === 'card' ? { minHeight: 48, borderRadius: 999, paddingHorizontal: 14, backgroundColor: a.card, boxShadow: a.depthSm }
        : { minHeight: 50, borderRadius: 999, backgroundColor: mix(a.go, a.card, 0.16) };
  return <Tappable dim="fill" accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label} accessibilityState={disabled ? { disabled } : undefined}
    disabled={disabled} onPress={onPress} testID={testID}
    style={[{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }, box, disabled ? { opacity: 0.45, boxShadow: undefined } : null, style]}>
    {icon ? <Icon name={icon} size={add ? 17 : 18} color={ink} /> : null}
    <KitText weight={add ? 600 : 700} size={add || kind === 'go' || kind === 'sec' ? 16 : 15} lineHeight={1.2} style={{ color: ink, flexShrink: 1, textAlign: 'center' }}>{label}</KitText>
  </Tappable>;
}

/** An exercise's last result for a list (the mockup's `lastOf`): "185 lb × 8", "BW × 12", or New when it was never logged. */
export function lastLine(l: { weight: number; reps: number; unit: string } | undefined): string {
  if (!l) return tr('saNew');
  return l.weight ? tr('saLast', { w: l.weight, unit: l.unit, r: l.reps }) : tr('saLastBW', { r: l.reps });
}
