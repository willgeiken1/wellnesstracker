import fs from 'node:fs';
import path from 'node:path';
import { transformSync } from '@babel/core';

/* The compiler keeps a value worked out from the repository until one of its inputs changes. The repository is the same
   object after a save, so a Food screen that works out its food straight from it, with nothing that changes on a save among
   the inputs, keeps showing what it first read. Each Food file is compiled as the app compiles it and every kept value read
   from the repository is checked: it must also depend on the revision (or be a callback, which reads when it runs). */

const FOOD = path.resolve(__dirname, '../src/features/food');
function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(item => {
    const file = path.join(dir, item.name);
    return item.isDirectory() ? files(file) : /\.tsx$/.test(file) ? [file] : [];
  });
}
/** Each kept value: what it is kept against, and how it is worked out. */
function kept(file: string) {
  const code = transformSync(fs.readFileSync(file, 'utf8'), {
    filename: file, babelrc: false, configFile: false, presets: ['babel-preset-expo'], plugins: [['babel-plugin-react-compiler', {}]],
  })!.code!;
  return [...code.matchAll(/if\s*\((\$\[\d+\]\s*!==\s*[\w.?]+(?:\s*\|\|\s*\$\[\d+\]\s*!==\s*[\w.?]+)*)\)\s*\{([^{}]{0,240})/g)]
    .map(([, against, body]) => ({ against, body }));
}

/** Kept against the repository on purpose: the Food AI client is made once for the repository and reads it when it runs. */
const MADE_ONCE = ['ai/runtime.tsx: t0=injected??(repo?(0,_client.createLocalFoodAiClient)(repo)'];

test('no Food screen keeps food it read from the repository past a save', () => {
  const all = files(FOOD);
  expect(all.length).toBeGreaterThan(30);
  const stale = all.flatMap(file => kept(file)
    // Kept against the repository and not the revision, and reading the repository while drawing, not in a callback.
    .filter(({ against, body }) => /!==\s*repo\b/.test(against) && !/revision/i.test(against) && /\(\s*repo\b|repo\.list\(/.test(body)
      && !/^\s*(?:\w+\s*=\s*)?(?:\([^()]*\)|\w+)\s*=>/.test(body.split(';')[0].replace(/^\s*(?:var|let|const)\s+/, '')))
    .map(({ body }) => `${path.relative(FOOD, file)}: ${body.slice(0, 80)}`)
    .filter(found => !MADE_ONCE.some(ok => found.startsWith(ok))));
  expect(stale).toEqual([]);
});
