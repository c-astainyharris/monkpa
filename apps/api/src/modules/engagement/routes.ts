import { Router, type Response } from 'express';
import { ListingStatus, Prisma, type PrismaClient } from '@prisma/client';
import { refuseRestricted } from '../cases/users.js';
import { z } from 'zod';
import { sendProblem } from '../../middleware/problem.js';
import { actorOf, requireUser } from '../../middleware/auth.js';
import { asyncRoute, isUuid, jsonSafe } from '../../lib/http.js';
import { getBooleanSetting, getNumberSetting } from '../../settings.js';
import { authConfig } from '../auth/config.js';
import { onAlreadyRentedReport } from '../availability/routes.js';
import {
  REPEAT_REPORT_DAYS,
  REPEAT_REPORT_USERS,
  REPORT_REASONS,
  REPORTS_PER_DAY,
  TAPS_PER_HOUR,
  openReportKey,
  retryAfterSeconds,
  telLink,
  whatsappLink,
} from './rules.js';

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

/** Listings the public can see and contact. */
export const PUBLIC_STATUSES: ListingStatus[] = [ListingStatus.active, ListingStatus.needs_confirmation];

const placeSelect = { select: { id: true, name: true } } as const;

/** What a saved room or a contact-history row shows: enough for a card, never the phone. */
const summarySelect = {
  id: true,
  title: true,
  priceAmountMinor: true,
  currency: true,
  pricePeriod: true,
  status: true,
  verificationLevel: true,
  lastConfirmedAt: true,
  deletedAt: true,
  community: placeSelect,
  district: placeSelect,
  county: placeSelect,
  media: { where: { kind: 'photo' }, orderBy: { sortOrder: 'asc' }, take: 1, select: { secureUrl: true } },
} satisfies Prisma.ListingSelect;

type Summary = Prisma.ListingGetPayload<{ select: typeof summarySelect }>;

/** "available" is false once the room is rented, hidden, expired or removed. */
const toSummary = (listing: Summary) => {
  const { deletedAt, ...rest } = listing;
  return {
    ...jsonSafe(rest),
    available: !deletedAt && PUBLIC_STATUSES.includes(listing.status),
    rented: !deletedAt && listing.status === ListingStatus.closed,
  };
};

const listingUrl = (id: string) => `${authConfig().webOrigins[0] ?? ''}/listing/${id}`;

function rateLimited(res: Response, detail: string, retryAfter: number) {
  return sendProblem(res, 429, 'rate_limited', detail, { headers: { 'Retry-After': String(retryAfter) } });
}

const reportSchema = z
  .object({
    listingId: z.string().uuid(),
    reason: z.enum(REPORT_REASONS),
    note: z.string().trim().max(1000).optional(),
  })
  .strict();

const tapSchema = z
  .object({
    listingId: z.string().uuid(),
    kind: z.enum(['call_tap', 'whatsapp_tap']),
  })
  .strict();

/**
 * REQ-CON-001 contact reveal and taps, REQ-FAV-001 favourites and contact history,
 * REQ-RPT-001 reports. Every route here needs a signed-in user.
 */
