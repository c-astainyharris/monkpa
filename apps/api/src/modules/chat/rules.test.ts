import test from 'node:test';
import assert from 'node:assert/strict';
import { MESSAGE_MAX, cleanBody, looksLikeScam, preview, retentionCutoff, reviewDueAt, sideOf } from './rules.js';

test('message text is trimmed, keeps at most one blank line, and empty text is refused', () => {
  assert.equal(cleanBody('  Hello\r\n\r\n\r\n\r\nIs it free?  '), 'Hello\n\nIs it free?');
  assert.equal(cleanBody('   \n  '), null);
  assert.equal(cleanBody('a\u0007b'), 'ab');
  assert.equal(cleanBody('x'.repeat(MESSAGE_MAX + 50))?.length, MESSAGE_MAX);
});

test('scam wording is caught in chat like in listings', () => {
  assert.ok(looksLikeScam('Pay the viewing fee first then I show you'));
  assert.ok(!looksLikeScam('Can I see the room on Saturday?'));
});

test('each person sees the chat from their own side; strangers have none', () => {
  const chat = { seekerId: 's', listerId: 'l' };
  assert.equal(sideOf(chat, 's'), 'seeker');
  assert.equal(sideOf(chat, 'l'), 'lister');
  assert.equal(sideOf(chat, 'x'), null);
});

test('reports are due in 12 hours; messages are kept 24 months', () => {
  assert.equal(reviewDueAt(new Date('2026-12-12T20:00:00Z')).toISOString(), '2026-12-13T08:00:00.000Z');
  assert.equal(retentionCutoff(new Date('2026-12-12T00:00:00Z')).toISOString(), '2024-12-12T00:00:00.000Z');
});

test('previews are one line and short', () => {
  assert.equal(preview('Hello\n\nthere'), 'Hello there');
  assert.equal(preview('a'.repeat(100)).length, 80);
});
