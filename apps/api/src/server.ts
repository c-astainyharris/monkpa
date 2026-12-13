import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { Prisma, PrismaClient, ListingStatus } from '@prisma/client';
import { requestIdMiddleware } from './middleware/request-id.js';
import { problemErrorHandler, sendProblem } from './middleware/problem.js';
import { optionalUser, viewerOf } from './middleware/auth.js';
import { asyncRoute, jsonSafe, text, uuidParam } from './lib/http.js';
import { locationRoutes } from './modules/locations/routes.js';
import { communityIdsMentionedIn, publicPin } from './modules/locations/service.js';
import { authRoutes } from './modules/auth/routes.js';
import { authConfig } from './modules/auth/config.js';
import { csrfProtection } from './middleware/csrf.js';
import { engagementRoutes } from './modules/engagement/routes.js';
import { listingRoutes } from './modules/listings/routes.js';
import { moderationRoutes, startModerationJobs } from './modules/moderation/routes.js';
import { availabilityRoutes, startAvailabilityJobs } from './modules/availability/routes.js';
import { feedbackRoutes } from './modules/feedback/routes.js';
import { startVerificationJobs, verificationRoutes } from './modules/verification/routes.js';
import { PAGE_DEFAULT, PAGE_MAX, SORTS, approxMinor, convertBounds, decodeCursor, encodeCursor, paginate, searchHash, type Candidate, type Sort, type TextSignal } from './modules/search/ranking.js';
import { latestRate, rateRoutes } from './modules/search/rates.js';
import { mfaRoutes } from './modules/admin/mfa.js';
import { adminRoutes } from './modules/admin/routes.js';
import { notifyRoutes } from './modules/notify/routes.js';
import { dashboardRoutes } from './modules/dashboard/routes.js';
import { shareRoutes } from './modules/share/routes.js';
import { caseRoutes } from './modules/cases/routes.js';
import { agentRoutes } from './modules/agents/routes.js';
import { categoryAdminRoutes } from './modules/admin/categories.js';
import { chatRoutes, startChatJobs } from './modules/chat/routes.js';
import { attachRealtime } from './modules/chat/realtime.js';
import { reviewRoutes } from './modules/reviews/routes.js';
import { paymentRoutes } from './modules/payments/routes.js';
import { bookingRoutes, startBookingJobs } from './modules/booking/routes.js';
import { promotionRoutes, startPromotionJobs } from './modules/promotions/routes.js';
import { portalRoutes } from './modules/portal/routes.js';
import { askRoutes } from './modules/ask/routes.js';
import { disputeRoutes } from './modules/disputes/routes.js';
import { bulkRoutes } from './modules/bulk/routes.js';
import { paidListingIds, startPaymentJobs } from './modules/payments/service.js';
import { appealRoutes, userAdminRoutes } from './modules/cases/users.js';
import { listingPath } from './modules/share/page.js';
import { startOutbox } from './modules/notify/service.js';
import { SALE_WINDOWS } from './modules/availability/freshness.js';
import { mediaConfig, thumbUrl } from './modules/media/media.js';
import { initialsOf } from './modules/engagement/rules.js';
import { pricingFor } from './modules/listings/fields.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(currentDir, '../../../.env') });

const app = express();
const prisma = new PrismaClient();
const port = Number(process.env.PORT || 8000);
// Search ranks every match in memory: fine for the pilot (a few thousand listings).
const SEARCH_CANDIDATES = 5000;
const DAY_MS = 86_400_000;

// Fail fast: production refuses to start with example secrets or console sign-in codes.
const auth = authConfig();

// Behind a load balancer set TRUST_PROXY to the number of proxies, so per-IP limits see the client.
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);

// REQ-SEO-001: shareable listing pages are the web app's own HTML, so they are mounted before
// helmet (whose API headers would stop that page's scripts, styles and photos from loading).
app.use(shareRoutes(prisma));
app.use(helmet());
// Cookies cross from the web app to the API, so CORS names the web origin(s) and allows credentials.
app.use(cors({ origin: auth.webOrigins, credentials: true }));
app.use(
  express.json({
    limit: '1mb',
    // Payment provider callbacks are signed over the exact bytes sent.
    verify: (req, _res, buf) => {
      if ((req as { url?: string }).url?.startsWith('/api/v1/payments/callback/')) (req as unknown as { rawBody: string }).rawBody = buf.toString('utf8');
    },
  }),
);

