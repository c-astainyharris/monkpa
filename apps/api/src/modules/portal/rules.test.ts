import { test } from 'node:test';
import assert from 'node:assert/strict';
import { csvCell, listingCapFor, seekerLabel } from './rules.js';

test('seeker label is stable per agent and never the number', () => {
  const a = seekerLabel('agent-1', 'user-9');
  assert.equal(a, seekerLabel('agent-1', 'user-9'));
  assert.notEqual(a, seekerLabel('agent-2', 'user-9'));
  assert.match(a, /^Seeker [0-9A-F]{4}$/);
});

test('csv cells', () => {
  assert.equal(csvCell('Room, Sinkor'), '"Room, Sinkor"');
  assert.equal(csvCell('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(csvCell(null), '');
});

test('agent listing cap', () => {
  assert.equal(listingCapFor(3, 200, true, true), 200);
  assert.equal(listingCapFor(3, 200, true, false), 3);
  assert.equal(listingCapFor(3, 200, false, true), 3);
});
