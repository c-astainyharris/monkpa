import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canCancel, checkDates, depositFor, refundOnCancel } from './rules.js';

const now = new Date('2027-03-10T15:00:00Z');

test('booking dates', () => {
  const ok = checkDates('2027-03-10', '2027-03-13', now);
  assert.ok(ok.ok && ok.nights === 3, 'today counts as a valid check-in');
  assert.equal((checkDates('2027-03-09', '2027-03-12', now) as { field: string }).field, 'checkIn');
  assert.equal((checkDates('2027-03-12', '2027-03-12', now) as { field: string }).field, 'checkOut');
  assert.equal((checkDates('2027-03-12', '2027-06-12', now) as { message: string }).message, 'Book at most 60 nights at a time.');
  assert.equal(checkDates('2027-04-31', '2027-05-02', now).ok, false, 'a date that does not exist');
  assert.equal(checkDates('2028-06-01', '2028-06-02', now).ok, false);
});

test('deposit is a share of the stay', () => {
  assert.equal(depositFor(3000, 'per_night', 3, 20), 1800);
  assert.equal(depositFor(20000, 'per_month', 3, 20), 4000);
  assert.equal(depositFor(3000, 'per_night', 2, 0), 0);
});

test('cancelling and refunds', () => {
  assert.ok(canCancel('requested', 'guest'));
  assert.ok(!canCancel('requested', 'owner'), 'an owner declines a request instead');
  assert.ok(!canCancel('declined', 'guest'));
  const checkIn = new Date('2027-03-13T00:00:00Z');
  assert.ok(refundOnCancel('owner', checkIn, new Date('2027-03-12T23:00:00Z'), 48));
  assert.ok(refundOnCancel('guest', checkIn, new Date('2027-03-10T23:00:00Z'), 48));
  assert.ok(!refundOnCancel('guest', checkIn, new Date('2027-03-11T12:00:00Z'), 48));
});
