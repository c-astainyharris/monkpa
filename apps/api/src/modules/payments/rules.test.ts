import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canMove, chargingNow, money, nextPeriod, quoteFor, tierFor } from './rules.js';

const prices = { room: 200, housing: 500, sale: 1000, business: 1000 };

test('spec starting prices by listing type', () => {
  assert.deepEqual(quoteFor('empty_single_room', 'rent', prices), { tier: 'room', amountMinor: 200, currency: 'USD', days: 30 });
  assert.equal(quoteFor('apartment', 'rent', prices).amountMinor, 500);
  assert.equal(quoteFor('shop', null, prices).amountMinor, 500);
  assert.deepEqual(quoteFor('whole_house', 'sale', prices), { tier: 'sale', amountMinor: 1000, currency: 'USD', days: 60 });
  assert.equal(tierFor('land', 'sale'), 'sale');
  assert.equal(tierFor('guest_house', null), 'business');
  assert.equal(tierFor('restaurant', null), 'business');
});

test('charging starts only after the free period, with the switch on', () => {
  const day = new Date('2027-12-31T23:00:00Z');
  assert.equal(chargingNow(false, '', day), false);
  assert.equal(chargingNow(true, '2027-12-31', day), false, 'the last free day is still free');
  assert.equal(chargingNow(true, '2027-12-31', new Date('2028-01-01T00:00:01Z')), true);
  assert.equal(chargingNow(true, '', day), true, 'switch on with no end date charges');
});

test('paying early extends from the end of the current period', () => {
  const now = new Date('2028-01-10T00:00:00Z');
  const end = new Date('2028-01-20T00:00:00Z');
  assert.deepEqual(nextPeriod(end, now, 30), { startsAt: end, endsAt: new Date('2028-02-19T00:00:00Z') });
  assert.equal(nextPeriod(null, now, 30).startsAt, now);
  assert.equal(nextPeriod(new Date('2028-01-01T00:00:00Z'), now, 30).startsAt, now);
});

test('payment status moves', () => {
  assert.ok(canMove('pending', 'succeeded'));
  assert.ok(canMove('succeeded', 'refunded'));
  assert.ok(!canMove('failed', 'succeeded'));
  assert.ok(!canMove('refunded', 'succeeded'));
  assert.ok(!canMove('succeeded', 'failed'));
  assert.equal(money(500, 'USD'), 'US$5.00');
});
