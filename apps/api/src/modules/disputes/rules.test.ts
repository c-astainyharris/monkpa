import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sides, withinWindow } from './rules.js';

test('dispute window and sides', () => {
  const now = new Date('2027-05-31T00:00:00Z');
  assert.ok(withinWindow(new Date('2027-05-02T00:00:00Z'), now));
  assert.ok(!withinWindow(new Date('2027-04-30T00:00:00Z'), now));
  assert.deepEqual(sides('g', { a: 'g', b: 'o' }), { me: 'a', other: 'o' });
  assert.equal(sides('x', { a: 'g', b: 'o' }), null);
});
