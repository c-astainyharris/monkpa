/**
 * Pay-to-post and payment rules, kept pure for unit tests.
 *
 * Spec (Business model): months 1–12 are free; pay-to-post starts when feature.paid_listings is
 * switched on after the free period. Starting prices per 30 days: empty room US$2; apartment,
 * whole house, shop, office US$5; house or land for sale US$10 for a 60-day period; hotel, guest
 * house, restaurant, cook shop US$10 a month. Verification stays free and identical for every
 * lister: paying changes ranking within labelled slots, never the badge.
 */

export type PriceTier = 'room' | 'housing' | 'sale' | 'business';
export type Prices = Record<PriceTier, number>;

const BUSINESS = new Set(['hotel', 'guest_house', 'restaurant', 'cook_shop']);

export function tierFor(categoryKey: string, dealType: string | null | undefined): PriceTier {
  if (dealType === 'sale') return 'sale';
  if (categoryKey === 'empty_single_room') return 'room';
  if (BUSINESS.has(categoryKey)) return 'business';
  return 'housing';
}

/** What one paid period costs (US cents) and how long it runs. */
export function quoteFor(categoryKey: string, dealType: string | null | undefined, prices: Prices) {
  const tier = tierFor(categoryKey, dealType);
  return { tier, amountMinor: Math.max(0, Math.round(prices[tier])), currency: 'USD' as const, days: tier === 'sale' ? 60 : 30 };
}

/**
 * Charging is on when the switch is on and the free period has ended. An empty end date with the
 * switch on means the super admin chose to charge now. The end date is the last free day
 * (Liberia is UTC+0, so a date compares in UTC).
 */
export function chargingNow(switchOn: boolean, freeEndsAt: string, now: Date): boolean {
  if (!switchOn) return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(freeEndsAt)) return true;
  return now.toISOString().slice(0, 10) > freeEndsAt;
}

/** A new paid period starts now, or when the current one ends if the lister pays early. */
export function nextPeriod(currentEnd: Date | null, now: Date, days: number) {
  const startsAt = currentEnd && currentEnd > now ? currentEnd : now;
  return { startsAt, endsAt: new Date(startsAt.getTime() + days * 86_400_000) };
}

export const PAYMENT_STATUSES = ['pending', 'succeeded', 'failed', 'cancelled', 'refunded'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** Allowed moves. A settled payment never changes again except a succeeded one being refunded. */
export function canMove(from: PaymentStatus, to: PaymentStatus): boolean {
  if (from === 'pending') return to === 'succeeded' || to === 'failed' || to === 'cancelled';
  if (from === 'succeeded') return to === 'refunded';
  return false;
}

/** A pending payment the provider never answered is given up after this long. */
export const PENDING_EXPIRE_MS = 24 * 3600_000;
/** Reconciliation asks the provider about pending payments older than this. */
export const RECHECK_AFTER_MS = 2 * 60_000;

/** "US$5.00" */
export function money(amountMinor: number, currency: 'USD' | 'LRD'): string {
  const units = (amountMinor / 100).toFixed(2);
  return currency === 'USD' ? `US$${units}` : `L$${units}`;
}
