import { createHmac, timingSafeEqual } from 'node:crypto';

/** REQ-VER-001 rules, kept pure for unit tests. */

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

/** Verified lasts 60 days, MonKpa Certified 90 (spec "Verification ladder"). */
export const BADGE_DAYS = { verified: 60, certified: 90 } as const;
export type BadgeLevel = keyof typeof BADGE_DAYS;

/** A site visit counts only when the officer's GPS is this close to the listing's pin. */
export const VISIT_MAX_METRES = 50;

/** A lister may ask again once the badge has this many days or fewer left. */
export const RENEW_WINDOW_DAYS = 14;

/** Ownership proof is deleted this long after the decision, unless a case is open. */
export const EVIDENCE_KEEP_DAYS = 90;

/** Proof files: photos of documents or a PDF, 10 MB each, up to 5 per request. */
export const PROOF_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'application/pdf': 'pdf',
};
export const PROOF_MAX_BYTES = 10 * 1024 * 1024;
export const PROOF_MAX_FILES = 5;

/** The proof the spec accepts, in the lister's words. */
export const PROOF_KINDS = {
  lease: 'Lease or tenancy agreement',
  receipt: 'Rent or purchase receipt',
  utility_bill: 'LEC or water bill for this address',
  authorisation: "Signed caretaker letter from the owner",
  community_leader: 'Letter from the community leader',
} as const;
export type ProofKind = keyof typeof PROOF_KINDS;

/** Requests still waiting for staff or for the lister. */
export const OPEN_STATUSES = ['requested', 'in_progress', 'needs_info'] as const;

export const REJECT_REASONS = {
  proof_not_accepted: 'Ownership proof was not accepted',
  call_unreachable: 'We could not reach you for the call',
  media_mismatch: 'Photos or video do not match the place',
  suspected_fraud: 'Signs of fraud',
  other: 'Other (explain in the note)',
} as const;

export const REVOKE_REASONS = {
  fraud_confirmed: 'Fraud confirmed after a report',
  proof_forged: 'Ownership proof was false',
  ownership_changed: 'The lister no longer manages the place',
  other: 'Other (explain in the note)',
} as const;

/** Staff transitions (spec "Verification transitions"). */
const TRANSITIONS: Record<string, string[]> = {
  start: ['requested', 'needs_info'],
  needs_info: ['requested', 'in_progress'],
  approve: ['in_progress'],
  reject: ['requested', 'in_progress', 'needs_info'],
  revoke: ['approved'],
};
export type StaffAction = keyof typeof TRANSITIONS;

export function canTransition(action: StaffAction, status: string): boolean {
  return TRANSITIONS[action]?.includes(status) ?? false;
}

export function expiryFor(level: BadgeLevel, decidedAt: Date): Date {
  return new Date(decidedAt.getTime() + BADGE_DAYS[level] * DAY_MS);
}

/** Great-circle distance in metres (haversine). */
export function metresBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export type Eligibility = { eligible: boolean; missing: Array<{ code: string; message: string }> };

/**
 * Who may ask (spec: "Listing active; 3–5 photos and 1 video present"), plus one request at a
 * time and no new request while a badge has more than two weeks to run.
 */
export function eligibility(input: {
  status: string;
  photos: number;
  videos: number;
  photosMin: number;
  photosMax: number;
  requireVideo: boolean;
  openRequest: boolean;
  badgeExpiresAt: Date | null;
  now?: Date;
}): Eligibility {
  const now = input.now ?? new Date();
  const missing: Eligibility['missing'] = [];
  if (input.status !== 'active') missing.push({ code: 'listing.not_active', message: 'The listing must be live (approved and showing) before it can be verified.' });
  if (input.photos < input.photosMin || input.photos > input.photosMax) {
    missing.push({ code: 'photos.count', message: `Add ${input.photosMin} to ${input.photosMax} photos of the actual room.` });
  }
  if (input.requireVideo && input.videos < 1) missing.push({ code: 'video.required', message: 'Add a short walkthrough video (60 seconds or less) of the room and the entrance.' });
  if (input.openRequest) missing.push({ code: 'request.open', message: 'You already have a verification request in progress for this listing.' });
  if (input.badgeExpiresAt && input.badgeExpiresAt.getTime() - now.getTime() > RENEW_WINDOW_DAYS * DAY_MS) {
    missing.push({ code: 'badge.current', message: `This listing is verified. You can renew it ${RENEW_WINDOW_DAYS} days before the badge ends.` });
  }
  return { eligible: missing.length === 0, missing };
}

/** Two-hour call windows, morning and afternoon, Monday to Saturday (Liberia time = UTC). */
export const CALL_WINDOWS_UTC = [10, 14] as const;
export const CALL_WINDOW_HOURS = 2;

/**
 * The call windows a lister can pick: the next `days` working days starting tomorrow, each
 * window holding half of the daily call cap (`verification.calls_per_day`).
 */
export function callSlots(now: Date, booked: Date[], callsPerDay: number, days = 3): Array<{ startsAt: Date; endsAt: Date; open: number }> {
  const perWindow = Math.max(1, Math.floor(callsPerDay / CALL_WINDOWS_UTC.length));
  const taken = new Map<number, number>();
  for (const at of booked) taken.set(at.getTime(), (taken.get(at.getTime()) ?? 0) + 1);
  const slots: Array<{ startsAt: Date; endsAt: Date; open: number }> = [];
  const day = new Date(now);
  day.setUTCHours(0, 0, 0, 0);
  let found = 0;
  while (found < days) {
    day.setTime(day.getTime() + DAY_MS);
    if (day.getUTCDay() === 0) continue; // no calls on Sunday
    found += 1;
    for (const hour of CALL_WINDOWS_UTC) {
      const startsAt = new Date(day.getTime() + hour * HOUR_MS);
      const open = perWindow - (taken.get(startsAt.getTime()) ?? 0);
      if (open > 0) slots.push({ startsAt, endsAt: new Date(startsAt.getTime() + CALL_WINDOW_HOURS * HOUR_MS), open });
    }
  }
  return slots;
}

/** What the public badge says was checked (shown on the listing; never the documents). */
export function checksRecord(input: { level: BadgeLevel; decidedAt: Date; callAt: Date; visit?: { at: Date; metres: number } | null }) {
  return {
    photosReviewed: true,
    videoReviewed: true,
    adminCallAt: input.callAt.toISOString(),
    ownershipChecked: true,
    ...(input.visit ? { fieldVisitAt: input.visit.at.toISOString(), fieldVisitMetres: Math.round(input.visit.metres) } : {}),
  };
}

// ---------- Short-lived signed links to private proof (development storage) ----------

/** Links to a proof file live 5 minutes. */
export const PROOF_LINK_SECONDS = 300;

export function signProofLink(secret: string, fileId: string, expiresAtSec: number): string {
  return createHmac('sha256', secret).update(`proof:${fileId}:${expiresAtSec}`).digest('base64url');
}

export function checkProofLink(secret: string, fileId: string, expiresAtSec: number, signature: string, nowSec = Math.floor(Date.now() / 1000)): boolean {
  if (!Number.isFinite(expiresAtSec) || expiresAtSec < nowSec || expiresAtSec > nowSec + PROOF_LINK_SECONDS + 5) return false;
  const expected = Buffer.from(signProofLink(secret, fileId, expiresAtSec));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
