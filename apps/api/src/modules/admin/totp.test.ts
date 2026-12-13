import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { base32Decode, base32Encode, encryptionKey, hotp, newRecoveryCodes, normaliseRecoveryCode, open, otpauthUri, seal, stepAt, totp, verifyTotp } from './totp.js';
import { SETTING_DEFAULTS, SETTING_INFO, validateSetting, type SettingKey } from '../../settings.js';

// RFC 6238 appendix B (SHA-1 secret "12345678901234567890").
const RFC_SECRET = Buffer.from('12345678901234567890');

test('REQ-ADM-001: TOTP matches the RFC 6238 test values', () => {
  for (const [seconds, expected] of [
    [59, '94287082'],
    [1111111109, '07081804'],
    [1111111111, '14050471'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
  ] as const) {
    assert.equal(hotp(RFC_SECRET, stepAt(seconds * 1000), 8), expected, `t=${seconds}`);
  }
  assert.equal(totp(base32Encode(RFC_SECRET), 59_000), '287082');
});

test('base32 round-trips', () => {
  const bytes = randomBytes(20);
  assert.deepEqual(base32Decode(base32Encode(bytes)), bytes);
  assert.equal(base32Encode(RFC_SECRET), 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
});

test('codes: one step of clock drift allowed, replays and junk refused', () => {
  const secret = base32Encode(RFC_SECRET);
  const now = 1_800_000_000_000;
  const code = totp(secret, now);
  const step = verifyTotp(secret, code, now);
  assert.equal(step, stepAt(now));
  assert.equal(verifyTotp(secret, totp(secret, now - 30_000), now), stepAt(now) - 1, 'previous step ok');
  assert.equal(verifyTotp(secret, totp(secret, now - 90_000), now), null, 'three steps old refused');
  assert.equal(verifyTotp(secret, code, now, step), null, 'same code twice refused');
  assert.equal(verifyTotp(secret, '12345', now), null);
  assert.equal(verifyTotp(secret, 'abcdef', now), null);
});

test('secrets are sealed with AES-GCM and cannot be altered', () => {
  const key = encryptionKey('a-long-master-secret-for-tests-only-0123456789');
  const sealed = seal(key, 'JBSWY3DPEHPK3PXP');
  assert.notEqual(sealed, 'JBSWY3DPEHPK3PXP');
  assert.equal(open(key, sealed), 'JBSWY3DPEHPK3PXP');
  const parts = sealed.split('.');
  parts[3] = parts[3].slice(0, -2) + (parts[3].endsWith('AA') ? 'BB' : 'AA');
  assert.throws(() => open(key, parts.join('.')));
  assert.throws(() => open(encryptionKey('another-master-secret-for-tests-0123456789'), sealed));
});

test('recovery codes and the authenticator link', () => {
  const codes = newRecoveryCodes();
  assert.equal(codes.length, 10);
  assert.equal(new Set(codes).size, 10);
  assert.ok(codes.every((code) => /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/.test(code)));
  assert.equal(normaliseRecoveryCode('k7qp 4m2x'), 'K7QP4M2X');
  assert.equal(
    otpauthUri('JBSWY3DPEHPK3PXP', '+231770000001'),
    'otpauth://totp/MonKpa%3A%2B231770000001?secret=JBSWY3DPEHPK3PXP&issuer=MonKpa&algorithm=SHA1&digits=6&period=30',
  );
});

test('every setting has a label, and values are checked by type and range', () => {
  for (const key of Object.keys(SETTING_DEFAULTS) as SettingKey[]) assert.ok(SETTING_INFO[key]?.label, key);
  assert.equal(validateSetting('feature.messaging', true), null);
  assert.ok(validateSetting('feature.messaging', 'yes'));
  assert.equal(validateSetting('listing.new_per_day_cap', 80), null);
  assert.ok(validateSetting('listing.new_per_day_cap', 0));
  assert.ok(validateSetting('listing.new_per_day_cap', 2.5));
  assert.equal(validateSetting('free_period.ends_at', '2027-12-31'), null);
  assert.equal(validateSetting('free_period.ends_at', ''), null);
  assert.ok(validateSetting('free_period.ends_at', '31/12/2027'));
  assert.ok(SETTING_INFO['admin.mfa_required'].locked);
});

test('footer links: https only, emails and phone numbers checked, empty hides', () => {
  assert.equal(validateSetting('social.facebook', 'https://www.facebook.com/monkpa'), null);
  assert.equal(validateSetting('social.facebook', ''), null);
  assert.ok(validateSetting('social.facebook', 'http://facebook.com/monkpa'));
  assert.ok(validateSetting('social.facebook', 'javascript:alert(1)'));
  assert.ok(validateSetting('footer.terms_url', 'monkpa.lr/terms'));
  assert.equal(validateSetting('footer.contact_email', 'hello@monkpa.lr'), null);
  assert.ok(validateSetting('footer.contact_email', 'hello'));
  assert.equal(validateSetting('footer.contact_phone', '+231 77 000 0000'), null);
  assert.ok(validateSetting('footer.contact_phone', 'call me'));
});
