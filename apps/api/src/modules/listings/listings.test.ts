import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORY_FIELDS, missingRequired, splitDetails } from './fields.js';
import { etagFor, hasScamPhrase, parseIfMatch, stripContactDetails } from './rules.js';
import { hamming, signCloudinary, verifyUploadResult } from '../media/media.js';
import { currentBadge, riskScore } from '../moderation/rules.js';

const room = CATEGORY_FIELDS.empty_single_room.fields;

test('REQ-CAT-001: a missing required field is named', () => {
  const missing = missingRequired(room, { waterSource: 'well', power: 'lec', attributes: { roomType: 'single_room' } });
  assert.deepEqual(missing.map((item) => item.field), ['bathroomType']);
});

test('details split into columns and attributes; unknown and bad values refused', () => {
  const ok = splitDetails(room, { bathroomType: 'shared', hasFence: true, advanceMonths: 3 });
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.columns, { bathroomType: 'shared', hasFence: true, advanceMonths: 3 });
  const food = splitDetails(CATEGORY_FIELDS.restaurant.fields, { openingHours: '8am–9pm' });
  assert.deepEqual(food.attributes, { openingHours: '8am–9pm' });
  assert.equal(splitDetails(room, { openingHours: 'x' }).errors[0].code, 'field.unknown');
  assert.equal(splitDetails(room, { advanceMonths: 30 }).errors[0].field, 'advanceMonths');
  assert.equal(splitDetails(room, { waterSource: 'river' }).errors[0].field, 'waterSource');
});

test('phone numbers and links are stripped', () => {
  assert.equal(stripContactDetails('Nice room, call 0777123456 or +231 88 555 1234 www.x.com'), 'Nice room, call or');
  assert.equal(stripContactDetails('Well water. Call 0777123456. Near the road'), 'Well water. Call. Near the road');
});

test('scam phrases are spotted', () => {
  assert.ok(hasScamPhrase('You must pay first, viewing fee $5'));
  assert.ok(!hasScamPhrase('Pay rent monthly after you move in'));
});

test('If-Match accepts quoted, weak and bare versions', () => {
  assert.equal(parseIfMatch('"7"'), 7);
  assert.equal(parseIfMatch('W/"7"'), 7);
  assert.equal(parseIfMatch('7'), 7);
  assert.equal(parseIfMatch('abc'), null);
  assert.equal(parseIfMatch(undefined), null);
  assert.equal(etagFor(3), '"3"');
});

test('Cloudinary signing and upload-result check', () => {
  // Example from Cloudinary's signature documentation.
  const signature = signCloudinary({ eager: 'w_400,h_300,c_pad|w_260,h_200,c_crop', public_id: 'sample_image', timestamp: 1315060510 }, 'abcd');
  assert.equal(signature, 'bfd09f95f331f558cbd1320e67aa8d488770583e');
  const result = signCloudinary({ public_id: 'a/b', version: 1 }, 'secret');
  assert.ok(verifyUploadResult('a/b', 1, result, 'secret'));
  assert.ok(!verifyUploadResult('a/c', 1, result, 'secret'));
});

test('perceptual hash distance', () => {
  assert.equal(hamming('0000000000000000', '0000000000000000'), 0);
  assert.equal(hamming('0000000000000000', '000000000000000f'), 4);
  assert.equal(hamming('ffffffffffffffff', '0000000000000000'), 64);
});

test('REQ-MOD-001: risk order and badge restored on approval', () => {
  assert.ok(riskScore(['duplicate_image']) > riskScore(['scam_phrase']));
  assert.ok(riskScore([], 2) > riskScore(['scam_phrase']));
  const now = new Date('2026-12-09T12:00:00Z');
  assert.equal(currentBadge([{ level: 'verified', expiresAt: new Date('2027-01-01') }], now), 'verified');
  assert.equal(currentBadge([{ level: 'verified', expiresAt: new Date('2026-12-01') }], now), 'none');
  assert.equal(currentBadge([{ level: 'verified', expiresAt: null }, { level: 'certified', expiresAt: new Date('2027-02-01') }], now), 'certified');
});
