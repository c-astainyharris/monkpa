/**
 * Payments routes. Payments are used by pay-to-post (feature.paid_listings), booking deposits
 * (feature.payments) and promotions (feature.promotions). While all three are off every path
 * here answers 404 like an unknown route, except the provider callback, which must still settle
 * a payment started before a switch went off.
 */
import { randomUUID } from 'node:crypto';
import { Router, type RequestHandler, type Response } from 'express';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { sendProblem } from '../../middleware/problem.js';
import { actorOf, requireRole, requireUser } from '../../middleware/auth.js';
import { asyncRoute, isUuid, text } from '../../lib/http.js';
import { getBooleanSetting } from '../../settings.js';
import { refuseRestricted } from '../cases/users.js';
import { normalizePhone } from '../auth/phone.js';
import { money, quoteFor, PAYMENT_STATUSES } from './rules.js';
import { TestProvider, paymentProvider } from './providers.js';
import { currentPeriodEnd, listingFeeDue, out, payToPostCharging, prices, purposeHandler, reconcilePayments, refundPayment, settle, startPayment } from './service.js';

const payListingSchema = z.object({ purpose: z.literal('listing_fee'), refId: z.string().uuid(), phone: z.string().trim().min(7).max(20) }).strict();
const refundSchema = z.object({ note: z.string().trim().min(3).max(300) }).strict();

const PAYMENT_FEATURES = ['paid_listings', 'payments', 'promotions'] as const;

export async function anyPaymentFeature(prisma: PrismaClient): Promise<boolean> {
  const values = await Promise.all(PAYMENT_FEATURES.map((name) => getBooleanSetting(prisma, `feature.${name}`)));
  return values.some(Boolean);
}

