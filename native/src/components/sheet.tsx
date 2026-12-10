import { useRef, useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import { ScrollView, View, type ScrollViewProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { t } from '@/i18n/en';
import { alpha, KIT, StackGapContext, SurfaceContext, useKit } from './kit-style';
import { Icon } from './icon';
import { KitText } from './themed-text';
import { Tappable } from './tappable';

/** The kit's `.grab`: the 36 x 5 pt handle at the top of a sheet, the text colour at 22 percent. Draw it only where the
 * system does not (a native form sheet with `sheetGrabberVisible` shows its own). */
export function SheetGrabber() {
  const k = useKit();
  return <View accessible={false} importantForAccessibility="no" style={{ alignSelf: 'center', width: 36, height: 5, borderRadius: 2.5, marginTop: 5, backgroundColor: alpha(k.c.text, 0.22) }} />;
}

/** The room the design leaves above a sheet's header for its grabber (5 pt margin and the 5 pt handle). A native form
 * sheet draws its grabber over the top of the content, so headers keep this room clear whether or not they draw it. */
export const GRABBER_ROOM = 10;

/**
 * The kit's `.sh` (`ui.sheetHead`): a 56 pt bar at the top of a sheet on the sheet's own colour, Cancel on the left,
 * the title in 700 17 pt in the middle and a bold action (Done, Save, Add) on the right, ghosted while disabled.
 * Pass `left={null}` for no left button, or `right` with no handler for a Done that closes the sheet.
 */
export function SheetHeader({ title, left, onLeft, right, onRight, rightDisabled = false, grabber = false, testID }: {
  title?: string; left?: string | null; onLeft?: () => void; right?: string; onRight?: () => void; rightDisabled?: boolean;
  /** Draw the kit's grabber above the bar. */ grabber?: boolean; testID?: string;
}) {
  const k = useKit();
  const close = () => router.back();
  const side = (label: string, onPress: () => void, strong: boolean, disabled = false) => <Tappable dim="text" accessibilityRole="button"
    accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
    testID={testID ? `${testID}-${strong ? 'right' : 'left'}` : undefined}
    style={{ minHeight: 44, minWidth: 44, paddingHorizontal: 8, justifyContent: 'center', alignItems: strong ? 'flex-end' : 'flex-start' }}>
    <KitText weight={strong ? 700 : 500} size={17} tracking={-0.01} color={disabled ? 'ghost' : 'accent'}>{label}</KitText>
  </Tappable>;
  return <View testID={testID} style={{ backgroundColor: k.sheetBg, marginHorizontal: -16, marginBottom: 4, zIndex: 5, paddingTop: grabber ? 0 : GRABBER_ROOM }}>
    {grabber ? <SheetGrabber /> : null}
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingVertical: 4, paddingHorizontal: 8 }}>
      <View style={{ flex: 1, minWidth: 80, alignItems: 'flex-start' }}>{left === null ? null : side(left ?? t('kitCancel'), onLeft ?? close, false)}</View>
      {title ? <KitText weight={700} size={17} tracking={-0.02} numberOfLines={1} accessibilityRole="header" style={{ textAlign: 'center', flexShrink: 1 }}>{title}</KitText> : null}
      <View style={{ flex: 1, minWidth: 80, alignItems: 'flex-end' }}>{right ? side(right, onRight ?? close, true, rightDisabled) : null}</View>
    </View>
  </View>;
}

/**
 * Flow Fit's title row (mockup v33 `ui.ffHead`): the title on the left in 700 20 pt, a round 36 pt close button on the right,
 * and, for a step inside a sheet, a back arrow before the title. Used where a sheet has no Save of its own in its header: its
 * action is a button pinned at its bottom (SheetFoot). Close goes back by default.
 */
export function FlowHeader({ title, back, onBack, onClose, testID }: {
  title: string; /** The step to go back to, named for VoiceOver ("Back to Change split"). */ back?: string; onBack?: () => void;
  onClose?: () => void; testID?: string;
}) {
  const k = useKit();
  return <View testID={testID} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 52, paddingTop: GRABBER_ROOM - 4 }}>
    {back && onBack ? <Tappable dim="text" accessibilityRole="button" accessibilityLabel={t('kitBackTo').replace('{name}', back)} onPress={onBack} hitSlop={4}
      testID={testID ? `${testID}-back` : undefined} style={{ width: 36, height: 36, marginLeft: -4, borderRadius: 18, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name="back" size={22} color={k.c.accent} />
    </Tappable> : null}
    <KitText weight={700} size={20} lineHeight={1.2} tracking={-0.02} accessibilityRole="header" style={{ flex: 1, minWidth: 0 }}>{title}</KitText>
    <Tappable dim="fill" accessibilityRole="button" accessibilityLabel={t('kitClose')} onPress={onClose ?? (() => router.back())} hitSlop={4}
      testID={testID ? `${testID}-close` : undefined}
      style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: alpha(k.c.text, 0.09) }}>
      <Icon name="x" size={18} color={k.c['text-muted']} />
    </Tappable>
  </View>;
}

