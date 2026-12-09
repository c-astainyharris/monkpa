/**
 * Pure rules for contact, reports and favourites, kept apart from the routes so they can be
 * unit-tested without a database.
 */

export const REPORT_REASONS = ['scam', 'wrong_info', 'already_rented', 'duplicate', 'inappropriate', 'other'] as const;
export type ReportReasonKey = (typeof REPORT_REASONS)[number];

/** Key that is unique while a report is open: one open report per user per listing (REQ-RPT-001). */
export const openReportKey = (listingId: string, reporterId: string) => `${listingId}:${reporterId}`;

/** Spec: three reports from different users within 7 days open a high-priority case. */
export const REPEAT_REPORT_USERS = 3;
export const REPEAT_REPORT_DAYS = 7;

/** Spec rate limit for reports: 10 a day per user. */
export const REPORTS_PER_DAY = 10;

/** Call and WhatsApp taps are counted, but a runaway client should not fill the table. */
export const TAPS_PER_HOUR = 120;

/** "Call" link for a revealed number. */
export const telLink = (e164: string) => `tel:${e164}`;

/**
 * WhatsApp link that pre-fills the listing title and its URL (REQ-CON-001). wa.me takes the
 * number without "+".
 */
export function whatsappLink(e164: string, title: string, listingUrl: string): string {
  // Footer from the spec's safety table.
  const message = `Hello, is "${title}" on MonKpa still available? ${listingUrl}\n\nSent from MonKpa — I will pay only after viewing.`;
  return `https://wa.me/${e164.replace(/^\+/, '')}?text=${encodeURIComponent(message)}`;
}

/** Seconds until the oldest event in a sliding window falls out of it. */
export function retryAfterSeconds(oldest: Date | null | undefined, windowMs: number, now = Date.now()): number {
  if (!oldest) return Math.ceil(windowMs / 1000);
  return Math.max(1, Math.ceil((oldest.getTime() + windowMs - now) / 1000));
}

/** Initials for the owner card ("Moses Tarnue" → "MT"); never the phone number. */
export function initialsOf(name: string | null | undefined): string {
  const words = (name ?? '').trim().split(/\s+/).filter((word) => /\p{L}/u.test(word));
  if (!words.length) return '?';
  const first = words[0][0];
  const last = words.length > 1 ? words[words.length - 1][0] : '';
  return (first + last).toUpperCase();
}
