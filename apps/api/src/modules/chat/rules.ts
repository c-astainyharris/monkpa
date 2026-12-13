/**
 * In-app chat rules (feature.messaging), kept pure for unit tests.
 *
 * Spec: "In-app messaging is built and switched off (feature.messaging); when on, every chat is
 * tied to one listing and kept 24 months for disputes." "Turn on when moderators can review
 * reported messages within 12 hours." "The seeker's own number is never shown to the lister by
 * MonKpa."
 */
import { hasScamPhrase } from '../listings/rules.js';

export const MESSAGE_MAX = 2000;
export const RETENTION_MONTHS = 24;
export const REVIEW_HOURS = 12;

export const MESSAGE_REPORT_REASONS = {
  scam: 'Asking for money or a scam',
  harassment: 'Rude, threatening or harassing',
  spam: 'Spam or advertising',
  other: 'Something else',
} as const;
export type MessageReportReason = keyof typeof MESSAGE_REPORT_REASONS;

/** Trims, keeps at most two blank lines in a row, and refuses empty text. */
export function cleanBody(raw: string): string | null {
  const text = raw.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/\n{3,}/g, '\n\n').trim();
  return text ? text.slice(0, MESSAGE_MAX) : null;
}

/** Scam wording in a message (the same phrases as listings): delivered, with a warning, and sent to moderators. */
export const looksLikeScam = (body: string) => hasScamPhrase(body);

export type Side = 'seeker' | 'lister';
export function sideOf(conversation: { seekerId: string; listerId: string }, userId: string): Side | null {
  if (conversation.seekerId === userId) return 'seeker';
  if (conversation.listerId === userId) return 'lister';
  return null;
}

/** When a reported message must be decided (12 hours after the report). */
export const reviewDueAt = (reportedAt: Date) => new Date(reportedAt.getTime() + REVIEW_HOURS * 3_600_000);

/** Messages older than this are deleted by the daily retention job. */
export function retentionCutoff(now = new Date()): Date {
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - RETENTION_MONTHS);
  return cutoff;
}

/** A short preview for the inbox and notifications. */
export function preview(body: string, max = 80): string {
  const line = body.replace(/\s+/g, ' ').trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}