/** A button pinned at the bottom of a sheet or card (Flow Fit `.ff-foot`), on the sheet colour, taking its own space under the
 * list so it never covers the last row. A hairline shows above it while the list runs on under it. */
export function SheetFoot({ children, lined = false, inset = 16 }: { children: ReactNode; lined?: boolean; inset?: number }) {
  const k = useKit();
  return <View style={{ paddingTop: 12, paddingBottom: inset, paddingHorizontal: 16, backgroundColor: k.sheetBg,
    boxShadow: lined ? `0px -1px 0px ${k.c.hair}` : undefined }}>{children}</View>;
}

/**
 * A sheet's body (`.sheet > .scroll`): the sheet colour (the surface in dark, the page colour in light), 16 pt sides and
 * room at the end for the home indicator. Lists, cards, chips and fields inside take their sheet colours. Put a
 * SheetHeader first; it stays at the top while the rest scrolls.
 *
 * A scrolling sheet is one scroll view with its header pinned inside it, as the tile tray is, never a header above a
 * scroll view: iOS moves and sizes a form sheet's scroll view as its own, and a header beside it covered the first
 * option with no way to scroll back to it (Change split hid Your split this way).
 */
export function Sheet({ header, footer, children, scroll = true, gap = KIT.gap, testID, scrollRef, onScroll, ...scrollProps }: Omit<ScrollViewProps, 'children'> & {
  header?: ReactNode; children: ReactNode; scroll?: boolean; /** Space between blocks (cards stack 12 pt apart). */ gap?: number; testID?: string;
  /** The scroll view, to scroll to a block. */ scrollRef?: Ref<ComponentRef<typeof ScrollView>>;
  /** A button pinned under the list (Flow Fit): it takes its own space, with a hairline while the list runs on under it. */
  footer?: ReactNode;
}) {
  const k = useKit();
  const insets = useSafeAreaInsets();
  // How far the list runs on under the footer: its height, the view's and the offset.
  // Only whether it does is kept as state, so a scroll redraws the sheet only when the hairline comes or goes.
  const fit = useRef({ content: 0, view: 0, y: 0 }), [under, setUnder] = useState(false);
  const measure = (next: Partial<{ content: number; view: number; y: number }>) => {
    if (!footer) return;
    const f = fit.current = { ...fit.current, ...next }, u = f.content - (f.y + f.view) > 2;
    if (u !== under) setUnder(u);
  };
  const body = <StackGapContext.Provider value={gap}>{children}</StackGapContext.Provider>;
  const track: ScrollViewProps['onScroll'] = e => { measure({ y: e.nativeEvent.contentOffset.y }); onScroll?.(e); };
  const end = footer ? 16 : 40 + insets.bottom;
  return <SurfaceContext.Provider value="sheet">
    <View testID={testID} style={{ flex: 1, backgroundColor: k.sheetBg }}>
      {scroll
        ? <ScrollView ref={scrollRef} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" automaticallyAdjustKeyboardInsets {...scrollProps}
            onScroll={footer || onScroll ? track : undefined} scrollEventThrottle={scrollProps.scrollEventThrottle ?? (footer ? 32 : undefined)}
            onContentSizeChange={(w, h) => { measure({ content: h }); scrollProps.onContentSizeChange?.(w, h); }}
            onLayout={e => { measure({ view: e.nativeEvent.layout.height }); scrollProps.onLayout?.(e); }}
            stickyHeaderIndices={header ? [0] : undefined} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: end }}>
            {header ? <PinnedHeader>{header}</PinnedHeader> : null}
            <View style={{ gap }}>{body}</View>
          </ScrollView>
        : <>
            {header ? <View style={{ paddingHorizontal: 16 }}>{header}</View> : null}
            <View style={{ flex: 1, paddingHorizontal: 16, paddingBottom: end, gap }}>{body}</View>
          </>}
      {footer ? <SheetFoot lined={under} inset={16 + insets.bottom}>{footer}</SheetFoot> : null}
    </View>
  </SurfaceContext.Provider>;
}

/** A header pinned at the top of a sheet's scroll view, on the sheet colour from edge to edge, so nothing shows
 * through the room under its bar as the list passes beneath. */
export function PinnedHeader({ children, inset = 16 }: { children: ReactNode; /** The scroll view's own side padding. */ inset?: number }) {
  const k = useKit();
  return <View style={{ marginHorizontal: -inset, paddingHorizontal: 16, backgroundColor: k.sheetBg, zIndex: 5 }}>{children}</View>;
}
