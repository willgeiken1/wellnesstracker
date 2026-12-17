import { View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useTheme } from '@/design/theme-provider';

/** A soft fade of the page colour behind the bar, so rows scrolling under it melt away instead of showing between the pills. */
export function DockFade({ height }: { height: number }) {
  const { colors } = useTheme();
  return <View pointerEvents="none" testID="tab-fade" accessible={false} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height }}>
    <Svg width="100%" height={height}>
      <Defs><LinearGradient id="dock-fade" x1="0" y1="0" x2="0" y2="1">
        <Stop offset="0" stopColor={colors.bg} stopOpacity={0} />
        <Stop offset="0.55" stopColor={colors.bg} stopOpacity={0.92} />
        <Stop offset="1" stopColor={colors.bg} stopOpacity={1} />
      </LinearGradient></Defs>
      <Rect width="100%" height={height} fill="url(#dock-fade)" />
    </Svg>
  </View>;
}

/**
 * Home's soft top edge (mockup v32, Will's pick on Dec 11): no bar, only the page colour fading in at the very top, so tiles
 * that scroll up to the profile button (or the stuck edit bar) are already faded out under it. `height` runs from the
 * screen's top; the page colour is near solid over its first half and gone by its end.
 */
export const SOFT_EDGE_STOPS: readonly [number, number][] = [[0, 0.94], [0.52, 0.86], [0.76, 0.42], [1, 0]];
export function TopSoftEdge({ height, id = 'top-soft-edge' }: { height: number; id?: string }) {
  const { colors } = useTheme();
  return <View pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', left: 0, right: 0, top: 0, height }}>
    <Svg width="100%" height={height}>
      <Defs><LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
        {SOFT_EDGE_STOPS.map(([o, a]) => <Stop key={o} offset={String(o)} stopColor={colors.bg} stopOpacity={a} />)}
      </LinearGradient></Defs>
      <Rect width="100%" height={height} fill={`url(#${id})`} />
    </Svg>
  </View>;
}
