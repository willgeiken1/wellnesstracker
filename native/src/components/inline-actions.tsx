import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Text, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { Icon, type IconName } from './icon';
import { alpha, font, mix, tabular, useKit } from './kit-style';
import { Switch } from './switch';
import { Tappable } from './tappable';

/*
 * Inline actions (mockup v35 inline.js, Will Dec 13: option B for every action menu that belongs to a card or a row).
 * The actions open inside the card whose button opened them, grouped, with anything destructive set apart at the bottom,
 * in place of a stack of pills over a dimmed screen. One tray for every such menu: the split editor's Today card
 * (Change today) and the logger's exercise ⋯.
 *
 * The tray grows from nothing to its height and the card grows with it, so what is under it moves down; its items fade in
 * and drop 6 pt into place a beat later. Every change runs from where it is, so a second tap mid-open turns it straight
 * round. Closed, it is hidden from VoiceOver and takes no touches. Reduce Motion: the height snaps and the items fade.
 * `useInlineTray` holds which tray is open: a second tap on its button closes it, and an action closes it first, then runs.
 */

const EASE_PUSH = Easing.bezier(0.32, 0.72, 0, 1);
const EASE = Easing.bezier(0.2, 0.8, 0.2, 1);
/** The tray's timings (inline.js `.mo-x`, `.mo-xi`). */
export const TRAY_MS = { grow: 420, fadeIn: 260, fadeInDelay: 80, dropDelay: 40, fadeOut: 180, rise: 300, reduced: 200 } as const;
/** How long after an action closes its tray the action runs, so the tray is seen to close first. */
export const AFTER_MS = { motion: 260, reduced: 40 } as const;
/** An open tray's bound before its pieces have been measured: more than any tray's height, so it holds nothing back. */
const TRAY_UNMEASURED = 100000;

/** Which tray is open (by key, one at a time), and the ways to change it. */
export function useInlineTray<K extends string = string>() {
  const { reduceMotion } = useKit();
  const [open, setOpen] = useState<K | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const toggle = useCallback((k: K) => setOpen(o => (o === k ? null : k)), []);
  const close = useCallback(() => setOpen(null), []);
  /** Close the tray, then do what the action does. */
  const run = useCallback((fn: () => void) => {
    setOpen(null);
    timers.current.push(setTimeout(fn, reduceMotion ? AFTER_MS.reduced : AFTER_MS.motion));
  }, [reduceMotion]);
  return { open, isOpen: (k: K) => open === k, toggle, close, run };
}
export type InlineTrayState<K extends string = string> = ReturnType<typeof useInlineTray<K>>;

/** Where a tray sits: in a card on the page (the logger's exercise card, its pieces a 5 percent wash of the text) or on its own fill. */
type Tone = 'card' | 'fill';
const ToneContext = createContext<Tone>('fill');
function useInlineColors() {
  const k = useKit(), c = k.c, tone = useContext(ToneContext);
  return {
    k, c,
    piece: tone === 'card' && k.dark ? mix(c.text, c.surface, 0.05) : k.fill,
    chip: (color: string) => alpha(color, 0.16),
  };
}

