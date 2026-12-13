import test from 'node:test';
import assert from 'node:assert/strict';
import { ACCOUNT_REASONS, ACTION_OUTCOME, CASE_ACTIONS, appealDeadline, appealToken, caseDueAt, claimedByOther, phoneSearch, readAppealToken } from './rules.js';

test('scam cases are due the same day; others 24 hours after the first report', () => {
  const at = new Date('2026-12-12T09:30:00Z');
  assert.equal(caseDueAt(at, true).toISOString(), '2026-12-12T23:59:59.999Z');
  assert.equal(caseDueAt(at, false).toISOString(), '2026-12-13T09:30:00.000Z');
});

test('a claim blocks others only while it lasts', () => {
  const now = new Date('2026-12-12T10:00:00Z');
  const claim = { claimedBy: 'a', claimedUntil: new Date('2026-12-12T10:20:00Z') };
  assert.ok(claimedByOther(claim, 'b', now));
  assert.ok(!claimedByOther(claim, 'a', now), 'the claimer may act');
  assert.ok(!claimedByOther(claim, 'b', new Date('2026-12-12T10:21:00Z')), 'an expired claim is free');
  assert.ok(!claimedByOther({ claimedBy: null, claimedUntil: null }, 'b', now));
});

test('every action has reasons; only hold leaves the case open', () => {
  for (const [action, reasons] of Object.entries(CASE_ACTIONS)) assert.ok(Object.keys(reasons).length > 0, action);
  assert.equal(ACTION_OUTCOME.hold, null);
  assert.equal(ACTION_OUTCOME.remove, 'upheld');
  assert.equal(ACTION_OUTCOME.dismiss, 'not_upheld');
  assert.ok('other' in ACCOUNT_REASONS.suspended && 'other' in ACCOUNT_REASONS.restricted);
});

test('appeals are open for 14 days', () => {
  assert.equal(appealDeadline(new Date('2026-12-01T12:00:00Z')).toISOString(), '2026-12-15T12:00:00.000Z');
});

test('phone search accepts the usual spellings; names are not phone searches', () => {
  for (const input of ['+231 77 514 8820', '0775148820', '775148820', '231775148820', '(077) 514-8820']) assert.equal(phoneSearch(input), '775148820', input);
  assert.equal(phoneSearch('8820'), '8820');
  assert.equal(phoneSearch('Musu Kollie'), null);
  assert.equal(phoneSearch('12'), null);
});

test('appeal tokens prove the person, expire, and cannot be forged', () => {
  const now = Date.parse('2026-12-12T10:00:00Z');
  const token = appealToken('secret', 'user-1', now);
  assert.equal(readAppealToken('secret', token, now + 60_000), 'user-1');
  assert.equal(readAppealToken('secret', token, now + 31 * 60_000), null, 'expired after 30 minutes');
  assert.equal(readAppealToken('other', token, now), null, 'wrong secret');
  const [, expiry, signature] = token.split('.');
  assert.equal(readAppealToken('secret', `user-2.${expiry}.${signature}`, now), null, 'another user');
  assert.equal(readAppealToken('secret', 'garbage', now), null);
});
