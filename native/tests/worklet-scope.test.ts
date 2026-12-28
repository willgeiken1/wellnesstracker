// A worklet runs on the UI thread from its own source text, where only the values it captures and plain JavaScript exist.
// Reading anything else throws there, and in a release build that closes the app. Jest runs worklets as plain functions,
// where the same line works, so this checks the source the phone gets. It came from a parameter default that read a
// captured value (edgeSpeed in components/drag-order.ts): before react-native-worklets 0.13.3, captured values were
// unpacked in the body, after the defaults ran, so every hold-and-drag on a list that scrolls with its page crashed on
// iPhone (Dec 13 to 23). 0.13.3 unpacks them first (tested below); the scan still catches anything else a worklet reads.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
/* eslint-disable @typescript-eslint/no-require-imports */
const babel = require('@babel/core'), traverse = require('@babel/traverse').default;
const plugin = require.resolve('react-native-worklets/plugin');

const ROOT = join(__dirname, '..'), SRC = join(ROOT, 'src');
/** Plain JavaScript the UI thread has too. `global` holds the Error the plugin itself adds to nested worklets. */
const THERE = new Set(['Math', 'Number', 'String', 'Boolean', 'Array', 'Object', 'JSON', 'Map', 'Set', 'Float32Array', 'Infinity', 'NaN',
  'undefined', 'isNaN', 'isFinite', 'parseInt', 'parseFloat', 'console', 'global', 'globalThis']);

/** The source of every worklet in a file, as the worklets plugin writes it for the UI thread. */
function workletSources(code: string, filename: string): string[] {
  const out: string[] = [];
  const { ast } = babel.transformSync(code, { filename, babelrc: false, configFile: false, code: false, ast: true, sourceType: 'module',
    parserOpts: { plugins: ['typescript', 'jsx'] }, plugins: [plugin] });
  traverse(ast, { ObjectProperty({ node }: { node: { key: { name?: string }; value: { type: string; value?: string } } }) {
    if (node.key.name === 'code' && node.value.type === 'StringLiteral' && node.value.value?.startsWith('(')) out.push(node.value.value);
  } });
  return out;
}
/** What a worklet reads that is neither its own, captured, nor plain JavaScript. */
function missing(source: string): string[] {
  const names: string[] = [];
  traverse(babel.parseSync(source, { babelrc: false, configFile: false, sourceType: 'script' }), { Program({ scope }: { scope: { globals: Record<string, unknown> } }) {
    names.push(...Object.keys(scope.globals).filter(name => !THERE.has(name)));
  } });
  return names;
}
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? files(join(dir, e.name))
  : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []);

test('catches a worklet that reads something the UI thread does not have', () => {
  const bad = `export function later(run: () => void) { 'worklet'; return setTimeout(run, 10); }`;
  const good = `export function later(y: number) { 'worklet'; return Math.max(y, 0); }`;
  expect(workletSources(bad, __filename).flatMap(missing)).toEqual(['setTimeout']);
  expect(workletSources(good, __filename).flatMap(missing)).toEqual([]);
});

test('a parameter default that reads a captured value is unpacked first, from react-native-worklets 0.13.3', () => {
  // Before 0.13.3 the captured value was unpacked in the body, after the defaults ran, so this crashed on iPhone.
  // 0.13.3 unpacks it first and then calls the function, so the default can read it (and the scan above finds nothing).
  const once = `const EDGE = { at: 72 }; export function speed(y: number, edge = EDGE.at) { 'worklet'; return y - edge; }`;
  const [source] = workletSources(once, __filename);
  expect(missing(source)).toEqual([]);
  expect(source.indexOf('this.__closure')).toBeLessThan(source.indexOf('edge=EDGE.at'));
});

test('every worklet in the app reads only what exists on the UI thread', () => {
  let count = 0;
  const wrong: string[] = [];
  for (const file of files(SRC)) {
    const code = readFileSync(file, 'utf8');
    if (!/'worklet'|react-native-reanimated|react-native-gesture-handler/.test(code)) continue;
    for (const source of workletSources(code, file)) {
      count++;
      for (const name of missing(source)) wrong.push(`${relative(ROOT, file)}: ${name} in ${source.slice(0, 90)}`);
    }
  }
  expect(wrong).toEqual([]);
  // The scan itself works: the app has a couple of hundred worklets.
  expect(count).toBeGreaterThan(150);
});
