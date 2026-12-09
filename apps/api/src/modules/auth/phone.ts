/**
 * Phone numbers are stored and compared in E.164 (API conventions: "phone numbers normalised
 * to E.164"). Liberian numbers may be typed the local way: "0770 123 456", "77 012 3456",
 * "231770123456" and "+231 770 123 456" all become +231770123456.
 */
export type PhoneResult = { ok: true; e164: string } | { ok: false; code: 'phone.invalid' | 'phone.not_supported' };

const LIBERIA = '231';

export function normalizePhone(input: string, liberiaOnly: boolean): PhoneResult {
  const raw = input.trim();
  if (!raw) return { ok: false, code: 'phone.invalid' };
  const international = raw.startsWith('+') || raw.startsWith('00');
  let digits = raw.replace(/[\s().-]/g, '').replace(/^\+/, '').replace(/^00/, '');
  if (!/^\d+$/.test(digits)) return { ok: false, code: 'phone.invalid' };

  if (!international) {
    if (digits.startsWith(LIBERIA) && digits.length >= 10) {
      // Typed with the country code but no plus.
    } else {
      // Local form: drop the trunk 0 and add +231.
      digits = LIBERIA + digits.replace(/^0/, '');
    }
  }

  if (digits.startsWith(LIBERIA)) {
    const national = digits.slice(LIBERIA.length).replace(/^0/, '');
    // Liberian mobile numbers have 9 digits (77x, 88x, 55x...); landlines 7 or 8.
    if (!/^\d{7,9}$/.test(national)) return { ok: false, code: 'phone.invalid' };
    return { ok: true, e164: `+${LIBERIA}${national}` };
  }

  if (liberiaOnly) return { ok: false, code: 'phone.not_supported' };
  if (!/^[1-9]\d{7,14}$/.test(digits)) return { ok: false, code: 'phone.invalid' };
  return { ok: true, e164: `+${digits}` };
}

/** "+231770123456" → "+231 ••• ••3 456", for showing a user which number a code went to. */
export function maskPhone(e164: string): string {
  const tail = e164.slice(-4);
  const country = e164.startsWith('+231') ? '+231' : e164.slice(0, 3);
  return `${country} ••• ••${tail.slice(0, 1)} ${tail.slice(1)}`;
}
