import { useEffect, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/design/theme-provider';
import { alpha, KIT, StackGapContext, SurfaceContext, useKit } from './kit-style';
import { SheetFoot } from './sheet';
import { Tappable } from './tappable';

/** The card's rise (Flow Fit `.ff-card`): from 28 pt low at 96 percent, on the sheet spring with no bounce. */
export const CARD_RISE = { from: 28, scale: 0.96, spring: { mass: 1, stiffness: 260, damping: 32, overshootClamping: true } } as const;

/**
 * A short form as a card in the middle of the screen (Flow Fit, mockup v33: Log weight), for a route opened with
 * `centredCard`. The page behind dims; a tap on it, or VoiceOver's escape, closes the card. The title row sits at the top,
 * the form scrolls if the screen is short, and the footer's button is pinned at the bottom in its own space. The card rises
 * into place as the screen fades in; with Reduce Motion it only fades. It keeps clear of the keyboard.
 */
export function CardSheet({ header, footer, children, gap = KIT.gap, testID }: {
  header: ReactNode; footer?: ReactNode; children: ReactNode; gap?: number; testID?: string;
}) {
  const k = useKit(), insets = useSafeAreaInsets(), { reduceMotion } = useTheme();
  const p = useSharedValue(reduceMotion ? 1 : 0);
  useEffect(() => { if (!reduceMotion) p.value = withSpring(1, CARD_RISE.spring); }, [p, reduceMotion]);
  const rise = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - p.value) * CARD_RISE.from }, { scale: CARD_RISE.scale + (1 - CARD_RISE.scale) * p.value }] }));
  const close = () => router.back();
  return <SurfaceContext.Provider value="sheet">
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal onAccessibilityEscape={close}>
      <Tappable dim="none" accessible={false} onPress={close} testID={testID ? `${testID}-backdrop` : undefined}
        style={[StyleSheet.absoluteFill, { backgroundColor: k.dark ? 'rgba(0, 0, 0, 0.55)' : alpha(k.c.text, 0.32) }]} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} pointerEvents="box-none"
        style={{ flex: 1, justifyContent: 'center', paddingHorizontal: 16, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8 }}>
        <Animated.View testID={testID} style={[{ maxHeight: '100%', borderRadius: 26, overflow: 'hidden', backgroundColor: k.sheetBg,
          boxShadow: `0px 24px 60px ${k.dark ? 'rgba(0, 0, 0, 0.4)' : alpha(k.c.text, 0.22)}` }, rise]}>
          <View style={{ paddingHorizontal: 16 }}>{header}</View>
          <ScrollView bounces={false} keyboardShouldPersistTaps="handled" style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: footer ? 0 : 16, gap }}>
            <StackGapContext.Provider value={gap}>{children}</StackGapContext.Provider>
          </ScrollView>
          {footer ? <SheetFoot>{footer}</SheetFoot> : null}
        </Animated.View>
      </KeyboardAvoidingView>
    </View>
  </SurfaceContext.Provider>;
}
