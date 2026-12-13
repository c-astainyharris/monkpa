import { randomUUID } from 'node:crypto';
import express, { Router, type Response } from 'express';
import { refuseRestricted } from '../cases/users.js';
import { ListingStatus, Prisma, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { sendProblem } from '../../middleware/problem.js';
import { actorOf, requireRole, requireUser } from '../../middleware/auth.js';
import { asyncRoute, isUuid, num, text } from '../../lib/http.js';
import { getBooleanSetting, getNumberSetting } from '../../settings.js';
import { authConfig } from '../auth/config.js';
import { mediaConfig, thumbUrl, verifyUploadResult } from '../media/media.js';
import { currentBadge } from '../moderation/rules.js';
import {
  EVIDENCE_KEEP_DAYS,
  OPEN_STATUSES,
  PROOF_KINDS,
  PROOF_MAX_BYTES,
  PROOF_MAX_FILES,
  PROOF_TYPES,
  REJECT_REASONS,
  REVOKE_REASONS,
  VISIT_MAX_METRES,
  callSlots,
  canTransition,
  checkProofLink,
  checksRecord,
  eligibility,
  expiryFor,
  metresBetween,
  type BadgeLevel,
  type StaffAction,
} from './rules.js';
import { notify } from '../notify/service.js';
import { deleteProof, proofFolder, proofLink, proofUploadParams, readLocalProof, saveLocalProof } from './storage.js';

/**
 * REQ-VER-001: the lister asks for the Verified badge (photos, video, ownership proof and a
 * call window); the super admin calls, checks the proof and decides. A site visit upgrades
 * it to MonKpa Certified. Proof stays private; every view of it is audited.
 */

const DAY_MS = 86_400_000;
/** Spec: verification decisions and ownership evidence are for the super admin only. */
const VERIFIER = ['super_admin'];
const LIVE: ListingStatus[] = [ListingStatus.active, ListingStatus.needs_confirmation];

type Tx = Prisma.TransactionClient;

const shortDay = (date: Date) => date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

async function addEvent(tx: Tx | PrismaClient, verificationId: string, type: string, actorId: string | null, note?: string | null) {
  await tx.verificationEvent.create({ data: { verificationId, type, actorId, note: note ?? null } });
}

/** Recompute the listing's badge from its approved, unexpired verifications. */
async function refreshBadge(tx: Tx, listingId: string, now = new Date()) {
  const listing = await tx.listing.findUnique({ where: { id: listingId }, select: { status: true, verificationLevel: true } });
  if (!listing) return 'none';
  const approved = await tx.verification.findMany({ where: { listingId, status: 'approved' }, select: { level: true, expiresAt: true } });
  // A listing back in review after a material edit keeps its badge suspended until re-approved.
  const level = LIVE.includes(listing.status) ? currentBadge(approved, now) : 'none';
  if (level !== listing.verificationLevel) await tx.listing.update({ where: { id: listingId }, data: { verificationLevel: level } });
  return level;
}

/** Hourly: badges past their date end (spec: "day 61 … the badge disappears"), then old proof is deleted. */
export async function runVerificationJobs(prisma: PrismaClient, now = new Date()) {
  const due = await prisma.verification.findMany({ where: { status: 'approved', expiresAt: { lte: now } }, select: { id: true, listingId: true } });
  let expired = 0;
  for (const row of due) {
    const done = await prisma.$transaction(async (tx) => {
      const moved = await tx.verification.updateMany({ where: { id: row.id, status: 'approved' }, data: { status: 'expired' } });
      if (moved.count !== 1) return false;
      await addEvent(tx, row.id, 'expired', null);
      await refreshBadge(tx, row.listingId, now);
      return true;
    });
    if (done) expired += 1;
  }

  // Proof is kept 90 days after the decision, longer while a moderation case is open.
  const cutoff = new Date(now.getTime() - EVIDENCE_KEEP_DAYS * DAY_MS);
  const old = await prisma.verificationFile.findMany({
    where: { deletedAt: null, verification: { decidedAt: { lte: cutoff }, status: { notIn: [...OPEN_STATUSES] } } },
    select: { id: true, storageKey: true, verificationId: true, verification: { select: { listingId: true } } },
    take: 500,
  });
  let proofDeleted = 0;
  for (const file of old) {
    const openCase = await prisma.moderationCase.count({ where: { listingId: file.verification.listingId, status: { in: ['open', 'claimed'] } } });
    if (openCase) continue;
    try {
      await deleteProof(file.storageKey);
    } catch (error) {
      console.error('[jobs] proof delete failed', file.id, error);
      continue;
    }
    await prisma.verificationFile.update({ where: { id: file.id }, data: { deletedAt: now } });
    await addEvent(prisma, file.verificationId, 'proof_deleted', null);
    proofDeleted += 1;
  }
  return { expired, proofDeleted };
}

export function startVerificationJobs(prisma: PrismaClient) {
  const run = () => runVerificationJobs(prisma).catch((error) => console.error('[jobs] verification job failed', error));
  setTimeout(run, 8_000).unref();
  setInterval(run, 60 * 60 * 1000).unref();
}

const requestSchema = z
  .object({
    listingId: z.string().uuid(),
    proofKind: z.enum(Object.keys(PROOF_KINDS) as [keyof typeof PROOF_KINDS, ...Array<keyof typeof PROOF_KINDS>]),
    callSlotAt: z.string().datetime(),
  })
  .strict();

const noteSchema = z.object({ note: z.string().trim().min(3).max(1000) }).strict();
const decisionSchema = z.object({ reasonCode: z.string().min(1).max(60), note: z.string().trim().max(1000).optional() }).strict();
const approveSchema = z
  .object({
    level: z.enum(['verified', 'certified']),
    checklist: z
      .object({
        photosMatch: z.boolean(),
        videoMatch: z.boolean(),
        callCompleted: z.boolean(),
        proofAccepted: z.boolean(),
      })
      .strict(),
    callAt: z.string().datetime().optional(),
    visit: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), at: z.string().datetime().optional() }).strict().optional(),
    note: z.string().trim().max(1000).optional(),
  })
  .strict();