// Development uploads (MEDIA_MODE=local) are served from disk; production media is on Cloudinary.
const media = mediaConfig();
if (media.mode === 'local') {
  app.use(
    '/media',
    (_req, res, next) => {
      // The web app runs on another origin; let it show these images.
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      next();
    },
    express.static(media.localDir, { immutable: true, maxAge: '30d', fallthrough: false }),
  );
}
app.use(requestIdMiddleware);
app.use(csrfProtection);

const toInt = (value: unknown): number | undefined => {
  const raw = text(value);
  if (!raw) return undefined;
  const parsed = Number(raw);
  return Number.isInteger(parsed) ? parsed : undefined;
};
const toBool = (value: unknown): boolean | undefined => {
  const raw = text(value).toLowerCase();
  if (raw === 'true' || raw === '1') return true;
  if (raw === 'false' || raw === '0') return false;
  return undefined;
};
const toMinor = (value: unknown): number | undefined => {
  const raw = text(value);
  if (!raw) return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed * 100) : undefined;
};

const placeSelect = { select: { id: true, name: true } } as const;

// Room details from the spec ("Room details" row).
const KITCHENS = ['private', 'shared', 'none'] as const;
const WATER_SOURCES = ['pipe', 'well', 'pump', 'none'] as const;
const POWER_SOURCES = ['lec', 'solar', 'generator', 'none'] as const;
const listingInclude = {
  category: true,
  county: placeSelect,
  district: placeSelect,
  community: placeSelect,
} satisfies Prisma.ListingInclude;

/**
 * A listing as the public sees it: residential pins are blurred to about 200 m
 * (spec: "Room and house pins are shown within about 200 m, not at the exact door").
 */
const toPublicListing = (item: {
  lat: unknown;
  lng: unknown;
  category?: { key: string; fields?: unknown } | null;
  media?: Array<{ kind: string; secureUrl: string | null }>;
  riskFlags?: unknown;
}) => {
  const pin = publicPin(item.category?.key, item.lat, item.lng);
  // Review notes are for staff only.
  const { riskFlags: _riskFlags, ...rest } = item;
  const safe = jsonSafe(rest);
  if (safe.category) delete safe.category.fields;
  return {
    ...safe,
    // Photos only, with a small WebP copy for lists; video loads only when tapped (later).
    media: (item.media ?? [])
      .filter((row) => row.kind === 'photo')
      .map((row) => ({ secureUrl: row.secureUrl, thumbUrl: thumbUrl(row.secureUrl) })),
    lat: pin.lat,
    lng: pin.lng,
    pinApproximate: pin.approximate,
  };
};


const pinInclude = {
  ...listingInclude,
  media: { where: { kind: 'photo' as const }, orderBy: { sortOrder: 'asc' as const }, take: 1 },
};

const publicStatuses = [ListingStatus.active, ListingStatus.needs_confirmation];

// A listing leaves search results when its hide window passes (REQ-AVL-001), even before the
// hourly job marks it hidden. Listings for sale use the sale window.
async function freshCategoryWindows(): Promise<Prisma.ListingWhereInput[]> {
  const categories = await prisma.category.findMany({ select: { id: true, hideDays: true } });
  const now = Date.now();
  return categories.flatMap((category) => [
    {
      categoryId: category.id,
      OR: [{ dealType: null }, { dealType: { not: 'sale' } }],
      lastConfirmedAt: { gte: new Date(now - category.hideDays * DAY_MS) },
    },
    { categoryId: category.id, dealType: 'sale', lastConfirmedAt: { gte: new Date(now - SALE_WINDOWS.hideDays * DAY_MS) } },
  ]);
}

app.get('/api/v1/health', (_req, res) =>
  res.json({ ok: true, service: 'monkpa-api', timestamp: new Date().toISOString() }),
);

app.get(
  '/api/v1/categories',
  asyncRoute(async (_req, res) => {
    const items = await prisma.category.findMany({ where: { enabled: true }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] });
    // How each type is priced: rent by month or year, sale once, hotels by night, food by meal.
    res.json({ items: items.map((item) => ({ ...item, pricing: pricingFor(item.groupKey), salePricing: pricingFor(item.groupKey, 'sale') })) });
  }),
);

