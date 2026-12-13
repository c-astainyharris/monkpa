/** Dispute rules (feature.disputes), kept pure for unit tests. */

export const DISPUTE_REASONS: Record<string, string> = {
  no_show: 'The other side did not show up',
  not_as_listed: 'The place was not as listed',
  refund_not_received: 'A refund did not arrive',
  cancelled_unfairly: 'Cancelled without a good reason',
  overcharged: 'Charged more than agreed',
  other: 'Something else',
};
export const WANTS = ['refund', 'partial_refund', 'other'] as const;
export const OUTCOMES = ['refund', 'no_refund', 'settled_outside'] as const;

/** The other side has 72 hours to answer; staff decide within 5 days of opening. */
export const RESPOND_HOURS = 72;
export const DECIDE_DAYS = 5;
/** Disputes can be opened up to 30 days after the stay or payment. */
export const OPEN_WINDOW_DAYS = 30;

export function withinWindow(anchor: Date, now: Date): boolean {
  return now.getTime() - anchor.getTime() <= OPEN_WINDOW_DAYS * 86_400_000;
}

/** Who is who in a booking or payment, or null when the user is neither side. */
export function sides(userId: string, parties: { a: string; b: string }): { me: 'a' | 'b'; other: string } | null {
  if (userId === parties.a) return { me: 'a', other: parties.b };
  if (userId === parties.b) return { me: 'b', other: parties.a };
  return null;
}
