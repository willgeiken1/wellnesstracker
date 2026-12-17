/* global __dirname */
const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { createFingerprintAsync } = require('@expo/fingerprint');
const { SWIFT } = require('./withWorkoutLiveActivity');

test('the iOS runtime fingerprint covers every Swift file copied into the Live Activity', async () => {
  const root = path.resolve(__dirname, '..');
  const { sources } = await createFingerprintAsync(root, { platforms: ['ios'], debug: true, silent: true });
  const hashed = new Set();
  function collect(entry) {
    if (entry?.children) entry.children.forEach(collect);
    else if (entry?.path && entry.hash) hashed.add(path.resolve(root, entry.path));
  }
  for (const source of sources) collect(source.debugInfo);
  assert.ok(SWIFT.some(file => path.basename(file) === 'WorkoutIntents.swift'));
  const missing = SWIFT.filter(file => !hashed.has(file)).map(file => path.relative(root, file));
  assert.deepEqual(missing, [], 'Swift changes must invalidate incompatible over-the-air updates');
});
