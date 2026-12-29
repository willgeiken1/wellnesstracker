import { execFileSync } from 'child_process';
import path from 'path';

/** Launch speed: a module's imports run when its code first uses them, so screens that aren't open don't load at launch. */
test('the app bundle defers each import to its first use', () => {
  // Metro's config loads Sentry's ES modules, which Jest can't, so read it the way Metro does: in plain Node.
  const read = `require(${JSON.stringify(path.join(__dirname, '..', 'metro.config.js'))}).transformer.getTransformOptions([], { dev: false, hot: false, platform: 'ios' }, async () => [])`
    + '.then(o => process.stdout.write(JSON.stringify(o.transform)))';
  const transform = JSON.parse(execFileSync(process.execPath, ['-e', read], { cwd: path.join(__dirname, '..'), encoding: 'utf8' }));
  expect(transform.inlineRequires).toBe(true);
});
