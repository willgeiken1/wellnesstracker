import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import Reporter from '../native/tests/ci-failures.cjs';

const tests = new URL('../native/tests/', import.meta.url);
function messages(t, name, result) {
  const log = t.mock.method(console, 'log', () => {});
  new Reporter().onTestResult({}, {
    testFilePath: fileURLToPath(new URL(name, tests)),
    failureMessage: 'private fixture detail',
    testResults: [{ title: 'private test name' }],
    ...result,
  });
  return log.mock.calls.map(call => call.arguments);
}

test('passing suites produce no annotations', t => {
  assert.deepEqual(messages(t, 'example.test.tsx', { numFailingTests: 0 }), []);
});

test('a failing suite emits only a repository path and a fixed message', t => {
  assert.deepEqual(messages(t, 'example.test.tsx', { numFailingTests: 2 }), [
    ['::error file=native/tests/example.test.tsx::Native tests failed.'],
  ]);
});

test('suite startup errors report the file without error details', t => {
  assert.deepEqual(messages(t, 'server/example.test.ts', { testExecError: new Error('private fixture') }), [
    ['::error file=native/tests/server/example.test.ts::Native test suite could not run.'],
  ]);
});

for (const name of ['../other.test.ts', 'sample%0Aname.test.ts', 'example,detail.test.ts']) {
  test('unexpected file names use a generic annotation for ' + name, t => {
    assert.deepEqual(messages(t, name, { numFailingTests: 1 }), [['::error::Native tests failed.']]);
  });
}

test('native CI keeps the standard reporter and runs the whole suite', () => {
  const workflow = readFileSync(new URL('../.github/workflows/native.yml', import.meta.url), 'utf8');
  assert.match(workflow, /^ +- run: npm test -- --ci --reporters=default --reporters=\.\/tests\/ci-failures\.cjs$/m);
});
