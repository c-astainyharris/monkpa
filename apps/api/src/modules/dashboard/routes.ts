import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import { ListingStatus, type PrismaClient } from '@prisma/client';
import { sendProblem } from '../../middleware/problem.js';
import { actorOf, optionalUser, requireUser, viewerOf } from '../../middleware/auth.js';
import { asyncRoute, isUuid, text } from '../../lib/http.js';
import { authConfig } from '../auth/config.js';
import { readCookies } from '../auth/cookies.js';
import { thumbUrl } from '../media/media.js';
import { TAP_NOTE, dayOf, daySeries, isBot, totals, viewerHash } from './stats.js';

/** REQ-DASH-001: listing views and the lister dashboard ("GET /dashboard/* — owner, own listings only"). */

const DAY_MS = 86_400_000;
const VISITOR_COOKIE = 'mk_vid';
const LIVE: ListingStatus[] = [ListingStatus.active, ListingStatus.needs_confirmation];

export function dashboardRoutes(prisma: PrismaClient) {
  const router = Router();
  const authed = requireUser(prisma);
  const secret = () => authConfig().otpSecret;

  // The listing page reports a view once it is open. Counted once per viewer per day; the
  // owner's own views, bots and listings that are not live are ignored (still 204).
  router.post(
    '/listings/:id/views',
    optionalUser(prisma),
    asyncRoute(async (req, res) => {
      const id = String(req.params.id);
      if (!isUuid(id)) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      const listing = await prisma.listing.findFirst({ where: { id: id.toLowerCase(), deletedAt: null, status: { in: LIVE } }, select: { id: true, ownerId: true } });
      if (!listing) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      const userId = viewerOf(res.locals);
      let visitorId = readCookies(req)[VISITOR_COOKIE];
      if (!userId && !/^[A-Za-z0-9_-]{22}$/.test(visitorId ?? '')) {
        // An anonymous visitor id: random, httpOnly, used only to count a view once a day.
        visitorId = randomBytes(16).toString('base64url');
        const { cookieSecure, cookieDomain } = authConfig();
        res.cookie(VISITOR_COOKIE, visitorId, { httpOnly: true, sameSite: 'lax', secure: cookieSecure, path: '/api/v1', maxAge: 365 * DAY_MS, ...(cookieDomain ? { domain: cookieDomain } : {}) });
      }
      if (userId === listing.ownerId || isBot(req.get('user-agent'))) return res.status(204).end();
      const hash = viewerHash(secret(), { userId, visitorId });
      if (hash) await prisma.listingView.createMany({ data: [{ listingId: listing.id, day: dayOf(new Date()), viewerHash: hash }], skipDuplicates: true });
      res.status(204).end();
    }),
  );

  /** Views per listing per day, and contact events by other people, since `since`. */
  async function activity(listingIds: string[], ownerId: string, since: Date) {
    if (!listingIds.length) return { views: [], contacts: [] };
    const [views, contacts] = await Promise.all([
      prisma.listingView.groupBy({ by: ['listingId', 'day'], where: { listingId: { in: listingIds }, day: { gte: dayOf(since) } }, _count: { _all: true } }),
      prisma.contactEvent.findMany({ where: { listingId: { in: listingIds }, createdAt: { gte: since }, userId: { not: ownerId } }, select: { listingId: true, kind: true, createdAt: true, userId: true } }),
    ]);
    return { views: views.map((row) => ({ listingId: row.listingId, day: row.day, count: row._count._all })), contacts };
  }

  router.get(
    '/dashboard/overview',
    authed,
    asyncRoute(async (_req, res) => {
      const { userId } = actorOf(res.locals);
      const now = new Date();
      const since = new Date(dayOf(now).getTime() - 29 * DAY_MS);
      const listings = await prisma.listing.findMany({
        where: { ownerId: userId, deletedAt: null },
        orderBy: { updatedAt: 'desc' },
        select: {
          id: true,
          title: true,
          status: true,
          priceAmountMinor: true,
          currency: true,
          pricePeriod: true,
          verificationLevel: true,
          confirmDueAt: true,
          lastConfirmedAt: true,
          updatedAt: true,
          community: { select: { name: true } },
          media: { where: { kind: 'photo' }, orderBy: { sortOrder: 'asc' }, take: 1, select: { secureUrl: true } },
          _count: { select: { favorites: true } },
        },
      });
      const ids = listings.map((item) => item.id);
      const [{ views, contacts }, rejections, needsInfo] = await Promise.all([
        activity(ids, userId, since),
        prisma.listingStatusHistory.findMany({
          where: { listingId: { in: listings.filter((item) => item.status === ListingStatus.rejected).map((item) => item.id) }, toStatus: ListingStatus.rejected },
          orderBy: { occurredAt: 'desc' },
          select: { listingId: true, reasonCode: true, note: true },
        }),
        prisma.verification.findMany({ where: { listingId: { in: ids }, status: 'needs_info' }, select: { listingId: true, note: true } }),
      ]);
      const count = (status: ListingStatus) => listings.filter((item) => item.status === status).length;
      const series = daySeries(30, now, views, contacts);
      const perListing = (id: string) => ({
        views: views.filter((row) => row.listingId === id).reduce((sum, row) => sum + row.count, 0),
        callTaps: contacts.filter((event) => event.listingId === id && event.kind === 'call_tap').length,
        whatsappTaps: contacts.filter((event) => event.listingId === id && event.kind === 'whatsapp_tap').length,
      });

      // What needs the lister now, most urgent first.
      const soon = now.getTime() + 2 * DAY_MS;
      const attention = [
        ...listings
          .filter((item) => item.status === ListingStatus.needs_confirmation || item.status === ListingStatus.hidden)
          .map((item) => ({ kind: 'confirm_overdue', listingId: item.id, title: item.title, detail: item.status === ListingStatus.hidden ? 'Hidden from search until you confirm it is still free.' : 'Not recently confirmed: it shows lower in search.', dueAt: item.confirmDueAt?.toISOString() ?? null })),
        ...listings
          .filter((item) => item.status === ListingStatus.active && item.confirmDueAt && item.confirmDueAt.getTime() <= soon)
          .map((item) => ({ kind: 'confirm_due', listingId: item.id, title: item.title, detail: 'Confirmation due soon. Unconfirmed listings drop in search, then hide.', dueAt: item.confirmDueAt!.toISOString() })),
        ...needsInfo.map((row) => ({ kind: 'verification_needs_info', listingId: row.listingId, title: listings.find((item) => item.id === row.listingId)?.title ?? '', detail: row.note ? `MonKpa asked for more proof: ${row.note}` : 'MonKpa asked for more proof for your badge.', dueAt: null })),
        ...listings
          .filter((item) => item.status === ListingStatus.rejected)
          .map((item) => {
            const reason = rejections.find((row) => row.listingId === item.id);
            return { kind: 'rejected', listingId: item.id, title: item.title, detail: reason?.note || reason?.reasonCode?.replace(/_/g, ' ') || 'Needs changes before it can go live.', dueAt: null };
          }),
      ];

      res.json({
        counts: {
          total: listings.length,
          active: count(ListingStatus.active) + count(ListingStatus.needs_confirmation),
          pending: count(ListingStatus.pending) + count(ListingStatus.queued),
          rejected: count(ListingStatus.rejected),
          hidden: count(ListingStatus.hidden),
          closed: count(ListingStatus.closed) + count(ListingStatus.expired),
          drafts: count(ListingStatus.draft),
        },
        last30Days: {
          ...totals(series),
          // Different people who opened the number or tapped Call/WhatsApp.
          leads: new Set(contacts.map((event) => event.userId)).size,
        },
        saves: listings.filter((item) => LIVE.includes(item.status)).reduce((sum, item) => sum + item._count.favorites, 0),
        confirmationsDue: attention.filter((item) => item.kind === 'confirm_due' || item.kind === 'confirm_overdue').length,
        attention,
        recent: listings.slice(0, 6).map((item) => ({
          id: item.id,
          title: item.title,
          status: item.status,
          place: item.community?.name ?? null,
          priceAmountMinor: item.priceAmountMinor.toString(),
          currency: item.currency,
          pricePeriod: item.pricePeriod,
          verificationLevel: item.verificationLevel,
          coverUrl: thumbUrl(item.media[0]?.secureUrl),
          lastConfirmedAt: item.lastConfirmedAt?.toISOString() ?? null,
          updatedAt: item.updatedAt.toISOString(),
          saves: item._count.favorites,
          last30Days: perListing(item.id),
        })),
        tapNote: TAP_NOTE,
      });
    }),
  );

  router.get(
    '/dashboard/listings/:id/stats',
    authed,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const id = String(req.params.id);
      const listing = isUuid(id)
        ? await prisma.listing.findFirst({
            where: { id: id.toLowerCase(), ownerId: userId, deletedAt: null },
            select: { id: true, title: true, status: true, createdAt: true, community: { select: { name: true } }, _count: { select: { favorites: true } } },
          })
        : null;
      if (!listing) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      const days = text(req.query.days) === '30' ? 30 : 7;
      const now = new Date();
      const since = new Date(dayOf(now).getTime() - (days - 1) * DAY_MS);
      const { views, contacts } = await activity([listing.id], userId, since);
      const series = daySeries(days, now, views, contacts);
      res.json({
        listing: { id: listing.id, title: listing.title, status: listing.status, place: listing.community?.name ?? null, createdAt: listing.createdAt.toISOString() },
        days,
        totals: { ...totals(series), leads: new Set(contacts.map((event) => event.userId)).size, saves: listing._count.favorites },
        // Newest day first, as on the analytics screen.
        series: series.reverse(),
        tapNote: TAP_NOTE,
      });
    }),
  );

  return router;
}