app.use('/api/v1', authRoutes(prisma));
app.use('/api/v1', locationRoutes(prisma));
app.use('/api/v1', engagementRoutes(prisma));
app.use('/api/v1', listingRoutes(prisma));
app.use('/api/v1', moderationRoutes(prisma));
app.use('/api/v1', availabilityRoutes(prisma));
app.use('/api/v1', feedbackRoutes(prisma));
app.use('/api/v1', verificationRoutes(prisma));
app.use('/api/v1', rateRoutes(prisma));
app.use('/api/v1', mfaRoutes(prisma));
app.use('/api/v1', adminRoutes(prisma));
app.use('/api/v1', notifyRoutes(prisma));
app.use('/api/v1', dashboardRoutes(prisma));
app.use('/api/v1', caseRoutes(prisma));
app.use('/api/v1', userAdminRoutes(prisma));
app.use('/api/v1', appealRoutes(prisma));
app.use('/api/v1', agentRoutes(prisma));
app.use('/api/v1', categoryAdminRoutes(prisma));
app.use('/api/v1', chatRoutes(prisma));
app.use('/api/v1', reviewRoutes(prisma));
app.use('/api/v1', paymentRoutes(prisma));
app.use('/api/v1', bookingRoutes(prisma));
app.use('/api/v1', promotionRoutes(prisma));
app.use('/api/v1', portalRoutes(prisma));
app.use('/api/v1', askRoutes(prisma));
app.use('/api/v1', disputeRoutes(prisma));
app.use('/api/v1', bulkRoutes(prisma));

