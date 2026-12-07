import Svg, { Path } from 'react-native-svg';

/** The in-workout screen's own line icons, each drawn on a 24 grid with its own stroke weight, as on the mockup. */
const P = {
  check: 'M5 12.5l4.2 4.2L19 7', left: 'M15 6l-6 6 6 6', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', down: 'M6 9l6 6 6-6', right: 'M9 6l6 6-6 6',
  up: 'M6 15l6-6 6 6', more: 'M5 12h.01M12 12h.01M19 12h.01', timer: 'M12 8v5l3 2M9 2h6M12 21a8 8 0 100-16 8 8 0 000 16z', skip: 'M6 6l8 6-8 6V6zM17 6v12',
  list: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  trophy: 'M8 4h8v5a4 4 0 01-8 0V4zM8 6H5a3 3 0 003 3M16 6h3a3 3 0 01-3 3M12 13v4M8.5 20h7M10 17h4v3h-4z',
  swipe: 'M4 12h13M13 8l4 4-4 4', flame: 'M12 3c1 3 5 5 5 10a5 5 0 01-10 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3 0-3-1-5 1-8.5z', bolt: 'M13 3L5 14h6l-1 7 8-11h-6l1-7z',
  del: 'M21 5H9l-6 7 6 7h12V5zM17 9l-6 6M11 9l6 6', x: 'M6 6l12 12M18 6L6 18', redo: 'M4 12a8 8 0 0114-5.3L20 9M20 4v5h-5',
} as const;
export type GlyphName = keyof typeof P;

export function Glyph({ name, size = 20, weight = 1.9, color }: { name: GlyphName; size?: number; weight?: number; color: string }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" accessible={false} importantForAccessibility="no-hide-descendants">
    <Path d={P[name]} stroke={color} strokeWidth={weight} strokeLinecap="round" strokeLinejoin="round" />
  </Svg>;
}
