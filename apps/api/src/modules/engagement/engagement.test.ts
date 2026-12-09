import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initialsOf, openReportKey, retryAfterSeconds, telLink, whatsappLink } from './rules.js';

test('WhatsApp link pre-fills the title and listing URL, number without +', () => {
  const link = whatsappLink('+231775148820', 'Empty Room in Red Light', 'https://monkpa.app/listing/abc');
  assert.ok(link.startsWith('https://wa.me/231775148820?text='));
  const text = decodeURIComponent(link.split('text=')[1]);
  assert.equal(text, 'Hello, is "Empty Room in Red Light" on MonKpa still available? https://monkpa.app/listing/abc\n\nSent from MonKpa — I will pay only after viewing.');
  assert.equal(telLink('+231775148820'), 'tel:+231775148820');
});

test('one open report key per user per listing', () => {
  assert.equal(openReportKey('l1', 'u1'), 'l1:u1');
  assert.notEqual(openReportKey('l1', 'u1'), openReportKey('l1', 'u2'));
});

test('Retry-After counts down to when the oldest event leaves the window', () => {
  const now = Date.UTC(2026, 11, 9, 12, 0, 0);
  assert.equal(retryAfterSeconds(new Date(now - 50 * 60_000), 3_600_000, now), 600);
  assert.equal(retryAfterSeconds(null, 3_600_000, now), 3600);
  assert.equal(retryAfterSeconds(new Date(now - 2 * 3_600_000), 3_600_000, now), 1);
});

test('owner initials never fall back to the number', () => {
  assert.equal(initialsOf('Mr. Moses Tarnue'), 'MT');
  assert.equal(initialsOf('Demo Lister'), 'DL');
  assert.equal(initialsOf('Esther'), 'E');
  assert.equal(initialsOf(''), '?');
  assert.equal(initialsOf('+231 77 514 8820'), '?');
});
