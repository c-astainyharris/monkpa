import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ListingStatus } from '@prisma/client';
import { DAY_MS, SALE_WINDOWS, confirmedDates, freshnessSteps, hashConfirmToken, isConfirmToken, newConfirmToken, windowsFor } from './freshness.js';

const room = { confirmDays: 14, hideDays: 21, expireDays: 45 };
const now = new Date('2026-12-10T12:00:00Z');
const ago = (days: number) => new Date(now.getTime() - days * DAY_MS);

test('REQ-AVL-001: a room confirmed 15 days ago becomes "Not recently confirmed"', () => {
  assert.deepEqual(freshnessSteps(ListingStatus.active, ago(15), room, now).map((step) => step.to), [ListingStatus.needs_confirmation]);
  assert.deepEqual(freshnessSteps(ListingStatus.active, ago(13), room, now), []);
});

test('REQ-AVL-001: unconfirmed for 21 days is hidden; 45 days expires; every step recorded', () => {
  assert.deepEqual(freshnessSteps(ListingStatus.needs_confirmation, ago(21), room, now).map((step) => step.to), [ListingStatus.hidden]);
  assert.deepEqual(
    freshnessSteps(ListingStatus.active, ago(50), room, now).map((step) => `${step.from}>${step.to}`),
    ['active>needs_confirmation', 'needs_confirmation>hidden', 'hidden>expired'],
  );
  assert.deepEqual(freshnessSteps(ListingStatus.hidden, ago(30), room, now), []);
  assert.deepEqual(freshnessSteps(ListingStatus.closed, ago(90), room, now), []);
});

test('listings for sale use the 30/45/90 day windows', () => {
  assert.deepEqual(windowsFor(room, 'sale'), SALE_WINDOWS);
  assert.deepEqual(windowsFor(room, 'rent'), room);
  assert.deepEqual(freshnessSteps(ListingStatus.active, ago(20), windowsFor(room, 'sale'), now), []);
  const dates = confirmedDates(windowsFor(room, 'sale'), now);
  assert.equal(dates.confirmDueAt.getTime() - now.getTime(), 30 * DAY_MS);
});

test('confirm tokens are 128-bit, stored hashed', () => {
  const { token, hash } = newConfirmToken();
  assert.ok(isConfirmToken(token));
  assert.equal(Buffer.from(token, 'base64url').length, 16);
  assert.equal(hash, hashConfirmToken(token));
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.notEqual(newConfirmToken().token, token);
});
