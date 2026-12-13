/**
 * Promotions (feature.promotions; off at launch): featured slots and sponsored banners for one
 * community, bought with mobile money. Shown apart from the ranked results and always labelled,
 * so a promotion never changes the rank or the badge. While the switch is off every path here
 * answers 404 (the feature gate runs first).
 */
import { randomUUID } from 'node:crypto';
import { Router, type Response } from 'express';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { sendProblem } from '../../middleware/problem.js';
import { actorOf, requireRole, requireUser } from '../../middleware/auth.js';
import { asyncRoute, isUuid, text } from '../../lib/http.js';
import { getNumberSetting } from '../../settings.js';
import { notify } from '../notify/service.js';
import { refuseRestricted } from '../cases/users.js';
import { normalizePhone } from '../auth/phone.js';
import { thumbUrl } from '../media/media.js';
import { paymentProvider } from '../payments/providers.js';
import { out as paymentOut, refundPayment, registerPurpose, startPayment } from '../payments/service.js';
import { money } from '../payments/rules.js';
import { DURATIONS, checkBannerText, promotionPrice, rotate, slotsLeft } from './rules.js';

const createSchema = z.object({
  kind: z.enum(['featured', 'banner']),
  listingId: z.string().uuid(),
  days: z.number().int().refine((d) => (DURATIONS as readonly number[]).includes(d), 'Choose 7, 14 or 30 days.'),
  text: z.string().max(200).optional(),
}).strict();
const paySchema = z.object({ phone: z.string().trim().min(7).max(20) }).strict();
const decisionSchema = z.object({ outcome: z.enum(['approve', 'reject']), reason: z.string().trim().max(300).optional() }).strict();
const PUBLIC_STATUSES = ['active', 'needs_confirmation'] as const;

type PromotionRow = Awaited<ReturnType<PrismaClient['promotion']['findUniqueOrThrow']>>;

/** Start a run: now, for its days. */
const runFrom = (days: number, now = new Date()) => ({ startsAt: now, endsAt: new Date(now.getTime() + days * 86_400_000) });

registerPurpose('promotion', {
  feature: 'promotions',
  url: () => '/promotions',
  describe: () => 'your promotion',
  async onSucceeded(tx, payment) {
    const row = await tx.promotion.findUnique({ where: { id: payment.refId } });
    if (!row || row.status !== 'pending_payment') return;
    // A featured listing was already reviewed; a banner's words are reviewed first.
    await tx.promotion.update({ where: { id: row.id }, data: { paymentId: payment.id, ...(row.kind === 'featured' ? { status: 'active', ...runFrom(row.days) } : { status: 'pending_review' }) } });
  },
});

async function communityState(prisma: PrismaClient, communityId: string, now = new Date()) {
  const [confirmed, activeFeatured, min, slots] = await Promise.all([
    prisma.listing.count({ where: { communityId, deletedAt: null, status: 'active' } }),
    prisma.promotion.count({ where: { communityId, kind: 'featured', status: { in: ['active', 'pending_payment'] }, OR: [{ endsAt: null }, { endsAt: { gt: now } }] } }),
    getNumberSetting(prisma, 'promotions.min_confirmed_listings'),
    getNumberSetting(prisma, 'promotions.featured_slots'),
  ]);
  return { confirmed, min, slots, ...slotsLeft(confirmed, min, activeFeatured, slots) };
}

