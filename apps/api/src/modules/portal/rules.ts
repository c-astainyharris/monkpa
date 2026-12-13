/** Agent portal rules (feature.agent_portal), kept pure for unit tests. */
import { createHash } from 'node:crypto';

/**
 * A stable label for a seeker, per agent: the same person shows as the same "Seeker 4F2A"
 * across leads, but MonKpa never shows the seeker's number (spec: "The seeker's own number is
 * never shown to the lister by MonKpa").
 */
export function seekerLabel(agentId: string, seekerId: string): string {
  return `Seeker ${createHash('sha256').update(`${agentId}:${seekerId}`).digest('hex').slice(0, 4).toUpperCase()}`;
}

export const LEAD_KINDS: Record<string, string> = {
  reveal: 'Saw the number',
  call_tap: 'Tapped Call',
  whatsapp_tap: 'Tapped WhatsApp',
  message: 'Sent a chat message',
  availability: 'Asked if still available',
  booking: 'Asked to book',
};

/** One CSV cell, quoted when needed, with formula characters neutralised. */
export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Live-listing cap: approved agents get the agent cap while the portal is on. */
export function listingCapFor(base: number, agentCap: number, approvedAgent: boolean, portalOn: boolean): number {
  return approvedAgent && portalOn ? Math.max(base, agentCap) : base;
}
