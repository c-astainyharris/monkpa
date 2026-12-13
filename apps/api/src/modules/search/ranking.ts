import { createHash } from 'node:crypto';

/**
 * REQ-SRCH-001 ranking and cursor paging, kept pure for unit tests.
 *
 * "Most relevant" adds five parts (spec order: text, freshness, verification, completeness,
 * location), 115 points at most:
 *   text          0–40  FULLTEXT relevance against the best match, plus 10 when the title holds
 *                       the whole phrase; a match only by partial word or by the place named in
 *                       the words still scores 15
 *   freshness     0–25  confirmed on time: 10–25, falling as the confirm date nears;
 *                       "not recently confirmed": 0
 *   verification  0–15  MonKpa Certified 15, Verified 10
 *   completeness  0–10  photos (4 for 3, up to 6 for 5), video 2, a full description 1, a
 *                       community chosen 1
 *   location      0–25  when the words name a place ("room in Red Light"): in that community 25,
 *                       elsewhere in its district 10. Naming a place is close to choosing it, so
 *                       this outweighs a badge or a fuller listing.
 * Pay-to-post (feature.paid_listings, off at launch): in "Most relevant", a listing with a paid
 * period comes before unpaid ones and is labelled "Paid listing"; inside each group the score
 * above decides. Paying never changes the badge, and the other sorts ignore it.
 */

export const PAGE_DEFAULT = 20;
export const PAGE_MAX = 50;
const DAY_MS = 86_400_000;

export type Candidate = {
  id: string;
  title: string;
  status: string;
  verificationLevel: string;
  lastConfirmedAt: Date;
  createdAt: Date;
  confirmDays: number;
  photos: number;
  hasVideo: boolean;
  descriptionLength: number;
  communityId: string | null;
  districtId: string | null;
  /** Price in US cents for sorting by price (other currency converted when a rate exists). */
  priceSortMinor: number;
  /** A paid period covers now (only set while pay-to-post is on). */
  paid?: boolean;
};

export type TextSignal = {
  phrase: string;
  /** FULLTEXT relevance by listing id (natural-language mode). */
  relevance: Map<string, number>;
  /** Communities the words name ("room in Redlight"), and their districts. */
  communities: Set<string>;
  districts: Set<string>;
};

export function scoreParts(item: Candidate, now: Date, text: TextSignal | null) {
  let textScore = 0;
  let location = 0;
  if (text) {
    const best = Math.max(0, ...text.relevance.values());
    const rel = text.relevance.get(item.id) ?? 0;
    textScore = best > 0 ? (30 * rel) / best : 0;
    if (text.phrase && item.title.toLowerCase().includes(text.phrase.toLowerCase())) textScore += 10;
    // Found by a partial word or by the place named, not by FULLTEXT: still a real match.
    textScore = Math.max(textScore, 15);
    if (item.communityId && text.communities.has(item.communityId)) location = 25;
    else if (item.districtId && text.districts.has(item.districtId)) location = 10;
  }
  let freshness = 0;
  if (item.status === 'active') {
    const days = Math.max(0, (now.getTime() - item.lastConfirmedAt.getTime()) / DAY_MS);
    freshness = 10 + 15 * Math.max(0, 1 - days / Math.max(1, item.confirmDays));
  }
  const verification = item.verificationLevel === 'certified' ? 15 : item.verificationLevel === 'verified' ? 10 : 0;
  let completeness = 0;
  if (item.photos >= 3) completeness += Math.min(6, 4 + (item.photos - 3));
  if (item.hasVideo) completeness += 2;
  if (item.descriptionLength >= 120) completeness += 1;
  if (item.communityId) completeness += 1;
  return { text: textScore, freshness, verification, completeness, location };
}

/** One number per listing, rounded so the cursor can carry it exactly. */
export function rankScore(item: Candidate, now: Date, text: TextSignal | null): number {
  const parts = scoreParts(item, now, text);
  return Math.round((parts.text + parts.freshness + parts.verification + parts.completeness + parts.location) * 1000) / 1000;
}

export type Sort = 'relevant' | 'price_asc' | 'newest' | 'confirmed';
export const SORTS: Sort[] = ['relevant', 'price_asc', 'newest', 'confirmed'];