export function engagementRoutes(prisma: PrismaClient) {
  const router = Router();
  const authed = requireUser(prisma);
  // Reports and users admin: a restricted account cannot do these.
  const restricted = refuseRestricted(prisma);

  // A hidden listing's page still opens (REQ-AVL-001), so its owner can still be reached.
  const findPublicListing = (id: string) =>
    prisma.listing.findFirst({
      where: { id: id.toLowerCase(), deletedAt: null, status: { in: [...PUBLIC_STATUSES, ListingStatus.hidden] } },
      select: {
        id: true,
        title: true,
        ownerId: true,
        owner: { select: { phoneE164: true, profile: { select: { displayName: true, whatsappE164: true } } } },
      },
    });

  // ---------- Contact reveal (REQ-CON-001) ----------
  // The number is never in the listing page; it comes only from this call, after sign-in.
  router.post(
    '/listings/:id/contact-reveal',
    authed,
    restricted,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const id = String(req.params.id ?? '');
      if (!isUuid(id)) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      const listing = await findPublicListing(id);
      if (!listing) return sendProblem(res, 404, 'not_found', 'Listing not found.');

      const now = Date.now();
      // Showing the same number again within a day is the same reveal (also covers a retried
      // request), so it does not use up the limit or write another row.
      const earlier = await prisma.contactEvent.findFirst({
        where: { userId, listingId: listing.id, kind: 'reveal', createdAt: { gte: new Date(now - DAY_MS) } },
        select: { id: true },
      });

      if (!earlier) {
        const [perHour, perDay] = await Promise.all([
          getNumberSetting(prisma, 'contact.reveal.per_hour'),
          getNumberSetting(prisma, 'contact.reveal.per_day'),
        ]);
        const hourStart = new Date(now - HOUR_MS);
        const dayStart = new Date(now - DAY_MS);
        const [inHour, inDay] = await Promise.all([
          prisma.contactEvent.count({ where: { userId, kind: 'reveal', createdAt: { gte: hourStart } } }),
          prisma.contactEvent.count({ where: { userId, kind: 'reveal', createdAt: { gte: dayStart } } }),
        ]);
        if (inHour >= perHour || inDay >= perDay) {
          const windowStart = inHour >= perHour ? hourStart : dayStart;
          const oldest = await prisma.contactEvent.findFirst({
            where: { userId, kind: 'reveal', createdAt: { gte: windowStart } },
            orderBy: { createdAt: 'asc' },
            select: { createdAt: true },
          });
          const retry = retryAfterSeconds(oldest?.createdAt, inHour >= perHour ? HOUR_MS : DAY_MS, now);
          const limit = inHour >= perHour ? `${perHour} numbers an hour` : `${perDay} numbers a day`;
          return rateLimited(res, `You can see up to ${limit}. Try again later.`, retry);
        }
        await prisma.contactEvent.create({ data: { userId, listingId: listing.id, kind: 'reveal' } });
      }

      const phone = listing.owner.phoneE164;
      const whatsapp = listing.owner.profile?.whatsappE164 || phone;
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        contact: {
          name: listing.owner.profile?.displayName ?? null,
          phone,
          whatsapp,
          callUrl: telLink(phone),
          whatsappUrl: whatsappLink(whatsapp, listing.title, listingUrl(listing.id)),
        },
      });
    }),
  );

  // Call and WhatsApp taps, counted for the lister's dashboard (labelled taps, not calls).
  router.post(
    '/contact-events',
    authed,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const body = tapSchema.parse(req.body);
      const listing = await findPublicListing(body.listingId);
      if (!listing) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      const since = new Date(Date.now() - HOUR_MS);
      const taps = await prisma.contactEvent.count({
        where: { userId, kind: { in: ['call_tap', 'whatsapp_tap'] }, createdAt: { gte: since } },
      });
      if (taps >= TAPS_PER_HOUR) return rateLimited(res, 'Too many taps. Try again later.', 3600);
      await prisma.contactEvent.create({ data: { userId, listingId: listing.id, kind: body.kind } });
      res.status(204).end();
    }),
  );

  // Contact history: the rooms this user revealed, called or messaged, newest first.
  router.get(
    '/users/me/contacts',
    authed,
    asyncRoute(async (_req, res) => {
      const { userId } = actorOf(res.locals);
      const events = await prisma.contactEvent.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 300,
        select: { listingId: true, kind: true, createdAt: true },
      });
      // One row per listing: its latest contact, and whether a call or WhatsApp tap happened.
      const byListing = new Map<string, { kind: string; at: Date }>();
      for (const event of events) {
        const seen = byListing.get(event.listingId);
        if (!seen) byListing.set(event.listingId, { kind: event.kind, at: event.createdAt });
        else if (seen.kind === 'reveal' && event.kind !== 'reveal') seen.kind = event.kind;
      }
      const ids = [...byListing.keys()].slice(0, 50);
      const listings = await prisma.listing.findMany({ where: { id: { in: ids } }, select: summarySelect });
      const found = new Map(listings.map((listing) => [listing.id, listing]));
      const items = ids
        .filter((id) => found.has(id))
        .map((id) => {
          const last = byListing.get(id)!;
          return { listingId: id, kind: last.kind, at: last.at.toISOString(), listing: toSummary(found.get(id)!) };
        });
      res.json({ items });
    }),
  );

  // ---------- Favourites (REQ-FAV-001) ----------
  router.get(
    '/favorites',
    authed,
    asyncRoute(async (_req, res) => {
      const { userId } = actorOf(res.locals);
      const rows = await prisma.favorite.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 200,
        select: { createdAt: true, listing: { select: summarySelect } },
      });
      res.json({
        items: rows.map((row) => ({ listingId: row.listing.id, savedAt: row.createdAt.toISOString(), listing: toSummary(row.listing) })),
      });
    }),
  );

  // Idempotent: saving twice is the same as saving once.
  router.put(
    '/favorites/:listingId',
    authed,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const id = String(req.params.listingId ?? '');
      if (!isUuid(id)) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      const listing = await findPublicListing(id);
      if (!listing) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      await prisma.favorite.upsert({
        where: { userId_listingId: { userId, listingId: listing.id } },
        update: {},
        create: { userId, listingId: listing.id },
      });
      res.json({ saved: true, listingId: listing.id });
    }),
  );

  router.delete(
    '/favorites/:listingId',
    authed,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const id = String(req.params.listingId ?? '');
      if (isUuid(id)) await prisma.favorite.deleteMany({ where: { userId, listingId: id.toLowerCase() } });
      res.status(204).end();
    }),
  );

  // ---------- Reports (REQ-RPT-001) ----------
  router.post(
    '/reports',
    authed,
    restricted,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const body = reportSchema.parse(req.body);
      const listingId = body.listingId.toLowerCase();
      const listing = await prisma.listing.findFirst({
        where: { id: listingId, deletedAt: null, status: { in: [...PUBLIC_STATUSES, ListingStatus.hidden, ListingStatus.suspended] } },
        select: { id: true, status: true, ownerId: true },
      });
      if (!listing) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      if (listing.ownerId === userId) {
        return sendProblem(res, 422, 'report.own_listing', 'You cannot report your own listing.');
      }

      const dayStart = new Date(Date.now() - DAY_MS);
      const today = await prisma.report.count({ where: { reporterId: userId, createdAt: { gte: dayStart } } });
      if (today >= REPORTS_PER_DAY) {
        const oldest = await prisma.report.findFirst({
          where: { reporterId: userId, createdAt: { gte: dayStart } },
          orderBy: { createdAt: 'asc' },
          select: { createdAt: true },
        });
        return rateLimited(res, `You can send up to ${REPORTS_PER_DAY} reports a day.`, retryAfterSeconds(oldest?.createdAt, DAY_MS));
      }

      const autoHide = body.reason === 'scam' && (await getBooleanSetting(prisma, 'report.scam.auto_hide'));
      const requestId = String(res.locals.requestId ?? '');

      try {
        const result = await prisma.$transaction(async (tx) => {
          // One case per listing while it is unresolved; later reports join it.
          let moderationCase = await tx.moderationCase.findFirst({
            where: { listingId: listing.id, status: { in: ['open', 'claimed'] } },
            orderBy: { createdAt: 'asc' },
          });
          if (!moderationCase) moderationCase = await tx.moderationCase.create({ data: { listingId: listing.id } });

          const report = await tx.report.create({
            data: {
              reporterId: userId,
              listingId: listing.id,
              reason: body.reason,
              note: body.note || null,
              caseId: moderationCase.id,
              openKey: openReportKey(listing.id, userId),
            },
            select: { id: true, reason: true, createdAt: true },
          });

          const since = new Date(Date.now() - REPEAT_REPORT_DAYS * DAY_MS);
          const reporters = await tx.report.groupBy({
            by: ['reporterId'],
            where: { listingId: listing.id, createdAt: { gte: since } },
          });
          const high = body.reason === 'scam' || reporters.length >= REPEAT_REPORT_USERS;
          if (high && moderationCase.priority !== 'high') {
            await tx.moderationCase.update({ where: { id: moderationCase.id }, data: { priority: 'high' } });
          }

          let hidden = listing.status === ListingStatus.suspended;
          if (autoHide && !hidden) {
            // Spec status flow: "any live status → suspended" on a scam report with auto-hide on.
            // It leaves search at once and waits for the super admin.
            await tx.listing.update({ where: { id: listing.id }, data: { status: ListingStatus.suspended, version: { increment: 1 } } });
            await tx.listingStatusHistory.create({
              data: {
                listingId: listing.id,
                fromStatus: listing.status,
                toStatus: ListingStatus.suspended,
                actorId: userId,
                reasonCode: 'report.scam.auto_hide',
                requestId,
              },
            });
            hidden = true;
          }
          return { report, caseId: moderationCase.id, priority: high ? 'high' : moderationCase.priority, hidden };
        });

        // "Already rented": ask the owner at once; two such reports may mark it unconfirmed.
        const rented = body.reason === 'already_rented' && !result.hidden ? await onAlreadyRentedReport(prisma, listing.id, userId, requestId) : null;
        res.status(201).json({
          report: { id: result.report.id, reason: result.report.reason, createdAt: result.report.createdAt.toISOString() },
          listingHidden: result.hidden,
          ownerAsked: rented?.sent ?? false,
          markedUnconfirmed: rented?.marked ?? false,
        });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          return sendProblem(res, 409, 'conflict', 'You already reported this listing. MonKpa is reviewing it.');
        }
        throw error;
      }
    }),
  );

  return router;
}
