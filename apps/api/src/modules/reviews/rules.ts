/**
 * Reviews and ratings (feature.reviews), kept pure for unit tests.
 *
 * Spec: "Reviews and ratings after contact" — "turn on when contact history exists to prove a
 * real interaction". A person may rate a listing only after a recorded contact with it (number
 * revealed, Call or WhatsApp tapped, or a chat), at least a day after that contact and within
 * 180 days, once per listing. They may change it for 30 days.
 */
import { stripContactDetails } from '../listings/rules.js';

export const MIN_HOURS_AFTER_CONTACT = 24;
export const CONTACT_WINDOW_DAYS = 180;
export const EDIT_DAYS = 30;
export const REVIEW_REPORT_REASONS = {
  fake: 'Not a real visit or contact',
  abusive: 'Rude or abusive',
  personal: 'Shares private details',
  other: 'Something else',
} as const;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export type Eligibility = { ok: true } | { ok: false; code: 'own_listing' | 'no_contact' | 'too_soon' | 'too_late' | 'listing_unavailable'; message: string };

/** Whether this person may review: from their contacts with the listing (newest first not required). */
export function eligibility(input: { isOwner: boolean; listingStatus: string; contactTimes: Date[] }, now = new Date()): Eligibility {
  if (input.isOwner) return { ok: false, code: 'own_listing', message: 'You cannot review your own listing.' };
  if (['draft', 'pending', 'queued', 'rejected'].includes(input.listingStatus)) return { ok: false, code: 'listing_unavailable', message: 'This listing cannot be reviewed.' };
  if (!input.contactTimes.length) return { ok: false, code: 'no_contact', message: 'You can review a place after you have contacted the owner through MonKpa.' };
  const recent = input.contactTimes.filter((at) => now.getTime() - at.getTime() <= CONTACT_WINDOW_DAYS * DAY);
  if (!recent.length) return { ok: false, code: 'too_late', message: `Reviews are for contacts in the last ${CONTACT_WINDOW_DAYS} days.` };
  const oldEnough = recent.some((at) => now.getTime() - at.getTime() >= MIN_HOURS_AFTER_CONTACT * HOUR);
  if (!oldEnough) return { ok: false, code: 'too_soon', message: 'You can review a day after you first contacted the owner.' };
  return { ok: true };
}

export const editable = (createdAt: Date, now = new Date()) => now.getTime() - createdAt.getTime() <= EDIT_DAYS * DAY;

/** Review text: no phone numbers or links, at most 1,000 characters; empty means a rating only. */
export function cleanReview(raw: string | undefined | null): string | null {
  const text = stripContactDetails(raw ?? '').replace(/\s+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return text ? text.slice(0, 1000) : null;
}

/** "Kebeh Sirleaf" → "Kebeh S." so a review never shows a full name. */
export function shortName(displayName: string | null | undefined): string {
  const parts = (displayName ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'MonKpa user';
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.` : parts[0];
}

/** Average to one decimal, with the count; null when there are no ratings. */
export function summary(ratings: number[]): { average: number; count: number } | null {
  if (!ratings.length) return null;
  return { average: Math.round((ratings.reduce((sum, value) => sum + value, 0) / ratings.length) * 10) / 10, count: ratings.length };
}
