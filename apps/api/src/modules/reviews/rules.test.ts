import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanReview, editable, eligibility, shortName, summary } from './rules.js';

const now = new Date('2026-12-12T12:00:00Z');
const ago = (hours: number) => new Date(now.getTime() - hours * 3_600_000);

test('SPEC: a review needs a real contact with the listing, at least a day old and within 180 days', () => {
  assert.equal(eligibility({ isOwner: false, listingStatus: 'active', contactTimes: [] }, now).ok, false);
  const soon = eligibility({ isOwner: false, listingStatus: 'active', contactTimes: [ago(2)] }, now);
  assert.ok(!soon.ok && soon.code === 'too_soon');
  assert.deepEqual(eligibility({ isOwner: false, listingStatus: 'active', contactTimes: [ago(2), ago(30)] }, now), { ok: true });
  const late = eligibility({ isOwner: false, listingStatus: 'closed', contactTimes: [ago(181 * 24)] }, now);
  assert.ok(!late.ok && late.code === 'too_late');
  assert.deepEqual(eligibility({ isOwner: false, listingStatus: 'closed', contactTimes: [ago(48)] }, now), { ok: true }, 'a rented place can still be reviewed');
});

test('no reviews of your own listing or of listings never published', () => {
  const own = eligibility({ isOwner: true, listingStatus: 'active', contactTimes: [ago(48)] }, now);
  assert.ok(!own.ok && own.code === 'own_listing');
  const draft = eligibility({ isOwner: false, listingStatus: 'pending', contactTimes: [ago(48)] }, now);
  assert.ok(!draft.ok && draft.code === 'listing_unavailable');
});

test('review text loses phone numbers and links; names are shortened', () => {
  assert.equal(cleanReview('Great owner, call 0777123456 or see www.x.com'), 'Great owner, call or see');
  assert.equal(cleanReview('   '), null);
  assert.equal(shortName('Kebeh Mulbah Sirleaf'), 'Kebeh S.');
  assert.equal(shortName('Musu'), 'Musu');
  assert.equal(shortName(null), 'MonKpa user');
});

test('editing for 30 days; averages to one decimal', () => {
  assert.ok(editable(ago(29 * 24), now));
  assert.ok(!editable(ago(31 * 24), now));
  assert.deepEqual(summary([5, 4, 4]), { average: 4.3, count: 3 });
  assert.equal(summary([]), null);
});
