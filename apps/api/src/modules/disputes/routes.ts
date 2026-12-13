/**
 * Dispute resolution centre (feature.disputes; off at launch; spec gate: payments or booking
 * are live). Either side of a booking or payment opens a case; the other side answers within 72
 * hours; staff decide within 5 days and can refund through the provider. While the switch is off
 * every path here answers 404 (the feature gate runs first).
 */
import { randomUUID } from 'node:crypto';
import { Router, type Response } from 'express';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { sendProblem } from '../../middleware/problem.js';
import { actorOf, requireRole, requireUser } from '../../middleware/auth.js';
import { asyncRoute, isUuid, text } from '../../lib/http.js';
import { notify } from '../notify/service.js';
import { stripContactDetails } from '../listings/rules.js';
import { out as paymentOut, refundPayment } from '../payments/service.js';
import { DECIDE_DAYS, DISPUTE_REASONS, OUTCOMES, RESPOND_HOURS, WANTS, sides, withinWindow } from './rules.js';

const openSchema = z.object({
  bookingId: z.string().uuid().optional(),
  paymentId: z.string().uuid().optional(),
  reason: z.enum(Object.keys(DISPUTE_REASONS) as [string, ...string[]]),
  wants: z.enum(WANTS),
  description: z.string().trim().min(20).max(2000),
}).strict().refine((body) => Boolean(body.bookingId) !== Boolean(body.paymentId), 'Choose one booking or one payment.');
const messageSchema = z.object({ body: z.string().trim().min(2).max(2000) }).strict();
const decisionSchema = z.object({ outcome: z.enum(OUTCOMES), note: z.string().trim().min(5).max(1000) }).strict();

type DisputeRow = Awaited<ReturnType<PrismaClient['dispute']['findUniqueOrThrow']>>;

