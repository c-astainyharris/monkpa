/** Closing a report case: shared by the Reports screen and by listing decisions on held listings. */
import { ListingStatus, type Prisma, type PrismaClient } from '@prisma/client';
import { notify } from '../notify/service.js';

type Tx = Prisma.TransactionClient;

const OUTCOME_TEXT: Record<string, string> = {
  upheld: 'Thank you. We checked the listing you reported and removed it.',
  lister_warned: 'Thank you. We checked the listing you reported and asked the owner to correct it.',
  not_upheld: 'Thank you. We checked the listing you reported and found no problem, so it stays up.',
};

/**
 * Resolves every open case on a listing and the reports in it, with the outcome. Returns the
 * reporters to tell (each once).
 */
export async function resolveCases(
  tx: Tx,
  input: { listingId: string; outcome: string; actorId: string | null; now?: Date },
): Promise<{ caseIds: string[]; reporterIds: string[] }> {
  const now = input.now ?? new Date();
  const cases = await tx.moderationCase.findMany({
    where: { listingId: input.listingId, status: { in: ['open', 'claimed'] } },
    select: { id: true },
  });
  const caseIds = cases.map((row) => row.id);
  if (!caseIds.length) return { caseIds, reporterIds: [] };
  await tx.moderationCase.updateMany({
    where: { id: { in: caseIds } },
    data: { status: 'resolved', outcome: input.outcome, resolvedAt: now, resolvedBy: input.actorId, claimedBy: null, claimedUntil: null },
  });
  const reports = await tx.report.findMany({ where: { OR: [{ caseId: { in: caseIds } }, { listingId: input.listingId, openKey: { not: null } }] }, select: { id: true, reporterId: true, outcome: true } });
  const open = reports.filter((row) => !row.outcome);
  if (open.length) {
    await tx.report.updateMany({ where: { id: { in: open.map((row) => row.id) } }, data: { openKey: null, outcome: input.outcome, resolvedAt: now } });
  }
  return { caseIds, reporterIds: [...new Set(open.map((row) => row.reporterId))] };
}

/** Tells each reporter what came of their report (push and email; never SMS). */
export async function notifyReporters(prisma: PrismaClient, input: { reporterIds: string[]; listingId: string; outcome: string; now?: Date }) {
  const text = OUTCOME_TEXT[input.outcome];
  if (!text) return;
  for (const userId of input.reporterIds) {
    await notify(prisma, {
      userId,
      template: 'report.outcome',
      data: { text, url: '/contacts' },
      dedupeKey: `report.outcome:${input.listingId}:${userId}:${input.outcome}`,
      now: input.now,
    });
  }
}

export const LIVE_STATUSES: ListingStatus[] = [ListingStatus.active, ListingStatus.needs_confirmation, ListingStatus.hidden];

/** Suspensions a report decision may undo (not those from a suspended account). */
export const REPORT_HOLDS = ['report.scam.auto_hide', 'case.hold'];

/**
 * The status a held listing returns to when its report is not upheld: where it was before the
 * hold, if that was live; otherwise active. Null when the hold came from somewhere else (for
 * example the owner's account was suspended), which a report decision must not undo.
 */
export async function statusBeforeHold(tx: Tx | PrismaClient, listingId: string): Promise<ListingStatus | null> {
  const hold = await tx.listingStatusHistory.findFirst({
    where: { listingId, toStatus: ListingStatus.suspended },
    orderBy: { occurredAt: 'desc' },
    select: { fromStatus: true, reasonCode: true },
  });
  if (!hold || !REPORT_HOLDS.includes(hold.reasonCode ?? '')) return null;
  return hold.fromStatus && LIVE_STATUSES.includes(hold.fromStatus) ? hold.fromStatus : ListingStatus.active;
}
