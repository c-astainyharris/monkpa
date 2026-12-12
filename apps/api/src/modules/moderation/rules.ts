/** REQ-MOD-001 decision rules, kept pure for unit tests. */

/** Reason codes for staff decisions; every decision needs one. */
export const APPROVE_REASONS = {
  checks_passed: 'Photos and details match the guidelines',
  cleared_after_report: 'Report checked; listing is genuine',
} as const;

export const REJECT_REASONS = {
  photos_unclear: 'Photos are unclear or not of this place',
  ai_generated_photos: 'Photos are AI-generated or edited with AI',
  wrong_category: 'Listed in the wrong category',
  incomplete_details: 'Details are missing or wrong',
  contact_in_text: 'Phone number or link in the text or photos',
  duplicate: 'Duplicate of another listing',
  outside_area: 'Location or pin is wrong',
  suspected_scam: 'Signs of a scam',
  removed_for_fraud: 'Removed for fraud after a report',
  other: 'Other (explain in the note)',
} as const;

export type ApproveReason = keyof typeof APPROVE_REASONS;
export type RejectReason = keyof typeof REJECT_REASONS;

/** Risk flags raise a listing up the queue ("newest risk first"). */
const FLAG_WEIGHT: Record<string, number> = { duplicate_image: 3, scam_phrase: 2 };

export function riskScore(flags: unknown, openReports = 0): number {
  const list = Array.isArray(flags) ? flags.filter((flag): flag is string => typeof flag === 'string') : [];
  return list.reduce((sum, flag) => sum + (FLAG_WEIGHT[flag] ?? 1), 0) + openReports * 2;
}

/** The highest badge level still backed by an approved, unexpired verification. */
export function currentBadge(verifications: Array<{ level: string; expiresAt: Date | null }>, now = new Date()): 'none' | 'verified' | 'certified' {
  const live = verifications.filter((item) => !item.expiresAt || item.expiresAt > now);
  if (live.some((item) => item.level === 'certified')) return 'certified';
  if (live.some((item) => item.level === 'verified')) return 'verified';
  return 'none';
}

/** Start of today in UTC, when the daily review cap resets. */
export function startOfUtcDay(now = new Date()): Date {
  const day = new Date(now);
  day.setUTCHours(0, 0, 0, 0);
  return day;
}
