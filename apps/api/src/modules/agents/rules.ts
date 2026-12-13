/**
 * Field-agent rules, kept pure for unit tests.
 *
 * Spec: "Field agent: list a room for an owner with consent; record site visits." User journey:
 * "Agent visits a compound with a 'Room for rent' sign › records consent › lists the room on the
 * owner's behalf › the owner gets an SMS to confirm." Admin console: "Field agents: assign
 * communities, see listings created on owners' behalf."
 */

const HOUR_MS = 3_600_000;

/** How the agent got the owner's agreement. */
export const CONSENT_METHODS = {
  in_person: 'In person, at the property',
  phone_call: 'On a phone call',
  written: 'Written or signed note',
} as const;
export type ConsentMethod = keyof typeof CONSENT_METHODS;

/** The owner's confirmation link lasts 7 days; the agent may send it again once an hour, 5 times in all. */
export const CONFIRM_LINK_DAYS = 7;
export const RESEND_GAP_MS = HOUR_MS;
export const MAX_SENDS = 5;

/** Roles that may grant or lose a staff role on the Users screen (super admin only grants). */
export const GRANTABLE_ROLES = ['field_agent', 'moderator', 'admin', 'bulk_uploader'] as const;

export type Confirmation = 'waiting' | 'confirmed' | 'declined' | 'expired';

export function confirmationState(row: { answer: string | null; tokenExpiresAt: Date | null }, now = new Date()): Confirmation {
  if (row.answer === 'confirmed' || row.answer === 'declined') return row.answer;
  return row.tokenExpiresAt && row.tokenExpiresAt < now ? 'expired' : 'waiting';
}

/** Whether the agent may send the owner a new link now, and if not, why and for how long. */
export function resendCheck(
  row: { answer: string | null; sends: number; lastSentAt: Date | null },
  now = new Date(),
): { ok: true } | { ok: false; code: 'answered' | 'too_many' | 'too_soon'; retryAfterSeconds?: number } {
  if (row.answer) return { ok: false, code: 'answered' };
  if (row.sends >= MAX_SENDS) return { ok: false, code: 'too_many' };
  if (row.lastSentAt && now.getTime() - row.lastSentAt.getTime() < RESEND_GAP_MS) {
    return { ok: false, code: 'too_soon', retryAfterSeconds: Math.ceil((RESEND_GAP_MS - (now.getTime() - row.lastSentAt.getTime())) / 1000) };
  }
  return { ok: true };
}

/**
 * Field agents work only in the communities assigned to them; the super admin and admins are not
 * limited (they can list or visit anywhere).
 */
export function mayWorkIn(roles: string[], assigned: string[], communityId: string | null | undefined): boolean {
  if (roles.includes('super_admin') || roles.includes('admin')) return true;
  return Boolean(communityId && assigned.includes(communityId));
}

/** The SMS to the owner (kept short: one SMS where possible). */
export function ownerConfirmText(agentName: string, title: string, url: string): string {
  const short = title.length > 32 ? `${title.slice(0, 31)}…` : title;
  return `MonKpa: ${agentName.split(' ')[0]} listed "${short}" for you. Is it right? Tap to confirm or say no: ${url}`;
}
