import assert from 'node:assert/strict';
import test from 'node:test';

test('isolated fixture records a test finding without touching game tests', () => {
  assert.equal('expected fixture result', 'observed fixture result');
});
