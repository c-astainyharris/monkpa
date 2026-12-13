/**
 * Reviews and ratings (feature.reviews; off at launch). While the switch is off these paths
 * answer 404 like unknown routes (the feature gate runs first).
 */
import { randomUUID } from 'node:crypto';
import { Router, type Response } from 'express';
import { Prisma, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { sendProblem } from '../../middleware/problem.js';
import { actorOf, optionalUser, requireRole, requireUser, viewerOf } from '../../middleware/auth.js';
import { asyncRoute, isUuid, text } from '../../lib/http.js';
import { notify } from '../notify/service.js';
import { refuseRestricted } from '../cases/users.js';
import { REVIEW_REPORT_REASONS, cleanReview, editable, eligibility, shortName, summary } from './rules.js';

const writeSchema = z.object({ listingId: z.string().uuid(), rating: z.number().int().min(1).max(5), body: z.string().max(3000).optional() }).strict();
const editSchema = z.object({ rating: z.number().int().min(1).max(5).optional(), body: z.string().max(3000).optional() }).strict();
const replySchema = z.object({ reply: z.string().trim().min(2).max(1000) }).strict();
const reportSchema = z.object({ reason: z.enum(['fake', 'abusive', 'personal', 'other']), note: z.string().trim().max(500).optional() }).strict();
const decisionSchema = z.object({ outcome: z.enum(['keep', 'hide']), note: z.string().trim().max(500).optional() }).strict();

export function reviewRoutes(prisma: PrismaClient) {
  const router = Router();
  const authed = requireUser(prisma);
  const restricted = refuseRestricted(prisma);
  const moderators = requireRole(prisma, 'super_admin', 'admin', 'moderator');
  const requestIdOf = (res: Response) => String(res.locals.requestId ?? randomUUID());

  async function eligibilityFor(userId: string, listingId: string) {
    const listing = await prisma.listing.findFirst({ where: { id: listingId, deletedAt: null }, select: { id: true, ownerId: true, status: true, title: true } });
    if (!listing) return { listing: null, result: null };
    const contacts = await prisma.contactEvent.findMany({ where: { userId, listingId }, select: { createdAt: true } });
    return { listing, result: eligibility({ isOwner: listing.ownerId === userId, listingStatus: listing.status, contactTimes: contacts.map((row) => row.createdAt) }) };
  }

  const out = (row: { id: string; rating: number; body: string | null; createdAt: Date; updatedAt: Date; ownerReply: string | null; ownerRepliedAt: Date | null; authorId: string }, names: Map<string, string | null>, viewerId: string | null) => ({
    id: row.id,
    rating: row.rating,
    body: row.body,
    author: shortName(names.get(row.authorId)),
    mine: row.authorId === viewerId,
    createdAt: row.createdAt.toISOString(),
    edited: row.updatedAt.getTime() - row.createdAt.getTime() > 60_000 && !row.ownerRepliedAt,
    reply: row.ownerReply ? { text: row.ownerReply, at: row.ownerRepliedAt?.toISOString() ?? null } : null,
  });

  // Reviews of one listing, with the listing's and its owner's averages, and what the viewer may do.
  router.get(
    '/reviews',
    optionalUser(prisma),
    asyncRoute(async (req, res) => {
      const listingId = text(req.query.listingId).toLowerCase();
      if (!isUuid(listingId)) return sendProblem(res, 422, 'validation_failed', 'listingId is required.');
      const listing = await prisma.listing.findFirst({ where: { id: listingId, deletedAt: null }, select: { id: true, ownerId: true } });
      if (!listing) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      const viewer = viewerOf(res.locals);
      const [rows, ownerRatings] = await Promise.all([
        prisma.review.findMany({ where: { listingId, status: 'published' }, orderBy: { createdAt: 'desc' }, take: 50 }),
        prisma.review.findMany({ where: { ownerId: listing.ownerId, status: 'published' }, select: { rating: true } }),
      ]);
      const names = new Map((await prisma.profile.findMany({ where: { userId: { in: rows.map((row) => row.authorId) } }, select: { userId: true, displayName: true } })).map((row) => [row.userId, row.displayName]));
      let viewerState: { canWrite: boolean; reason: string | null; existingId: string | null; isOwner: boolean } | null = null;
      if (viewer) {
        const existing = await prisma.review.findUnique({ where: { listingId_authorId: { listingId, authorId: viewer } }, select: { id: true } });
        const { result } = await eligibilityFor(viewer, listingId);
        viewerState = { canWrite: !existing && Boolean(result?.ok), reason: result && !result.ok ? result.message : null, existingId: existing?.id ?? null, isOwner: listing.ownerId === viewer };
      }
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        listing: summary(rows.map((row) => row.rating)),
        owner: summary(ownerRatings.map((row) => row.rating)),
        items: rows.map((row) => out(row, names, viewer)),
        viewer: viewerState,
        reportReasons: REVIEW_REPORT_REASONS,
      });
    }),
  );

  router.post(
    '/reviews',
    authed,
    restricted,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const body = writeSchema.parse(req.body ?? {});
      const { listing, result } = await eligibilityFor(userId, body.listingId.toLowerCase());
      if (!listing || !result) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      if (!result.ok) return sendProblem(res, 422, `review.${result.code}`, result.message);
      try {
        const review = await prisma.review.create({ data: { listingId: listing.id, ownerId: listing.ownerId, authorId: userId, rating: body.rating, body: cleanReview(body.body) } });
        await notify(prisma, {
          userId: listing.ownerId,
          template: 'review.new',
          data: { text: `New ${body.rating}-star review of "${listing.title.slice(0, 40)}". You can reply to it on the listing page.`, url: `/listing/${listing.id}#reviews` },
          dedupeKey: `review.new:${review.id}`,
        });
        res.status(201).json({ id: review.id });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return sendProblem(res, 409, 'review.exists', 'You already reviewed this listing. You can change your review instead.');
        throw error;
      }
    }),
  );

  router.patch(
    '/reviews/:id',
    authed,
    restricted,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const body = editSchema.parse(req.body ?? {});
      const id = String(req.params.id).toLowerCase();
      const row = isUuid(id) ? await prisma.review.findUnique({ where: { id } }) : null;
      if (!row || row.authorId !== userId) return sendProblem(res, 404, 'not_found', 'Review not found.');
      if (!editable(row.createdAt)) return sendProblem(res, 409, 'review.locked', 'Reviews can be changed for 30 days.');
      await prisma.review.update({ where: { id }, data: { ...(body.rating ? { rating: body.rating } : {}), ...(body.body !== undefined ? { body: cleanReview(body.body) } : {}) } });
      res.status(204).end();
    }),
  );

  router.delete(
    '/reviews/:id',
    authed,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const id = String(req.params.id).toLowerCase();
      const removed = isUuid(id) ? await prisma.review.deleteMany({ where: { id, authorId: userId } }) : { count: 0 };
      if (!removed.count) return sendProblem(res, 404, 'not_found', 'Review not found.');
      res.status(204).end();
    }),
  );

  // The owner answers a review (once; they may change the answer).
  router.post(
    '/reviews/:id/reply',
    authed,
    restricted,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const body = replySchema.parse(req.body ?? {});
      const id = String(req.params.id).toLowerCase();
      const row = isUuid(id) ? await prisma.review.findUnique({ where: { id } }) : null;
      if (!row || row.ownerId !== userId) return sendProblem(res, 404, 'not_found', 'Review not found.');
      const reply = cleanReview(body.reply);
      if (!reply) return sendProblem(res, 422, 'validation_failed', 'Write a reply.');
      await prisma.review.update({ where: { id }, data: { ownerReply: reply, ownerRepliedAt: new Date() } });
      await notify(prisma, { userId: row.authorId, template: 'review.reply', data: { text: 'The owner replied to your review on MonKpa.', url: `/listing/${row.listingId}#reviews` }, dedupeKey: `review.reply:${id}` });
      res.status(204).end();
    }),
  );

  // Anyone signed in (usually the owner) can report a review; moderators keep or hide it.
  router.post(
    '/reviews/:id/report',
    authed,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const body = reportSchema.parse(req.body ?? {});
      const id = String(req.params.id).toLowerCase();
      const row = isUuid(id) ? await prisma.review.findUnique({ where: { id } }) : null;
      if (!row || row.status !== 'published') return sendProblem(res, 404, 'not_found', 'Review not found.');
      if (row.authorId === userId) return sendProblem(res, 422, 'review.own', 'You cannot report your own review.');
      if (row.reportedAt && !row.decidedAt) return sendProblem(res, 409, 'review.already_reported', 'This review is already waiting for a moderator.');
      await prisma.review.update({ where: { id }, data: { reportedAt: new Date(), reportedBy: userId, reportReason: body.reason, reportNote: body.note ?? null, decidedAt: null, decidedBy: null } });
      res.status(201).json({ reported: true });
    }),
  );

  router.get(
    '/admin/reviews/reported',
    ...moderators,
    asyncRoute(async (_req, res) => {
      const rows = await prisma.review.findMany({ where: { reportedAt: { not: null }, decidedAt: null }, orderBy: { reportedAt: 'asc' }, take: 100 });
      const ids = rows.flatMap((row) => [row.authorId, row.ownerId, row.reportedBy ?? '']).filter(Boolean);
      const [people, listings, contacts] = await Promise.all([
        prisma.profile.findMany({ where: { userId: { in: ids } }, select: { userId: true, displayName: true } }),
        prisma.listing.findMany({ where: { id: { in: rows.map((row) => row.listingId) } }, select: { id: true, title: true } }),
        prisma.contactEvent.findMany({ where: { OR: rows.map((row) => ({ userId: row.authorId, listingId: row.listingId })) }, select: { userId: true, listingId: true, kind: true, createdAt: true }, orderBy: { createdAt: 'asc' } }),
      ]);
      const name = (id: string | null) => people.find((row) => row.userId === id)?.displayName ?? 'MonKpa user';
      res.json({
        items: rows.map((row) => ({
          id: row.id,
          rating: row.rating,
          body: row.body,
          author: name(row.authorId),
          owner: name(row.ownerId),
          listing: listings.find((item) => item.id === row.listingId) ?? null,
          reportedBy: name(row.reportedBy),
          reason: row.reportReason,
          note: row.reportNote,
          reportedAt: row.reportedAt?.toISOString() ?? null,
          // The proof the spec asks for: the author's contacts with this listing.
          contacts: contacts.filter((item) => item.userId === row.authorId && item.listingId === row.listingId).map((item) => ({ kind: item.kind, at: item.createdAt.toISOString() })),
        })),
      });
    }),
  );

  router.post(
    '/admin/reviews/:id/decision',
    ...moderators,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const body = decisionSchema.parse(req.body ?? {});
      const id = String(req.params.id).toLowerCase();
      const row = isUuid(id) ? await prisma.review.findUnique({ where: { id } }) : null;
      if (!row || !row.reportedAt || row.decidedAt) return sendProblem(res, 404, 'not_found', 'No report waiting on this review.');
      await prisma.$transaction(async (tx) => {
        await tx.review.update({ where: { id }, data: { decidedAt: new Date(), decidedBy: userId, ...(body.outcome === 'hide' ? { status: 'hidden' } : {}) } });
        await tx.auditLog.create({ data: { actorId: userId, action: `review.${body.outcome === 'hide' ? 'hidden' : 'kept'}`, entityType: 'Review', entityId: id, before: { status: row.status }, after: { status: body.outcome === 'hide' ? 'hidden' : row.status, reason: row.reportReason }, note: body.note ?? null, requestId: requestIdOf(res) } });
      });
      res.json({ id, outcome: body.outcome });
    }),
  );

  return router;
}