/** The tray. `gap` is the space it keeps under itself while open, which grows and shrinks with it. */
export function InlineTray({ open, children, tone = 'fill', gap = 0, style, testID }: {
  open: boolean; children: ReactNode; tone?: Tone; gap?: number; style?: StyleProp<ViewStyle>; testID?: string;
}) {
  const { reduceMotion } = useKit();
  // Drawn the first time it opens, then kept, so closing can animate.
  const [drawn, setDrawn] = useState(open);
  if (open && !drawn) setDrawn(true);
  const [h, setH] = useState(0);
  const grow = useSharedValue(open ? 1 : 0), shown = useSharedValue(open ? 1 : 0), drop = useSharedValue(open ? 0 : -6);
  useEffect(() => {
    const to = open ? 1 : 0;
    if (reduceMotion) {
      grow.value = to; drop.value = 0;
      shown.value = withTiming(to, { duration: TRAY_MS.reduced, easing: Easing.linear });
      return;
    }
    grow.value = withTiming(to, { duration: TRAY_MS.grow, easing: EASE_PUSH });
    if (open) {
      shown.value = withDelay(TRAY_MS.fadeInDelay, withTiming(1, { duration: TRAY_MS.fadeIn, easing: Easing.linear }));
      drop.value = withDelay(TRAY_MS.dropDelay, withTiming(0, { duration: TRAY_MS.grow, easing: EASE }));
    } else {
      shown.value = withTiming(0, { duration: TRAY_MS.fadeOut, easing: Easing.linear });
      drop.value = withTiming(-6, { duration: TRAY_MS.rise, easing: EASE });
    }
  }, [open, reduceMotion, grow, shown, drop]);
  // The tray grows by its maxHeight, never by height. On iPhone an animated style keeps a key it once set (Reanimated
  // never unsets one, and the first style stays in the view's props), so the old `{}` for "not measured yet" left a closed
  // tray's height of 0 in place: the ⋯ turned and nothing opened (Will, Dec 20). Until its height is known an open tray
  // is unbounded, so its pieces lay out in the open and report their height; a closed one is held at 0. `gap` sits inside
  // the measured box, as padding under the pieces, so it grows and shrinks with them.
  const box = useAnimatedStyle(() => ({ maxHeight: h ? grow.value * h : open ? TRAY_UNMEASURED : 0 }), [h, open]);
  const items = useAnimatedStyle(() => ({ opacity: shown.value, transform: [{ translateY: drop.value }] }));
  const onLayout = (e: LayoutChangeEvent) => { const next = Math.round(e.nativeEvent.layout.height); if (next !== h) setH(next); };
  return <Animated.View testID={testID} pointerEvents={open ? 'auto' : 'none'} accessibilityElementsHidden={!open}
    importantForAccessibility={open ? 'auto' : 'no-hide-descendants'} style={[{ overflow: 'hidden' }, box, style]}>
    {drawn ? <ToneContext.Provider value={tone}>
      <Animated.View onLayout={onLayout} style={[items, gap ? { paddingBottom: gap } : null]}>{children}</Animated.View>
    </ToneContext.Provider> : null}
  </Animated.View>;
}

/** One action in a tray. */
export interface InlineItem {
  key: string; icon: IconName; title: string;
  /** A shorter title where it sits on a tile or a pill. */ short?: string;
  hint?: string; value?: string; nav?: boolean; danger?: boolean;
  /** What VoiceOver says, where the title shown is shorter than the action. */ label?: string;
  /** A row that opens more rows in the tray (Superset's partners): whether they are showing, for VoiceOver. */ expanded?: boolean;
  testID?: string; onPress: () => void;
}
/** A switch in a tray's rows: the whole row flips it, and the tray stays open. */
export interface InlineSwitch { key: string; icon: IconName; title: string; hint?: string; value: boolean; onChange: (next: boolean) => void; testID?: string }

function Chip({ icon, size, round, color }: { icon: IconName; size: number; round?: boolean; color: string }) {
  const { chip } = useInlineColors(), box = round ? 34 : 30;
  return <View style={{ width: box, height: box, borderRadius: round ? box / 2 : 9, alignItems: 'center', justifyContent: 'center', backgroundColor: chip(color) }}>
    <Icon name={icon} size={size} color={color} />
  </View>;
}

