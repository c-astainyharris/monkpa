/** Pure listing rules (REQ-LST-001), kept apart from the routes so they can be unit-tested. */

/** Phone numbers and links are removed before a listing is stored (spec: automatic checks). */
export const stripContactDetails = (value: string) =>
  value
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\bwww\.\S+/gi, ' ')
    .replace(/\+?\d[\d\s()-]{7,}\d/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    // "Call 0777123456." leaves "Call ." behind: close the gap before punctuation.
    .replace(/ +([.,;:!?])/g, '$1')
    .trim();

/**
 * Phrases that scams use ("pay first", "viewing fee"). A match does not block the listing; it
 * puts a scam_phrase flag on it for the super admin (spec: "scam phrases held").
 */
const SCAM_PHRASES = [
  /\bsend (the )?money\b/i,
  /\bpay (first|before (you )?(see|view|visit))/i,
  /\bviewing fee\b/i,
  /\btransport (fee|money)\b/i,
  /\bholding (fee|deposit)\b/i,
  /\bmobile money (first|before)\b/i,
  /\b(momo|orange money) (first|before)\b/i,
  /\bdeposit (to|so i can) (hold|keep|reserve)\b/i,
];

export const hasScamPhrase = (text: string) => SCAM_PHRASES.some((pattern) => pattern.test(text));

/**
 * Material edits (spec status table: "price, location, photos") send a live listing back to
 * review while moderation.review_all is on, and suspend its badge until re-approved.
 */
export const MATERIAL_FIELDS = ['priceAmountMinor', 'currency', 'pricePeriod', 'countyId', 'districtId', 'communityId', 'lat', 'lng'] as const;

/** If-Match: accepts "3", W/"3" or 3; null when absent or unreadable. */
export function parseIfMatch(header: string | undefined): number | null {
  if (!header) return null;
  const match = header.trim().match(/^(?:W\/)?"?(\d+)"?$/);
  return match ? Number(match[1]) : null;
}

export const etagFor = (version: number) => `"${version}"`;

/** Close reasons an owner can give. */
export const CLOSE_REASONS = ['rented', 'sold', 'withdrawn'] as const;

/** How a status shows to the owner in My listings (mockup tabs). */
export function ownerStatusLabel(status: string, closedReason?: string | null): string {
  switch (status) {
    case 'draft':
      return 'Draft';
    case 'queued':
      return 'In line for review';
    case 'pending':
      return 'Pending';
    case 'active':
      return 'Active';
    case 'needs_confirmation':
      return 'Not recently confirmed';
    case 'hidden':
      return 'Hidden from search';
    case 'closed':
      return closedReason === 'withdrawn' ? 'Withdrawn' : 'Rented/Sold';
    case 'expired':
      return 'Expired';
    case 'rejected':
      return 'Rejected';
    case 'suspended':
      return 'On hold';
    default:
      return status;
  }
}
