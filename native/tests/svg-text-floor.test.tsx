import fs from 'node:fs';
import path from 'node:path';
import { render, screen } from '@testing-library/react-native';
import Svg from 'react-native-svg';
import { floorSvgType, SvgText, SvgTSpan } from '../src/components/svg-text';
import { MIN_TEXT } from '../src/components/kit-style';

test('SVG type under 11 pt draws at 11, and its tracking keeps its em', () => {
  expect(floorSvgType({ fontSize: 10, letterSpacing: 0.2 })).toEqual({ fontSize: MIN_TEXT, letterSpacing: 0.22 });
  expect(floorSvgType({ fontSize: 10.5, letterSpacing: 1.68 })).toEqual({ fontSize: MIN_TEXT, letterSpacing: 1.76 });
  expect(floorSvgType({ fontSize: '8' })).toEqual({ fontSize: MIN_TEXT, letterSpacing: undefined });
});

test('SVG type at or over 11 pt, or with no size, is left as it is', () => {
  const big = { fontSize: 13, letterSpacing: -0.13 }, none: { fontSize?: number; fill: string } = { fill: 'red' };
  expect(floorSvgType(big)).toBe(big);
  expect(floorSvgType(none)).toBe(none);
  expect(floorSvgType({ fontSize: 11 })).toEqual({ fontSize: 11 });
});

test('SvgText and SvgTSpan hand the floored size to react-native-svg', async () => {
  await render(<Svg><SvgText testID="text" fontSize={9}>of 8<SvgTSpan testID="span" fontSize={10.5}> /11</SvgTSpan></SvgText></Svg>);
  expect(screen.getByTestId('text').props.font).toMatchObject({ fontSize: MIN_TEXT });
  expect(screen.getByTestId('span').props.font).toMatchObject({ fontSize: MIN_TEXT });
});

test('no screen draws SVG text around the floor: every Text and TSpan comes from components/svg-text', () => {
  const root = path.resolve(__dirname, '../src'), hits: string[] = [];
  const walk = (dir: string) => fs.readdirSync(dir, { withFileTypes: true }).forEach(e => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return walk(p);
    if (!/\.tsx?$/.test(e.name) || p.endsWith(path.join('components', 'svg-text.tsx'))) return;
    for (const m of fs.readFileSync(p, 'utf8').matchAll(/import\s+[^;]*?\{([^}]*)\}\s*from\s*'react-native-svg'/g))
      if (/(^|[\s,])(Text|TSpan)([\s,]|$)/.test(m[1])) hits.push(path.relative(root, p));
  });
  walk(root);
  expect(hits).toEqual([]);
});
