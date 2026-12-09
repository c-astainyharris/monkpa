import { test } from 'node:test';
import assert from 'node:assert/strict';
import { maskPhone, normalizePhone } from './phone.js';
import { newOtpCode, signAccessToken, verifyAccessToken } from './crypto.js';

test('Liberian numbers in local and international forms normalise to E.164', () => {
  for (const input of ['0770123456', '770123456', '077 012 3456', '+231 770 123 456', '231770123456', '00231770123456', '+231 0770123456']) {
    assert.deepEqual(normalizePhone(input, true), { ok: true, e164: '+231770123456' }, input);
  }
  assert.deepEqual(normalizePhone('0886123456', true), { ok: true, e164: '+231886123456' });
});

test('invalid and foreign numbers are refused', () => {
  assert.deepEqual(normalizePhone('12345', true), { ok: false, code: 'phone.invalid' });
  assert.deepEqual(normalizePhone('07701234567890', true), { ok: false, code: 'phone.invalid' });
  assert.deepEqual(normalizePhone('abc', true), { ok: false, code: 'phone.invalid' });
  assert.deepEqual(normalizePhone('+1 202 555 0123', true), { ok: false, code: 'phone.not_supported' });
  assert.deepEqual(normalizePhone('+1 202 555 0123', false), { ok: true, e164: '+12025550123' });
});

test('masked numbers show only the last four digits', () => {
  assert.equal(maskPhone('+231770123456'), '+231 ••• ••3 456');
});

test('codes are 6 digits', () => {
  for (let i = 0; i < 200; i++) assert.match(newOtpCode(), /^\d{6}$/);
});

test('access tokens: valid, tampered, wrong key, expired', () => {
  const now = Math.floor(Date.now() / 1000);
  const claims = { sub: 'user-1', sid: 'session-1', iat: now, exp: now + 900, typ: 'access' as const };
  const token = signAccessToken('k'.repeat(40), claims);
  assert.deepEqual(verifyAccessToken('k'.repeat(40), token), claims);
  assert.equal(verifyAccessToken('x'.repeat(40), token), null);
  const [h, , s] = token.split('.');
  const forged = Buffer.from(JSON.stringify({ ...claims, sub: 'admin' })).toString('base64url');
  assert.equal(verifyAccessToken('k'.repeat(40), `${h}.${forged}.${s}`), null);
  assert.equal(verifyAccessToken('k'.repeat(40), token, now + 901), null);
  const none = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  assert.equal(verifyAccessToken('k'.repeat(40), `${none}.${token.split('.')[1]}.`), null);
});
