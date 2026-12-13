import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkBannerText, promotionPrice, rotate, slotsLeft } from './rules.js';

test('price per started week', () => {
  assert.equal(promotionPrice(500, 7), 500);
  assert.equal(promotionPrice(500, 14), 1000);
  assert.equal(promotionPrice(500, 30), 2500);
});

test('banner text', () => {
  assert.equal(checkBannerText('Clean rooms near ELWA junction, water inside'), null);
  assert.ok(checkBannerText('short'));
  assert.ok(checkBannerText('Call 0770 123 456 for rooms in Sinkor'));
  assert.ok(checkBannerText('See www.myrooms.com for rooms in Sinkor'));
  assert.ok(checkBannerText('BEST ROOMS IN SINKOR CHEAP CHEAP'));
});

test('spec gate: 20 confirmed listings in the community', () => {
  assert.equal(slotsLeft(19, 20, 0, 2).open, false);
  assert.deepEqual(slotsLeft(20, 20, 1, 2), { open: true, left: 1 });
  assert.deepEqual(slotsLeft(40, 20, 3, 2), { open: true, left: 0 });
});

test('the featured strip rotates', () => {
  assert.deepEqual(rotate([1, 2, 3], 1), [2, 3, 1]);
  assert.deepEqual(rotate([1, 2, 3], 3), [1, 2, 3]);
});
