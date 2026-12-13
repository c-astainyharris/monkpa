import { createHash, randomBytes } from 'node:crypto';
import { ListingStatus } from '@prisma/client';

/**
 * Pure freshness rules for REQ-AVL-001, kept apart from the database so they can be unit-tested.
 * The windows come from the spec's "Freshness rules" table (Overview tab).
 */

export const DAY_MS = 86_400_000;

export type Windows = { confirmDays: number; hideDays: number; expireDays: number };

/** "House, land or shop for sale": confirm every 30 days, hidden after 45, expires after 90. */
export const SALE_WINDOWS: Windows = { confirmDays: 30, hideDays: 45, expireDays: 90 };

/** The category's windows, or the sale windows when the listing is for sale. */
export function windowsFor(category: Windows, dealType?: string | null): Windows {
  return dealType === 'sale' ? SALE_WINDOWS : { confirmDays: category.confirmDays, hideDays: category.hideDays, expireDays: category.expireDays };
}

/** Dates stored on a listing when it is confirmed (or approved) at `at`. */
export function confirmedDates(windows: Windows, at: Date) {
  return {
    lastConfirmedAt: at,
    confirmDueAt: new Date(at.getTime() + windows.confirmDays * DAY_MS),
    expiresAt: new Date(at.getTime() + windows.expireDays * DAY_MS),
  };
}

/** Statuses the hourly job looks after. */
export const FRESHNESS_STATUSES: ListingStatus[] = [ListingStatus.active, ListingStatus.needs_confirmation, ListingStatus.hidden];

export type Step = { from: ListingStatus; to: ListingStatus; reasonCode: string };

/**
 * The status changes due for a listing last confirmed at `lastConfirmedAt`, in order. The spec's
 * transitions are active → needs_confirmation → hidden → expired; if the job missed some runs,
 * every step is still recorded so the history stays a valid path.
 */
export function freshnessSteps(status: ListingStatus, lastConfirmedAt: Date, windows: Windows, now: Date): Step[] {
  const age = now.getTime() - lastConfirmedAt.getTime();
  let target: ListingStatus | null = null;
  if (age >= windows.expireDays * DAY_MS) target = ListingStatus.expired;
  else if (age >= windows.hideDays * DAY_MS) target = ListingStatus.hidden;
  else if (age >= windows.confirmDays * DAY_MS) target = ListingStatus.needs_confirmation;
  if (!target) return [];

  const path: Array<[ListingStatus, ListingStatus, string]> = [
    [ListingStatus.active, ListingStatus.needs_confirmation, 'freshness.confirm_overdue'],
    [ListingStatus.needs_confirmation, ListingStatus.hidden, 'freshness.hidden'],
    [ListingStatus.hidden, ListingStatus.expired, 'freshness.expired'],
  ];
  const order: ListingStatus[] = [ListingStatus.active, ListingStatus.needs_confirmation, ListingStatus.hidden, ListingStatus.expired];
  const from = order.indexOf(status);
  const to = order.indexOf(target);
  if (from < 0 || to <= from) return [];
  return path.slice(from, to).map(([a, b, reasonCode]) => ({ from: a, to: b, reasonCode }));
}

/** Hours after which a confirm link stops working (spec: 72 hours). */
export const CONFIRM_TOKEN_HOURS = 72;

/** REQ-NOT-001: the last reminder (the only one that may go by SMS) comes 2 days before the listing leaves search. */
export const LAST_REMINDER_MS = 2 * DAY_MS;

/** Spec: one "is it still free?" request per listing per user per 24 hours. */
export const REQUEST_WINDOW_MS = DAY_MS;

/** Spec: two "Already rented" reports in 72 hours with no owner reply. */
export const ALREADY_RENTED_REPORTS = 2;
export const ALREADY_RENTED_WINDOW_MS = 72 * 60 * 60 * 1000;

/** A new link token: 128 random bits for the URL, and the SHA-256 hash that is stored. */
export function newConfirmToken(): { token: string; hash: string } {
  const token = randomBytes(16).toString('base64url');
  return { token, hash: hashConfirmToken(token) };
}

export const hashConfirmToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** 16 bytes in base64url are 22 characters. */
export const isConfirmToken = (value: string) => /^[A-Za-z0-9_-]{22}$/.test(value);

/** The SMS text, short enough for one segment with the link. */
export const confirmMessage = (title: string, url: string) => {
  const short = title.length > 40 ? `${title.slice(0, 39)}…` : title;
  return `MonKpa: is "${short}" still free? Tap to answer, no sign-in needed: ${url}`;
};