const fileSummary = (file: { id: string; format: string; bytes: number; originalName: string | null; createdAt: Date; deletedAt: Date | null }) => ({
  id: file.id,
  format: file.format,
  bytes: file.bytes,
  name: file.originalName,
  addedAt: file.createdAt.toISOString(),
  deleted: Boolean(file.deletedAt),
});

/** Reason text for a code, whichever list it came from. */
const reasonLabel = (code: string | null) => (code ? ((REJECT_REASONS as Record<string, string>)[code] ?? (REVOKE_REASONS as Record<string, string>)[code] ?? null) : null);

export function verificationRoutes(prisma: PrismaClient) {
  const router = Router();
  const authed = requireUser(prisma);
  // Reports and users admin: a restricted account cannot do these.
  const restricted = refuseRestricted(prisma);
  const verifier = requireRole(prisma, ...VERIFIER);
  const requestIdOf = (res: Response) => String(res.locals.requestId ?? randomUUID());
  const media = mediaConfig();
  const linkSecret = () => authConfig().jwtSecret;

  async function ownedListing(id: string, userId: string) {
    if (!isUuid(id)) return null;
    return prisma.listing.findFirst({
      where: { id: id.toLowerCase(), ownerId: userId, deletedAt: null },
      select: {
        id: true,
        title: true,
        status: true,
        priceAmountMinor: true,
        currency: true,
        pricePeriod: true,
        verificationLevel: true,
        community: { select: { name: true } },
        district: { select: { name: true } },
        county: { select: { name: true } },
        media: { orderBy: { sortOrder: 'asc' }, select: { kind: true, secureUrl: true } },
      },
    });
  }

  async function bookedSlots(now: Date) {
    const rows = await prisma.verification.findMany({ where: { status: { in: [...OPEN_STATUSES] }, callSlotAt: { gt: now } }, select: { callSlotAt: true } });
    return rows.map((row) => row.callSlotAt!).filter(Boolean);
  }

  /** The lister's view of one request: status, their files' names, and staff notes meant for them. */
  async function listerView(verificationId: string) {
    const row = await prisma.verification.findUnique({
      where: { id: verificationId },
      include: { files: { orderBy: { createdAt: 'asc' } }, events: { orderBy: { createdAt: 'asc' } } },
    });
    if (!row) return null;
    return {
      id: row.id,
      listingId: row.listingId,
      level: row.level,
      status: row.status,
      proofKind: row.proofKind,
      proofLabel: row.proofKind ? ((PROOF_KINDS as Record<string, string>)[row.proofKind] ?? row.proofKind) : null,
      callSlotAt: row.callSlotAt?.toISOString() ?? null,
      // Staff notes the lister needs: what to send (needs_info) or why it ended.
      reason: ['needs_info', 'rejected', 'revoked'].includes(row.status) ? { code: row.reasonCode, label: reasonLabel(row.reasonCode), note: row.note } : null,
      decidedAt: row.decidedAt?.toISOString() ?? null,
      expiresAt: row.expiresAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      files: row.files.map(fileSummary),
      events: row.events.map((event) => ({ type: event.type, at: event.createdAt.toISOString() })),
    };
  }

  // ---------- Lister ----------

  // Everything the request screen needs for one of the lister's listings.
  router.get(
    '/listings/:id/verification',
    authed,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const listing = await ownedListing(String(req.params.id), userId);
      if (!listing) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      const now = new Date();
      const [rows, photosMin, photosMax, requireVideo, callsPerDay, booked] = await Promise.all([
        prisma.verification.findMany({ where: { listingId: listing.id }, orderBy: { createdAt: 'desc' }, take: 10, select: { id: true, status: true, level: true, decidedAt: true, expiresAt: true } }),
        getNumberSetting(prisma, 'listing.photos.min'),
        getNumberSetting(prisma, 'listing.photos.max'),
        getBooleanSetting(prisma, 'verified.requires_video'),
        getNumberSetting(prisma, 'verification.calls_per_day'),
        bookedSlots(now),
      ]);
      const open = rows.find((row) => (OPEN_STATUSES as readonly string[]).includes(row.status));
      const live = rows.filter((row) => row.status === 'approved' && row.expiresAt && row.expiresAt > now).sort((a, b) => b.expiresAt!.getTime() - a.expiresAt!.getTime());
      const badge = LIVE.includes(listing.status) && listing.verificationLevel !== 'none' ? live.find((row) => row.level === listing.verificationLevel) ?? null : null;
      const photos = listing.media.filter((item) => item.kind === 'photo');
      const videos = listing.media.filter((item) => item.kind === 'video').length;
      const check = eligibility({
        status: listing.status,
        photos: photos.length,
        videos,
        photosMin,
        photosMax,
        requireVideo,
        openRequest: Boolean(open),
        badgeExpiresAt: badge?.expiresAt ?? null,
        now,
      });
      res.json({
        listing: {
          id: listing.id,
          title: listing.title,
          status: listing.status,
          place: [listing.community?.name, listing.district?.name, listing.county.name].filter(Boolean).join(', '),
          priceAmountMinor: listing.priceAmountMinor.toString(),
          currency: listing.currency,
          pricePeriod: listing.pricePeriod,
          coverUrl: thumbUrl(photos[0]?.secureUrl),
          photos: photos.length,
          videos,
        },
        eligibility: check,
        badge: badge ? { level: badge.level, decidedAt: badge.decidedAt?.toISOString() ?? null, expiresAt: badge.expiresAt!.toISOString() } : null,
        // The open request, or the latest one so a decision stays visible.
        request: open ? await listerView(open.id) : rows[0] ? await listerView(rows[0].id) : null,
        slots: callSlots(now, booked, callsPerDay).map((slot) => ({ startsAt: slot.startsAt.toISOString(), endsAt: slot.endsAt.toISOString() })),
        proofKinds: Object.entries(PROOF_KINDS).map(([code, label]) => ({ code, label })),
        rules: { maxBytes: PROOF_MAX_BYTES, maxFiles: PROOF_MAX_FILES, formats: ['jpg', 'png', 'webp', 'heic', 'pdf'], photosMin, photosMax, requireVideo },
        uploadMode: media.mode,
      });
    }),
  );

  // Ask for the Verified badge (spec transition "— → requested").
  router.post(
    '/verifications',
    authed,
    restricted,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const body = requestSchema.parse(req.body);
      const listing = await ownedListing(body.listingId, userId);
      if (!listing) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      const now = new Date();
      const [open, live, photosMin, photosMax, requireVideo, callsPerDay, booked] = await Promise.all([
        prisma.verification.count({ where: { listingId: listing.id, status: { in: [...OPEN_STATUSES] } } }),
        prisma.verification.findFirst({ where: { listingId: listing.id, status: 'approved', expiresAt: { gt: now } }, orderBy: { expiresAt: 'desc' }, select: { expiresAt: true } }),
        getNumberSetting(prisma, 'listing.photos.min'),
        getNumberSetting(prisma, 'listing.photos.max'),
        getBooleanSetting(prisma, 'verified.requires_video'),
        getNumberSetting(prisma, 'verification.calls_per_day'),
        bookedSlots(now),
      ]);
      const check = eligibility({
        status: listing.status,
        photos: listing.media.filter((item) => item.kind === 'photo').length,
        videos: listing.media.filter((item) => item.kind === 'video').length,
        photosMin,
        photosMax,
        requireVideo,
        openRequest: open > 0,
        badgeExpiresAt: LIVE.includes(listing.status) && listing.verificationLevel !== 'none' ? live?.expiresAt ?? null : null,
        now,
      });
      if (!check.eligible) {
        const first = check.missing[0];
        return sendProblem(res, first.code === 'request.open' ? 409 : 422, first.code, first.message, {
          errors: check.missing.map((item) => ({ field: 'listingId', code: item.code, message: item.message })),
        });
      }
      const slot = callSlots(now, booked, callsPerDay).find((item) => item.startsAt.getTime() === new Date(body.callSlotAt).getTime());
      if (!slot) return sendProblem(res, 422, 'call_slot.unavailable', 'That call time is no longer free. Pick another time.');

      const created = await prisma.$transaction(async (tx) => {
        const row = await tx.verification.create({
          data: { listingId: listing.id, level: 'verified', status: 'requested', evidence: {}, requesterId: userId, proofKind: body.proofKind, callSlotAt: slot.startsAt },
        });
        await addEvent(tx, row.id, 'requested', userId);
        await tx.auditLog.create({
          data: { actorId: userId, action: 'verification.request', entityType: 'Verification', entityId: row.id, after: { listingId: listing.id, level: 'verified' }, requestId: requestIdOf(res) },
        });
        return row;
      });
      res.status(201).json({ item: await listerView(created.id) });
    }),
  );

  /** The lister's own request (staff use the admin routes). */
  async function ownedRequest(id: string, userId: string) {
    if (!isUuid(id)) return null;
    return prisma.verification.findFirst({
      where: { id: id.toLowerCase(), listing: { ownerId: userId, deletedAt: null } },
      include: { _count: { select: { files: { where: { deletedAt: null } } } } },
    });
  }

  router.get(
    '/verifications/:id',
    authed,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const row = await ownedRequest(String(req.params.id), userId);
      if (!row) return sendProblem(res, 404, 'not_found', 'Verification request not found.');
      res.json({ item: await listerView(row.id) });
    }),
  );

  /** Checks shared by both upload routes. Returns an error message, or null. */
  function proofUploadBlocked(row: { status: string; _count: { files: number } }) {
    if (!(OPEN_STATUSES as readonly string[]).includes(row.status)) return { status: 409, code: 'invalid_transition', message: 'This request is closed. Start a new request to send proof.' };
    if (row._count.files >= PROOF_MAX_FILES) return { status: 422, code: 'proof.max', message: `You can send up to ${PROOF_MAX_FILES} files.` };
    return null;
  }

  /** Save the file row; proof after "needs more information" puts the request back with staff. */
  async function recordProof(res: Response, row: { id: string; status: string }, userId: string, file: { storageKey: string; format: string; bytes: number; originalName: string | null }) {
    await prisma.$transaction(async (tx) => {
      await tx.verificationFile.create({ data: { verificationId: row.id, uploadedById: userId, ...file } });
      await addEvent(tx, row.id, 'proof_added', userId);
      if (row.status === 'needs_info') {
        const moved = await tx.verification.updateMany({ where: { id: row.id, status: 'needs_info' }, data: { status: 'in_progress' } });
        if (moved.count === 1) await addEvent(tx, row.id, 'back_to_review', userId);
      }
    });
    res.status(201).json({ item: await listerView(row.id) });
  }

  const cleanName = (value: unknown) => {
    const name = text(value).replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 120);
    return name || null;
  };

  // Development only (MEDIA_MODE=local): the file itself is the request body.
  router.post(
    '/verifications/:id/files/local',
    authed,
    restricted,
    express.raw({ type: Object.keys(PROOF_TYPES), limit: PROOF_MAX_BYTES }),
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      if (media.mode !== 'local') return sendProblem(res, 404, 'not_found', 'Route not found.');
      const row = await ownedRequest(String(req.params.id), userId);
      if (!row) return sendProblem(res, 404, 'not_found', 'Verification request not found.');
      const blocked = proofUploadBlocked(row);
      if (blocked) return sendProblem(res, blocked.status, blocked.code, blocked.message);
      const type = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
      const ext = PROOF_TYPES[type];
      if (!ext || !Buffer.isBuffer(req.body) || req.body.length === 0) return sendProblem(res, 415, 'proof.type', 'Send a photo (JPEG, PNG, WebP, HEIC) or a PDF.');
      // A PDF must look like one (the type header alone is the browser's guess).
      if (ext === 'pdf' && req.body.subarray(0, 5).toString('latin1') !== '%PDF-') return sendProblem(res, 415, 'proof.type', 'This file is not a readable PDF.');
      const name = `${randomUUID()}.${ext}`;
      const storageKey = await saveLocalProof(row.id, name, req.body);
      await recordProof(res, row, userId, { storageKey, format: ext, bytes: req.body.length, originalName: cleanName(req.header('x-file-name')) });
    }),
  );

  // Production: signed parameters for a private ("authenticated") Cloudinary upload.
  router.post(
    '/verifications/:id/files/sign',
    authed,
    restricted,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const row = await ownedRequest(String(req.params.id), userId);
      if (!row) return sendProblem(res, 404, 'not_found', 'Verification request not found.');
      const blocked = proofUploadBlocked(row);
      if (blocked) return sendProblem(res, blocked.status, blocked.code, blocked.message);
      const rules = { maxBytes: PROOF_MAX_BYTES, formats: ['jpg', 'jpeg', 'png', 'webp', 'heic', 'pdf'] };
      if (media.mode === 'local') return res.json({ mode: 'local', uploadUrl: `${media.publicBaseUrl}/api/v1/verifications/${row.id}/files/local`, rules });
      res.json({ mode: 'cloudinary', ...proofUploadParams(row.id), rules });
    }),
  );

  // Production: register the Cloudinary upload once the browser has finished it.
  router.post(
    '/verifications/:id/files',
    authed,
    restricted,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      if (media.mode !== 'cloudinary') return sendProblem(res, 404, 'not_found', 'Route not found.');
      const body = z
        .object({
          publicId: z.string().min(1).max(300),
          version: z.union([z.string(), z.number()]),
          signature: z.string().min(20).max(80),
          format: z.string().max(10),
          bytes: z.number().int().positive(),
          name: z.string().max(200).optional(),
        })
        .strict()
        .parse(req.body);
      const row = await ownedRequest(String(req.params.id), userId);
      if (!row) return sendProblem(res, 404, 'not_found', 'Verification request not found.');
      const blocked = proofUploadBlocked(row);
      if (blocked) return sendProblem(res, blocked.status, blocked.code, blocked.message);
      const format = body.format.toLowerCase().replace('jpeg', 'jpg');
      if (!verifyUploadResult(body.publicId, body.version, body.signature, media.apiSecret) || !body.publicId.startsWith(`${proofFolder(row.id)}/`) || !Object.values(PROOF_TYPES).includes(format) || body.bytes > PROOF_MAX_BYTES) {
        return sendProblem(res, 422, 'proof.invalid', 'This upload could not be confirmed. Send the file again.');
      }
      await recordProof(res, row, userId, { storageKey: body.publicId, format, bytes: body.bytes, originalName: cleanName(body.name) });
    }),
  );

  // A proof file through its short-lived signed link (development storage). No cookie needed:
  // the signature is the permission, and it was handed out only after the view was logged.
  router.get(
    '/verification-files/:fileId',
    asyncRoute(async (req, res) => {
      const fileId = String(req.params.fileId);
      const ok = isUuid(fileId) && checkProofLink(linkSecret(), fileId.toLowerCase(), Number(req.query.exp), text(req.query.sig));
      if (!ok) return sendProblem(res, 403, 'link_expired', 'This link has expired. Open the file again from the review screen.');
      const file = await prisma.verificationFile.findUnique({ where: { id: fileId.toLowerCase() } });
      if (!file || file.deletedAt || !file.storageKey.startsWith('local/')) return sendProblem(res, 404, 'not_found', 'File not found.');
      const bytes = await readLocalProof(file.storageKey);
      const type = Object.entries(PROOF_TYPES).find(([, ext]) => ext === file.format)?.[0] ?? 'application/octet-stream';
      res.setHeader('Content-Type', type);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('Content-Disposition', 'inline');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.send(bytes);
    }),
  );

  // ---------- Super admin ----------

  const listingSelect = {
    id: true,
    title: true,
    status: true,
    lat: true,
    lng: true,
    priceAmountMinor: true,
    currency: true,
    pricePeriod: true,
    verificationLevel: true,
    category: { select: { label: true } },
    community: { select: { name: true } },
    district: { select: { name: true } },
    county: { select: { name: true } },
    media: { orderBy: { sortOrder: 'asc' as const }, select: { id: true, kind: true, secureUrl: true } },
    owner: { select: { id: true, phoneE164: true, phoneVerifiedAt: true, createdAt: true, profile: { select: { displayName: true, whatsappE164: true } } } },
  } satisfies Prisma.ListingSelect;

  type Row = Prisma.VerificationGetPayload<{ include: { listing: { select: typeof listingSelect }; _count: { select: { files: true } } } }>;
  const summary = (row: Row) => ({
    id: row.id,
    status: row.status,
    level: row.level,
    proofKind: row.proofKind,
    proofLabel: row.proofKind ? ((PROOF_KINDS as Record<string, string>)[row.proofKind] ?? row.proofKind) : null,
    files: row._count.files,
    callSlotAt: row.callSlotAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    decidedAt: row.decidedAt?.toISOString() ?? null,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    listing: {
      id: row.listing.id,
      title: row.listing.title,
      status: row.listing.status,
      category: row.listing.category.label,
      place: [row.listing.community?.name, row.listing.district?.name, row.listing.county.name].filter(Boolean).join(', '),
      priceAmountMinor: row.listing.priceAmountMinor.toString(),
      currency: row.listing.currency,
      pricePeriod: row.listing.pricePeriod,
      coverUrl: thumbUrl(row.listing.media.find((item) => item.kind === 'photo')?.secureUrl),
      photos: row.listing.media.filter((item) => item.kind === 'photo').length,
      hasVideo: row.listing.media.some((item) => item.kind === 'video'),
    },
    lister: { id: row.listing.owner.id, name: row.listing.owner.profile?.displayName ?? null, phone: row.listing.owner.phoneE164 },
  });

  const QUEUES: Record<string, Prisma.VerificationWhereInput> = {
    open: { status: { in: [...OPEN_STATUSES] } },
    approved: { status: 'approved' },
    closed: { status: { in: ['rejected', 'expired', 'revoked'] } },
  };

  router.get(
    '/admin/verifications',
    ...verifier,
    asyncRoute(async (req, res) => {
      const queue = text(req.query.status) in QUEUES ? text(req.query.status) : 'open';
      const rows = await prisma.verification.findMany({
        where: QUEUES[queue],
        include: { listing: { select: listingSelect }, _count: { select: { files: { where: { deletedAt: null } } } } },
        // Open: by call time (earliest first); approved: soonest to end; closed: latest first.
        orderBy: queue === 'open' ? [{ callSlotAt: 'asc' }, { createdAt: 'asc' }] : queue === 'approved' ? [{ expiresAt: 'asc' }] : [{ updatedAt: 'desc' }],
        take: 200,
      });
      res.json({ status: queue, items: rows.map(summary) });
    }),
  );

  async function loadForStaff(id: string) {
    if (!isUuid(id)) return null;
    return prisma.verification.findUnique({
      where: { id: id.toLowerCase() },
      include: {
        listing: { select: listingSelect },
        _count: { select: { files: { where: { deletedAt: null } } } },
        files: { orderBy: { createdAt: 'asc' } },
        events: { orderBy: { createdAt: 'asc' } },
      },
    });
  }

  router.get(
    '/admin/verifications/:id',
    ...verifier,
    asyncRoute(async (req, res) => {
      const row = await loadForStaff(String(req.params.id));
      if (!row) return sendProblem(res, 404, 'not_found', 'Verification request not found.');
      const [history, otherListings, actors, visits] = await Promise.all([
        prisma.verification.findMany({ where: { listingId: row.listingId, id: { not: row.id } }, orderBy: { createdAt: 'desc' }, take: 10, select: { id: true, level: true, status: true, decidedAt: true, expiresAt: true, reasonCode: true } }),
        prisma.listing.count({ where: { ownerId: row.listing.owner.id, id: { not: row.listingId }, deletedAt: null } }),
        prisma.profile.findMany({ where: { userId: { in: row.events.map((event) => event.actorId).filter((id): id is string => Boolean(id)) } }, select: { userId: true, displayName: true } }),
        // Field agents' site visits (last 90 days), to use for MonKpa Certified.
        prisma.siteVisit.findMany({ where: { listingId: row.listingId, visitedAt: { gt: new Date(Date.now() - 90 * DAY_MS) } }, orderBy: { visitedAt: 'desc' }, take: 10 }),
      ]);
      const visitors = await prisma.profile.findMany({ where: { userId: { in: visits.map((visit) => visit.agentId) } }, select: { userId: true, displayName: true } });
      const owner = row.listing.owner;
      res.json({
        item: {
          ...summary(row),
          reason: { code: row.reasonCode, label: reasonLabel(row.reasonCode), note: row.note },
          checks: row.evidence,
          listing: {
            ...summary(row).listing,
            lat: num(row.listing.lat),
            lng: num(row.listing.lng),
            verificationLevel: row.listing.verificationLevel,
            media: row.listing.media.map((item) => ({ id: item.id, kind: item.kind, url: item.secureUrl, thumbUrl: item.kind === 'photo' ? thumbUrl(item.secureUrl) : null })),
          },
          lister: {
            id: owner.id,
            name: owner.profile?.displayName ?? null,
            phone: owner.phoneE164,
            whatsapp: owner.profile?.whatsappE164 ?? null,
            phoneConfirmed: Boolean(owner.phoneVerifiedAt),
            memberSince: owner.createdAt.toISOString(),
            otherListings,
          },
          // File details only; the file itself needs a logged, short-lived link.
          proof: row.files.map(fileSummary),
          events: row.events.map((event) => ({
            type: event.type,
            at: event.createdAt.toISOString(),
            note: event.note,
            by: event.actorId ? (event.actorId === owner.id ? 'Lister' : actors.find((item) => item.userId === event.actorId)?.displayName ?? 'Staff') : 'System',
          })),
          history: history.map((item) => ({ ...item, decidedAt: item.decidedAt?.toISOString() ?? null, expiresAt: item.expiresAt?.toISOString() ?? null })),
          reasons: {
            reject: Object.entries(REJECT_REASONS).map(([code, label]) => ({ code, label })),
            revoke: Object.entries(REVOKE_REASONS).map(([code, label]) => ({ code, label })),
          },
          visitMaxMetres: VISIT_MAX_METRES,
          siteVisits: visits.map((visit) => ({
            id: visit.id,
            lat: num(visit.lat),
            lng: num(visit.lng),
            accuracyM: visit.accuracyM,
            distanceM: visit.distanceM,
            photosMatch: visit.photosMatch,
            note: visit.note,
            visitedAt: visit.visitedAt.toISOString(),
            by: visitors.find((item) => item.userId === visit.agentId)?.displayName ?? 'Field agent',
          })),
        },
      });
    }),
  );

  // A five-minute link to one proof file. The view is logged before the link is handed out.
  router.post(
    '/admin/verifications/:id/files/:fileId/link',
    ...verifier,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const id = String(req.params.id);
      const fileId = String(req.params.fileId);
      if (!isUuid(id) || !isUuid(fileId)) return sendProblem(res, 404, 'not_found', 'File not found.');
      const file = await prisma.verificationFile.findFirst({ where: { id: fileId.toLowerCase(), verificationId: id.toLowerCase() } });
      if (!file) return sendProblem(res, 404, 'not_found', 'File not found.');
      if (file.deletedAt) return sendProblem(res, 410, 'proof.deleted', 'This file was deleted under the retention rule.');
      await prisma.auditLog.create({
        data: { actorId: userId, action: 'verification.proof_viewed', entityType: 'VerificationFile', entityId: file.id, after: { verificationId: file.verificationId }, requestId: requestIdOf(res) },
      });
      res.json({ ...proofLink(file, linkSecret()), format: file.format });
    }),
  );

  /** Move one request, with its event, audit row and listing badge, in one transaction. */
  async function transition(
    res: Response,
    id: string,
    actorId: string,
    action: StaffAction,
    data: Prisma.VerificationUncheckedUpdateManyInput,
    audit: { reason?: string | null; note?: string | null },
    message?: (row: { listing: { title: string; owner: { phoneE164: string } } }) => string,
    subject?: string,
  ) {
    const row = await loadForStaff(id);
    if (!row) return sendProblem(res, 404, 'not_found', 'Verification request not found.');
    if (!canTransition(action, row.status)) return sendProblem(res, 409, 'invalid_transition', `A request that is ${row.status.replace('_', ' ')} cannot be changed this way.`);
    const now = new Date();
    const requestId = requestIdOf(res);
    const done = await prisma.$transaction(async (tx) => {
      // Two staff on one request: exactly one change wins.
      const moved = await tx.verification.updateMany({ where: { id: row.id, status: row.status }, data });
      if (moved.count !== 1) return false;
      await addEvent(tx, row.id, String(data.status ?? action), actorId, audit.note);
      const badge = await refreshBadge(tx, row.listingId, now);
      await tx.auditLog.create({
        data: {
          actorId,
          action: `verification.${action}`,
          entityType: 'Verification',
          entityId: row.id,
          before: { status: row.status, listingBadge: row.listing.verificationLevel },
          after: { status: String(data.status ?? row.status), level: String(data.level ?? row.level), listingBadge: badge },
          reason: audit.reason ?? null,
          note: audit.note ?? null,
          requestId,
        },
      });
      return true;
    });
    if (!done) return sendProblem(res, 409, 'conflict', 'Someone else changed this request first. Reload it.');
    // REQ-NOT-001: push and email to the lister; the request screen shows it too.
    if (message) {
      await notify(prisma, {
        userId: row.listing.owner.id,
        template: 'verification.decision',
        data: { subject: subject ?? 'Update on your verification request', text: message(row), url: `/my-listings/${row.listingId}/verify` },
        dedupeKey: `verification:${row.id}:${String(data.status ?? action)}:${now.getTime()}`,
        now,
      });
    }
    const fresh = await loadForStaff(row.id);
    res.json({ id: row.id, status: fresh?.status, level: fresh?.level, expiresAt: fresh?.expiresAt?.toISOString() ?? null, listingBadge: fresh?.listing.verificationLevel });
  }

  // Call booked or started (requested → in_progress).
  router.post(
    '/admin/verifications/:id/start',
    ...verifier,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      await transition(res, String(req.params.id), userId, 'start', { status: 'in_progress', officerId: userId }, {});
    }),
  );

  // Ownership proof missing or unclear: the lister is told what to send.
  router.post(
    '/admin/verifications/:id/needs-info',
    ...verifier,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const body = noteSchema.parse(req.body ?? {});
      await transition(res, String(req.params.id), userId, 'needs_info', { status: 'needs_info', officerId: userId, reasonCode: 'needs_info', note: body.note }, { reason: 'needs_info', note: body.note }, (row) =>
        `MonKpa needs more proof to verify "${row.listing.title.slice(0, 40)}": ${body.note.slice(0, 80)}. Open My listings to send it.`,
        'MonKpa needs more proof',
      );
    }),
  );

  router.post(
    '/admin/verifications/:id/approve',
    ...verifier,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const body = approveSchema.parse(req.body ?? {});
      const row = await loadForStaff(String(req.params.id));
      if (!row) return sendProblem(res, 404, 'not_found', 'Verification request not found.');
      if (!canTransition('approve', row.status)) {
        return sendProblem(res, 409, 'invalid_transition', row.status === 'requested' ? 'Start the call first, then decide.' : `A request that is ${row.status.replace('_', ' ')} cannot be approved.`);
      }
      // Spec: "Given a request without ownership proof, when the super admin tries to approve,
      // then the API returns 422 needs_info."
      if (row._count.files === 0 || !body.checklist.proofAccepted) {
        return sendProblem(res, 422, 'needs_info', row._count.files === 0 ? 'There is no ownership proof yet. Ask the lister for it.' : 'Accept the ownership proof before approving, or ask the lister for more.');
      }
      if (!body.checklist.callCompleted) return sendProblem(res, 422, 'call.required', 'Complete the verification call before approving.');
      if (!body.checklist.photosMatch || !body.checklist.videoMatch) return sendProblem(res, 422, 'media.unchecked', 'Confirm the photos and the video show this place.');
      if (!LIVE.includes(row.listing.status)) return sendProblem(res, 409, 'listing.not_live', 'The listing is not live. Approve the listing first.');
      const [photosMin, photosMax, requireVideo] = await Promise.all([
        getNumberSetting(prisma, 'listing.photos.min'),
        getNumberSetting(prisma, 'listing.photos.max'),
        getBooleanSetting(prisma, 'verified.requires_video'),
      ]);
      const photos = row.listing.media.filter((item) => item.kind === 'photo').length;
      if (photos < photosMin || photos > photosMax || (requireVideo && !row.listing.media.some((item) => item.kind === 'video'))) {
        return sendProblem(res, 422, 'media.required', `The listing needs ${photosMin}–${photosMax} photos and a walkthrough video.`);
      }

      const now = new Date();
      let visit: { at: Date; metres: number } | null = null;
      if (body.level === 'certified') {
        // Spec: "Certified needs a site visit with GPS within 50 m".
        if (!body.visit) return sendProblem(res, 422, 'visit.required', 'MonKpa Certified needs the GPS position from the site visit.');
        const pin = { lat: num(row.listing.lat), lng: num(row.listing.lng) };
        if (pin.lat === null || pin.lng === null) return sendProblem(res, 422, 'visit.no_pin', 'The listing has no map pin to compare with.');
        const metres = metresBetween({ lat: pin.lat, lng: pin.lng }, body.visit);
        if (metres > VISIT_MAX_METRES) {
          return sendProblem(res, 422, 'visit.too_far', `The visit position is ${Math.round(metres)} m from the listing pin. It must be within ${VISIT_MAX_METRES} m.`);
        }
        visit = { at: body.visit.at ? new Date(body.visit.at) : now, metres };
      }
      const level = body.level as BadgeLevel;
      const expiresAt = expiryFor(level, now);
      await transition(
        res,
        row.id,
        userId,
        'approve',
        {
          status: 'approved',
          level,
          officerId: userId,
          decidedAt: now,
          expiresAt,
          reasonCode: null,
          note: body.note ?? null,
          evidence: checksRecord({ level, decidedAt: now, callAt: body.callAt ? new Date(body.callAt) : now, visit }),
        },
        { reason: level, note: body.note ?? null },
        (item) => `Your listing "${item.listing.title.slice(0, 40)}" is now ${level === 'certified' ? 'MonKpa Certified' : 'Verified by MonKpa'} until ${shortDay(expiresAt)}.`,
        level === 'certified' ? 'Your listing is MonKpa Certified' : 'Your listing is Verified',
      );
    }),
  );

  router.post(
    '/admin/verifications/:id/reject',
    ...verifier,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const body = decisionSchema.parse(req.body ?? {});
      if (!(body.reasonCode in REJECT_REASONS)) return sendProblem(res, 422, 'validation_failed', `Choose a reason: ${Object.keys(REJECT_REASONS).join(', ')}.`);
      if (body.reasonCode === 'other' && !body.note) return sendProblem(res, 422, 'validation_failed', 'A note is required when the reason is "other".');
      await transition(res, String(req.params.id), userId, 'reject', { status: 'rejected', officerId: userId, decidedAt: new Date(), reasonCode: body.reasonCode, note: body.note ?? null }, body, (row) =>
        `MonKpa could not verify "${row.listing.title.slice(0, 40)}": ${REJECT_REASONS[body.reasonCode as keyof typeof REJECT_REASONS]}. Your listing stays live without the badge.`,
        'Verification not approved',
      );
    }),
  );

  // Fraud: the badge comes off at once, with the reason logged and the lister told.
  router.post(
    '/admin/verifications/:id/revoke',
    ...verifier,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const body = decisionSchema.parse(req.body ?? {});
      if (!(body.reasonCode in REVOKE_REASONS)) return sendProblem(res, 422, 'validation_failed', `Choose a reason: ${Object.keys(REVOKE_REASONS).join(', ')}.`);
      if (!body.note) return sendProblem(res, 422, 'validation_failed', 'Write a note: the lister is told why the badge was removed.');
      await transition(res, String(req.params.id), userId, 'revoke', { status: 'revoked', officerId: userId, reasonCode: body.reasonCode, note: body.note }, body, (row) =>
        `MonKpa removed the badge from "${row.listing.title.slice(0, 40)}": ${REVOKE_REASONS[body.reasonCode as keyof typeof REVOKE_REASONS]}. Reply within 14 days to appeal.`,
        'Badge removed',
      );
    }),
  );

  router.post(
    '/admin/jobs/verifications',
    ...verifier,
    asyncRoute(async (_req, res) => {
      res.json(await runVerificationJobs(prisma));
    }),
  );

  return router;
}
