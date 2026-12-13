import { aiMarkMessage, findAiMarks } from '../media/aiMarks.js';
import { randomUUID } from 'node:crypto';
import { listingFeeDue } from '../payments/service.js';
import { isApprovedAgent } from '../portal/routes.js';
import { money } from '../payments/rules.js';
import { refuseRestricted } from '../cases/users.js';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import express, { Router, type Response } from 'express';
import { ListingStatus, Prisma, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { sendProblem } from '../../middleware/problem.js';
import { actorOf, requireUser } from '../../middleware/auth.js';
import { asyncRoute, isUuid, jsonSafe, num, text } from '../../lib/http.js';
import { getBooleanSetting, getNumberSetting } from '../../settings.js';
import { resolveListingLocation } from '../locations/service.js';
import { checkPinInCounty } from '../locations/geo.js';
import {
  MAX_VIDEOS,
  PHOTO_FORMATS,
  PHOTO_MAX_BYTES,
  PHOTO_TYPES,
  SAME_PHOTO_DISTANCE,
  VIDEO_FORMATS,
  VIDEO_MAX_BYTES,
  VIDEO_TYPES,
  hamming,
  isPhash,
  mediaConfig,
  signCloudinary,
  thumbUrl,
  verifyUploadResult,
} from '../media/media.js';
import { COLUMN_FIELDS, fieldValue, missingRequired, parseFields, pricingFor, splitDetails } from './fields.js';
import { markConfirmed } from '../availability/routes.js';
import { CLOSE_REASONS, MATERIAL_FIELDS, etagFor, hasScamPhrase, ownerStatusLabel, parseIfMatch, stripContactDetails } from './rules.js';

type Tx = Prisma.TransactionClient;
const DAY_MS = 86_400_000;

/** Statuses that count toward the per-lister cap ("at most 3 active listings per new lister"). */
const LIVE_OR_WAITING: ListingStatus[] = [ListingStatus.queued, ListingStatus.pending, ListingStatus.active, ListingStatus.needs_confirmation, ListingStatus.hidden];
/** Live statuses: edits to price, location or photos send these back to review. */
const LIVE: ListingStatus[] = [ListingStatus.active, ListingStatus.needs_confirmation, ListingStatus.hidden];
/** Statuses an owner can edit at all. */
const EDITABLE: ListingStatus[] = [ListingStatus.draft, ListingStatus.rejected, ListingStatus.queued, ListingStatus.pending, ...LIVE];
const PUBLIC: ListingStatus[] = [ListingStatus.active, ListingStatus.needs_confirmation];

const detailsSchema = z.record(z.string().max(40), z.union([z.string().max(300), z.number(), z.boolean(), z.null()]));

const listingBody = {
  categoryKey: z.string().min(1).max(50),
  countyId: z.string().uuid(),
  districtId: z.string().uuid().optional(),
  communityId: z.string().uuid().optional(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  title: z.string().trim().min(10).max(80),
  description: z.string().trim().min(30).max(2000),
  priceAmountMinor: z.number().int().positive().max(1_000_000_000),
  currency: z.enum(['USD', 'LRD']),
  pricePeriod: z.enum(['per_month', 'per_year', 'per_night', 'one_time']),
  details: detailsSchema.optional(),
};

export const createSchema = z.object(listingBody).strict();
// Everything optional on edit; null clears an optional place level.
const patchSchema = z
  .object({
    ...listingBody,
    districtId: z.string().uuid().nullable(),
    communityId: z.string().uuid().nullable(),
  })
  .partial()
  .strict();

const ownerInclude = {
  category: true,
  county: { select: { id: true, name: true } },
  district: { select: { id: true, name: true } },
  community: { select: { id: true, name: true } },
  media: { orderBy: { sortOrder: 'asc' as const } },
} satisfies Prisma.ListingInclude;

/** A listing as loaded for its owner (with category, places and media). */
export type OwnedListing = Prisma.ListingGetPayload<{ include: typeof ownerInclude }>;
export { ownerInclude };

/** A listing as its owner sees it: exact pin, every status, fields to edit, version for If-Match. */
function toOwnerListing(listing: OwnedListing, rejection: { reasonCode: string | null; note: string | null; occurredAt: Date } | null = null) {
  const fields = parseFields(listing.category.fields);
  const details: Record<string, unknown> = {};
  for (const field of fields) details[field.key] = fieldValue(listing as unknown as Record<string, unknown>, field.key) ?? null;
  return {
    id: listing.id,
    status: listing.status,
    statusLabel: ownerStatusLabel(listing.status, listing.closedReason),
    title: listing.title,
    description: listing.description,
    category: { key: listing.category.key, label: listing.category.label, fields },
    county: listing.county,
    district: listing.district,
    community: listing.community,
    lat: num(listing.lat),
    lng: num(listing.lng),
    priceAmountMinor: listing.priceAmountMinor.toString(),
    currency: listing.currency,
    pricePeriod: listing.pricePeriod,
    details,
    media: listing.media.map((media) => ({
      id: media.id,
      kind: media.kind,
      url: media.secureUrl,
      thumbUrl: media.kind === 'photo' ? thumbUrl(media.secureUrl) : null,
      sortOrder: media.sortOrder,
      width: media.width,
      height: media.height,
    })),
    version: listing.version,
    verificationLevel: listing.verificationLevel,
    lastConfirmedAt: listing.lastConfirmedAt?.toISOString() ?? null,
    confirmDueAt: listing.confirmDueAt?.toISOString() ?? null,
    expiresAt: listing.expiresAt?.toISOString() ?? null,
    publishedAt: listing.publishedAt?.toISOString() ?? null,
    closedReason: listing.closedReason,
    rejection: rejection ? { reasonCode: rejection.reasonCode, note: rejection.note, at: rejection.occurredAt.toISOString() } : null,
    createdAt: listing.createdAt.toISOString(),
    updatedAt: listing.updatedAt.toISOString(),
  };
}

export async function recordStatus(
  tx: Tx,
  data: { listingId: string; fromStatus: ListingStatus | null; toStatus: ListingStatus; actorId: string | null; reasonCode: string; requestId: string; note?: string | null },
) {
  await tx.listingStatusHistory.create({ data: { ...data, note: data.note ?? null } });
}

/**
 * Submit for review: the checks (status, pin, photos, required fields, the owner's cap), risk
 * flags, the daily review cap, and the move with its status history. Returns the new status, or
 * undefined after sending the problem. A field agent's hand-over passes the owner, whose cap
 * counts, and extra work done in the same transaction (REQ field agents).
 */
export async function submitForReview(
  prisma: PrismaClient,
  res: Response,
  listing: OwnedListing,
  userId: string,
  handover?: { ownerId: string; inTransaction: (tx: Tx) => Promise<void> },
): Promise<ListingStatus | undefined> {
  if (listing.status !== ListingStatus.draft && listing.status !== ListingStatus.rejected) {
    return void sendProblem(res, 409, 'invalid_transition', `A ${listing.status} listing cannot be submitted.`);
  }

  // REQ-LOC-001: the pin must still be inside the county when the listing is submitted.
  const pin = checkPinInCounty(listing.county.name, Number(listing.lat), Number(listing.lng));
  if (!pin.ok) {
    return void sendProblem(res, 422, 'location.pin_outside_county', `The map pin is outside ${listing.county.name} County. Move it before you submit.`, {
      errors: [{ field: 'lat', code: 'location.pin_outside_county', message: 'Move the pin inside the chosen county.' }],
    });
  }

  // eslint-disable-next-line prefer-const
  let [photoMin, photoMax, listerCap, dailyCap] = await Promise.all([
    getNumberSetting(prisma, 'listing.photos.min'),
    getNumberSetting(prisma, 'listing.photos.max'),
    getNumberSetting(prisma, 'listing.per_lister_cap'),
    getNumberSetting(prisma, 'listing.new_per_day_cap'),
  ]);
  const photos = listing.media.filter((item) => item.kind === 'photo');
  if (photos.length < photoMin) {
    return void sendProblem(res, 422, 'photos.min', `Add at least ${photoMin} photos before you submit.`, {
      errors: [{ field: 'media', code: 'photos.min', message: `Minimum ${photoMin} photos; this listing has ${photos.length}.` }],
    });
  }
  if (photos.length > photoMax) {
    return void sendProblem(res, 422, 'photos.max', `A listing can have at most ${photoMax} photos.`, {
      errors: [{ field: 'media', code: 'photos.max', message: `Maximum ${photoMax} photos; this listing has ${photos.length}.` }],
    });
  }

  // REQ-CAT-001: the category's required fields, each named.
  const missing = missingRequired(parseFields(listing.category.fields), listing as unknown as Record<string, unknown>);
  if (missing.length) {
    return void sendProblem(res, 422, 'validation_failed', `Add the missing details: ${missing.map((item) => item.message.replace(' is required for this category.', '')).join(', ')}.`, {
      errors: missing,
    });
  }

  // The cap is the owner's: for a listing made for an owner, the owner's other listings count.
  const ownerId = handover?.ownerId ?? userId;
  // Agent portal: an approved property agent may hold more live listings.
  if (await isApprovedAgent(prisma, ownerId)) listerCap = Math.max(listerCap, await getNumberSetting(prisma, 'agent.listing_cap'));
  const otherLive = await prisma.listing.count({
    where: { ownerId, deletedAt: null, id: { not: listing.id }, status: { in: LIVE_OR_WAITING } },
  });
  if (otherLive >= listerCap) {
    return void sendProblem(res, 422, 'listing.lister_cap', handover ? `This owner already has ${listerCap} listings live or in review.` : `You can have ${listerCap} listings live or in review at a time.`, {
      errors: [{ field: 'status', code: 'listing.lister_cap', message: 'Close or mark one listing as rented first.' }],
    });
  }

  // Pay-to-post (feature.paid_listings, after the free period): a listing pays for its period
  // before it goes to review. A listing a field agent hands over is not charged at hand-over.
  if (!handover) {
    const fee = await listingFeeDue(prisma, listing);
    if (fee) {
      return void sendProblem(res, 402, 'payment.required', `Pay ${money(fee.amountMinor, fee.currency)} for ${fee.days} days to post this listing.`, {
        data: { purpose: 'listing_fee', amountMinor: String(fee.amountMinor), currency: fee.currency, days: fee.days },
      });
    }
  }

  // Risk flags for the review queue; none of them blocks the submission.
  const flags = new Set<string>(Array.isArray(listing.riskFlags) ? (listing.riskFlags as string[]) : []);
  const hashes = photos.map((item) => item.phash).filter(isPhash);
  if (hashes.length) {
    const others = await prisma.listingMedia.findMany({
      where: { kind: 'photo', phash: { not: null }, listing: { ownerId: { notIn: [userId, ownerId] }, deletedAt: null, status: { in: PUBLIC } } },
      select: { phash: true },
    });
    if (others.some((other) => isPhash(other.phash) && hashes.some((hash) => hamming(hash, other.phash!) <= SAME_PHOTO_DISTANCE))) {
      flags.add('duplicate_image');
    }
  }
  if (hasScamPhrase(`${listing.title}\n${listing.description ?? ''}`)) flags.add('scam_phrase');

  // The daily review cap applies to new listings (draft → pending); resubmissions skip it.
  let toStatus: ListingStatus = ListingStatus.pending;
  if (listing.status === ListingStatus.draft) {
    const startOfDay = new Date();
    startOfDay.setUTCHours(0, 0, 0, 0);
    const enteredReviewToday = await prisma.listingStatusHistory.count({
      where: { toStatus: ListingStatus.pending, fromStatus: { in: [ListingStatus.draft, ListingStatus.queued] }, occurredAt: { gte: startOfDay } },
    });
    if (enteredReviewToday >= dailyCap) toStatus = ListingStatus.queued;
  }

  const fromStatus = listing.status;
  const requestId = String(res.locals.requestId ?? randomUUID());
  const moved = await prisma.$transaction(async (tx) => {
    // Guarded update: only one of two concurrent submits can move the listing.
    const result = await tx.listing.updateMany({
      where: { id: listing.id, ownerId: userId, status: fromStatus },
      data: { status: toStatus, version: { increment: 1 }, riskFlags: flags.size ? [...flags] : Prisma.DbNull, ...(handover ? { ownerId: handover.ownerId } : {}) },
    });
    if (result.count !== 1) return false;
    await recordStatus(tx, {
      listingId: listing.id,
      fromStatus,
      toStatus,
      actorId: userId,
      reasonCode: handover ? 'submitted_for_owner' : fromStatus === ListingStatus.rejected ? 'resubmitted' : 'submitted',
      requestId,
    });
    if (handover) await handover.inTransaction(tx);
    return true;
  });
  if (!moved) return void sendProblem(res, 409, 'invalid_transition', 'This listing changed while you were submitting. Reload and try again.');
  return toStatus;

}

/**
 * Create a draft listing (REQ-LST-001). Used by the create route and by bulk upload.
 * Contact details are stripped from the title and description.
 */
export async function createDraftListing(prisma: PrismaClient, userId: string, body: z.infer<typeof createSchema>, requestId: string) {
  const category = await prisma.category.findFirst({ where: { key: body.categoryKey } });
  if (!category || !category.enabled) {
    return { ok: false as const, status: 422, code: 'category.disabled', detail: 'This category is not open for listings.', errors: [{ field: 'categoryKey', code: 'category.disabled', message: 'Choose an enabled category.' }] };
  }
  const split = splitDetails(parseFields(category.fields), body.details ?? {});
  if (split.errors.length) return { ok: false as const, status: 422, code: 'validation_failed', detail: split.errors[0].message, errors: split.errors };
  const periodProblem = checkPeriod(category.groupKey, split.columns.dealType, body.pricePeriod);
  if (periodProblem) return { ok: false as const, status: 422, code: 'price.period', detail: periodProblem.message, errors: [periodProblem] };

  const place = await resolveListingLocation(prisma, {
    countyId: body.countyId.toLowerCase(),
    districtId: body.districtId?.toLowerCase(),
    communityId: body.communityId?.toLowerCase(),
    lat: body.lat,
    lng: body.lng,
  });
  if (!place.ok) return { ok: false as const, status: place.problem.status, code: place.problem.code, detail: place.problem.detail, errors: place.problem.errors };

  const title = stripContactDetails(body.title);
  const description = stripContactDetails(body.description);
  const removed = title !== body.title.trim() || description !== body.description.trim();

  const listing = await prisma.$transaction(async (tx) => {
    const created = await tx.listing.create({
      data: {
        ownerId: userId,
        categoryId: category.id,
        countyId: place.value.countyId,
        districtId: place.value.districtId,
        communityId: place.value.communityId,
        lat: place.value.lat,
        lng: place.value.lng,
        title,
        description,
        priceAmountMinor: BigInt(body.priceAmountMinor),
        currency: body.currency,
        pricePeriod: body.pricePeriod,
        ...(split.columns as Partial<Prisma.ListingUncheckedCreateInput>),
        attributes: Object.keys(split.attributes).length ? (split.attributes as Prisma.InputJsonObject) : undefined,
        status: ListingStatus.draft,
      },
    });
    await recordStatus(tx, { listingId: created.id, fromStatus: null, toStatus: ListingStatus.draft, actorId: userId, reasonCode: 'created', requestId });
    return created;
  });

  return { ok: true as const, listing, removed };
}

/** REQ-LST-001 owner routes and REQ-MED-001 media routes. All need a signed-in user. */
export function listingRoutes(prisma: PrismaClient) {
  const router = Router();
  const authed = requireUser(prisma);
  // Reports and users admin: a restricted account cannot do these.
  const restricted = refuseRestricted(prisma);
  const media = mediaConfig();

  const requestIdOf = (res: Response) => String(res.locals.requestId ?? randomUUID());

  // Not found and not yours look the same, so listing ids cannot be probed.
  const loadOwned = (id: string, ownerId: string) =>
    isUuid(id) ? prisma.listing.findFirst({ where: { id: id.toLowerCase(), ownerId, deletedAt: null }, include: ownerInclude }) : Promise.resolve(null);

  const lastRejection = (listingId: string) =>
    prisma.listingStatusHistory.findFirst({
      where: { listingId, toStatus: ListingStatus.rejected },
      orderBy: { occurredAt: 'desc' },
      select: { reasonCode: true, note: true, occurredAt: true },
    });

  async function sendOwned(res: Response, id: string, status = 200, notices: string[] = []) {
    const listing = await prisma.listing.findUniqueOrThrow({ where: { id }, include: ownerInclude });
    const rejection = listing.status === ListingStatus.rejected ? await lastRejection(id) : null;
    res.setHeader('ETag', etagFor(listing.version));
    res.status(status).json({ item: toOwnerListing(listing, rejection), notices });
  }

  /**
   * A change to price, location or photos on a live listing: back to review while
   * moderation.review_all is on, with the badge suspended until the super admin approves.
   */
  async function materialEdit(tx: Tx, listing: { id: string; status: ListingStatus }, actorId: string, requestId: string) {
    if (!LIVE.includes(listing.status)) return false;
    if (!(await getBooleanSetting(prisma, 'moderation.review_all'))) return false;
    await tx.listing.update({ where: { id: listing.id }, data: { status: ListingStatus.pending, verificationLevel: 'none' } });
    await recordStatus(tx, { listingId: listing.id, fromStatus: listing.status, toStatus: ListingStatus.pending, actorId, reasonCode: 'material_edit', requestId });
    return true;
  }

  /** If-Match must name the current version (412 when stale, 428 when missing). */
  function checkVersion(res: Response, header: string | undefined, version: number): boolean {
    const expected = parseIfMatch(header);
    if (expected === null) {
      sendProblem(res, 428, 'precondition_required', 'Send If-Match with the listing version you are editing.');
      return false;
    }
    if (expected !== version) {
      res.setHeader('ETag', etagFor(version));
      sendProblem(res, 412, 'precondition_failed', 'This listing changed since you opened it. Reload it and make your change again.');
      return false;
    }
    return true;
  }

  // ---------- Create (draft) ----------
  router.post(
    '/listings',
    authed,
    restricted,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const body = createSchema.parse(req.body);

      const made = await createDraftListing(prisma, userId, body, requestIdOf(res));
      if (!made.ok) return sendProblem(res, made.status, made.code, made.detail, { errors: made.errors });
      const { listing, removed } = made;

      await sendOwned(res, listing.id, 201, removed ? ['Phone numbers and links were removed from your text. Seekers contact you through the Call and WhatsApp buttons.'] : []);
    }),
  );

  // ---------- Edit (autosave for drafts; material edits on live listings go back to review) ----------
  router.patch(
    '/listings/:id',
    authed,
    restricted,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const listing = await loadOwned(String(req.params.id), userId);
      if (!listing) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      if (!EDITABLE.includes(listing.status)) {
        return sendProblem(res, 409, 'invalid_transition', `A ${ownerStatusLabel(listing.status, listing.closedReason).toLowerCase()} listing cannot be edited.`);
      }
      if (!checkVersion(res, req.header('if-match'), listing.version)) return;
      const body = patchSchema.parse(req.body);

      const data: Prisma.ListingUncheckedUpdateInput = {};
      const notices: string[] = [];
      let category = listing.category;

      if (body.categoryKey !== undefined && body.categoryKey !== listing.category.key) {
        if (listing.status !== ListingStatus.draft && listing.status !== ListingStatus.rejected) {
          return sendProblem(res, 422, 'category.locked', 'The category can only be changed before the listing is published.', {
            errors: [{ field: 'categoryKey', code: 'category.locked', message: 'Post a new listing for a different category.' }],
          });
        }
        const next = await prisma.category.findFirst({ where: { key: body.categoryKey } });
        if (!next || !next.enabled) {
          return sendProblem(res, 422, 'category.disabled', 'This category is not open for listings.', {
            errors: [{ field: 'categoryKey', code: 'category.disabled', message: 'Choose an enabled category.' }],
          });
        }
        category = next;
        data.categoryId = next.id;
        // Details belong to a category: start the new category's details empty.
        for (const key of COLUMN_FIELDS) (data as Record<string, unknown>)[key] = null;
        data.attributes = Prisma.DbNull;
      }

      if (body.details) {
        const split = splitDetails(parseFields(category.fields), body.details);
        if (split.errors.length) return sendProblem(res, 422, 'validation_failed', split.errors[0].message, { errors: split.errors });
        Object.assign(data, split.columns);
        if (Object.keys(split.attributes).length) {
          const current = (data.attributes === Prisma.DbNull ? {} : (listing.attributes as Record<string, unknown>) ?? {}) as Record<string, unknown>;
          data.attributes = { ...current, ...split.attributes } as Prisma.InputJsonObject;
        }
      }

      if (body.title !== undefined) {
        data.title = stripContactDetails(body.title);
        if (data.title !== body.title.trim()) notices.push('Phone numbers and links were removed from your text.');
      }
      if (body.description !== undefined) {
        data.description = stripContactDetails(body.description);
        if (data.description !== body.description.trim() && !notices.length) notices.push('Phone numbers and links were removed from your text.');
      }
      if (body.priceAmountMinor !== undefined) data.priceAmountMinor = BigInt(body.priceAmountMinor);
      if (body.currency !== undefined) data.currency = body.currency;
      if (body.pricePeriod !== undefined) data.pricePeriod = body.pricePeriod;

      const placeTouched = ['countyId', 'districtId', 'communityId', 'lat', 'lng'].some((key) => key in body);
      if (placeTouched) {
        const place = await resolveListingLocation(prisma, {
          countyId: (body.countyId ?? listing.countyId).toLowerCase(),
          districtId: ('districtId' in body ? body.districtId : listing.districtId)?.toLowerCase() ?? undefined,
          communityId: ('communityId' in body ? body.communityId : listing.communityId)?.toLowerCase() ?? undefined,
          lat: body.lat ?? Number(listing.lat),
          lng: body.lng ?? Number(listing.lng),
        });
        if (!place.ok) return sendProblem(res, place.problem.status, place.problem.code, place.problem.detail, { errors: place.problem.errors });
        Object.assign(data, {
          countyId: place.value.countyId,
          districtId: place.value.districtId,
          communityId: place.value.communityId,
          lat: place.value.lat,
          lng: place.value.lng,
        });
      }

      // The price period must suit the kind of listing (a sale is priced once, a hotel by the night).
      const effectiveDeal = 'dealType' in data ? data.dealType : listing.dealType;
      const effectivePeriod = (data.pricePeriod as string | undefined) ?? listing.pricePeriod;
      const periodProblem = checkPeriod(category.groupKey, effectiveDeal, effectivePeriod);
      if (periodProblem) return sendProblem(res, 422, 'price.period', periodProblem.message, { errors: [periodProblem] });

      // Only a real change to price or place counts as material.
      const before = listing as unknown as Record<string, unknown>;
      const material = MATERIAL_FIELDS.some((key) => key in data && String(data[key as keyof typeof data]) !== String(before[key] ?? ''));
      const requestId = requestIdOf(res);

      const saved = await prisma.$transaction(async (tx) => {
        const moved = await tx.listing.updateMany({
          where: { id: listing.id, version: listing.version },
          data: { ...(data as Prisma.ListingUncheckedUpdateManyInput), version: { increment: 1 } },
        });
        if (moved.count !== 1) return false;
        if (material && (await materialEdit(tx, listing, userId, requestId))) {
          notices.push('Price and location changes are checked by MonKpa before they show. Your listing is back in review.');
        }
        return true;
      });
      if (!saved) return sendProblem(res, 412, 'precondition_failed', 'This listing changed since you opened it. Reload it and make your change again.');
      await sendOwned(res, listing.id, 200, notices);
    }),
  );

  // ---------- Submit for review ----------
  // draft → pending (or queued when today's review cap is full); rejected → pending.
  router.post(
    '/listings/:id/submit',
    authed,
    restricted,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const listing = await loadOwned(String(req.params.id), userId);
      if (!listing) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      const toStatus = await submitForReview(prisma, res, listing, userId);
      if (!toStatus) return;
      await sendOwned(res, listing.id, 200, [toStatus === ListingStatus.queued ? 'In line for review' : 'Waiting for review']);
    }),
  );

  // ---------- My listings ----------
  router.get(
    '/me/listings',
    authed,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const statusFilter = text(req.query.status);
      const listings = await prisma.listing.findMany({
        where: {
          ownerId: userId,
          deletedAt: null,
          ...(statusFilter && (Object.values(ListingStatus) as string[]).includes(statusFilter) ? { status: statusFilter as ListingStatus } : {}),
        },
        include: ownerInclude,
        orderBy: { updatedAt: 'desc' },
        take: 100,
      });
      const rejectedIds = listings.filter((item) => item.status === ListingStatus.rejected).map((item) => item.id);
      const rejections = rejectedIds.length
        ? await prisma.listingStatusHistory.findMany({
            where: { listingId: { in: rejectedIds }, toStatus: ListingStatus.rejected },
            orderBy: { occurredAt: 'desc' },
            select: { listingId: true, reasonCode: true, note: true, occurredAt: true },
          })
        : [];
      const counts = await prisma.listing.groupBy({ by: ['status'], where: { ownerId: userId, deletedAt: null }, _count: { _all: true } });
      res.json({
        items: listings.map((item) => toOwnerListing(item, rejections.find((row) => row.listingId === item.id) ?? null)),
        counts: Object.fromEntries(counts.map((row) => [row.status, row._count._all])),
      });
    }),
  );

  router.get(
    '/me/listings/:id',
    authed,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const listing = await loadOwned(String(req.params.id), userId);
      if (!listing) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      await sendOwned(res, listing.id);
    }),
  );

  // ---------- Close and delete ----------
  router.post(
    '/listings/:id/close',
    authed,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const body = z.object({ reason: z.enum(CLOSE_REASONS) }).strict().parse(req.body);
      const listing = await loadOwned(String(req.params.id), userId);
      if (!listing) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      // Spec: active, needs_confirmation and hidden close; waiting listings can be withdrawn too.
      const closable: ListingStatus[] = [...LIVE, ListingStatus.pending, ListingStatus.queued, ListingStatus.draft, ListingStatus.rejected];
      if (!closable.includes(listing.status)) return sendProblem(res, 409, 'invalid_transition', `A ${listing.status} listing cannot be closed.`);
      const requestId = requestIdOf(res);
      await prisma.$transaction(async (tx) => {
        await tx.listing.update({ where: { id: listing.id }, data: { status: ListingStatus.closed, closedReason: body.reason, version: { increment: 1 } } });
        await recordStatus(tx, { listingId: listing.id, fromStatus: listing.status, toStatus: ListingStatus.closed, actorId: userId, reasonCode: `closed.${body.reason}`, requestId });
        await tx.availabilityRequest.updateMany({ where: { listingId: listing.id, answeredAt: null }, data: { answeredAt: new Date() } });
      });
      await sendOwned(res, listing.id);
    }),
  );

  // Soft delete: the row and its history stay for disputes and audit.
  router.delete(
    '/listings/:id',
    authed,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const listing = await loadOwned(String(req.params.id), userId);
      if (!listing) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      if (listing.status === ListingStatus.suspended) {
        return sendProblem(res, 409, 'invalid_transition', 'A listing on hold for review cannot be deleted until MonKpa decides.');
      }
      await prisma.listing.update({ where: { id: listing.id }, data: { deletedAt: new Date(), version: { increment: 1 } } });
      res.status(204).end();
    }),
  );

  // ---------- Confirm still available (owner side of REQ-AVL-001) ----------
  router.post(
    '/listings/:id/confirm-availability',
    authed,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const listing = await loadOwned(String(req.params.id), userId);
      if (!listing) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      if (!LIVE.includes(listing.status)) {
        return sendProblem(res, 409, 'invalid_transition', 'Only a published listing can be confirmed as still available.');
      }
      const now = new Date();
      const requestId = requestIdOf(res);
      await prisma.$transaction((tx) => markConfirmed(tx, listing, { actorId: userId, reasonCode: 'confirmed', requestId }, now));
      await sendOwned(res, listing.id);
    }),
  );

  // ---------- Media (REQ-MED-001) ----------
  const mediaEditable = (status: ListingStatus) => EDITABLE.includes(status);

  async function mediaLimits(listing: OwnedListing, kind: 'photo' | 'video') {
    const photoMax = await getNumberSetting(prisma, 'listing.photos.max');
    const count = listing.media.filter((item) => item.kind === kind).length;
    if (kind === 'photo' && count >= photoMax) return `A listing can have at most ${photoMax} photos.`;
    if (kind === 'video' && count >= MAX_VIDEOS) return 'A listing can have one walkthrough video.';
    return null;
  }

  /** Save a media row; a new photo on a live listing is a material edit. */
  async function addMedia(listing: OwnedListing, userId: string, requestId: string, row: Omit<Prisma.ListingMediaUncheckedCreateInput, 'listingId' | 'sortOrder'>) {
    return prisma.$transaction(async (tx) => {
      const last = await tx.listingMedia.aggregate({ where: { listingId: listing.id }, _max: { sortOrder: true } });
      const created = await tx.listingMedia.create({ data: { ...row, listingId: listing.id, sortOrder: (last._max.sortOrder ?? -1) + 1 } });
      await tx.listing.update({ where: { id: listing.id }, data: { version: { increment: 1 } } });
      const backToReview = await materialEdit(tx, listing, userId, requestId);
      return { created, backToReview };
    });
  }

  // Signed upload parameters: the browser uploads straight to Cloudinary (or, in development,
  // to this API), never through MySQL.
  router.post(
    '/listings/:id/media/sign',
    authed,
    restricted,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const body = z.object({ kind: z.enum(['photo', 'video']) }).strict().parse(req.body);
      const listing = await loadOwned(String(req.params.id), userId);
      if (!listing) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      if (!mediaEditable(listing.status)) return sendProblem(res, 409, 'invalid_transition', 'Photos cannot be changed on this listing.');
      const limit = await mediaLimits(listing, body.kind);
      if (limit) return sendProblem(res, 422, body.kind === 'photo' ? 'photos.max' : 'video.max', limit);

      const rules = {
        maxBytes: body.kind === 'photo' ? PHOTO_MAX_BYTES : VIDEO_MAX_BYTES,
        formats: body.kind === 'photo' ? [...PHOTO_FORMATS] : [...VIDEO_FORMATS],
        maxSeconds: body.kind === 'video' ? 60 : null,
        maxEdge: body.kind === 'photo' ? 1600 : null,
      };
      if (media.mode === 'local') {
        return res.json({ mode: 'local', uploadUrl: `${media.publicBaseUrl}/api/v1/listings/${listing.id}/media/local?kind=${body.kind}`, rules });
      }
      // The preset (set up in Cloudinary) enforces size, formats and strips location metadata;
      // the signature ties this upload to this listing's folder for 10 minutes.
      const params = {
        timestamp: Math.floor(Date.now() / 1000),
        folder: `${media.folder}/${listing.id}`,
        upload_preset: body.kind === 'photo' ? media.photoPreset : media.videoPreset,
        allowed_formats: rules.formats.join(','),
        ...(body.kind === 'photo' ? { phash: 'true' } : {}),
      };
      res.json({
        mode: 'cloudinary',
        uploadUrl: `https://api.cloudinary.com/v1_1/${media.cloudName}/${body.kind === 'photo' ? 'image' : 'video'}/upload`,
        fields: { ...params, api_key: media.apiKey, signature: signCloudinary(params, media.apiSecret) },
        rules,
      });
    }),
  );

  // Register a Cloudinary upload after the browser finishes it. The upload result's signature
  // proves Cloudinary stored it with our account.
  router.post(
    '/listings/:id/media',
    authed,
    restricted,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      if (media.mode !== 'cloudinary') return sendProblem(res, 404, 'not_found', 'Route not found.');
      const body = z
        .object({
          kind: z.enum(['photo', 'video']),
          publicId: z.string().min(1).max(200),
          version: z.union([z.string(), z.number()]),
          signature: z.string().min(20).max(80),
          secureUrl: z.string().url().max(1000),
          width: z.number().int().positive().optional(),
          height: z.number().int().positive().optional(),
          bytes: z.number().int().positive().optional(),
          format: z.string().max(10).optional(),
          duration: z.number().positive().optional(),
          phash: z.string().optional(),
        })
        .strict()
        .parse(req.body);
      const listing = await loadOwned(String(req.params.id), userId);
      if (!listing) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      if (!mediaEditable(listing.status)) return sendProblem(res, 409, 'invalid_transition', 'Photos cannot be changed on this listing.');
      if (!verifyUploadResult(body.publicId, body.version, body.signature, media.apiSecret) || !body.publicId.startsWith(`${media.folder}/${listing.id}/`)) {
        return sendProblem(res, 422, 'media.invalid', 'This upload could not be confirmed. Upload the photo again.');
      }
      if (body.kind === 'video' && body.duration && body.duration > 60) {
        return sendProblem(res, 422, 'video.too_long', 'The walkthrough video must be 60 seconds or shorter.');
      }
      const limit = await mediaLimits(listing, body.kind);
      if (limit) return sendProblem(res, 422, body.kind === 'photo' ? 'photos.max' : 'video.max', limit);
      const { backToReview } = await addMedia(listing, userId, requestIdOf(res), {
        kind: body.kind,
        cloudinaryPublicId: body.publicId,
        secureUrl: body.secureUrl,
        width: body.width,
        height: body.height,
        bytes: body.bytes,
        format: body.format,
        phash: body.kind === 'photo' && body.phash ? cloudinaryPhash(body.phash) : null,
      });
      await sendOwned(res, listing.id, 201, backToReview ? ['New photos are checked by MonKpa before they show. Your listing is back in review.'] : []);
    }),
  );

  // Development only (MEDIA_MODE=local): the file itself is the request body.
  router.post(
    '/listings/:id/media/local',
    authed,
    restricted,
    express.raw({ type: [...Object.keys(PHOTO_TYPES), ...Object.keys(VIDEO_TYPES)], limit: VIDEO_MAX_BYTES }),
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      if (media.mode !== 'local') return sendProblem(res, 404, 'not_found', 'Route not found.');
      const kind = req.query.kind === 'video' ? 'video' : 'photo';
      const type = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
      const ext = kind === 'photo' ? PHOTO_TYPES[type] : VIDEO_TYPES[type];
      if (!ext || !Buffer.isBuffer(req.body)) {
        return sendProblem(res, 415, 'media.type', kind === 'photo' ? 'Use a JPEG, PNG, WebP or HEIC photo.' : 'Use an MP4, MOV or WebM video.');
      }
      const bytes = req.body.length;
      if (kind === 'photo' && bytes > PHOTO_MAX_BYTES) return sendProblem(res, 413, 'media.too_large', 'Photos must be 10 MB or smaller.');
      // AI labels in the file (a photo the phone could not shrink, such as HEIC, still has them).
      const mark = kind === 'photo' ? findAiMarks(new Uint8Array(req.body)) : null;
      if (mark) return sendProblem(res, 422, 'media.ai_generated', aiMarkMessage(mark));
      const listing = await loadOwned(String(req.params.id), userId);
      if (!listing) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      if (!mediaEditable(listing.status)) return sendProblem(res, 409, 'invalid_transition', 'Photos cannot be changed on this listing.');
      const limit = await mediaLimits(listing, kind);
      if (limit) return sendProblem(res, 422, kind === 'photo' ? 'photos.max' : 'video.max', limit);

      const name = `${randomUUID()}.${ext}`;
      const dir = path.join(media.localDir, 'listings', listing.id);
      await mkdir(dir, { recursive: true });
      await writeFile(path.join(dir, name), req.body);
      const hash = req.header('x-image-hash');
      const width = Number(req.header('x-image-width')) || undefined;
      const height = Number(req.header('x-image-height')) || undefined;
      const { backToReview } = await addMedia(listing, userId, requestIdOf(res), {
        kind,
        cloudinaryPublicId: `local/listings/${listing.id}/${name}`,
        secureUrl: `${media.publicBaseUrl}/media/listings/${listing.id}/${name}`,
        bytes,
        format: ext,
        width,
        height,
        phash: kind === 'photo' && isPhash(hash) ? hash.toLowerCase() : null,
      });
      await sendOwned(res, listing.id, 201, backToReview ? ['New photos are checked by MonKpa before they show. Your listing is back in review.'] : []);
    }),
  );

  router.delete(
    '/listings/:id/media/:mediaId',
    authed,
    restricted,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const listing = await loadOwned(String(req.params.id), userId);
      if (!listing) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      if (!mediaEditable(listing.status)) return sendProblem(res, 409, 'invalid_transition', 'Photos cannot be changed on this listing.');
      const item = listing.media.find((row) => row.id === String(req.params.mediaId));
      if (!item) return sendProblem(res, 404, 'not_found', 'Photo not found.');
      const photoMin = await getNumberSetting(prisma, 'listing.photos.min');
      const photos = listing.media.filter((row) => row.kind === 'photo').length;
      if (LIVE.includes(listing.status) && item.kind === 'photo' && photos <= photoMin) {
        return sendProblem(res, 422, 'photos.min', `A published listing needs at least ${photoMin} photos. Add another before removing this one.`);
      }
      const requestId = requestIdOf(res);
      const backToReview = await prisma.$transaction(async (tx) => {
        await tx.listingMedia.delete({ where: { id: item.id } });
        await tx.listing.update({ where: { id: listing.id }, data: { version: { increment: 1 } } });
        return materialEdit(tx, listing, userId, requestId);
      });
      if (item.cloudinaryPublicId.startsWith('local/')) {
        await unlink(path.join(media.localDir, item.cloudinaryPublicId.slice('local/'.length))).catch(() => undefined);
      }
      await sendOwned(res, listing.id, 200, backToReview ? ['Photo changes are checked by MonKpa before they show. Your listing is back in review.'] : []);
    }),
  );

  // New order of photos (the first is the cover). Reordering is not a material edit.
  router.put(
    '/listings/:id/media/order',
    authed,
    restricted,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const body = z.object({ ids: z.array(z.string().uuid()).min(1).max(10) }).strict().parse(req.body);
      const listing = await loadOwned(String(req.params.id), userId);
      if (!listing) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      const known = new Set(listing.media.map((row) => row.id));
      if (body.ids.length !== known.size || !body.ids.every((id) => known.has(id))) {
        return sendProblem(res, 422, 'validation_failed', 'Send every photo of the listing once, in the new order.');
      }
      await prisma.$transaction([
        ...body.ids.map((id, index) => prisma.listingMedia.update({ where: { id }, data: { sortOrder: index } })),
        prisma.listing.update({ where: { id: listing.id }, data: { version: { increment: 1 } } }),
      ]);
      await sendOwned(res, listing.id);
    }),
  );

  return router;
}

/** Cloudinary returns its pHash as 16 hex digits (sometimes with a 0x prefix). */
function cloudinaryPhash(value: string): string | null {
  const clean = value.replace(/^0x/i, '').toLowerCase();
  return isPhash(clean) ? clean : null;
}

const PERIOD_WORDS: Record<string, string> = { per_month: 'per month', per_year: 'per year', per_night: 'per night', one_time: 'once' };

/** A price period that does not suit the listing type, as a field error (or null). */
function checkPeriod(groupKey: string, deal: unknown, period: string) {
  const pricing = pricingFor(groupKey, deal);
  if (pricing.periods.includes(period as never)) return null;
  return {
    field: 'pricePeriod',
    code: 'price.period',
    message: `For this listing the price is ${pricing.periods.map((item) => PERIOD_WORDS[item]).join(' or ')}.`,
  };
}