app.get(
  '/api/v1/listings',
  asyncRoute(async (req, res) => {
    const q = text(req.query.q).slice(0, 100);
    const categoryQuery = text(req.query.category);
    const priceMin = toMinor(req.query.priceMin);
    const priceMax = toMinor(req.query.priceMax);
    const currency = text(req.query.currency).toUpperCase();
    const bedrooms = toInt(req.query.bedrooms);
    const bathroomType = text(req.query.bathroomType).toLowerCase();
    const waterSource = text(req.query.waterSource).toLowerCase();
    const power = text(req.query.power).toLowerCase();
    const kitchen = text(req.query.kitchen).toLowerCase();
    const dealType = text(req.query.dealType).toLowerCase();
    const hasFence = toBool(req.query.hasFence);
    const furnished = toBool(req.query.furnished);
    const verifiedOnly = toBool(req.query.verifiedOnly);
    const communityId = uuidParam(req.query.communityId);
    const districtId = uuidParam(req.query.districtId);
    const countyId = uuidParam(req.query.countyId);
    const sort = (SORTS as string[]).includes(text(req.query.sort)) ? (text(req.query.sort) as Sort) : 'relevant';
    const limit = Math.min(PAGE_MAX, Math.max(1, toInt(req.query.limit) ?? PAGE_DEFAULT));

    // The same search with another cursor or page size is still the same search.
    const hash = searchHash({ ...req.query, cursor: undefined, limit: undefined, page: undefined });
    const rawCursor = text(req.query.cursor);
    const cursor = rawCursor ? decodeCursor(rawCursor) : null;
    if (rawCursor && (!cursor || cursor.h !== hash || cursor.s !== sort)) {
      return sendProblem(res, 400, 'validation_failed', 'This page link no longer matches the search. Start the search again.', {
        errors: [{ field: 'cursor', code: 'cursor.invalid', message: 'The cursor belongs to another search.' }],
      });
    }
    // Freshness is scored at the time of the first page, so pages do not shift under the reader.
    const now = cursor ? new Date(cursor.t) : new Date();

    const where: Prisma.ListingWhereInput = {
      deletedAt: null,
      status: { in: publicStatuses },
      AND: [{ OR: await freshCategoryWindows() }],
    };
    const and = where.AND as Prisma.ListingWhereInput[];

    let textSignal: TextSignal | null = null;
    if (q) {
      // FULLTEXT (natural-language mode) on title and description gives the relevance. A partial
      // word ("Paynes") or a community named in the words ("room in Redlight") also matches.
      const [relevance, mentioned] = await Promise.all([fullTextRelevance(q), communityIdsMentionedIn(prisma, q)]);
      const districts = mentioned.length
        ? (await prisma.community.findMany({ where: { id: { in: mentioned } }, select: { districtId: true } })).map((row) => row.districtId)
        : [];
      textSignal = { phrase: q, relevance, communities: new Set(mentioned), districts: new Set(districts) };
      and.push({
        OR: [
          ...(relevance.size ? [{ id: { in: [...relevance.keys()] } }] : []),
          { title: { contains: q } },
          { description: { contains: q } },
          ...(mentioned.length ? [{ communityId: { in: mentioned } }] : []),
        ],
      });
    }
    if (categoryQuery) {
      // One key, a comma list of keys ("hotel,guest_house" for the Hotels & Guest Houses tile),
      // or part of a label.
      const keys = categoryQuery.split(',').map((key) => key.trim()).filter(Boolean).slice(0, 10);
      where.category = keys.length > 1 ? { key: { in: keys } } : { OR: [{ key: categoryQuery }, { label: { contains: categoryQuery } }] };
    }
    // County › District › Community, "any" allowed at each level.
    if (countyId) where.countyId = countyId;
    if (districtId) where.districtId = districtId;
    if (communityId) where.communityId = communityId;

    // REQ-CUR-001: a price filter in one currency also finds listings in the other, converted
    // with the latest admin rate; those results carry an "≈" price. Without a rate, only
    // listings in the chosen currency match.
    const rate = await latestRate(prisma, new Date());
    const priceSet = priceMin !== undefined || priceMax !== undefined;
    if (priceSet && currency !== 'USD' && currency !== 'LRD') {
      return sendProblem(res, 422, 'validation_failed', 'Choose USD or LRD for the price filter.', {
        errors: [{ field: 'currency', code: 'price.currency_required', message: 'Set currency to USD or LRD when filtering by price.' }],
      });
    }
    const displayCurrency = currency === 'USD' || currency === 'LRD' ? currency : null;
    if (priceSet && displayCurrency) {
      const range = (min?: number, max?: number) => ({ ...(min !== undefined ? { gte: BigInt(min) } : {}), ...(max !== undefined ? { lte: BigInt(max) } : {}) });
      const other = displayCurrency === 'USD' ? 'LRD' : 'USD';
      const converted = rate ? convertBounds(priceMin, priceMax, displayCurrency, rate.rate) : null;
      and.push({
        OR: [
          { currency: displayCurrency, priceAmountMinor: range(priceMin, priceMax) },
          ...(converted ? [{ currency: other as 'USD' | 'LRD', priceAmountMinor: range(converted.min, converted.max) }] : []),
        ],
      });
    } else if (displayCurrency && !rate) {
      // Asked for one currency with no rate to compare: keep to that currency.
      where.currency = displayCurrency;
    }
    if (bedrooms !== undefined) where.bedrooms = { gte: bedrooms };
    if (bathroomType === 'private' || bathroomType === 'shared') where.bathroomType = bathroomType;
    if ((WATER_SOURCES as readonly string[]).includes(waterSource)) where.waterSource = waterSource;
    if ((POWER_SOURCES as readonly string[]).includes(power)) where.power = power;
    if ((KITCHENS as readonly string[]).includes(kitchen)) where.kitchen = kitchen;
    if (hasFence !== undefined) where.hasFence = hasFence;
    if (dealType === 'rent' || dealType === 'lease' || dealType === 'sale') where.dealType = dealType;
    if (furnished !== undefined) where.furnished = furnished;
    if (verifiedOnly) where.verificationLevel = { in: ['verified', 'certified'] };

    // Rank every match (pilot scale: up to SEARCH_CANDIDATES), then cut the page after the cursor.
    const rows = await prisma.listing.findMany({
      where,
      take: SEARCH_CANDIDATES,
      select: {
        id: true,
        title: true,
        status: true,
        verificationLevel: true,
        lastConfirmedAt: true,
        createdAt: true,
        communityId: true,
        districtId: true,
        priceAmountMinor: true,
        currency: true,
        dealType: true,
        description: true,
        category: { select: { confirmDays: true } },
        media: { select: { kind: true } },
      },
    });
    // Pay-to-post (feature.paid_listings): listings with a paid period come first, labelled.
    const paid = await paidListingIds(prisma, rows.map((row) => row.id), now);
    const candidates: Candidate[] = rows.map((row) => {
      const amount = Number(row.priceAmountMinor);
      return {
        id: row.id,
        title: row.title,
        status: row.status,
        verificationLevel: row.verificationLevel,
        lastConfirmedAt: row.lastConfirmedAt ?? row.createdAt,
        createdAt: row.createdAt,
        confirmDays: row.dealType === 'sale' ? SALE_WINDOWS.confirmDays : row.category.confirmDays,
        photos: row.media.filter((item) => item.kind === 'photo').length,
        hasVideo: row.media.some((item) => item.kind === 'video'),
        descriptionLength: row.description?.length ?? 0,
        communityId: row.communityId,
        districtId: row.districtId,
        // Price order compares US cents; LRD is converted when a rate exists.
        priceSortMinor: row.currency === 'LRD' ? (rate ? amount / rate.rate : amount) : amount,
        paid: paid.has(row.id),
      };
    });
    const { page, hasMore, last } = paginate(candidates, sort, now, textSignal, limit, cursor);
    const ids = page.map((item) => item.id);
    const full = await prisma.listing.findMany({ where: { id: { in: ids } }, include: pinInclude });
    const byId = new Map(full.map((item) => [item.id, item]));

    res.json({
      data: ids
        .map((id) => byId.get(id))
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
        .map((item) => ({
          ...toPublicListing(item),
          paidPlacement: paid.has(item.id),
          // "≈" price in the currency the reader filtered by.
          approxPrice:
            rate && displayCurrency && item.currency !== displayCurrency
              ? { currency: displayCurrency, amountMinor: String(approxMinor(Number(item.priceAmountMinor), item.currency, rate.rate)) }
              : null,
        })),
      nextCursor: hasMore && last ? encodeCursor({ v: 1, s: sort, k: last.key, id: last.id, t: now.getTime(), h: hash }) : null,
      hasMore,
      total: candidates.length,
      rate: rate ? { pair: rate.pair, rate: rate.rate, effectiveAt: rate.effectiveAt } : null,
    });
  }),
);

