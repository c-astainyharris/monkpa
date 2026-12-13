import { randomUUID } from 'node:crypto';
import { Router, type Response } from 'express';
import { onBehalfOf } from '../agents/routes.js';
import { ListingStatus, Prisma, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { notify } from '../notify/service.js';
import { latestRate, rateFreshness } from '../search/rates.js';
import { sendProblem } from '../../middleware/problem.js';
import { actorOf, requireRole } from '../../middleware/auth.js';
import { asyncRoute, isUuid, num, text } from '../../lib/http.js';
import { getBooleanSetting, getNumberSetting } from '../../settings.js';
import { thumbUrl } from '../media/media.js';
import { fieldValue, parseFields } from '../listings/fields.js';
import { recordStatus } from '../listings/routes.js';
import { confirmedDates, windowsFor } from '../availability/freshness.js';
import { notifyReporters, resolveCases } from '../cases/service.js';
import { APPROVE_REASONS, REJECT_REASONS, currentBadge, riskScore, startOfUtcDay } from './rules.js';

const DAY_MS = 86_400_000;
/** Staff who may decide listings: the super admin at launch; admin and moderator once hired. */
const STAFF = ['super_admin', 'admin', 'moderator'];
const QUEUES: ListingStatus[] = [ListingStatus.pending, ListingStatus.queued, ListingStatus.suspended];

const decisionSchema = z
  .object({
    reasonCode: z.string().min(1).max(60),
    note: z.string().trim().max(1000).optional(),
  })
  .strict();

const listingSummary = {
  id: true,
  title: true,
  status: true,
  priceAmountMinor: true,
  currency: true,
  pricePeriod: true,
  riskFlags: true,
  verificationLevel: true,
  createdAt: true,
  updatedAt: true,
  category: { select: { key: true, label: true } },
  county: { select: { name: true } },
  district: { select: { name: true } },
  community: { select: { name: true } },
  owner: { select: { id: true, phoneE164: true, createdAt: true, profile: { select: { displayName: true } } } },
  media: { where: { kind: 'photo' as const }, orderBy: { sortOrder: 'asc' as const }, select: { secureUrl: true } },
  _count: { select: { reports: true } },
} satisfies Prisma.ListingSelect;

/**
 * Move queued listings into review, oldest first, as today's cap allows (spec: "queued →
 * pending, System, next day, oldest first"). Only listings queued before today move.
 */
export async function promoteQueued(prisma: PrismaClient, now = new Date()): Promise<number> {
  const dailyCap = await getNumberSetting(prisma, 'listing.new_per_day_cap');
  const today = startOfUtcDay(now);
  const entered = await prisma.listingStatusHistory.count({
    where: { toStatus: ListingStatus.pending, fromStatus: { in: [ListingStatus.draft, ListingStatus.queued] }, occurredAt: { gte: today } },
  });
  const room = dailyCap - entered;
  if (room <= 0) return 0;
  const waiting = await prisma.listing.findMany({
    where: { status: ListingStatus.queued, deletedAt: null, updatedAt: { lt: today } },
    orderBy: { updatedAt: 'asc' },
    take: room,
    select: { id: true },
  });
  let moved = 0;
  for (const { id } of waiting) {
    const done = await prisma.$transaction(async (tx) => {
      const result = await tx.listing.updateMany({ where: { id, status: ListingStatus.queued }, data: { status: ListingStatus.pending, version: { increment: 1 } } });
      if (result.count !== 1) return false;
      await recordStatus(tx, { listingId: id, fromStatus: ListingStatus.queued, toStatus: ListingStatus.pending, actorId: null, reasonCode: 'queue.next_day', requestId: randomUUID() });
      return true;
    });
    if (done) moved += 1;
  }
  return moved;
}

export function startModerationJobs(prisma: PrismaClient) {
  const run = () => promoteQueued(prisma).catch((error) => console.error('[jobs] queue promotion failed', error));
  // Redis/BullMQ takes over scheduled jobs in production; this keeps a single process correct.
  setTimeout(run, 5_000).unref();
  setInterval(run, 60 * 60 * 1000).unref();
}

/** REQ-MOD-001: the review queue and decisions, for the super admin (and admin/moderator). */
export function moderationRoutes(prisma: PrismaClient) {
  const router = Router();
  const staff = requireRole(prisma, ...STAFF);
  const requestIdOf = (res: Response) => String(res.locals.requestId ?? randomUUID());

  router.get(
    '/admin/reason-codes',
    ...staff,
    (_req, res) => {
      res.json({
        approve: Object.entries(APPROVE_REASONS).map(([code, label]) => ({ code, label })),
        reject: Object.entries(REJECT_REASONS).map(([code, label]) => ({ code, label })),
      });
    },
  );

  // Platform overview figures for the admin home (admin_overview_queue mockup).
  router.get(
    '/admin/overview',
    ...staff,
    asyncRoute(async (_req, res) => {
      const now = new Date();
      const [users, byStatus, verified, certified, openReports, scamCases, confirmationsDue, submittedToday, reviewAll] = await Promise.all([
        prisma.user.count({ where: { status: { not: 'deleted' } } }),
        prisma.listing.groupBy({ by: ['status'], where: { deletedAt: null }, _count: { _all: true } }),
        prisma.listing.count({ where: { deletedAt: null, verificationLevel: 'verified', status: { in: [ListingStatus.active, ListingStatus.needs_confirmation] } } }),
        prisma.listing.count({ where: { deletedAt: null, verificationLevel: 'certified', status: { in: [ListingStatus.active, ListingStatus.needs_confirmation] } } }),
        prisma.report.count({ where: { openKey: { not: null } } }),
        prisma.moderationCase.count({ where: { status: { in: ['open', 'claimed'] }, priority: 'high' } }),
        prisma.listing.count({ where: { deletedAt: null, status: { in: [ListingStatus.active, ListingStatus.needs_confirmation] }, confirmDueAt: { lte: now } } }),
        prisma.listingStatusHistory.count({ where: { reasonCode: 'submitted', occurredAt: { gte: startOfUtcDay(now) } } }),
        getBooleanSetting(prisma, 'moderation.review_all'),
      ]);
      const count = (status: ListingStatus) => byStatus.find((row) => row.status === status)?._count._all ?? 0;
      // REQ-CUR-001: warn when no USD/LRD rate was set in the last 7 days.
      const rate = await latestRate(prisma, now);
      res.json({
        reviewAll,
        rate: rate ? { rate: rate.rate, source: rate.source, effectiveAt: rate.effectiveAt, ...rateFreshness(rate, now) } : { rate: null, source: null, effectiveAt: null, ...rateFreshness(null, now) },
        metrics: {
          users,
          listings: byStatus.reduce((sum, row) => sum + row._count._all, 0),
          active: count(ListingStatus.active) + count(ListingStatus.needs_confirmation),
          pending: count(ListingStatus.pending),
          queued: count(ListingStatus.queued),
          suspended: count(ListingStatus.suspended),
          rejected: count(ListingStatus.rejected),
          verified,
          certified,
          openReports,
          scamAlerts: scamCases,
          confirmationsDue,
          submittedToday,
        },
      });
    }),
  );

  // Pending listings, highest risk first, then the longest waiting.
  router.get(
    '/admin/moderation/queue',
    ...staff,
    asyncRoute(async (req, res) => {
      const requested = text(req.query.status) as ListingStatus;
      const status = QUEUES.includes(requested) ? requested : ListingStatus.pending;
      const rows = await prisma.listing.findMany({ where: { status, deletedAt: null }, select: listingSummary, orderBy: { updatedAt: 'asc' }, take: 200 });
      const entered = await prisma.listingStatusHistory.findMany({
        where: { listingId: { in: rows.map((row) => row.id) }, toStatus: status },
        orderBy: { occurredAt: 'desc' },
        select: { listingId: true, occurredAt: true, reasonCode: true },
      });
      const openReports = await prisma.report.groupBy({
        by: ['listingId'],
        where: { listingId: { in: rows.map((row) => row.id) }, openKey: { not: null } },
        _count: { _all: true },
      });
      const behalf = await onBehalfOf(prisma, rows.map((row) => row.id));
      const items = rows
        .map((row) => {
          const since = entered.find((item) => item.listingId === row.id);
          const reports = openReports.find((item) => item.listingId === row.id)?._count._all ?? 0;
          return {
            id: row.id,
            title: row.title,
            status: row.status,
            category: row.category,
            place: [row.community?.name, row.district?.name, row.county.name].filter(Boolean).join(', '),
            priceAmountMinor: row.priceAmountMinor.toString(),
            currency: row.currency,
            pricePeriod: row.pricePeriod,
            lister: {
              id: row.owner.id,
              name: row.owner.profile?.displayName ?? null,
              phone: row.owner.phoneE164,
              memberSince: row.owner.createdAt.toISOString(),
            },
            photos: row.media.length,
            coverUrl: thumbUrl(row.media[0]?.secureUrl),
            riskFlags: Array.isArray(row.riskFlags) ? row.riskFlags : [],
            openReports: reports,
            risk: riskScore(row.riskFlags, reports),
            waitingSince: (since?.occurredAt ?? row.updatedAt).toISOString(),
            reason: since?.reasonCode ?? null,
            onBehalf: behalf.get(row.id) ?? null,
          };
        })
        .sort((a, b) => b.risk - a.risk || a.waitingSince.localeCompare(b.waitingSince));
      res.json({ status, items });
    }),
  );

  // Everything the reviewer needs on one listing, including the lister's number.
  router.get(
    '/admin/listings/:id',
    ...staff,
    asyncRoute(async (req, res) => {
      const id = String(req.params.id);
      if (!isUuid(id)) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      const listing = await prisma.listing.findFirst({
        where: { id: id.toLowerCase() },
        include: {
          category: true,
          county: { select: { name: true } },
          district: { select: { name: true } },
          community: { select: { name: true } },
          media: { orderBy: { sortOrder: 'asc' } },
          owner: { select: { id: true, phoneE164: true, phoneVerifiedAt: true, createdAt: true, profile: { select: { displayName: true, whatsappE164: true } } } },
          statusHistory: { orderBy: { occurredAt: 'desc' }, take: 20, select: { fromStatus: true, toStatus: true, reasonCode: true, note: true, occurredAt: true, actorId: true } },
          reports: { orderBy: { createdAt: 'desc' }, take: 20, select: { id: true, reason: true, note: true, createdAt: true, openKey: true } },
        },
      });
      if (!listing) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      const otherListings = await prisma.listing.count({ where: { ownerId: listing.ownerId, id: { not: listing.id }, deletedAt: null } });
      const behalf = await onBehalfOf(prisma, [listing.id]);
      const fields = parseFields(listing.category.fields);
      res.json({
        item: {
          id: listing.id,
          title: listing.title,
          description: listing.description,
          status: listing.status,
          version: listing.version,
          category: { key: listing.category.key, label: listing.category.label },
          place: { community: listing.community?.name ?? null, district: listing.district?.name ?? null, county: listing.county.name },
          lat: num(listing.lat),
          lng: num(listing.lng),
          priceAmountMinor: listing.priceAmountMinor.toString(),
          currency: listing.currency,
          pricePeriod: listing.pricePeriod,
          details: fields.map((field) => ({ key: field.key, label: field.label, value: fieldValue(listing as unknown as Record<string, unknown>, field.key) ?? null, options: field.options ?? null })),
          media: listing.media.map((row) => ({ id: row.id, kind: row.kind, url: row.secureUrl, thumbUrl: row.kind === 'photo' ? thumbUrl(row.secureUrl) : null, phash: row.phash })),
          riskFlags: Array.isArray(listing.riskFlags) ? listing.riskFlags : [],
          lister: {
            id: listing.owner.id,
            name: listing.owner.profile?.displayName ?? null,
            phone: listing.owner.phoneE164,
            whatsapp: listing.owner.profile?.whatsappE164 ?? null,
            phoneConfirmed: Boolean(listing.owner.phoneVerifiedAt),
            memberSince: listing.owner.createdAt.toISOString(),
            otherListings,
          },
          history: listing.statusHistory.map((row) => ({ ...row, occurredAt: row.occurredAt.toISOString() })),
          reports: listing.reports.map((row) => ({ id: row.id, reason: row.reason, note: row.note, createdAt: row.createdAt.toISOString(), open: Boolean(row.openKey) })),
          onBehalf: behalf.get(listing.id) ?? null,
        },
      });
    }),
  );

  type Decision = 'approve' | 'reject';

  /**
   * One decision: status, status history and audit row in one transaction (REQ-MOD-001).
   * Pending/queued: approve → active, reject → rejected. Suspended (scam report): approve
   * clears it back to active, reject removes it (closed) for fraud.
   */
  async function decide(res: Response, id: string, actorId: string, decision: Decision, body: z.infer<typeof decisionSchema>) {
    const reasons = decision === 'approve' ? APPROVE_REASONS : REJECT_REASONS;
    if (!(body.reasonCode in reasons)) {
      return sendProblem(res, 422, 'validation_failed', 'Choose a reason code for this decision.', {
        errors: [{ field: 'reasonCode', code: 'reason.required', message: `Use one of: ${Object.keys(reasons).join(', ')}.` }],
      });
    }
    if (body.reasonCode === 'other' && !body.note) {
      return sendProblem(res, 422, 'validation_failed', 'Explain the reason in the note.', {
        errors: [{ field: 'note', code: 'note.required', message: 'A note is required when the reason is "other".' }],
      });
    }
    if (!isUuid(id)) return sendProblem(res, 404, 'not_found', 'Listing not found.');
    const listing = await prisma.listing.findFirst({ where: { id: id.toLowerCase(), deletedAt: null }, include: { category: true } });
    if (!listing) return sendProblem(res, 404, 'not_found', 'Listing not found.');
    if (!QUEUES.includes(listing.status)) {
      return sendProblem(res, 409, 'invalid_transition', `A ${listing.status} listing is not waiting for a decision.`);
    }
    // Field agents: a listing made for an owner goes live only after the owner confirms by SMS link.
    if (decision === 'approve') {
      const consent = await prisma.listingConsent.findUnique({ where: { listingId: listing.id }, select: { answer: true } });
      if (consent && consent.answer !== 'confirmed') {
        return sendProblem(res, 409, 'owner.unconfirmed', 'The owner has not confirmed this listing yet. It can be approved once they tap the link in their SMS.');
      }
    }

    const now = new Date();
    const fromStatus = listing.status;
    let toStatus: ListingStatus;
    const data: Prisma.ListingUncheckedUpdateManyInput = { version: { increment: 1 } };
    if (decision === 'approve') {
      toStatus = ListingStatus.active;
      const verifications = await prisma.verification.findMany({ where: { listingId: listing.id, status: 'approved' }, select: { level: true, expiresAt: true } });
      Object.assign(data, {
        status: toStatus,
        publishedAt: listing.publishedAt ?? now,
        ...confirmedDates(windowsFor(listing.category, listing.dealType), now),
        // A badge suspended by a material edit comes back if its check is still valid.
        verificationLevel: currentBadge(verifications, now),
      });
    } else if (fromStatus === ListingStatus.suspended) {
      toStatus = ListingStatus.closed;
      Object.assign(data, { status: toStatus, closedReason: 'removed', verificationLevel: 'none' });
    } else {
      toStatus = ListingStatus.rejected;
      Object.assign(data, { status: toStatus });
    }

    const requestId = requestIdOf(res);
    const done = await prisma.$transaction(async (tx) => {
      // Two reviewers on the same listing: exactly one decision wins.
      const moved = await tx.listing.updateMany({ where: { id: listing.id, status: fromStatus, version: listing.version }, data });
      if (moved.count !== 1) return null;
      await recordStatus(tx, { listingId: listing.id, fromStatus, toStatus, actorId, reasonCode: body.reasonCode, note: body.note ?? null, requestId });
      await tx.auditLog.create({
        data: {
          actorId,
          action: `listing.${decision}`,
          entityType: 'Listing',
          entityId: listing.id,
          before: { status: fromStatus, verificationLevel: listing.verificationLevel },
          after: { status: toStatus, verificationLevel: (data.verificationLevel as string | undefined) ?? listing.verificationLevel },
          reason: body.reasonCode,
          note: body.note ?? null,
          requestId,
        },
      });
      // A decision closes the listing's open report case: approving clears the reports,
      // removing a held listing upholds them, rejecting a new listing upholds them too.
      const outcome = decision === 'approve' ? 'not_upheld' : 'upheld';
      const closed = await resolveCases(tx, { listingId: listing.id, outcome, actorId, now });
      return { outcome, reporterIds: closed.reporterIds };
    });
    if (done) await notifyReporters(prisma, { reporterIds: done.reporterIds, listingId: listing.id, outcome: done.outcome, now });
    if (!done) return sendProblem(res, 409, 'conflict', 'Someone else decided this listing first. Reload the queue.');
    // REQ-NOT-001: tell the owner (push and email; the listing page also shows it).
    const title = listing.title.length > 40 ? `${listing.title.slice(0, 39)}…` : listing.title;
    const reasonText = (reasons as Record<string, string>)[body.reasonCode] ?? body.reasonCode;
    await notify(prisma, {
      userId: listing.ownerId,
      template: 'listing.decision',
      data: {
        approved: String(toStatus === ListingStatus.active),
        text:
          toStatus === ListingStatus.active
            ? `MonKpa: "${title}" is live. Confirm it is still free every ${listing.category.confirmDays} days to keep it in search.`
            : toStatus === ListingStatus.closed
              ? `MonKpa removed "${title}" after a report: ${reasonText}. You can appeal within 14 days from My listings.`
              : `MonKpa could not publish "${title}": ${reasonText}.${body.note ? ` ${body.note}` : ''} Edit it and send it again.`,
        url: toStatus === ListingStatus.active ? `/listing/${listing.id}` : '/my-listings',
      },
      dedupeKey: `listing.decision:${listing.id}:${listing.version + 1}`,
      now,
    });
    res.json({ id: listing.id, status: toStatus });
  }

  router.post(
    '/admin/listings/:id/approve',
    ...staff,
    asyncRoute(async (req, res) => decide(res, String(req.params.id), actorOf(res.locals).userId, 'approve', decisionSchema.parse(req.body ?? {}))),
  );
  router.post(
    '/admin/listings/:id/reject',
    ...staff,
    asyncRoute(async (req, res) => decide(res, String(req.params.id), actorOf(res.locals).userId, 'reject', decisionSchema.parse(req.body ?? {}))),
  );

  return router;
}
