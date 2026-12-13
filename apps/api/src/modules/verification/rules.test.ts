import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  VISIT_MAX_METRES,
  callSlots,
  canTransition,
  checkProofLink,
  eligibility,
  expiryFor,
  metresBetween,
  signProofLink,
} from './rules.js';

const now = new Date('2026-12-11T09:00:00Z'); // a Friday
const DAY_MS = 86_400_000;
const base = { status: 'active', photos: 4, videos: 1, photosMin: 3, photosMax: 5, requireVideo: true, openRequest: false, badgeExpiresAt: null as Date | null, now };

test('REQ-VER-001: Verified lasts 60 days and Certified 90', () => {
  assert.equal(expiryFor('verified', now).toISOString(), '2027-02-09T09:00:00.000Z');
  assert.equal(expiryFor('certified', now).getTime() - now.getTime(), 90 * DAY_MS);
});

test('REQ-VER-001: only a live listing with 3–5 photos and a video may ask', () => {
  assert.equal(eligibility(base).eligible, true);
  const codes = (input: Partial<typeof base>) => eligibility({ ...base, ...input }).missing.map((item) => item.code);
  assert.deepEqual(codes({ status: 'pending' }), ['listing.not_active']);
  assert.deepEqual(codes({ photos: 2 }), ['photos.count']);
  assert.deepEqual(codes({ videos: 0 }), ['video.required']);
  assert.deepEqual(codes({ videos: 0, requireVideo: false }), []);
  assert.deepEqual(codes({ openRequest: true }), ['request.open']);
  // Renewal opens two weeks before the badge ends.
  assert.deepEqual(codes({ badgeExpiresAt: new Date(now.getTime() + 30 * DAY_MS) }), ['badge.current']);
  assert.deepEqual(codes({ badgeExpiresAt: new Date(now.getTime() + 10 * DAY_MS) }), []);
});

test('REQ-VER-001: staff transitions follow the spec table', () => {
  assert.ok(canTransition('start', 'requested'));
  assert.ok(canTransition('needs_info', 'in_progress'));
  assert.ok(canTransition('approve', 'in_progress'));
  assert.ok(!canTransition('approve', 'requested'), 'the call comes before a decision');
  assert.ok(!canTransition('approve', 'needs_info'));
  assert.ok(canTransition('revoke', 'approved'));
  assert.ok(!canTransition('revoke', 'rejected'));
  assert.ok(!canTransition('reject', 'approved'));
});

test('REQ-VER-001: Certified needs the visit within 50 m of the pin', () => {
  const pin = { lat: 6.2853, lng: -10.7058 };
  assert.ok(metresBetween(pin, { lat: 6.2856, lng: -10.7058 }) < VISIT_MAX_METRES); // about 33 m north
  assert.ok(metresBetween(pin, { lat: 6.2858, lng: -10.7058 }) > VISIT_MAX_METRES); // about 56 m north
  assert.equal(Math.round(metresBetween(pin, pin)), 0);
});

test('call windows: next three working days, two windows a day, full windows hidden', () => {
  const slots = callSlots(now, [], 10);
  assert.equal(slots.length, 6);
  // Saturday 12 Dec, then Monday 14 and Tuesday 15 (no calls on Sunday).
  assert.deepEqual([...new Set(slots.map((slot) => slot.startsAt.toISOString().slice(0, 10)))], ['2026-12-12', '2026-12-14', '2026-12-15']);
  assert.equal(slots[0].startsAt.toISOString(), '2026-12-12T10:00:00.000Z');
  assert.equal(slots[0].endsAt.toISOString(), '2026-12-12T12:00:00.000Z');
  assert.equal(slots[0].open, 5);
  const full = Array.from({ length: 5 }, () => new Date('2026-12-12T10:00:00Z'));
  assert.ok(!callSlots(now, full, 10).some((slot) => slot.startsAt.toISOString() === '2026-12-12T10:00:00.000Z'));
});

test('proof links expire after five minutes and cannot be altered', () => {
  const secret = 'test-secret';
  const id = '6a0e3f2c-1111-4111-8111-111111111111';
  const nowSec = 1_800_000_000;
  const exp = nowSec + 300;
  const sig = signProofLink(secret, id, exp);
  assert.ok(checkProofLink(secret, id, exp, sig, nowSec));
  assert.ok(!checkProofLink(secret, id, exp, sig, exp + 1), 'expired');
  assert.ok(!checkProofLink(secret, id, exp + 600, signProofLink(secret, id, exp + 600), nowSec), 'too far ahead');
  assert.ok(!checkProofLink(secret, id.replace('6a', '7a'), exp, sig, nowSec), 'another file');
  assert.ok(!checkProofLink('other', id, exp, sig, nowSec), 'another key');
});