/** FULLTEXT relevance (natural-language mode) for live listings matching the words. */
async function fullTextRelevance(q: string): Promise<Map<string, number>> {
  const rows = await prisma.$queryRaw<Array<{ id: string; rel: number }>>`
    SELECT id, MATCH(title, description) AGAINST (${q} IN NATURAL LANGUAGE MODE) AS rel
    FROM Listing
    WHERE deletedAt IS NULL AND status IN ('active', 'needs_confirmation')
      AND MATCH(title, description) AGAINST (${q} IN NATURAL LANGUAGE MODE)
    ORDER BY rel DESC
    LIMIT 2000`;
  return new Map(rows.map((row) => [row.id, Number(row.rel)]));
}

// Home screen "Featured communities": the communities with the most rooms in search right now.
app.get(
  '/api/v1/popular-communities',
  asyncRoute(async (req, res) => {
    const limit = Math.min(12, Math.max(1, toInt(req.query.limit) ?? 4));
    const groups = await prisma.listing.groupBy({
      by: ['communityId'],
      where: { deletedAt: null, status: { in: publicStatuses }, communityId: { not: null }, AND: [{ OR: await freshCategoryWindows() }] },
      _count: { _all: true },
      orderBy: { _count: { communityId: 'desc' } },
      take: limit,
    });
    const ids = groups.map((group) => group.communityId).filter((id): id is string => Boolean(id));
    const communities = await prisma.community.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true, district: { select: { id: true, name: true, county: { select: { id: true, name: true } } } } },
    });
    const byId = new Map(communities.map((community) => [community.id, community]));
    const items = groups
      .filter((group) => group.communityId && byId.has(group.communityId))
      .map((group) => {
        const community = byId.get(group.communityId!)!;
        return {
          id: community.id,
          name: community.name,
          district: { id: community.district.id, name: community.district.name },
          county: community.district.county,
          rooms: group._count._all,
        };
      });
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json({ items });
  }),
);