/** Tiles: two side by side with a chip and the title (`.mo-tile`), or `upright`, up to three across (`.mo-tile.v`). */
export function InlineTiles({ items, upright }: { items: InlineItem[]; upright?: boolean }) {
  const { c, piece } = useInlineColors();
  return <View style={{ flexDirection: 'row', gap: 8 }}>
    {items.map(it => <Tappable key={it.key} dim="fill" testID={it.testID} accessibilityRole="button" accessibilityLabel={it.label ?? it.title} onPress={it.onPress}
      style={{ flex: 1, minWidth: 0, borderRadius: 14, backgroundColor: piece,
        ...(upright ? { minHeight: 72, paddingVertical: 8, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', gap: 6 }
          : { minHeight: 52, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }) }}>
      <Chip icon={it.icon} size={upright ? 20 : 18} round={upright} color={c.accent} />
      <Text style={[font(600, upright ? 13 : 14.5, 1.2), { color: c.text, textAlign: upright ? 'center' : 'left', flexShrink: 1 }]}>{upright ? it.short ?? it.title : it.title}</Text>
    </Tappable>)}
  </View>;
}

const Chev = ({ color }: { color: string }) => <Icon name="mo-chev" size={16} color={color} />;

/** A group of rows (`.mo-grp.in`): a chip, the title and a hint, then a value and a chevron, or a switch. */
export function InlineRows({ items }: { items: (InlineItem | InlineSwitch)[] }) {
  const { c, piece } = useInlineColors(), tone = useContext(ToneContext), minHeight = tone === 'card' ? 48 : 52;
  return <View style={{ borderRadius: 16, overflow: 'hidden', backgroundColor: piece }}>
    {items.map((it, i) => {
      const sw = 'onChange' in it;
      const inner = <>
        {i ? <View pointerEvents="none" style={{ position: 'absolute', left: 54, right: 0, top: 0, height: 0.5, backgroundColor: c['hair-2'] }} /> : null}
        <Chip icon={it.icon} size={18} color={!sw && it.danger ? c.danger : c.accent} />
        <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
          <Text style={[font(600, 15.5, 1.25), { color: !sw && it.danger ? c.danger : c.text }]}>{it.title}</Text>
          {it.hint ? <Text style={[font(500, 12.5, 1.3), { color: c['text-muted'] }]}>{it.hint}</Text> : null}
        </View>
        {sw ? <Switch value={it.value} onValueChange={it.onChange} label={it.title} testID={it.testID} />
          : <>{it.value ? <Text style={[font(600, 15, 1.2), tabular, { color: c['text-muted'] }]}>{it.value}</Text> : null}{it.nav ? <Chev color={c.ghost} /> : null}</>}
      </>;
      const row = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 12, minHeight, paddingVertical: 7, paddingLeft: 12, paddingRight: 14 };
      // A switch's row flips it too; VoiceOver reaches the switch itself, which says its title and state.
      return sw ? <Tappable key={it.key} dim="none" accessible={false} onPress={() => it.onChange(!it.value)} style={row}>{inner}</Tappable>
        : <Tappable key={it.key} dim="row" testID={it.testID} accessibilityRole="button" accessibilityLabel={it.label ?? [it.title, it.value].filter(Boolean).join(', ')}
          accessibilityHint={it.expanded && it.hint ? it.hint : undefined} accessibilityState={it.expanded == null ? undefined : { expanded: it.expanded }}
          onPress={it.onPress} style={row}>{inner}</Tappable>;
    })}
  </View>;
}

/** How more rows open under the row that asked for them (`.mo-sub`): a fade and a 6 pt drop, 320 ms. */
export const SUB_MS = 320;

/**
 * More rows opened inside a tray by a row above them (`.mo-sub`, mockup v36: Superset's partners), with a short muted lead.
 * They fade in and drop 6 pt into place as they appear; with Reduce Motion they are simply there.
 */
export function InlineSub({ lead, children, testID }: { lead?: string; children: ReactNode; testID?: string }) {
  const { c, k } = useInlineColors(), reduce = k.reduceMotion;
  const shown = useSharedValue(reduce ? 1 : 0), drop = useSharedValue(reduce ? 0 : -6);
  useEffect(() => {
    if (reduce) { shown.value = 1; drop.value = 0; return; }
    shown.value = withTiming(1, { duration: SUB_MS, easing: EASE });
    drop.value = withTiming(0, { duration: SUB_MS, easing: EASE });
  }, [reduce, shown, drop]);
  const style = useAnimatedStyle(() => ({ opacity: shown.value, transform: [{ translateY: drop.value }] }));
  return <Animated.View testID={testID} style={style}>
    {lead ? <Text style={[font(500, 12.5, 1.35), { color: c['text-muted'], marginHorizontal: 4, marginBottom: 8 }]}>{lead}</Text> : null}
    {children}
  </Animated.View>;
}

