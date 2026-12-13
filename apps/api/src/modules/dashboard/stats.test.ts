import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TAP_NOTE, dayOf, daySeries, isBot, totals, viewerHash } from './stats.js';

const CHROME_ANDROID = 'Mozilla/5.0 (Linux; Android 13; TECNO KI5k) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';

test('REQ-DASH-001: bots, link previews and scripts are not counted', () => {
  assert.equal(isBot(CHROME_ANDROID), false);
  assert.equal(isBot('Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Mobile/15E148 Safari/604.1'), false);
  for (const agent of [
    'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    'WhatsApp/2.23.20.0 A',
    'facebookexternalhit/1.1',
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/120.0.0.0 Safari/537.36',
    'curl/8.4.0',
    'python-requests/2.31',
    '',
    undefined,
  ]) {
    assert.equal(isBot(agent), true, String(agent));
  }
});

test('REQ-DASH-001: one viewer is one anonymous hash, signed in or not', () => {
  const a = viewerHash('secret', { userId: 'u1' });
  assert.equal(a, viewerHash('secret', { userId: 'u1', visitorId: 'other' }), 'the account wins over the cookie');
  assert.notEqual(a, viewerHash('secret', { userId: 'u2' }));
  assert.notEqual(viewerHash('secret', { visitorId: 'abc' }), viewerHash('secret', { userId: 'abc' }));
  assert.equal(viewerHash('secret', {}), null);
  assert.match(a!, /^[0-9a-f]{64}$/);
  assert.ok(!a!.includes('u1'));
});

test('day series: every day present, contact kinds counted as taps', () => {
  const now = new Date('2026-12-12T15:00:00Z');
  const series = daySeries(
    7,
    now,
    [
      { day: new Date('2026-12-12T00:00:00Z'), count: 4 },
      { day: new Date('2026-12-08T00:00:00Z'), count: 2 },
      { day: new Date('2026-12-01T00:00:00Z'), count: 99 }, // outside the 7 days
    ],
    [
      { createdAt: new Date('2026-12-12T09:00:00Z'), kind: 'reveal' },
      { createdAt: new Date('2026-12-12T09:01:00Z'), kind: 'call_tap' },
      { createdAt: new Date('2026-12-11T20:00:00Z'), kind: 'whatsapp_tap' },
    ],
  );
  assert.equal(series.length, 7);
  assert.equal(series[0].day, '2026-12-06');
  assert.deepEqual(series[6], { day: '2026-12-12', views: 4, reveals: 1, callTaps: 1, whatsappTaps: 0 });
  assert.deepEqual(totals(series), { views: 6, reveals: 1, callTaps: 1, whatsappTaps: 1 });
  assert.equal(dayOf(new Date('2026-12-12T23:59:59Z')).toISOString(), '2026-12-12T00:00:00.000Z');
});

test('REQ-DASH-001: the note says taps, not calls', () => {
  assert.match(TAP_NOTE, /not completed phone conversations/);
});