app.get(
  '/api/v1/listings/:id',
  optionalUser(prisma),
  asyncRoute(async (req, res) => {
    const rawId = req.params.id;
    const listingId = Array.isArray(rawId) ? rawId[0] : rawId;
    if (typeof listingId !== 'string' || !listingId) {
      return sendProblem(res, 400, 'validation_failed', 'A valid listing ID is required.');
    }
    // A hidden listing (not confirmed for too long) still opens, with a notice (REQ-AVL-001).
    const item = await prisma.listing.findFirst({
      where: { id: listingId, deletedAt: null, status: { in: [...publicStatuses, ListingStatus.hidden] } },
      include: {
        ...listingInclude,
        media: { orderBy: { sortOrder: 'asc' } },
        // The owner card shows a name, never the number (REQ-CON-001: number only on reveal).
        owner: { select: { phoneVerifiedAt: true, profile: { select: { displayName: true } } } },
      },
    });
    if (!item) return sendProblem(res, 404, 'not_found', 'Listing not found.');

    const viewerId = viewerOf(res.locals);
    const [verification, firstLive, favorite] = await Promise.all([
      // A badge always shows its date and what was checked; an expired one is not shown.
      item.verificationLevel === 'none'
        ? null
        : prisma.verification.findFirst({
            where: { listingId: item.id, level: item.verificationLevel, status: 'approved', expiresAt: { gt: new Date() } },
            orderBy: { decidedAt: 'desc' },
            select: { level: true, decidedAt: true, expiresAt: true, evidence: true },
          }),
      prisma.listingStatusHistory.findFirst({
        where: { listingId: item.id, toStatus: ListingStatus.active },
        orderBy: { occurredAt: 'asc' },
        select: { occurredAt: true },
      }),
      viewerId
        ? prisma.favorite.findUnique({ where: { userId_listingId: { userId: viewerId, listingId: item.id } }, select: { listingId: true } })
        : null,
    ]);

    const { owner, ...listing } = item;
    const ownerName = owner.profile?.displayName ?? null;
    const checks = verification ? verificationChecks(verification.evidence) : [];
    res.json({
      item: {
        ...toPublicListing(listing),
        // REQ-SEO-001: the stable address to share, /l/{county}/{community}/{slug}-{id}.
        sharePath: listingPath({
          id: listing.id,
          title: listing.title,
          county: listing.county?.name,
          district: listing.district?.name,
          community: listing.community?.name,
        }),
        // No approved, unexpired verification behind the level means no badge.
        verificationLevel: verification ? listing.verificationLevel : 'none',
        verification: verification
          ? {
              level: verification.level,
              decidedAt: verification.decidedAt?.toISOString() ?? null,
              expiresAt: verification.expiresAt?.toISOString() ?? null,
              checks,
            }
          : null,
        owner: {
          name: ownerName,
          initials: initialsOf(ownerName),
          phoneConfirmed: Boolean(owner.phoneVerifiedAt),
          publishedAt: (firstLive?.occurredAt ?? listing.createdAt).toISOString(),
        },
        viewer: viewerId ? { signedIn: true, saved: Boolean(favorite), isOwner: listing.ownerId === viewerId } : { signedIn: false, saved: false, isOwner: false },
      },
    });
  }),
);

/** What the verification covered, from its evidence record (never the evidence itself). */
function verificationChecks(evidence: unknown): Array<{ key: string; at: string | null }> {
  const record = (evidence && typeof evidence === 'object' ? evidence : {}) as Record<string, unknown>;
  const at = (key: string) => (typeof record[key] === 'string' ? (record[key] as string) : null);
  const checks: Array<{ key: string; at: string | null }> = [];
  if (record.photosReviewed || record.videoReviewed) checks.push({ key: record.videoReviewed ? 'photos_video' : 'photos', at: null });
  if (record.adminCallAt) checks.push({ key: 'admin_call', at: at('adminCallAt') });
  if (record.ownershipChecked) checks.push({ key: 'ownership', at: null });
  if (record.fieldVisitAt) checks.push({ key: 'field_visit', at: at('fieldVisitAt') });
  return checks;
}

app.use((_req, res) => sendProblem(res, 404, 'not_found', 'Route not found.'));
app.use(problemErrorHandler);

const server = app.listen(port, () => console.log(`MonKPa API listening on http://localhost:${port}`));
// In-app chat realtime (Socket.IO at /api/v1/realtime); refuses connections while feature.messaging is off.
void attachRealtime(server, prisma);
// Hourly: queued listings move into review as the daily cap allows (REQ-MOD-001).
if (process.env.JOBS_ENABLED !== 'false') {
  startModerationJobs(prisma);
  startAvailabilityJobs(prisma);
  startVerificationJobs(prisma);
  startOutbox(prisma);
  startChatJobs(prisma);
  startPaymentJobs(prisma);
  startBookingJobs(prisma);
  startPromotionJobs(prisma);
}
process.on('SIGINT', async () => {
  await prisma.$disconnect();
  process.exit(0);
});
