import { test } from 'node:test';
import assert from 'node:assert/strict';
import { approxMinor, convertBounds, decodeCursor, encodeCursor, paginate, rankScore, scoreParts, searchHash, type Candidate, type TextSignal } from './ranking.js';

const now = new Date('2026-12-12T12:00:00Z');
const DAY = 86_400_000;
let n = 0;
function listing(extra: Partial<Candidate> = {}): Candidate {
  n += 1;
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    title: 'Single room',
    status: 'active',
    verificationLevel: 'none',
    lastConfirmedAt: new Date(now.getTime() - 2 * DAY),
    createdAt: new Date(now.getTime() - 20 * DAY),
    confirmDays: 14,
    photos: 3,
    hasVideo: false,
    descriptionLength: 50,
    communityId: null,
    districtId: null,
    priceSortMinor: 3000,
    ...extra,
  };
}

test('REQ-SRCH-001: ranking weighs text, freshness, verification, completeness, location', () => {
  const fresh = listing();
  const stale = listing({ status: 'needs_confirmation' });
  assert.ok(rankScore(fresh, now, null) > rankScore(stale, now, null), 'confirmed on time ranks above not recently confirmed');
  const verified = listing({ verificationLevel: 'verified' });
  const certified = listing({ verificationLevel: 'certified' });
  assert.ok(rankScore(certified, now, null) > rankScore(verified, now, null));
  assert.ok(rankScore(verified, now, null) > rankScore(fresh, now, null));
  const complete = listing({ photos: 5, hasVideo: true, descriptionLength: 300, communityId: 'c1' });
  assert.equal(scoreParts(complete, now, null).completeness, 10);
  assert.ok(rankScore(complete, now, null) > rankScore(fresh, now, null));

  const strong = listing({ title: 'Room near Red Light market' });
  const weak = listing({ title: 'Shop space' });
  const signal: TextSignal = { phrase: 'room', relevance: new Map([[strong.id, 2.4], [weak.id, 0.4]]), communities: new Set(['rl']), districts: new Set(['gm']) };
  assert.ok(scoreParts(strong, now, signal).text > scoreParts(weak, now, signal).text);
  assert.equal(scoreParts(listing({ communityId: 'rl' }), now, signal).location, 25);
  assert.equal(scoreParts(listing({ communityId: 'x', districtId: 'gm' }), now, signal).location, 10);
});

test('freshness falls as the confirm date nears', () => {
  const day1 = scoreParts(listing({ lastConfirmedAt: new Date(now.getTime() - DAY) }), now, null).freshness;
  const day13 = scoreParts(listing({ lastConfirmedAt: new Date(now.getTime() - 13 * DAY) }), now, null).freshness;
  assert.ok(day1 > day13 && day13 >= 10);
});

test('cursor pages cover every listing once, in order, even when listings appear between pages', () => {
  const all = Array.from({ length: 45 }, (_, i) => listing({ lastConfirmedAt: new Date(now.getTime() - (i % 7) * DAY), verificationLevel: i % 5 === 0 ? 'verified' : 'none' }));
  const seen: string[] = [];
  let after = null;
  let pages = 0;
  const pool = [...all];
  for (;;) {
    const result = paginate(pool, 'relevant', now, null, 20, after);
    seen.push(...result.page.map((item) => item.id));
    pages += 1;
    if (!result.hasMore) break;
    after = { v: 1 as const, s: 'relevant' as const, k: result.last!.key, id: result.last!.id, t: now.getTime(), h: 'x' };
    // A new, top-ranked listing arrives after page one: it must not push earlier items again.
    if (pages === 1) pool.push(listing({ verificationLevel: 'certified', photos: 5, hasVideo: true }));
  }
  assert.equal(pages, 3);
  assert.equal(new Set(seen).size, seen.length, 'no repeats');
  assert.deepEqual(new Set(seen), new Set(all.map((item) => item.id)), 'none skipped');
});

test('price sort is ascending, ties by most recently confirmed', () => {
  const a = listing({ priceSortMinor: 5000 });
  const b = listing({ priceSortMinor: 2000 });
  const c = listing({ priceSortMinor: 2000, lastConfirmedAt: new Date(now.getTime() - 9 * DAY) });
  assert.deepEqual(paginate([a, b, c], 'price_asc', now, null, 10, null).page.map((item) => item.id), [b.id, c.id, a.id]);
});

test('cursor round-trips and rejects junk; the search hash ignores key order', () => {
  const cursor = { v: 1 as const, s: 'newest' as const, k: [123], id: 'abc', t: 5, h: 'hash' };
  assert.deepEqual(decodeCursor(encodeCursor(cursor)), cursor);
  assert.equal(decodeCursor('not-a-cursor'), null);
  assert.equal(decodeCursor(Buffer.from(JSON.stringify({ ...cursor, s: 'drop table' })).toString('base64url')), null);
  assert.equal(searchHash({ q: 'room', priceMax: '30' }), searchHash({ priceMax: '30', q: 'room', cursor: undefined }));
  assert.notEqual(searchHash({ q: 'room' }), searchHash({ q: 'rooms' }));
});

test('REQ-CUR-001: USD filter bounds convert to LRD and back, and "≈" rounds to whole units', () => {
  assert.deepEqual(convertBounds(1000, 3000, 'USD', 190), { min: 190000, max: 570000 });
  assert.deepEqual(convertBounds(undefined, 570000, 'LRD', 190), { min: undefined, max: 3000 });
  assert.equal(approxMinor(475000, 'LRD', 190), 2500); // L$4,750 ≈ US$25
  assert.equal(approxMinor(2500, 'USD', 190), 475000);
});

test('REQ-CUR-001: a rate older than 7 days (or none) is stale', async () => {
  const { rateFreshness } = await import('./rates.js');
  const now = new Date('2026-12-12T12:00:00Z');
  assert.deepEqual(rateFreshness(null, now), { stale: true, ageDays: null });
  assert.deepEqual(rateFreshness({ effectiveAt: '2026-12-06T12:00:00Z' }, now), { stale: false, ageDays: 6 });
  assert.deepEqual(rateFreshness({ effectiveAt: '2026-12-05T12:00:00Z' }, now), { stale: true, ageDays: 7 });
});