/**
 * Sort key per listing: compared element by element, larger first unless marked ascending.
 * The id is always the last tie-break so the order is total and the cursor exact.
 */
type Key = Array<number | string>;
const ASCENDING: Record<Sort, boolean[]> = {
  relevant: [false, false, false, false],
  price_asc: [true, false],
  newest: [false],
  confirmed: [false, false],
};

export function sortKey(sort: Sort, item: Candidate, now: Date, text: TextSignal | null): Key {
  switch (sort) {
    case 'price_asc':
      return [item.priceSortMinor, item.lastConfirmedAt.getTime()];
    case 'newest':
      return [item.createdAt.getTime()];
    case 'confirmed':
      return [item.lastConfirmedAt.getTime(), item.createdAt.getTime()];
    default:
      return [item.paid ? 1 : 0, rankScore(item, now, text), item.lastConfirmedAt.getTime(), item.createdAt.getTime()];
  }
}

/** Negative when a comes first. */
export function compareKeys(sort: Sort, a: Key, aId: string, b: Key, bId: string): number {
  const ascending = ASCENDING[sort];
  for (let index = 0; index < a.length; index += 1) {
    if (a[index] === b[index]) continue;
    const less = a[index] < b[index];
    return (less === Boolean(ascending[index]) ? -1 : 1);
  }
  return aId === bId ? 0 : aId > bId ? -1 : 1;
}

// ---------- Cursor ----------

/**
 * The cursor carries the last item's key and id, the time the first page was ranked (so
 * freshness does not shift between pages), and a hash of the search, so a cursor is only
 * used with the search it came from.
 */
export type Cursor = { v: 1; s: Sort; k: Key; id: string; t: number; h: string };

export function searchHash(params: Record<string, unknown>): string {
  const stable = Object.keys(params)
    .sort()
    .filter((key) => params[key] !== undefined && params[key] !== '' && params[key] !== null)
    .map((key) => `${key}=${String(params[key])}`)
    .join('&');
  return createHash('sha256').update(stable).digest('base64url').slice(0, 16);
}

export function encodeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString('base64url');
}

export function decodeCursor(raw: string): Cursor | null {
  if (!raw || raw.length > 600) return null;
  try {
    const value = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (value?.v !== 1 || !SORTS.includes(value.s) || !Array.isArray(value.k) || typeof value.id !== 'string' || typeof value.t !== 'number' || typeof value.h !== 'string') return null;
    if (!value.k.every((part: unknown) => typeof part === 'number' || typeof part === 'string')) return null;
    return value as Cursor;
  } catch {
    return null;
  }
}

/**
 * Order the candidates and cut one page after the cursor. Listings that appear or move
 * between pages never repeat an item already shown, and never skip one ranked after it.
 */
export function paginate(candidates: Candidate[], sort: Sort, now: Date, text: TextSignal | null, limit: number, after: Cursor | null) {
  const keyed = candidates.map((item) => ({ item, key: sortKey(sort, item, now, text) }));
  keyed.sort((a, b) => compareKeys(sort, a.key, a.item.id, b.key, b.item.id));
  const start = after ? keyed.findIndex((row) => compareKeys(sort, row.key, row.item.id, after.k, after.id) > 0) : 0;
  const rest = start < 0 ? [] : keyed.slice(start);
  const page = rest.slice(0, limit);
  const last = page[page.length - 1];
  return {
    page: page.map((row) => row.item),
    hasMore: rest.length > limit,
    last: last ? { key: last.key, id: last.item.id } : null,
  };
}

// ---------- USD/LRD ----------

/** Price bounds in the other currency, using the rate (Liberian dollars per US dollar). */
export function convertBounds(min: number | undefined, max: number | undefined, from: 'USD' | 'LRD', rate: number) {
  const factor = from === 'USD' ? rate : 1 / rate;
  return {
    min: min === undefined ? undefined : Math.floor(min * factor),
    max: max === undefined ? undefined : Math.ceil(max * factor),
  };
}

/** A price shown "≈" in the other currency, rounded to whole units. */
export function approxMinor(amountMinor: number, from: 'USD' | 'LRD', rate: number): number {
  const converted = from === 'LRD' ? amountMinor / rate : amountMinor * rate;
  return Math.round(converted / 100) * 100;
}