/** Links under tiles (`.mo-links`): a hairline above, then plain rows with an icon and a chevron. */
export function InlineLinks({ items }: { items: InlineItem[] }) {
  const { c } = useInlineColors();
  return <View style={{ marginTop: 10, borderTopWidth: 0.5, borderTopColor: c['hair-2'] }}>
    {items.map((it, i) => <Tappable key={it.key} dim="row" testID={it.testID} accessibilityRole="button" accessibilityLabel={it.label ?? it.title} onPress={it.onPress}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingHorizontal: 4, borderTopWidth: i ? 0.5 : 0, borderTopColor: c.hair }}>
      <Icon name={it.icon} size={18} color={c['text-muted']} />
      <Text style={[font(600, 15, 1.25), { flex: 1, color: c.text }]}>{it.title}</Text>
      <Chev color={c.ghost} />
    </Tappable>)}
  </View>;
}

/** The foot (`.mo-foot`): wide pills, and the destructive one last, in red, only as wide as its word. */
export function InlineFoot({ items }: { items: InlineItem[] }) {
  const { c, piece } = useInlineColors();
  return <View style={{ flexDirection: 'row', gap: 8 }}>
    {items.map(it => {
      const tint = it.danger ? c.danger : c.text;
      return <Tappable key={it.key} dim="fill" testID={it.testID} accessibilityRole="button" accessibilityLabel={it.label ?? it.title} onPress={it.onPress}
        style={{ flexGrow: it.danger ? 0 : 1, flexShrink: it.danger ? 0 : 1, minHeight: 44, paddingHorizontal: 14, borderRadius: 999, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7,
          backgroundColor: it.danger ? alpha(c.danger, 0.12) : piece }}>
        <Icon name={it.icon} size={17} color={it.danger ? c.danger : c['text-muted']} />
        <Text style={[font(600, 14.5, 1.2), { color: tint }]}>{it.short ?? it.title}</Text>
      </Tappable>;
    })}
  </View>;
}

/** The button that opens a tray and reads Done while it is open (`.mo-chg`): the two cross-fade and scale in place. */
export function DoneButton({ open, icon, label, a11y, doneLabel, onPress, testID }: {
  open: boolean; icon: IconName; label: string; a11y: string; doneLabel: string; onPress: () => void; testID?: string;
}) {
  const k = useKit(), c = k.c;
  const p = useSharedValue(open ? 1 : 0), s = useSharedValue(open ? 1 : 0);
  useEffect(() => {
    p.value = withTiming(open ? 1 : 0, { duration: 200, easing: Easing.linear });
    s.value = k.reduceMotion ? (open ? 1 : 0) : withTiming(open ? 1 : 0, { duration: 300, easing: EASE });
  }, [open, p, s, k.reduceMotion]);
  const a = useAnimatedStyle(() => ({ opacity: 1 - p.value, transform: [{ scale: k.reduceMotion ? 1 : 1 - 0.2 * s.value }] }));
  const b = useAnimatedStyle(() => ({ opacity: p.value, transform: [{ scale: k.reduceMotion ? 1 : 0.8 + 0.2 * s.value }] }));
  return <Tappable dim="fill" testID={testID} accessibilityRole="button" accessibilityLabel={a11y} accessibilityState={{ expanded: open }} onPress={onPress}
    style={{ minHeight: 44, paddingHorizontal: 14, borderRadius: 999, justifyContent: 'center', backgroundColor: k.fill }}>
    <Animated.View style={[{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 }, a]}>
      <Icon name={icon} size={16} color={c.accent} />
      <Text style={[font(700, 14, 1.2), { color: c.text }]}>{label}</Text>
    </Animated.View>
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }, b]}>
      <Text style={[font(700, 14, 1.2), { color: c.accent }]}>{doneLabel}</Text>
    </Animated.View>
  </Tappable>;
}