export function disputeRoutes(prisma: PrismaClient) {
  const router = Router();
  const authed = requireUser(prisma);
  const staff = requireRole(prisma, 'super_admin', 'admin', 'moderator');
  const requestIdOf = (res: Response) => String(res.locals.requestId ?? randomUUID());

  async function subject(row: { bookingId: string | null; paymentId: string | null }) {
    const booking = row.bookingId ? await prisma.booking.findUnique({ where: { id: row.bookingId } }) : null;
    const paymentId = row.paymentId ?? booking?.paymentId ?? null;
    const payment = paymentId ? await prisma.payment.findUnique({ where: { id: paymentId } }) : null;
    const listingId = booking?.listingId ?? (payment?.purpose === 'listing_fee' ? payment.refId : null);
    const listing = listingId ? await prisma.listing.findUnique({ where: { id: listingId }, select: { id: true, title: true } }) : null;
    return { booking, payment, listing };
  }

  async function view(row: DisputeRow & { messages?: Array<{ id: bigint; authorId: string; side: string; body: string; createdAt: Date }> }, viewerId: string, isStaff: boolean) {
    const [{ booking, payment, listing }, people] = await Promise.all([
      subject(row),
      prisma.user.findMany({ where: { id: { in: [row.openedBy, row.otherParty] } }, select: { id: true, phoneE164: true, profile: { select: { displayName: true } } } }),
    ]);
    const name = (id: string) => people.find((p) => p.id === id)?.profile?.displayName ?? 'Member';
    const phone = (id: string) => (isStaff ? people.find((p) => p.id === id)?.phoneE164 ?? null : null);
    return {
      id: row.id,
      role: isStaff && viewerId !== row.openedBy && viewerId !== row.otherParty ? 'staff' : viewerId === row.openedBy ? 'opener' : 'other',
      status: row.status,
      reason: row.reason,
      reasonLabel: DISPUTE_REASONS[row.reason] ?? row.reason,
      wants: row.wants,
      description: row.description,
      respondBy: row.respondBy.toISOString(),
      decideBy: row.decideBy?.toISOString() ?? null,
      outcome: row.outcome,
      outcomeNote: row.outcomeNote,
      decidedAt: row.decidedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      opener: { name: name(row.openedBy), phone: phone(row.openedBy) },
      other: { name: name(row.otherParty), phone: phone(row.otherParty) },
      booking: booking ? { id: booking.id, checkIn: booking.checkIn.toISOString().slice(0, 10), checkOut: booking.checkOut.toISOString().slice(0, 10), status: booking.status } : null,
      payment: payment ? paymentOut(payment) : null,
      listing,
      messages: (row.messages ?? []).map((m) => ({ id: String(m.id), side: m.side, author: m.side === 'staff' ? 'MonKpa' : name(m.authorId), mine: m.authorId === viewerId, body: m.body, at: m.createdAt.toISOString() })),
    };
  }

  const loadFor = async (id: string, userId: string, isStaff = false) => {
    if (!isUuid(id)) return null;
    const row = await prisma.dispute.findUnique({ where: { id: id.toLowerCase() }, include: { messages: { orderBy: { createdAt: 'asc' } } } });
    if (!row) return null;
    return isStaff || row.openedBy === userId || row.otherParty === userId ? row : null;
  };

  // Open a case about a booking or a payment.
  router.post(
    '/disputes',
    authed,
    asyncRoute(async (req, res) => {
      const parsed = openSchema.safeParse(req.body);
      if (!parsed.success) return sendProblem(res, 422, 'validation_failed', parsed.error.issues[0]?.message ?? 'Check the details.', { errors: parsed.error.issues.map((issue) => ({ field: issue.path.join('.') || 'description', code: issue.code, message: issue.message })) });
      const body = parsed.data;
      const { userId } = actorOf(res.locals);
      const now = new Date();
      let parties: { a: string; b: string } | null = null;
      let anchor = now;
      if (body.bookingId) {
        const booking = await prisma.booking.findUnique({ where: { id: body.bookingId.toLowerCase() } });
        if (!booking) return sendProblem(res, 404, 'not_found', 'Booking not found.');
        parties = { a: booking.guestId, b: booking.ownerId };
        if (!['confirmed', 'cancelled'].includes(booking.status)) return sendProblem(res, 409, 'disputes.not_eligible', 'Only a confirmed or cancelled booking can be disputed.');
        anchor = booking.checkOut;
      } else {
        const payment = await prisma.payment.findUnique({ where: { id: body.paymentId!.toLowerCase() } });
        if (!payment) return sendProblem(res, 404, 'not_found', 'Payment not found.');
        if (!['succeeded', 'refunded'].includes(payment.status)) return sendProblem(res, 409, 'disputes.not_eligible', 'Only a completed payment can be disputed.');
        // A fee paid to MonKpa is disputed with MonKpa (staff answer); a deposit with the owner.
        const owner = payment.purpose === 'booking_deposit' ? (await prisma.booking.findUnique({ where: { id: payment.refId }, select: { ownerId: true } }))?.ownerId : null;
        parties = { a: payment.userId, b: owner ?? payment.userId };
        anchor = payment.completedAt ?? payment.createdAt;
      }
      const side = sides(userId, parties);
      if (!side) return sendProblem(res, 404, 'not_found', body.bookingId ? 'Booking not found.' : 'Payment not found.');
      if (!withinWindow(anchor < now ? anchor : now, now)) return sendProblem(res, 409, 'disputes.too_late', 'Disputes can be opened up to 30 days after the stay or payment.');
      const open = await prisma.dispute.findFirst({ where: { ...(body.bookingId ? { bookingId: body.bookingId.toLowerCase() } : { paymentId: body.paymentId!.toLowerCase() }), status: { in: ['awaiting_response', 'under_review'] } } });
      if (open) return sendProblem(res, 409, 'disputes.already_open', 'A dispute about this is already open.', { data: { disputeId: open.id } });
      // A fee dispute has no other member: it goes straight to staff.
      const selfOnly = side.other === userId;
      const row = await prisma.dispute.create({
        data: {
          openedBy: userId,
          otherParty: side.other,
          bookingId: body.bookingId?.toLowerCase() ?? null,
          paymentId: body.paymentId?.toLowerCase() ?? null,
          reason: body.reason,
          wants: body.wants,
          description: stripContactDetails(body.description),
          status: selfOnly ? 'under_review' : 'awaiting_response',
          respondBy: new Date(now.getTime() + RESPOND_HOURS * 3600_000),
          decideBy: new Date(now.getTime() + DECIDE_DAYS * 86_400_000),
        },
      });
      if (!selfOnly) await notify(prisma, { userId: side.other, template: 'dispute.opened', dedupeKey: `dispute:${row.id}:opened`, data: { text: `A dispute was opened about your ${body.bookingId ? 'booking' : 'payment'}: ${DISPUTE_REASONS[body.reason]}. Answer within ${RESPOND_HOURS} hours.`, url: `/disputes/${row.id}` } });
      res.status(201).json({ dispute: await view({ ...row, messages: [] }, userId, false) });
    }),
  );

  router.get(
    '/disputes',
    authed,
    asyncRoute(async (_req, res) => {
      const { userId } = actorOf(res.locals);
      const rows = await prisma.dispute.findMany({ where: { OR: [{ openedBy: userId }, { otherParty: userId }] }, orderBy: { createdAt: 'desc' }, take: 50 });
      res.json({ items: await Promise.all(rows.map((row) => view(row, userId, false))) });
    }),
  );

  router.get(
    '/disputes/:id',
    authed,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const row = await loadFor(String(req.params.id), userId);
      if (!row) return sendProblem(res, 404, 'not_found', 'Dispute not found.');
      res.json({ dispute: await view(row, userId, false) });
    }),
  );

  // Either side adds to the case. The other side's first answer moves it to staff review.
  router.post(
    '/disputes/:id/messages',
    authed,
    asyncRoute(async (req, res) => {
      const parsed = messageSchema.safeParse(req.body);
      if (!parsed.success) return sendProblem(res, 422, 'validation_failed', 'Write a short message.');
      const { userId } = actorOf(res.locals);
      const row = await loadFor(String(req.params.id), userId);
      if (!row) return sendProblem(res, 404, 'not_found', 'Dispute not found.');
      if (!['awaiting_response', 'under_review'].includes(row.status)) return sendProblem(res, 409, 'disputes.closed', 'This dispute is closed.');
      const side = userId === row.openedBy ? 'opener' : 'other';
      await prisma.disputeMessage.create({ data: { disputeId: row.id, authorId: userId, side, body: stripContactDetails(parsed.data.body) } });
      if (side === 'other' && row.status === 'awaiting_response') await prisma.dispute.update({ where: { id: row.id }, data: { status: 'under_review' } });
      await notify(prisma, { userId: side === 'opener' ? row.otherParty : row.openedBy, template: 'dispute.message', dedupeKey: `dispute:${row.id}:msg:${Date.now()}`, data: { text: 'There is a new message in your dispute.', url: `/disputes/${row.id}` } });
      res.status(201).json({ dispute: await view((await loadFor(row.id, userId))!, userId, false) });
    }),
  );

  router.post(
    '/disputes/:id/withdraw',
    authed,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const row = await loadFor(String(req.params.id), userId);
      if (!row || row.openedBy !== userId) return sendProblem(res, 404, 'not_found', 'Dispute not found.');
      if (!['awaiting_response', 'under_review'].includes(row.status)) return sendProblem(res, 409, 'disputes.closed', 'This dispute is closed.');
      await prisma.dispute.update({ where: { id: row.id }, data: { status: 'withdrawn' } });
      res.json({ dispute: await view((await loadFor(row.id, userId))!, userId, false) });
    }),
  );

  // ---------- Staff ----------

  router.get(
    '/admin/disputes',
    staff,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const status = text(req.query.status);
      const where = status === 'closed' ? { status: { in: ['resolved', 'withdrawn'] } } : { status: { in: ['awaiting_response', 'under_review'] } };
      const rows = await prisma.dispute.findMany({ where, orderBy: { createdAt: 'asc' }, take: 200, include: { messages: { orderBy: { createdAt: 'asc' } } } });
      const now = Date.now();
      res.json({ items: await Promise.all(rows.map(async (row) => ({ ...(await view(row, userId, true)), overdue: Boolean(row.decideBy && row.decideBy.getTime() < now && !row.decidedAt) }))) });
    }),
  );

  router.post(
    '/admin/disputes/:id/messages',
    staff,
    asyncRoute(async (req, res) => {
      const parsed = messageSchema.safeParse(req.body);
      if (!parsed.success) return sendProblem(res, 422, 'validation_failed', 'Write a short message.');
      const { userId } = actorOf(res.locals);
      const row = await loadFor(String(req.params.id), userId, true);
      if (!row) return sendProblem(res, 404, 'not_found', 'Dispute not found.');
      await prisma.disputeMessage.create({ data: { disputeId: row.id, authorId: userId, side: 'staff', body: parsed.data.body } });
      for (const target of new Set([row.openedBy, row.otherParty])) await notify(prisma, { userId: target, template: 'dispute.message', dedupeKey: `dispute:${row.id}:staff:${target}:${Date.now()}`, data: { text: 'MonKpa wrote in your dispute.', url: `/disputes/${row.id}` } });
      res.status(201).json({ ok: true });
    }),
  );

  router.post(
    '/admin/disputes/:id/decision',
    staff,
    asyncRoute(async (req, res) => {
      const parsed = decisionSchema.safeParse(req.body);
      if (!parsed.success) return sendProblem(res, 422, 'validation_failed', 'Choose an outcome and explain it.');
      const { userId } = actorOf(res.locals);
      const row = await loadFor(String(req.params.id), userId, true);
      if (!row) return sendProblem(res, 404, 'not_found', 'Dispute not found.');
      if (!['awaiting_response', 'under_review'].includes(row.status)) return sendProblem(res, 409, 'disputes.closed', 'This dispute is already closed.');
      if ([row.openedBy, row.otherParty].includes(userId)) return sendProblem(res, 403, 'forbidden', 'You cannot decide a dispute you are part of.');
      let refunded = false;
      if (parsed.data.outcome === 'refund') {
        const { payment } = await subject(row);
        if (!payment) return sendProblem(res, 409, 'disputes.nothing_to_refund', 'There is no payment to refund. Choose another outcome.');
        if (payment.status === 'succeeded') {
          const result = await refundPayment(prisma, payment.id, userId, `Dispute ${row.id}: ${parsed.data.note}`.slice(0, 300));
          if (!result.ok) return sendProblem(res, 409, result.code, result.detail);
          refunded = true;
        }
      }
      await prisma.dispute.update({ where: { id: row.id }, data: { status: 'resolved', outcome: parsed.data.outcome, outcomeNote: parsed.data.note, decidedBy: userId, decidedAt: new Date() } });
      await prisma.auditLog.create({ data: { actorId: userId, action: 'dispute.resolved', entityType: 'Dispute', entityId: row.id, before: { status: row.status }, after: { status: 'resolved', outcome: parsed.data.outcome, refunded }, note: parsed.data.note, requestId: requestIdOf(res) } });
      for (const target of new Set([row.openedBy, row.otherParty])) await notify(prisma, { userId: target, template: 'dispute.resolved', dedupeKey: `dispute:${row.id}:resolved:${target}`, data: { text: `Your dispute was decided: ${parsed.data.outcome === 'refund' ? 'refund' : parsed.data.outcome === 'no_refund' ? 'no refund' : 'settled between you'}. ${parsed.data.note}`, url: `/disputes/${row.id}` } });
      res.json({ dispute: await view((await loadFor(row.id, userId, true))!, userId, true), refunded });
    }),
  );

  return router;
}
