import { Text, TSpan, type TSpanProps, type TextProps } from 'react-native-svg';
import { MIN_TEXT } from './kit-style';

type Sized = { fontSize?: TextProps['fontSize']; letterSpacing?: TextProps['letterSpacing'] };

/**
 * The kit's 11 pt text floor for SVG type: a size under MIN_TEXT draws at MIN_TEXT, and a numeric letter spacing grows with
 * it, so tracking set as em times the asked size keeps its em. KitText floors through font(); SVG text comes through here.
 */
export function floorSvgType<P extends Sized>(props: P): P {
  const size = typeof props.fontSize === 'string' ? Number(props.fontSize) : props.fontSize;
  if (size == null || !Number.isFinite(size) || size >= MIN_TEXT) return props;
  const grow = MIN_TEXT / size, ls = props.letterSpacing;
  return { ...props, fontSize: MIN_TEXT, letterSpacing: typeof ls === 'number' ? Math.round(ls * grow * 1000) / 1000 : ls };
}

/** react-native-svg's Text, never drawn under 11 pt. Use it for every SVG label in the app. */
export function SvgText(props: TextProps) {
  return <Text {...floorSvgType(props)} />;
}

/** react-native-svg's TSpan, never drawn under 11 pt. */
export function SvgTSpan(props: TSpanProps) {
  return <TSpan {...floorSvgType(props)} />;
}
