import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_ATTEMPTS, TEMPLATES, chooseChannels, emailBody, nextAttempt, notBefore } from './policy.js';

const reach = { push: false, email: false, phone: true, smsSentLastDay: 0, smsCap: 5 };

test('REQ-NOT-001: push and email first; SMS only for the last reminder', () => {
  assert.deepEqual(chooseChannels('availability.reminder', { ...reach, push: true, email: true }).channels, ['push', 'email']);
  assert.deepEqual(chooseChannels('availability.reminder', reach).channels, [], 'no SMS for an ordinary reminder');
  assert.deepEqual(chooseChannels('availability.last_reminder', reach).channels, ['sms']);
  assert.deepEqual(chooseChannels('availability.last_reminder', { ...reach, email: true }).channels, ['email', 'sms']);
  assert.deepEqual(chooseChannels('verification.decision', reach).channels, []);
  assert.deepEqual(
    Object.entries(TEMPLATES).filter(([, rule]) => rule.sms).map(([key]) => key),
    // The last reminder, and the owner's link when a field agent lists for them (spec agent journey).
    ['availability.last_reminder', 'agent.owner_confirm'],
    'only these templates may use SMS',
  );
});

test('REQ-NOT-001: 5 texts a day per person, then SMS is skipped', () => {
  assert.deepEqual(chooseChannels('availability.last_reminder', { ...reach, smsSentLastDay: 4 }).channels, ['sms']);
  const capped = chooseChannels('availability.last_reminder', { ...reach, smsSentLastDay: 5, email: true });
  assert.deepEqual(capped.channels, ['email']);
  assert.equal(capped.smsBlocked, 'daily SMS cap reached');
});

test('REQ-NOT-001: quiet hours 22:00–06:00 hold messages until 06:00', () => {
  assert.equal(notBefore(new Date('2026-12-12T21:59:00Z')).toISOString(), '2026-12-12T21:59:00.000Z');
  assert.equal(notBefore(new Date('2026-12-12T22:00:00Z')).toISOString(), '2026-12-13T06:00:00.000Z');
  assert.equal(notBefore(new Date('2026-12-13T03:30:00Z')).toISOString(), '2026-12-13T06:00:00.000Z');
  assert.equal(notBefore(new Date('2026-12-13T06:00:00Z')).toISOString(), '2026-12-13T06:00:00.000Z');
  assert.equal(notBefore(new Date('2026-12-12T23:00:00Z'), false).toISOString(), '2026-12-12T23:00:00.000Z', 'switch off');
});

test('REQ-NOT-001: retried with backoff, failed after 3 attempts', () => {
  const now = new Date('2026-12-12T10:00:00Z');
  assert.equal(nextAttempt(1, now)?.toISOString(), '2026-12-12T10:01:00.000Z');
  assert.equal(nextAttempt(2, now)?.toISOString(), '2026-12-12T10:05:00.000Z');
  assert.equal(nextAttempt(MAX_ATTEMPTS, now), null);
});

test('messages are short and the email says why it was sent', () => {
  const last = TEMPLATES['availability.last_reminder'].render({ title: 'A very long listing title that goes on and on for a while', url: 'https://monkpa.app/confirm/abcdefghijklmnopqrstuv' });
  assert.ok(last.text.length <= 160, `one SMS segment (${last.text.length})`);
  const body = emailBody({ subject: 's', text: 'Hello', url: '/account' }, 'https://monkpa.app');
  assert.match(body, /https:\/\/monkpa\.app\/account/);
  assert.match(body, /Account → Notifications/);
});
