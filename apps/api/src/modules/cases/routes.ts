/**
 * Reports and cases (spec admin console: "claim a case, see the listing's history, act, notify
 * the reporter"; API: POST /admin/moderation/cases/{id}/actions, reason code required).
 *
 * A report opens or joins the listing's case (REQ-RPT-001). A reviewer claims the case for 30
 * minutes so two people do not act on it at once, then dismisses it, holds the listing, removes
 * it, or warns the owner. Each step writes a ModerationAction, the listing's status history when
 * the status changes, and an audit row, in one transaction. Reporters hear the outcome; the owner
 * hears a removal or warning with the reason and the 14-day appeal window.
 */
import { randomUUID } from 'node:crypto';
import { Router, type Response } from 'express';
import { ListingStatus, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { sendProblem } from '../../middleware/problem.js';
import { actorOf, requireRole } from '../../middleware/auth.js';
import { asyncRoute, isUuid, text } from '../../lib/http.js';
import { thumbUrl } from '../media/media.js';
import { notify } from '../notify/service.js';
import { recordStatus } from '../listings/routes.js';
import { ACTION_OUTCOME, APPEAL_DAYS, CASE_ACTIONS, CLAIM_MS, appealDeadline, caseDueAt, claimedByOther, reasonLabel, type CaseAction } from './rules.js';
import { LIVE_STATUSES, notifyReporters, resolveCases, statusBeforeHold } from './service.js';

export const CASE_STAFF = ['super_admin', 'admin', 'moderator'];

const actionSchema = z
  .object({
    action: z.enum(['dismiss', 'hold', 'remove', 'warn']),
    reasonCode: z.string().min(1).max(60),
    note: z.string().trim().max(1000).optional(),
  })
  .strict();

const shortTitle = (title: string) => (title.length > 40 ? `${title.slice(0, 39)}…` : title);
const nameOf = (user: { profile: { displayName: string | null } | null } | null) => user?.profile?.displayName ?? null;

export function caseRoutes(prisma: PrismaClient) {
  const router = Router();
  const staff = requireRole(prisma, ...CASE_STAFF);
  const requestIdOf = (res: Response) => String(res.locals.requestId ?? randomUUID());

  router.get('/admin/cases/reasons', ...staff, (_req, res) => {
    res.json({
      actions: Object.fromEntries(Object.entries(CASE_ACTIONS).map(([action, reasons]) => [action, Object.entries(reasons).map(([code, label]) => ({ code, label }))])),
    });
  });

  // The case queue: open cases, high priority first, then the one due soonest. Or recent resolved ones.
  router.get(
    '/admin/cases',
    ...staff,
    asyncRoute(async (req, res) => {
      const resolved = text(req.query.status) === 'resolved';
      const rows = await prisma.moderationCase.findMany({
        where: resolved ? { status: 'resolved' } : { status: { in: ['open', 'claimed'] } },
        orderBy: resolved ? { resolvedAt: 'desc' } : { createdAt: 'asc' },
        take: resolved ? 100 : 300,
      });
      const listingIds = [...new Set(rows.map((row) => row.listingId))];
      const [listings, reports, claimers] = await Promise.all([
        prisma.listing.findMany({
          where: { id: { in: listingIds } },
          select: {
            id: true,
            title: true,
            status: true,
            county: { select: { name: true } },
            community: { select: { name: true } },
            media: { where: { kind: 'photo' }, orderBy: { sortOrder: 'asc' }, take: 1, select: { secureUrl: true } },
            owner: { select: { id: true, phoneE164: true, status: true, profile: { select: { displayName: true } } } },
          },
        }),
        prisma.report.findMany({ where: { caseId: { in: rows.map((row) => row.id) } }, select: { caseId: true, reason: true, createdAt: true }, orderBy: { createdAt: 'asc' } }),
        prisma.user.findMany({
          where: { id: { in: rows.flatMap((row) => [row.claimedBy, row.resolvedBy]).filter((id): id is string => Boolean(id)) } },
          select: { id: true, profile: { select: { displayName: true } } },
        }),
      ]);
      const now = new Date();
      const items = rows.map((row) => {
        const listing = listings.find((item) => item.id === row.listingId);
        const caseReports = reports.filter((item) => item.caseId === row.id);
        const reasons: Record<string, number> = {};
        caseReports.forEach((item) => (reasons[item.reason] = (reasons[item.reason] ?? 0) + 1));
        const first = caseReports[0]?.createdAt ?? row.createdAt;
        const dueAt = caseDueAt(first, Boolean(reasons.scam));
        const claimActive = Boolean(row.claimedBy && row.claimedUntil && row.claimedUntil > now);
        return {
          id: row.id,
          status: row.status === 'claimed' && !claimActive ? 'open' : row.status,
          priority: row.priority,
          createdAt: row.createdAt.toISOString(),
          dueAt: dueAt.toISOString(),
          overdue: !resolved && dueAt < now,
          reports: caseReports.length,
          reasons,
          claimedBy: claimActive ? { id: row.claimedBy, name: nameOf(claimers.find((user) => user.id === row.claimedBy) ?? null) } : null,
          claimedUntil: claimActive ? row.claimedUntil!.toISOString() : null,
          outcome: row.outcome,
          resolvedAt: row.resolvedAt?.toISOString() ?? null,
          resolvedBy: row.resolvedBy ? nameOf(claimers.find((user) => user.id === row.resolvedBy) ?? null) : null,
          listing: listing
            ? {
                id: listing.id,
                title: listing.title,
                status: listing.status,
                place: [listing.community?.name, listing.county.name].filter(Boolean).join(', '),
                coverUrl: thumbUrl(listing.media[0]?.secureUrl),
                owner: { id: listing.owner.id, name: listing.owner.profile?.displayName ?? null, phone: listing.owner.phoneE164, status: listing.owner.status },
              }
            : null,
        };
      });
      if (!resolved) {
        items.sort((a, b) => (a.priority === b.priority ? a.dueAt.localeCompare(b.dueAt) : a.priority === 'high' ? -1 : 1));
      }
      res.json({ status: resolved ? 'resolved' : 'open', items });
    }),
  );

  // One case: the listing, every report with its reporter, the listing's history and the steps taken.
  router.get(
    '/admin/cases/:id',
    ...staff,
    asyncRoute(async (req, res) => {
      const id = String(req.params.id);
      if (!isUuid(id)) return sendProblem(res, 404, 'not_found', 'Case not found.');
      const row = await prisma.moderationCase.findUnique({ where: { id: id.toLowerCase() }, include: { actions: { orderBy: { createdAt: 'desc' } } } });
      if (!row) return sendProblem(res, 404, 'not_found', 'Case not found.');
      const listing = await prisma.listing.findUnique({
        where: { id: row.listingId },
        select: {
          id: true,
          title: true,
          description: true,
          status: true,
          priceAmountMinor: true,
          currency: true,
          pricePeriod: true,
          verificationLevel: true,
          createdAt: true,
          county: { select: { name: true } },
          district: { select: { name: true } },
          community: { select: { name: true } },
          media: { where: { kind: 'photo' }, orderBy: { sortOrder: 'asc' }, select: { secureUrl: true } },
          owner: { select: { id: true, phoneE164: true, status: true, statusReason: true, createdAt: true, profile: { select: { displayName: true } } } },
          statusHistory: { orderBy: { occurredAt: 'desc' }, take: 30, select: { fromStatus: true, toStatus: true, reasonCode: true, note: true, occurredAt: true, actor: { select: { profile: { select: { displayName: true } } } } } },
        },
      });
      if (!listing) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      const [reports, ownerListings, ownerUpheld, actors] = await Promise.all([
        prisma.report.findMany({
          where: { OR: [{ caseId: row.id }, { listingId: listing.id }] },
          orderBy: { createdAt: 'desc' },
          take: 50,
          select: { id: true, caseId: true, reason: true, note: true, outcome: true, createdAt: true, reporter: { select: { id: true, phoneE164: true, profile: { select: { displayName: true } } } } },
        }),
        prisma.listing.count({ where: { ownerId: listing.owner.id, deletedAt: null } }),
        prisma.report.count({ where: { outcome: 'upheld', listing: { ownerId: listing.owner.id } } }),
        prisma.user.findMany({ where: { id: { in: row.actions.map((action) => action.actorId).concat(row.claimedBy ?? []) } }, select: { id: true, profile: { select: { displayName: true } } } }),
      ]);
      const now = new Date();
      const claimActive = Boolean(row.claimedBy && row.claimedUntil && row.claimedUntil > now);
      const caseReports = reports.filter((item) => item.caseId === row.id);
      const first = caseReports.length ? caseReports[caseReports.length - 1].createdAt : row.createdAt;
      res.json({
        item: {
          id: row.id,
          status: row.status === 'claimed' && !claimActive ? 'open' : row.status,
          priority: row.priority,
          createdAt: row.createdAt.toISOString(),
          dueAt: caseDueAt(first, caseReports.some((item) => item.reason === 'scam')).toISOString(),
          claimedBy: claimActive ? { id: row.claimedBy, name: nameOf(actors.find((user) => user.id === row.claimedBy) ?? null) } : null,
          claimedUntil: claimActive ? row.claimedUntil!.toISOString() : null,
          outcome: row.outcome,
          resolvedAt: row.resolvedAt?.toISOString() ?? null,
          listing: {
            id: listing.id,
            title: listing.title,
            description: listing.description,
            status: listing.status,
            priceAmountMinor: listing.priceAmountMinor.toString(),
            currency: listing.currency,
            pricePeriod: listing.pricePeriod,
            verificationLevel: listing.verificationLevel,
            place: [listing.community?.name, listing.district?.name, listing.county.name].filter(Boolean).join(', '),
            photos: listing.media.map((media) => thumbUrl(media.secureUrl)),
            createdAt: listing.createdAt.toISOString(),
          },
          owner: {
            id: listing.owner.id,
            name: listing.owner.profile?.displayName ?? null,
            phone: listing.owner.phoneE164,
            status: listing.owner.status,
            statusReason: listing.owner.statusReason,
            memberSince: listing.owner.createdAt.toISOString(),
            listings: ownerListings,
            upheldReports: ownerUpheld,
          },
          reports: reports.map((item) => ({
            id: item.id,
            inThisCase: item.caseId === row.id,
            reason: item.reason,
            note: item.note,
            outcome: item.outcome,
            createdAt: item.createdAt.toISOString(),
            reporter: { id: item.reporter.id, name: item.reporter.profile?.displayName ?? null, phone: item.reporter.phoneE164 },
          })),
          history: listing.statusHistory.map((item) => ({
            fromStatus: item.fromStatus,
            toStatus: item.toStatus,
            reasonCode: item.reasonCode,
            note: item.note,
            by: item.actor?.profile?.displayName ?? null,
            occurredAt: item.occurredAt.toISOString(),
          })),
          actions: row.actions.map((action) => ({
            action: action.action,
            reasonCode: action.reasonCode,
            note: action.note,
            by: nameOf(actors.find((user) => user.id === action.actorId) ?? null),
            createdAt: action.createdAt.toISOString(),
          })),
        },
      });
    }),
  );

  // Claim for 30 minutes (again by the same person extends it). 409 while someone else holds it.
  router.post(
    '/admin/cases/:id/claim',
    ...staff,
    asyncRoute(async (req, res) => {
      const id = String(req.params.id).toLowerCase();
      const { userId } = actorOf(res.locals);
      if (!isUuid(id)) return sendProblem(res, 404, 'not_found', 'Case not found.');
      const now = new Date();
      const until = new Date(now.getTime() + CLAIM_MS);
      const claimed = await prisma.$transaction(async (tx) => {
        const moved = await tx.moderationCase.updateMany({
          where: { id, status: { in: ['open', 'claimed'] }, OR: [{ claimedBy: null }, { claimedBy: userId }, { claimedUntil: { lt: now } }] },
          data: { status: 'claimed', claimedBy: userId, claimedUntil: until },
        });
        if (moved.count !== 1) return false;
        await tx.moderationAction.create({ data: { caseId: id, actorId: userId, action: 'claim' } });
        return true;
      });
      if (!claimed) {
        const row = await prisma.moderationCase.findUnique({ where: { id }, select: { status: true } });
        if (!row) return sendProblem(res, 404, 'not_found', 'Case not found.');
        if (row.status === 'resolved') return sendProblem(res, 409, 'case_resolved', 'This case is already closed.');
        return sendProblem(res, 409, 'case_claimed', 'Someone else is working on this case. Try again when their 30 minutes are up.');
      }
      res.json({ id, claimedUntil: until.toISOString() });
    }),
  );

  router.post(
    '/admin/cases/:id/release',
    ...staff,
    asyncRoute(async (req, res) => {
      const id = String(req.params.id).toLowerCase();
      const { userId } = actorOf(res.locals);
      const moved = isUuid(id) ? await prisma.moderationCase.updateMany({ where: { id, status: 'claimed', claimedBy: userId }, data: { status: 'open', claimedBy: null, claimedUntil: null } }) : { count: 0 };
      if (moved.count === 1) await prisma.moderationAction.create({ data: { caseId: id, actorId: userId, action: 'release' } });
      res.status(204).end();
    }),
  );

  // Act on a case. Reason code required (spec); a note is required when the reason is "other".
  router.post(
    '/admin/moderation/cases/:id/actions',
    ...staff,
    asyncRoute(async (req, res) => {
      const id = String(req.params.id).toLowerCase();
      const { userId } = actorOf(res.locals);
      const body = actionSchema.parse(req.body ?? {});
      const action = body.action as CaseAction;
      const reasons = CASE_ACTIONS[action] as Record<string, string>;
      if (!(body.reasonCode in reasons)) {
        return sendProblem(res, 422, 'validation_failed', 'Choose a reason for this action.', {
          errors: [{ field: 'reasonCode', code: 'reason.required', message: `Use one of: ${Object.keys(reasons).join(', ')}.` }],
        });
      }
      if (body.reasonCode === 'other' && !body.note) {
        return sendProblem(res, 422, 'validation_failed', 'Explain the reason in the note.', {
          errors: [{ field: 'note', code: 'note.required', message: 'A note is required when the reason is "other".' }],
        });
      }
      if (!isUuid(id)) return sendProblem(res, 404, 'not_found', 'Case not found.');
      const row = await prisma.moderationCase.findUnique({ where: { id } });
      if (!row) return sendProblem(res, 404, 'not_found', 'Case not found.');
      if (row.status === 'resolved') return sendProblem(res, 409, 'case_resolved', 'This case is already closed.');
      const now = new Date();
      if (claimedByOther(row, userId, now)) {
        return sendProblem(res, 409, 'case_claimed', 'Someone else is working on this case. Try again when their 30 minutes are up.');
      }
      const listing = await prisma.listing.findUnique({ where: { id: row.listingId }, select: { id: true, title: true, status: true, version: true, ownerId: true, verificationLevel: true } });
      if (!listing) return sendProblem(res, 404, 'not_found', 'Listing not found.');

      // Where the listing goes.
      let toStatus: ListingStatus | null = null;
      if (action === 'hold') {
        if (!LIVE_STATUSES.includes(listing.status)) {
          return sendProblem(res, 409, 'invalid_transition', `A ${listing.status} listing cannot be put on hold.`);
        }
        toStatus = ListingStatus.suspended;
      } else if (action === 'remove') {
        if (![...LIVE_STATUSES, ListingStatus.suspended].includes(listing.status)) {
          return sendProblem(res, 409, 'invalid_transition', `A ${listing.status} listing cannot be removed here.`);
        }
        toStatus = ListingStatus.closed;
      } else if (listing.status === ListingStatus.suspended) {
        // Dismiss or warn: a listing held because of the report goes back to where it was.
        toStatus = await statusBeforeHold(prisma, listing.id);
      }

      const requestId = requestIdOf(res);
      const outcome = ACTION_OUTCOME[action];
      const result = await prisma.$transaction(async (tx) => {
        if (toStatus && toStatus !== listing.status) {
          const moved = await tx.listing.updateMany({
            where: { id: listing.id, status: listing.status, version: listing.version },
            data: {
              status: toStatus,
              version: { increment: 1 },
              ...(toStatus === ListingStatus.closed ? { closedReason: 'removed', verificationLevel: 'none' as const } : {}),
            },
          });
          if (moved.count !== 1) return null;
          await recordStatus(tx, { listingId: listing.id, fromStatus: listing.status, toStatus, actorId: userId, reasonCode: `case.${action === 'hold' ? 'hold' : body.reasonCode}`, note: body.note ?? null, requestId });
        }
        await tx.moderationAction.create({ data: { caseId: row.id, actorId: userId, action, reasonCode: body.reasonCode, note: body.note ?? null } });
        await tx.auditLog.create({
          data: {
            actorId: userId,
            action: `case.${action}`,
            entityType: 'ModerationCase',
            entityId: row.id,
            before: { listingId: listing.id, listingStatus: listing.status, caseStatus: row.status },
            after: { listingStatus: toStatus ?? listing.status, caseStatus: outcome ? 'resolved' : 'claimed', outcome },
            reason: body.reasonCode,
            note: body.note ?? null,
            requestId,
          },
        });
        if (!outcome) {
          // Holding keeps the case open and claimed by this reviewer.
          await tx.moderationCase.update({ where: { id: row.id }, data: { status: 'claimed', claimedBy: userId, claimedUntil: new Date(now.getTime() + CLAIM_MS) } });
          return { reporterIds: [] as string[] };
        }
        return resolveCases(tx, { listingId: listing.id, outcome, actorId: userId, now });
      });
      if (!result) return sendProblem(res, 409, 'conflict', 'The listing changed while you were deciding. Reload the case.');

      // Tell the owner: removed (with the appeal window) or asked to fix.
      const reasonText = reasonLabel(reasons, body.reasonCode) ?? body.reasonCode;
      const note = body.note ? ` ${body.note}` : '';
      if (action === 'remove' || action === 'warn') {
        await notify(prisma, {
          userId: listing.ownerId,
          template: 'case.lister',
          data: {
            subject: action === 'remove' ? 'Your listing was removed' : 'Please correct your listing',
            text:
              action === 'remove'
                ? `MonKpa removed "${shortTitle(listing.title)}" after a report: ${reasonText}.${note} You can appeal within ${APPEAL_DAYS} days from My listings (until ${appealDeadline(now).toISOString().slice(0, 10)}).`
                : `MonKpa checked a report on "${shortTitle(listing.title)}": ${reasonText}.${note} Edit the listing to correct it.`,
            url: '/my-listings',
          },
          dedupeKey: `case.lister:${row.id}:${action}`,
          now,
        });
      }
      if (outcome) await notifyReporters(prisma, { reporterIds: result.reporterIds, listingId: listing.id, outcome, now });
      res.json({ id: row.id, action, listingStatus: toStatus ?? listing.status, caseStatus: outcome ? 'resolved' : 'claimed', outcome });
    }),
  );

  return router;
}