export function paymentRoutes(prisma: PrismaClient) {
  const router = Router();
  const authed = requireUser(prisma);
  const restricted = refuseRestricted(prisma);
  const finance = requireRole(prisma, 'super_admin', 'admin');
  const requestIdOf = (res: Response) => String(res.locals.requestId ?? randomUUID());

  // Off: 404 exactly like an unknown route.
  const gate: RequestHandler = (_req, res, next) => {
    anyPaymentFeature(prisma).then((on) => (on ? next() : sendProblem(res, 404, 'not_found', 'Not found.'))).catch(next);
  };
  const paidListingsOn: RequestHandler = (_req, res, next) => {
    getBooleanSetting(prisma, 'feature.paid_listings').then((on) => (on ? next() : sendProblem(res, 404, 'not_found', 'Not found.'))).catch(next);
  };

  // Provider callback: signed by the provider; works whatever the switches say.
  router.post(
    '/payments/callback/:provider',
    asyncRoute(async (req, res) => {
      const provider = paymentProvider();
      if (req.params.provider !== provider.key) return sendProblem(res, 404, 'not_found', 'Not found.');
      const raw = (req as unknown as { rawBody?: string }).rawBody ?? '';
      const answer = provider.readCallback(req.headers, raw);
      if (!answer) return sendProblem(res, 401, 'payments.bad_signature', 'The callback signature is wrong.');
      const row = await prisma.payment.findUnique({ where: { providerRef: answer.providerRef } });
      if (!row) return sendProblem(res, 404, 'not_found', 'Unknown payment.');
      const moved = await settle(prisma, row.id, answer.status, answer.failureReason);
      res.json({ ok: true, changed: moved });
    }),
  );

  router.use(['/payments', '/admin/payments'], gate);

  // What pay-to-post costs for one of my listings, and whether it is due now.
  router.get(
    '/payments/quote',
    paidListingsOn,
    authed,
    asyncRoute(async (req, res) => {
      const listingId = text(req.query.listingId).toLowerCase();
      if (!isUuid(listingId)) return sendProblem(res, 422, 'validation_failed', 'listingId is required.');
      const { userId } = actorOf(res.locals);
      const listing = await prisma.listing.findFirst({ where: { id: listingId, ownerId: userId, deletedAt: null }, select: { id: true, title: true, dealType: true, category: { select: { key: true, label: true } } } });
      if (!listing) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      const quote = quoteFor(listing.category.key, listing.dealType, await prices(prisma));
      const [charging, paidUntil, due] = await Promise.all([payToPostCharging(prisma), currentPeriodEnd(prisma, listing.id), listingFeeDue(prisma, listing)]);
      res.json({
        listing: { id: listing.id, title: listing.title, category: listing.category.label },
        charging,
        due: Boolean(due),
        amountMinor: String(quote.amountMinor),
        currency: quote.currency,
        amountLabel: money(quote.amountMinor, quote.currency),
        days: quote.days,
        paidUntil: paidUntil?.toISOString() ?? null,
        provider: { key: paymentProvider().key, label: paymentProvider().label, available: paymentProvider().available() },
      });
    }),
  );

  // Pay for a listing (pay-to-post). The payer approves on the phone; poll GET /payments/:id.
  router.post(
    '/payments',
    authed,
    restricted,
    asyncRoute(async (req, res) => {
      const parsed = payListingSchema.safeParse(req.body);
      if (!parsed.success) return sendProblem(res, 422, 'validation_failed', 'Check the payment details.', { errors: parsed.error.issues.map((issue) => ({ field: issue.path.join('.'), code: issue.code, message: issue.message })) });
      const body = parsed.data;
      const handler = purposeHandler(body.purpose);
      if (!handler || !(await getBooleanSetting(prisma, `feature.${handler.feature}`))) return sendProblem(res, 404, 'not_found', 'Not found.');
      const provider = paymentProvider();
      if (!provider.available()) return sendProblem(res, 503, 'payments.provider_unavailable', `${provider.label} is not connected yet. Try again later.`);
      const phone = normalizePhone(body.phone, true);
      if (!phone.ok) return sendProblem(res, 422, 'validation_failed', 'Enter an Orange Money or MTN MoMo number (+231).', { errors: [{ field: 'phone', code: 'phone.invalid', message: 'Use a Liberian mobile-money number.' }] });
      const { userId } = actorOf(res.locals);
      const listing = await prisma.listing.findFirst({ where: { id: body.refId.toLowerCase(), ownerId: userId, deletedAt: null }, select: { id: true, title: true, status: true, dealType: true, category: { select: { key: true } } } });
      if (!listing) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      if (['closed', 'suspended'].includes(listing.status)) return sendProblem(res, 409, 'invalid_transition', `A ${listing.status} listing cannot be paid for.`);
      const open = await prisma.payment.findFirst({ where: { refId: listing.id, purpose: 'listing_fee', status: 'pending' } });
      if (open) return sendProblem(res, 409, 'payments.already_pending', 'A payment for this listing is waiting for approval on the phone.', { data: { payment: out(open) } });
      const quote = quoteFor(listing.category.key, listing.dealType, await prices(prisma));
      if (quote.amountMinor <= 0) return sendProblem(res, 409, 'payments.nothing_due', 'This listing type is free.');
      const payment = await startPayment(prisma, {
        userId,
        purpose: 'listing_fee',
        refId: listing.id,
        amountMinor: quote.amountMinor,
        currency: quote.currency,
        phoneE164: phone.e164,
        description: `MonKpa listing ${quote.days} days: ${listing.title.slice(0, 40)}`,
      });
      res.status(201).json({ payment: out(payment), approveOnPhone: payment.status === 'pending' });
    }),
  );

  // My payments.
  router.get(
    '/payments',
    authed,
    asyncRoute(async (_req, res) => {
      const { userId } = actorOf(res.locals);
      const rows = await prisma.payment.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 100 });
      res.json({ items: rows.map(out) });
    }),
  );

  router.get(
    '/payments/:id',
    authed,
    asyncRoute(async (req, res) => {
      const id = String(req.params.id).toLowerCase();
      const { userId } = actorOf(res.locals);
      const row = isUuid(id) ? await prisma.payment.findFirst({ where: { id, userId } }) : null;
      if (!row) return sendProblem(res, 404, 'not_found', 'Payment not found.');
      res.json({ payment: out(row) });
    }),
  );

  // Test provider only: what the payer did on the phone. Refused with any live provider.
  router.post(
    '/payments/:id/test-decision',
    authed,
    asyncRoute(async (req, res) => {
      const provider = paymentProvider();
      if (!(provider instanceof TestProvider)) return sendProblem(res, 404, 'not_found', 'Not found.');
      const id = String(req.params.id).toLowerCase();
      const { userId } = actorOf(res.locals);
      const row = isUuid(id) ? await prisma.payment.findFirst({ where: { id, userId, provider: 'test' } }) : null;
      if (!row || !row.providerRef) return sendProblem(res, 404, 'not_found', 'Payment not found.');
      const approve = req.body?.approve === true;
      provider.decide(row.providerRef, approve);
      await settle(prisma, row.id, approve ? 'succeeded' : 'failed', approve ? undefined : 'The payer declined on the phone.');
      res.json({ payment: out(await prisma.payment.findUniqueOrThrow({ where: { id: row.id } })) });
    }),
  );

  // ---------- Finance (super admin, admin) ----------

  router.get(
    '/admin/payments',
    finance,
    asyncRoute(async (req, res) => {
      const status = text(req.query.status);
      const where = (PAYMENT_STATUSES as readonly string[]).includes(status) ? { status } : {};
      const [rows, ledger] = await Promise.all([
        prisma.payment.findMany({ where, orderBy: { createdAt: 'desc' }, take: 200 }),
        prisma.ledgerEntry.groupBy({ by: ['payee', 'currency', 'kind'], _sum: { amountMinor: true }, _count: { _all: true } }),
      ]);
      const users = await prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((row) => row.userId))] } }, select: { id: true, phoneE164: true, profile: { select: { displayName: true } } } });
      const byId = new Map(users.map((user) => [user.id, user]));
      res.json({
        provider: { key: paymentProvider().key, label: paymentProvider().label, available: paymentProvider().available() },
        totals: ledger.map((row) => ({ payee: row.payee, currency: row.currency, kind: row.kind, amountMinor: String(row._sum.amountMinor ?? 0n), count: row._count._all })),
        items: rows.map((row) => ({ ...out(row), phone: row.phoneE164, payer: byId.get(row.userId)?.profile?.displayName ?? byId.get(row.userId)?.phoneE164 ?? null })),
      });
    }),
  );

  router.post(
    '/admin/payments/:id/refund',
    finance,
    asyncRoute(async (req, res) => {
      const parsed = refundSchema.safeParse(req.body);
      if (!parsed.success) return sendProblem(res, 422, 'validation_failed', 'Say why the payment is refunded.');
      const id = String(req.params.id).toLowerCase();
      if (!isUuid(id)) return sendProblem(res, 404, 'not_found', 'Payment not found.');
      const { userId } = actorOf(res.locals);
      const result = await refundPayment(prisma, id, userId, parsed.data.note);
      if (!result.ok) return sendProblem(res, result.code === 'not_found' ? 404 : 409, result.code, result.detail);
      await prisma.auditLog.create({ data: { actorId: userId, action: 'payment.refunded', entityType: 'Payment', entityId: id, before: { status: 'succeeded' }, after: { status: 'refunded' }, note: parsed.data.note, requestId: requestIdOf(res) } });
      res.json({ payment: out(await prisma.payment.findUniqueOrThrow({ where: { id } })) });
    }),
  );

  router.post(
    '/admin/payments/jobs/reconcile',
    finance,
    asyncRoute(async (_req, res) => {
      res.json(await reconcilePayments(prisma));
    }),
  );

  return router;
}
