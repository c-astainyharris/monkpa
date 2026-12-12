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
import { SALE_WINDOWS } from './modules/availability/freshness.js';
import { mediaConfig, thumbUrl } from './modules/media/media.js';
import { initialsOf } from './modules/engagement/rules.js';
import { pricingFor } from './modules/listings/fields.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(currentDir, '../../../.env') });

const app = express();
const prisma = new PrismaClient();
const port = Number(process.env.PORT || 8000);
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 50;
const DAY_MS = 86_400_000;

// Fail fast: production refuses to start with example secrets or console sign-in codes.
const auth = authConfig();

// Behind a load balancer set TRUST_PROXY to the number of proxies, so per-IP limits see the client.
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);

app.use(helmet());
// Cookies cross from the web app to the API, so CORS names the web origin(s) and allows credentials.
app.use(cors({ origin: auth.webOrigins, credentials: true }));
app.use(express.json({ limit: '1mb' }));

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
    const sort = text(req.query.sort) || 'relevant';
    const page = Math.max(1, toInt(req.query.page) ?? 1);
    const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, toInt(req.query.limit) ?? DEFAULT_PAGE_SIZE));

    const where: Prisma.ListingWhereInput = {
      deletedAt: null,
      status: { in: publicStatuses },
      AND: [{ OR: await freshCategoryWindows() }],
    };

    if (q) {
      // Keyword matches the text, or a community named in it by name or local spelling
      // ("room in Redlight" finds listings in Red Light).
      const mentioned = await communityIdsMentionedIn(prisma, q);
      where.OR = [
        { title: { contains: q } },
        { description: { contains: q } },
        ...(mentioned.length ? [{ communityId: { in: mentioned } }] : []),
      ];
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
    if (priceMin !== undefined || priceMax !== undefined) {
      // Amounts are only comparable within one currency. Until the ExchangeRate table and
      // "≈" conversion exist (REQ-CUR-001), a price filter must name its currency and only
      // listings priced in that currency are matched.
      if (currency !== 'USD' && currency !== 'LRD') {
        return sendProblem(res, 422, 'validation_failed', 'Choose USD or LRD for the price filter.', {
          errors: [{ field: 'currency', code: 'price.currency_required', message: 'Set currency to USD or LRD when filtering by price.' }],
        });
      }
      where.priceAmountMinor = {
        ...(priceMin !== undefined ? { gte: BigInt(priceMin) } : {}),
        ...(priceMax !== undefined ? { lte: BigInt(priceMax) } : {}),
      };
    }
    if (currency === 'USD' || currency === 'LRD') where.currency = currency;
    if (bedrooms !== undefined) where.bedrooms = { gte: bedrooms };
    if (bathroomType === 'private' || bathroomType === 'shared') where.bathroomType = bathroomType;
    if ((WATER_SOURCES as readonly string[]).includes(waterSource)) where.waterSource = waterSource;
    if ((POWER_SOURCES as readonly string[]).includes(power)) where.power = power;
    if ((KITCHENS as readonly string[]).includes(kitchen)) where.kitchen = kitchen;
    if (hasFence !== undefined) where.hasFence = hasFence;
    if (dealType === 'rent' || dealType === 'lease' || dealType === 'sale') where.dealType = dealType;
    if (furnished !== undefined) where.furnished = furnished;
    if (verifiedOnly) where.verificationLevel = { in: ['verified', 'certified'] };

    const orderBy: Prisma.ListingOrderByWithRelationInput[] =
      sort === 'price_asc'
        ? [{ priceAmountMinor: 'asc' }, { lastConfirmedAt: 'desc' }]
        : sort === 'newest'
          ? [{ createdAt: 'desc' }]
          : sort === 'confirmed'
            ? [{ lastConfirmedAt: 'desc' }, { createdAt: 'desc' }]
          : // Most relevant: freshness, then verification, then recency (spec ranking order;
            // keyword relevance joins first once the FULLTEXT index exists).
            // Status enum order puts `active` (confirmed on time) before `needs_confirmation`.
            [{ status: 'asc' }, { verificationLevel: 'desc' }, { lastConfirmedAt: 'desc' }, { createdAt: 'desc' }];

    const [total, items] = await prisma.$transaction([
      prisma.listing.count({ where }),
      prisma.listing.findMany({ where, include: pinInclude, orderBy, skip: (page - 1) * pageSize, take: pageSize }),
    ]);

    res.json({ items: items.map(toPublicListing), page, pageSize, total });
  }),
);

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

app.listen(port, () => console.log(`MonKPa API listening on http://localhost:${port}`));
// Hourly: queued listings move into review as the daily cap allows (REQ-MOD-001).
if (process.env.JOBS_ENABLED !== 'false') {
  startModerationJobs(prisma);
  startAvailabilityJobs(prisma);
}
process.on('SIGINT', async () => {
  await prisma.$disconnect();
  process.exit(0);
});