export function promotionRoutes(prisma: PrismaClient) {
  const router = Router();
  const authed = requireUser(prisma);
  const restricted = refuseRestricted(prisma);
  const moderators = requireRole(prisma, 'super_admin', 'admin', 'moderator');
  const requestIdOf = (res: Response) => String(res.locals.requestId ?? randomUUID());

  const out = async (row: PromotionRow) => {
    const listing = await prisma.listing.findUnique({ where: { id: row.listingId }, select: { id: true, title: true, community: { select: { name: true } } } });
    return {
      id: row.id,
      kind: row.kind,
      status: row.status,
      text: row.text,
      days: row.days,
      amount: { amountMinor: String(row.amountMinor), currency: row.currency, label: money(Number(row.amountMinor), row.currency) },
      startsAt: row.startsAt?.toISOString() ?? null,
      endsAt: row.endsAt?.toISOString() ?? null,
      rejectReason: row.rejectReason,
      impressions: row.impressions,
      clicks: row.clicks,
      listing: listing ? { id: listing.id, title: listing.title, community: listing.community?.name ?? null } : null,
      createdAt: row.createdAt.toISOString(),
    };
  };

  // ---------- Public: what shows beside search ----------

  // Featured listings and one banner for a community. Labelled; separate from ranked results.
  router.get(
    '/promotions/slots',
    asyncRoute(async (req, res) => {
      const communityId = text(req.query.communityId).toLowerCase();
      if (!isUuid(communityId)) return res.json({ featured: [], banner: null });
      const now = new Date();
      const rows = await prisma.promotion.findMany({ where: { communityId, status: 'active', startsAt: { lte: now }, endsAt: { gt: now } } });
      const listings = await prisma.listing.findMany({
        where: { id: { in: rows.map((row) => row.listingId) }, deletedAt: null, status: { in: [...PUBLIC_STATUSES] } },
        select: { id: true, title: true, priceAmountMinor: true, currency: true, pricePeriod: true, verificationLevel: true, media: { where: { kind: 'photo' }, orderBy: { sortOrder: 'asc' }, take: 1, select: { secureUrl: true } } },
      });
      const byId = new Map(listings.map((item) => [item.id, item]));
      const live = rows.filter((row) => byId.has(row.listingId));
      const featured = rotate(live.filter((row) => row.kind === 'featured'), Math.floor(now.getTime() / 3600_000));
      const banners = live.filter((row) => row.kind === 'banner');
      const banner = banners.length ? banners[Math.floor(now.getTime() / 60_000) % banners.length] : null;
      const shown = [...featured.map((row) => row.id), ...(banner ? [banner.id] : [])];
      if (shown.length) await prisma.promotion.updateMany({ where: { id: { in: shown } }, data: { impressions: { increment: 1 } } });
      const card = (listingId: string) => {
        const item = byId.get(listingId)!;
        return { id: item.id, title: item.title, priceAmountMinor: String(item.priceAmountMinor), currency: item.currency, pricePeriod: item.pricePeriod, verificationLevel: item.verificationLevel, coverUrl: thumbUrl(item.media[0]?.secureUrl) };
      };
      res.json({
        featured: featured.map((row) => ({ promotionId: row.id, label: 'Featured', listing: card(row.listingId) })),
        banner: banner ? { promotionId: banner.id, label: 'Sponsored', text: banner.text, listing: card(banner.listingId) } : null,
      });
    }),
  );

  router.post(
    '/promotions/:id/click',
    asyncRoute(async (req, res) => {
      const id = String(req.params.id).toLowerCase();
      if (isUuid(id)) await prisma.promotion.updateMany({ where: { id, status: 'active' }, data: { clicks: { increment: 1 } } });
      res.status(204).end();
    }),
  );

  // ---------- Listers ----------

  // Price and whether the listing's community takes promotions.
  router.get(
    '/promotions/quote',
    authed,
    asyncRoute(async (req, res) => {
      const listingId = text(req.query.listingId).toLowerCase();
      const { userId } = actorOf(res.locals);
      const listing = isUuid(listingId) ? await prisma.listing.findFirst({ where: { id: listingId, ownerId: userId, deletedAt: null }, select: { id: true, title: true, status: true, communityId: true, community: { select: { name: true } } } }) : null;
      if (!listing) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      const [featuredWeek, bannerWeek] = await Promise.all([getNumberSetting(prisma, 'pricing.featured_week_usd_cents'), getNumberSetting(prisma, 'pricing.banner_week_usd_cents')]);
      const state = listing.communityId ? await communityState(prisma, listing.communityId) : null;
      res.json({
        listing: { id: listing.id, title: listing.title, status: listing.status, community: listing.community?.name ?? null },
        community: state,
        prices: DURATIONS.map((days) => ({ days, featured: money(promotionPrice(featuredWeek, days), 'USD'), banner: money(promotionPrice(bannerWeek, days), 'USD') })),
        provider: { key: paymentProvider().key, label: paymentProvider().label, available: paymentProvider().available() },
      });
    }),
  );

  router.post(
    '/promotions',
    authed,
    restricted,
    asyncRoute(async (req, res) => {
      const parsed = createSchema.safeParse(req.body);
      if (!parsed.success) return sendProblem(res, 422, 'validation_failed', parsed.error.issues[0]?.message ?? 'Check the promotion.', { errors: parsed.error.issues.map((issue) => ({ field: issue.path.join('.'), code: issue.code, message: issue.message })) });
      const body = parsed.data;
      const { userId } = actorOf(res.locals);
      const listing = await prisma.listing.findFirst({ where: { id: body.listingId.toLowerCase(), ownerId: userId, deletedAt: null }, select: { id: true, status: true, communityId: true } });
      if (!listing) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      if (listing.status !== 'active') return sendProblem(res, 409, 'promotions.listing_not_live', 'Only a live listing confirmed on time can be promoted.');
      if (!listing.communityId) return sendProblem(res, 422, 'promotions.no_community', 'Choose the listing\'s community first.');
      let bannerText: string | null = null;
      if (body.kind === 'banner') {
        const problem = checkBannerText(body.text ?? '');
        if (problem) return sendProblem(res, 422, 'validation_failed', problem, { errors: [{ field: 'text', code: 'promotions.text', message: problem }] });
        bannerText = body.text!.trim();
      }
      const state = await communityState(prisma, listing.communityId);
      if (!state.open) return sendProblem(res, 409, 'promotions.community_not_ready', state.reason);
      if (body.kind === 'featured' && state.left < 1) return sendProblem(res, 409, 'promotions.no_slots', 'All featured slots in this community are taken. Try again when one ends.');
      const open = await prisma.promotion.findFirst({ where: { listingId: listing.id, kind: body.kind, status: { in: ['pending_payment', 'pending_review', 'active'] }, OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }] } });
      if (open) return sendProblem(res, 409, 'promotions.duplicate', 'This listing already has one running or waiting.');
      const weekly = await getNumberSetting(prisma, body.kind === 'featured' ? 'pricing.featured_week_usd_cents' : 'pricing.banner_week_usd_cents');
      const row = await prisma.promotion.create({ data: { kind: body.kind, ownerId: userId, listingId: listing.id, communityId: listing.communityId, text: bannerText, days: body.days, amountMinor: BigInt(promotionPrice(weekly, body.days)), currency: 'USD' } });
      res.status(201).json({ promotion: await out(row) });
    }),
  );

  router.post(
    '/promotions/:id/pay',
    authed,
    restricted,
    asyncRoute(async (req, res) => {
      const parsed = paySchema.safeParse(req.body);
      if (!parsed.success) return sendProblem(res, 422, 'validation_failed', 'Enter the number to pay from.');
      const { userId } = actorOf(res.locals);
      const id = String(req.params.id).toLowerCase();
      const row = isUuid(id) ? await prisma.promotion.findFirst({ where: { id, ownerId: userId } }) : null;
      if (!row) return sendProblem(res, 404, 'not_found', 'Promotion not found.');
      if (row.status !== 'pending_payment') return sendProblem(res, 409, 'invalid_transition', `This promotion is ${row.status.replace('_', ' ')}.`);
      const provider = paymentProvider();
      if (!provider.available()) return sendProblem(res, 503, 'payments.provider_unavailable', `${provider.label} is not connected yet.`);
      const phone = normalizePhone(parsed.data.phone, true);
      if (!phone.ok) return sendProblem(res, 422, 'validation_failed', 'Use a Liberian mobile-money number.', { errors: [{ field: 'phone', code: 'phone.invalid', message: 'Use a Liberian mobile-money number.' }] });
      const pending = await prisma.payment.findFirst({ where: { purpose: 'promotion', refId: row.id, status: 'pending' } });
      if (pending) return sendProblem(res, 409, 'payments.already_pending', 'A payment is waiting for approval on the phone.', { data: { payment: paymentOut(pending) } });
      const payment = await startPayment(prisma, { userId, purpose: 'promotion', refId: row.id, amountMinor: Number(row.amountMinor), currency: row.currency, phoneE164: phone.e164, description: `MonKpa ${row.kind} ${row.days} days` });
      res.status(201).json({ payment: paymentOut(payment) });
    }),
  );

  router.get(
    '/promotions',
    authed,
    asyncRoute(async (_req, res) => {
      const { userId } = actorOf(res.locals);
      const rows = await prisma.promotion.findMany({ where: { ownerId: userId }, orderBy: { createdAt: 'desc' }, take: 100 });
      res.json({ items: await Promise.all(rows.map(out)) });
    }),
  );

  router.post(
    '/promotions/:id/cancel',
    authed,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const id = String(req.params.id).toLowerCase();
      const row = isUuid(id) ? await prisma.promotion.findFirst({ where: { id, ownerId: userId } }) : null;
      if (!row) return sendProblem(res, 404, 'not_found', 'Promotion not found.');
      if (row.status !== 'pending_payment') return sendProblem(res, 409, 'invalid_transition', 'Only an unpaid promotion can be cancelled. Ask support about a paid one.');
      await prisma.promotion.update({ where: { id: row.id }, data: { status: 'cancelled' } });
      res.json({ promotion: await out(await prisma.promotion.findUniqueOrThrow({ where: { id: row.id } })) });
    }),
  );

  // ---------- Moderators ----------

  router.get(
    '/admin/promotions',
    moderators,
    asyncRoute(async (req, res) => {
      const status = text(req.query.status) || 'pending_review';
      const rows = await prisma.promotion.findMany({ where: status === 'all' ? {} : { status }, orderBy: { createdAt: 'asc' }, take: 200 });
      res.json({ items: await Promise.all(rows.map(out)) });
    }),
  );

  router.post(
    '/admin/promotions/:id/decision',
    moderators,
    asyncRoute(async (req, res) => {
      const parsed = decisionSchema.safeParse(req.body);
      if (!parsed.success) return sendProblem(res, 422, 'validation_failed', 'Choose approve or reject.');
      if (parsed.data.outcome === 'reject' && !parsed.data.reason) return sendProblem(res, 422, 'validation_failed', 'Say why the banner is rejected.', { errors: [{ field: 'reason', code: 'required', message: 'Say why.' }] });
      const { userId } = actorOf(res.locals);
      const id = String(req.params.id).toLowerCase();
      const row = isUuid(id) ? await prisma.promotion.findUnique({ where: { id } }) : null;
      if (!row) return sendProblem(res, 404, 'not_found', 'Promotion not found.');
      if (row.status !== 'pending_review') return sendProblem(res, 409, 'invalid_transition', `This promotion is ${row.status}.`);
      const approve = parsed.data.outcome === 'approve';
      const moved = await prisma.promotion.updateMany({ where: { id, status: 'pending_review' }, data: approve ? { status: 'active', reviewedBy: userId, ...runFrom(row.days) } : { status: 'rejected', reviewedBy: userId, rejectReason: parsed.data.reason } });
      if (moved.count !== 1) return sendProblem(res, 409, 'invalid_transition', 'This promotion changed. Reload.');
      let refunded = false;
      if (!approve && row.paymentId) refunded = (await refundPayment(prisma, row.paymentId, userId, `Banner rejected: ${parsed.data.reason}`)).ok;
      await prisma.auditLog.create({ data: { actorId: userId, action: approve ? 'promotion.approved' : 'promotion.rejected', entityType: 'Promotion', entityId: id, before: { status: row.status }, after: { status: approve ? 'active' : 'rejected', refunded }, note: parsed.data.reason ?? null, requestId: requestIdOf(res) } });
      await notify(prisma, { userId: row.ownerId, template: approve ? 'promotion.live' : 'promotion.rejected', dedupeKey: `promotion:${id}:${approve ? 'live' : 'rejected'}`, data: { text: approve ? `Your banner is live for ${row.days} days.` : `Your banner was not approved: ${parsed.data.reason}.${refunded ? ' The payment is refunded.' : ''}`, url: '/promotions' } });
      res.json({ promotion: await out(await prisma.promotion.findUniqueOrThrow({ where: { id } })), refunded });
    }),
  );

  router.post(
    '/admin/promotions/jobs/end',
    moderators,
    asyncRoute(async (_req, res) => {
      res.json(await endPromotions(prisma));
    }),
  );

  return router;
}

/** Runs past their end date end; unpaid ones older than a day are dropped. */
export async function endPromotions(prisma: PrismaClient, now = new Date()) {
  const ended = await prisma.promotion.updateMany({ where: { status: 'active', endsAt: { lte: now } }, data: { status: 'ended' } });
  const dropped = await prisma.promotion.updateMany({ where: { status: 'pending_payment', createdAt: { lt: new Date(now.getTime() - 86_400_000) }, paymentId: null }, data: { status: 'cancelled' } });
  return { ended: ended.count, dropped: dropped.count };
}

export function startPromotionJobs(prisma: PrismaClient) {
  setInterval(() => void endPromotions(prisma).catch((error) => console.error('[promotions] end', error)), 30 * 60_000).unref();
}
