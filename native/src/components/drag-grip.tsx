import type { StyleProp, ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { DragHandle, useDragRow } from './drag-list';

/**
 * The drag handle every reorderable list draws (mockup draglist.js `.dl-grip`): three short lines, on the left of the row,
 * at least 44 pt tall. A press on it lifts the row at once (DragList). Drawn only inside a DragList, so a row that also
 * shows outside one (a logger card in the swipe layout) never shows a handle that can't drag. Hidden from VoiceOver: the row
 * gives Move earlier and Move later as its own actions.
 */
export function DragGrip({ color, width = 44, height = 44, style, testID }: {
  color: string; width?: number; height?: number; style?: StyleProp<ViewStyle>; testID?: string;
}) {
  if (!useDragRow()) return null;
  return <DragHandle testID={testID} style={[{ width, height, alignItems: 'center', justifyContent: 'center', opacity: 0.75 }, style]}>
    <Svg width={20} height={20} viewBox="0 0 24 24"><Path d="M5 8.5h14M5 12h14M5 15.5h14" stroke={color} strokeWidth={2} strokeLinecap="round" fill="none" /></Svg>
  </DragHandle>;
}
