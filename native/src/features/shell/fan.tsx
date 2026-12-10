import { useEffect, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { blurIntensity, useReduceTransparency } from '@/components/blur-bar';
import { Tappable } from '@/components/tappable';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/design/theme-provider';
import { tokens } from '@/design/tokens';
import { t } from '@/i18n/en';
import { alpha, mix, shellColors } from './colors';
import { fitTileHint, menuCard, TILE } from './geometry';
import { ActionIcon, type ActionIconName } from './icons';
import { useSpringPress } from './press';
import Reanimated, { Easing as ReEasing, useAnimatedProps, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import type { PageColor } from './pages';

/** `hint` is the full line under the name; `hints`, when given, lists it and its shorter forms, longest first, so a tile can
 * use the fullest one that fits on one line. */
export interface FanAction { id: string; label: string; hint: string; hints?: readonly string[]; icon: ActionIconName }
export interface FanProps {
  open: boolean; width: number; height: number; plus: { x: number; y: number }; /** The dock's scale on a narrow screen. */ dockScale?: number;
  pageLabel: string; color: PageColor; actions: FanAction[];
  onRun: (action: FanAction) => void; onCustomize: () => void; onClose: () => void;
}

/** The scrim's blur, as the kit's `.qa-scrim` draws it (`backdrop-filter: blur(14px)`), so the page's own text never reads
 * through next to the menu. */
export const SCRIM_BLUR = 14;
/** How long the scrim takes to blur in or out. */
export const SCRIM_FADE = 200;
/** The menu card's motion: it rises on the sheet spring (no bounce) and closes in 160 ms; Reduce Motion fades it. */
export const CARD_OPEN = { mass: 1, stiffness: 300, damping: 32, overshootClamping: true } as const;
export const CARD_CLOSE_MS = 160, CARD_FADE_MS = 140;
const AnimatedBlurView = Reanimated.createAnimatedComponent(BlurView);
const FULL_BLUR = blurIntensity(SCRIM_BLUR);
/** The scrim behind the menu: the page blurs and dims, and a tap anywhere closes the menu. With Reduce Transparency on,
 * or where the system can't blur, the dim colour alone.
 * The blur eases in and out by its own amount, never by its opacity: iOS can't fade a blur view through its alpha (it
 * shows no blur until the fade ends, so the blur popped in at the end of the opening and vanished at the start of the
 * closing). The blur view stays fully opaque while its amount runs from none to the kit's 14 px on the UI thread, and the
 * dim colour over it fades with it. */
export function Scrim({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { colors, mode, reduceMotion } = useTheme();
  const reduce = useReduceTransparency(), blur = Platform.OS === 'ios' && !reduce;
  const p = useSharedValue(open ? 1 : 0);
  const [shown, setShown] = useState(open);
  if (open && !shown) setShown(true);
  const duration = reduceMotion ? 0 : SCRIM_FADE;
  useEffect(() => {
    p.value = withTiming(open ? 1 : 0, { duration, easing: ReEasing.linear });
    if (open) return;
    // Taken off the page once the closing has run its course.
    const done = setTimeout(() => setShown(false), duration);
    return () => clearTimeout(done);
  }, [open, p, duration]);
  const dim = useAnimatedStyle(() => ({ opacity: p.value }));
  const amount = useAnimatedProps(() => ({ intensity: FULL_BLUR * p.value }));
  if (!shown) return null;
  const scrim = shellColors(colors, mode).scrim;
  // Once closing starts it lets taps through, so the page under it answers while it fades.
  return <View testID="fan-scrim" pointerEvents={open ? 'auto' : 'none'} style={StyleSheet.absoluteFill}>
    {blur ? <View pointerEvents="none" testID="fan-scrim-blur" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
      <AnimatedBlurView animatedProps={amount} intensity={0} tint={mode === 'dark' ? 'dark' : 'light'} style={StyleSheet.absoluteFill} />
    </View> : null}
    <Reanimated.View pointerEvents="none" testID="fan-scrim-dim" style={[StyleSheet.absoluteFill, { backgroundColor: scrim }, dim]} />
    <Tappable dim="none" accessible={false} onPress={onClose} style={{ flex: 1 }} />
  </View>;
}

/** One action as a tile: its icon in a round badge, its name, and the fullest hint that fits one line (the shortest wraps
 * when none fits). The first action's badge is filled with the page's colour. An odd last tile spans the row. */
function Tile({ action, color, first, wide, room, onRun }: { action: FanAction; color: string; first: boolean; wide: boolean; room: number; onRun: () => void }) {
  const { colors, mode, reduceMotion } = useTheme();
  const shell = shellColors(colors, mode), press = useSpringPress(TILE.press, reduceMotion);
  const hint = fitTileHint(action.hints?.length ? action.hints : [action.hint], room);
  const ink = first ? (shell.dark ? colors.bg : colors['on-accent']) : color;
  return <Tappable dim="none" testID={`fan-${action.id}`} accessibilityRole="menuitem" accessibilityLabel={`${action.label}, ${action.hint}`} onPress={onRun}
    onPressIn={press.onPressIn} onPressOut={press.onPressOut} style={wide ? { width: '100%' } : { flexBasis: 0, flexGrow: 1 }}>
    <Reanimated.View testID={`fan-${action.id}-tile`} style={[{ minHeight: wide ? TILE.wideHeight : TILE.height, padding: TILE.pad, borderRadius: 16,
      flexDirection: wide ? 'row' : 'column', alignItems: wide ? 'center' : 'flex-start', gap: 10,
      backgroundColor: mix(colors.text, 0.06, shell.sheet), boxShadow: `inset 0px 0px 0px 1px ${colors.hair}` }, press.style]}>
      <View style={{ width: TILE.icon, height: TILE.icon, borderRadius: TILE.icon / 2, alignItems: 'center', justifyContent: 'center',
        backgroundColor: first ? color : alpha(color, 0.17) }}>
        <ActionIcon name={action.icon} size={20} color={ink} />
      </View>
      <View style={{ flex: wide ? 1 : undefined, minWidth: 0, alignSelf: 'stretch', justifyContent: 'center', gap: 2 }}>
        <ThemedText style={{ fontFamily: tokens.font.bodyStrong, fontSize: 15, lineHeight: 18, letterSpacing: -0.15, color: colors.text }}>{action.label}</ThemedText>
        <ThemedText testID={`fan-${action.id}-hint`} numberOfLines={hint.fits ? 1 : undefined}
          style={{ fontFamily: tokens.font.body, fontSize: 13, lineHeight: 16.25, color: colors['text-muted'] }}>{hint.text}</ThemedText>
      </View>
    </Reanimated.View>
  </Tappable>;
}

/**
 * The + button's quick actions (Flow Fit, mockup v33): a card that opens right above the dock, with the page's name and
 * Customize on its title row and the actions as a two-column grid of tiles. The dock and the + stay above the dimmed page
 * and the card sits 12 pt clear of them, so nothing covers anything. It rises from the + on the sheet spring; with Reduce
 * Motion it fades.
 */
export function Fan({ open, width, height, plus, dockScale = 1, pageLabel, color, actions, onRun, onCustomize }: FanProps) {
  const { colors, mode, reduceMotion } = useTheme();
  const shell = shellColors(colors, mode);
  const c = colors[color];
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  const p = useSharedValue(0);
  useEffect(() => {
    if (open) {
      p.value = reduceMotion ? withTiming(1, { duration: CARD_FADE_MS, easing: ReEasing.linear }) : withSpring(1, CARD_OPEN);
      return;
    }
    const ms = reduceMotion ? CARD_FADE_MS : CARD_CLOSE_MS;
    p.value = withTiming(0, { duration: ms, easing: reduceMotion ? ReEasing.linear : ReEasing.bezier(0.4, 0, 1, 1) });
    const timer = setTimeout(() => setMounted(false), ms);
    return () => clearTimeout(timer);
  }, [open, p, reduceMotion]);
  const motion = useAnimatedStyle(() => {
    const v = p.value;
    return reduceMotion ? { opacity: v } : { opacity: Math.min(1, v * 1.6), transform: [{ translateY: (1 - v) * 18 }, { scale: 0.94 + 0.06 * v }] };
  });
  if (!mounted) return null;
  const card = menuCard(width, height, plus, actions.length, dockScale);
  return <View pointerEvents="box-none" accessibilityRole="menu" accessibilityLabel={t('shellQuickActions').replace('{page}', pageLabel)} testID="fan"
    style={StyleSheet.absoluteFill}>
    <Reanimated.View testID="fan-card" pointerEvents={open ? 'auto' : 'none'}
      style={[{ position: 'absolute', left: card.side, right: card.side, bottom: card.bottom, paddingTop: 4, paddingHorizontal: TILE.inset, paddingBottom: TILE.inset,
        borderRadius: 21, backgroundColor: shell.sheet, transformOrigin: `${card.originX}px 100%`,
        boxShadow: `0px 18px 50px ${shell.dark ? 'rgba(0, 0, 0, 0.34)' : alpha(colors.text, 0.18)}, inset 0px 0px 0px 1px ${shell.dark ? colors['hair-2'] : colors.hair}` }, motion]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingLeft: 4 }}>
        <ThemedText testID="fan-page" accessibilityRole="header" numberOfLines={1}
          style={{ flex: 1, fontFamily: tokens.font.heading, fontSize: 17, lineHeight: 20.4, letterSpacing: -0.34, color: colors.text }}>{pageLabel}</ThemedText>
        <Tappable dim="fill" testID="fan-customize" accessibilityRole="menuitem" accessibilityLabel={t('shellCustomize')} onPress={onCustomize} hitSlop={{ top: 5, bottom: 5 }}
          style={{ minHeight: 34, paddingLeft: 10, paddingRight: 12, borderRadius: 999, flexDirection: 'row', alignItems: 'center', gap: 6,
            backgroundColor: alpha(colors.text, 0.08) }}>
          <ActionIcon name="sliders2" size={15} color={colors['text-muted']} />
          <ThemedText style={{ fontFamily: tokens.font.bodyStrong, fontSize: 13, color: colors.text }}>{t('shellCustomize')}</ThemedText>
        </Tappable>
      </View>
      <View style={{ gap: TILE.gap }}>
        {card.rows.map((row, r) => <View key={r} style={{ flexDirection: 'row', gap: TILE.gap }}>
          {row.map(i => <Tile key={actions[i].id} action={actions[i]} color={c} first={i === 0} wide={row.length === 1}
            room={row.length === 1 ? card.wideRoom : card.room} onRun={() => onRun(actions[i])} />)}
        </View>)}
      </View>
    </Reanimated.View>
  </View>;
}
