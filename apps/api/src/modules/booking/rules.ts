/** Booking rules (feature.booking), kept pure for unit tests. */

export const BOOKABLE = new Set(['hotel', 'guest_house']);
export const MAX_NIGHTS = 60;
export const MAX_AHEAD_DAYS = 365;
const DAY = 86_400_000;

export type DateCheck = { ok: true; nights: number; checkIn: Date; checkOut: Date } | { ok: false; field: string; message: string };

/** Dates are YYYY-MM-DD (Liberia is UTC+0). Check-in from today, at most a year ahead, 1–60 nights. */
export function checkDates(checkIn: string, checkOut: string, now: Date): DateCheck {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  if (!re.test(checkIn)) return { ok: false, field: 'checkIn', message: 'Choose a check-in date.' };
  if (!re.test(checkOut)) return { ok: false, field: 'checkOut', message: 'Choose a check-out date.' };
  const a = new Date(`${checkIn}T00:00:00Z`);
  const b = new Date(`${checkOut}T00:00:00Z`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime()) || isoDate(a) !== checkIn || isoDate(b) !== checkOut) return { ok: false, field: 'checkIn', message: 'That date does not exist.' };
  const today = new Date(`${now.toISOString().slice(0, 10)}T00:00:00Z`);
  if (a < today) return { ok: false, field: 'checkIn', message: 'Check-in cannot be in the past.' };
  if (a.getTime() - today.getTime() > MAX_AHEAD_DAYS * DAY) return { ok: false, field: 'checkIn', message: 'Book at most a year ahead.' };
  const nights = Math.round((b.getTime() - a.getTime()) / DAY);
  if (nights < 1) return { ok: false, field: 'checkOut', message: 'Check-out must be after check-in.' };
  if (nights > MAX_NIGHTS) return { ok: false, field: 'checkOut', message: `Book at most ${MAX_NIGHTS} nights at a time.` };
  return { ok: true, nights, checkIn: a, checkOut: b };
}

/** The deposit: a share of the stay (nightly price × nights; other periods count one period). */
export function depositFor(priceMinor: number, period: string, nights: number, percent: number): number {
  const stay = period === 'per_night' ? priceMinor * nights : priceMinor;
  return Math.max(0, Math.round((stay * Math.max(0, Math.min(100, percent))) / 100));
}

export const BOOKING_STATUSES = ['requested', 'accepted', 'confirmed', 'declined', 'cancelled', 'expired'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];
/** Statuses that still hold the dates. */
export const HOLDING: BookingStatus[] = ['requested', 'accepted', 'confirmed'];

/** Who may cancel what. */
export function canCancel(status: string, by: 'guest' | 'owner'): boolean {
  if (by === 'guest') return status === 'requested' || status === 'accepted' || status === 'confirmed';
  return status === 'accepted' || status === 'confirmed';
}

/**
 * Refund on cancellation: the owner cancelling always refunds; the guest gets the deposit back up
 * to the free-cancel window before check-in, otherwise the owner keeps it (a dispute can still
 * be opened when disputes are on).
 */
export function refundOnCancel(by: 'guest' | 'owner', checkIn: Date, now: Date, freeHours: number): boolean {
  if (by === 'owner') return true;
  return checkIn.getTime() - now.getTime() >= freeHours * 3600_000;
}

export const isoDate = (d: Date) => d.toISOString().slice(0, 10);
