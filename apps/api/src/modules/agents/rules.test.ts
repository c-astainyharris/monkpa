import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_SENDS, confirmationState, mayWorkIn, ownerConfirmText, resendCheck } from './rules.js';

test('the owner link is waiting, expired, confirmed or declined', () => {
  const now = new Date('2026-12-12T10:00:00Z');
  assert.equal(confirmationState({ answer: null, tokenExpiresAt: new Date('2026-12-13T00:00:00Z') }, now), 'waiting');
  assert.equal(confirmationState({ answer: null, tokenExpiresAt: new Date('2026-12-11T00:00:00Z') }, now), 'expired');
  assert.equal(confirmationState({ answer: 'confirmed', tokenExpiresAt: new Date('2026-12-11T00:00:00Z') }, now), 'confirmed');
  assert.equal(confirmationState({ answer: 'declined', tokenExpiresAt: null }, now), 'declined');
});

test('the link can be sent again once an hour, at most 5 times, and not after an answer', () => {
  const now = new Date('2026-12-12T10:00:00Z');
  assert.deepEqual(resendCheck({ answer: null, sends: 1, lastSentAt: new Date('2026-12-12T08:59:00Z') }, now), { ok: true });
  const soon = resendCheck({ answer: null, sends: 1, lastSentAt: new Date('2026-12-12T09:30:00Z') }, now);
  assert.ok(!soon.ok && soon.code === 'too_soon' && soon.retryAfterSeconds === 1800);
  assert.deepEqual(resendCheck({ answer: null, sends: MAX_SENDS, lastSentAt: null }, now), { ok: false, code: 'too_many' });
  assert.deepEqual(resendCheck({ answer: 'confirmed', sends: 1, lastSentAt: null }, now), { ok: false, code: 'answered' });
});

test('field agents work only in their communities; admins anywhere', () => {
  assert.ok(mayWorkIn(['field_agent'], ['c1'], 'c1'));
  assert.ok(!mayWorkIn(['field_agent'], ['c1'], 'c2'));
  assert.ok(!mayWorkIn(['field_agent'], ['c1'], null));
  assert.ok(mayWorkIn(['super_admin'], [], 'c9'));
  assert.ok(mayWorkIn(['admin', 'field_agent'], [], null));
});

test('the owner SMS is short and carries the link', () => {
  const text = ownerConfirmText('Musu Kollie', 'Spacious single room with private bathroom near the junction', 'https://monkpa.app/owner-confirm/abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG');
  assert.ok(text.startsWith('MonKpa: Musu listed "Spacious single room with priva…"'), text);
  assert.ok(text.endsWith('/owner-confirm/abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG'));
});
