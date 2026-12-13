/**
 * Reports, cases, account decisions and appeals: the pure rules, kept apart for unit tests.
 *
 * Spec: "Reports and cases: claim a case, see the listing's history, act, notify the reporter."
 * "Users: search by phone, restrict or suspend with a reason, see listings and reports."
 * "No account is banned automatically; the super admin decides, gives a reason, and the decision
 * can be appealed within 14 days." Scam reports are reviewed the same day, others within 24 hours.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

const DAY_MS = 86_400_000;
export const CLAIM_MS = 30 * 60_000;
export const APPEAL_DAYS = 14;

/** What a reviewer can do with a case, and the reasons each action accepts. */
export const CASE_ACTIONS = {
  // Report not upheld: a held listing goes back to where it was.
  dismiss: {
    genuine: 'Checked: the listing is genuine',
    not_enough_evidence: 'Not enough to act on',
    already_fixed: 'The owner already fixed it',
  },
  // Take it out of search while checking (any live status → suspended). The case stays open.
  hold: {
    investigating: 'Holding while we check',
  },
  // Report upheld: the listing is removed (closed) and the owner may appeal within 14 days.
  remove: {
    scam_confirmed: 'Scam confirmed',
    not_real: 'The place does not exist or is not for rent',
    already_rented: 'Already rented and the owner did not reply',
    duplicate: 'Duplicate of another listing',
    inappropriate: 'Inappropriate content',
    other: 'Other (explain in the note)',
  },
  // Report partly upheld: the listing stays; the owner is told what to fix.
  warn: {
    wrong_info: 'Some details are wrong: please fix them',
    photos: 'Photos do not show this place: please replace them',
    other: 'Other (explain in the note)',
  },
} as const;
export type CaseAction = keyof typeof CASE_ACTIONS;

/** What each action means for the reports and the case. */
export const ACTION_OUTCOME: Record<CaseAction, string | null> = {
  dismiss: 'not_upheld',
  hold: null,
  remove: 'upheld',
  warn: 'lister_warned',
};

/** Account decisions on the Users screen. */
export const ACCOUNT_REASONS = {
  restricted: {
    repeated_reports: 'Several upheld reports on this account’s listings',
    suspected_scam: 'Signs of a scam, under review',
    misleading_listings: 'Misleading listings',
    abusive_reports: 'Many reports that were not upheld',
    other: 'Other (explain in the note)',
  },
  suspended: {
    scam_confirmed: 'Scam confirmed',
    fake_identity: 'Pretending to be the owner or someone else',
    repeated_violations: 'Repeated violations after a restriction',
    other: 'Other (explain in the note)',
  },
  active: {
    appeal_accepted: 'Appeal accepted',
    review_cleared: 'Checked: no problem found',
    restriction_ended: 'Restriction ended',
    other: 'Other (explain in the note)',
  },
} as const;
export type AccountStatus = keyof typeof ACCOUNT_REASONS;

export const reasonLabel = (group: Record<string, string>, code: string | null | undefined) => (code ? (group[code] ?? code) : null);

/**
 * When a case should be decided: the same day (UTC is Liberia time) for a scam report, otherwise
 * 24 hours after the first report.
 */
export function caseDueAt(firstReportAt: Date, hasScam: boolean): Date {
  if (!hasScam) return new Date(firstReportAt.getTime() + DAY_MS);
  const end = new Date(firstReportAt);
  end.setUTCHours(23, 59, 59, 999);
  return end;
}

/** Whether a claim is held by someone else right now. */
export const claimedByOther = (claim: { claimedBy: string | null; claimedUntil: Date | null }, actorId: string, now = new Date()) =>
  Boolean(claim.claimedBy && claim.claimedBy !== actorId && claim.claimedUntil && claim.claimedUntil > now);

export const appealDeadline = (decidedAt: Date) => new Date(decidedAt.getTime() + APPEAL_DAYS * DAY_MS);

/**
 * Search input for the Users screen: a phone number in any usual spelling becomes digits to
 * match the end of the stored E.164 number ("0775 148 820", "+231775148820" and "775148820" all
 * find +231775148820). Anything else is a name search.
 */
export function phoneSearch(query: string): string | null {
  const digits = query.replace(/[\s().-]/g, '');
  if (!/^\+?\d{4,15}$/.test(digits)) return null;
  let rest = digits.replace(/^\+/, '');
  if (rest.startsWith('231') && rest.length > 9) rest = rest.slice(3);
  return rest.replace(/^0/, '');
}

/**
 * A suspended person cannot sign in, so after they prove their number with a sign-in code they
 * get a short-lived appeal token instead of a session: "<userId>.<expiry seconds>.<signature>".
 */
export function appealToken(secret: string, userId: string, nowMs = Date.now(), ttlMs = 30 * 60_000): string {
  const expiry = Math.floor((nowMs + ttlMs) / 1000);
  const body = `${userId}.${expiry}`;
  return `${body}.${createHmac('sha256', secret).update(`appeal:${body}`).digest('base64url')}`;
}

export function readAppealToken(secret: string, token: string, nowMs = Date.now()): string | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [userId, expiry, signature] = parts;
  const expected = createHmac('sha256', secret).update(`appeal:${userId}.${expiry}`).digest('base64url');
  const given = Buffer.from(signature);
  const wanted = Buffer.from(expected);
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) return null;
  if (!/^\d+$/.test(expiry) || Number(expiry) * 1000 < nowMs) return null;
  return userId;
}
