/** Promotion rules (feature.promotions), kept pure for unit tests. */

export const DURATIONS = [7, 14, 30] as const;
export type PromotionKind = 'featured' | 'banner';

/** Price for a run: the weekly price per started week. */
export function promotionPrice(weekly: number, days: number): number {
  return Math.max(0, Math.round(weekly * Math.ceil(days / 7)));
}

/** A banner says what it is in plain words; no phone numbers, links or shouting. */
export function checkBannerText(text: string): string | null {
  const clean = text.trim();
  if (clean.length < 10) return 'Write at least 10 characters.';
  if (clean.length > 120) return 'Keep it under 120 characters.';
  if (/https?:\/\/|www\.|\.com\b|\.lr\b/i.test(clean)) return 'No links; the banner opens your listing.';
  if (/(?:\d[\s-]?){7,}/.test(clean)) return 'No phone numbers; people reach you from your listing.';
  const letters = clean.replace(/[^A-Za-z]/g, '');
  if (letters.length >= 10 && letters === letters.toUpperCase()) return 'Please do not write in capitals only.';
  return null;
}

/** Whether a community may take promotions now, and slots left. */
export function slotsLeft(confirmed: number, minConfirmed: number, activeFeatured: number, slots: number) {
  if (confirmed < minConfirmed) return { open: false as const, reason: `This community needs ${minConfirmed} confirmed listings before it takes promotions (now ${confirmed}).` };
  return { open: true as const, left: Math.max(0, slots - activeFeatured) };
}

/** Stable but varied order for the featured strip, so no paid slot always comes first. */
export function rotate<T>(items: T[], seed: number): T[] {
  if (items.length < 2) return items;
  const start = Math.abs(seed) % items.length;
  return [...items.slice(start), ...items.slice(0, start)];
}
