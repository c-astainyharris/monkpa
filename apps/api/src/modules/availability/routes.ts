import { randomUUID } from 'node:crypto';
import { Router, type Response } from 'express';
import { refuseRestricted } from '../cases/users.js';
import { ListingStatus, Prisma, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { sendProblem } from '../../middleware/problem.js';
import { actorOf, requireRole, requireUser } from '../../middleware/auth.js';
import { asyncRoute, isUuid } from '../../lib/http.js';
import { authConfig } from '../auth/config.js';
import { recordStatus } from '../listings/routes.js';
import { notify } from '../notify/service.js';
import {
  ALREADY_RENTED_REPORTS,
  ALREADY_RENTED_WINDOW_MS,
  CONFIRM_TOKEN_HOURS,
  DAY_MS,
  FRESHNESS_STATUSES,
  LAST_REMINDER_MS,
  REQUEST_WINDOW_MS,
  confirmedDates,
  freshnessSteps,
  hashConfirmToken,
  isConfirmToken,
  newConfirmToken,
  windowsFor,
} from './freshness.js';

type Tx = Prisma.TransactionClient;
type Db = PrismaClient | Tx;

/** Listings an owner can confirm or close from a link (spec: active, needs_confirmation, hidden). */
const LIVE: ListingStatus[] = [ListingStatus.active, ListingStatus.needs_confirmation, ListingStatus.hidden];

const webOrigin = () => authConfig().webOrigins[0] ?? '';

// ---------- Sending the confirm request ----------

/**
 * Why the owner gets a confirm link (REQ-NOT-001 picks the channels):
 *   reminder  the listing just became "not recently confirmed" (push and email)
 *   last      two days before it leaves search: the one reminder that may also go by SMS
 *   hidden    it left search (push and email)
 *   asked     a seeker asked, or someone reported it already rented (push and email)
 */
export type ConfirmKind = 'reminder' | 'last' | 'hidden' | 'asked';
const TEMPLATE_FOR: Record<ConfirmKind, string> = {
  reminder: 'availability.reminder',
  last: 'availability.last_reminder',
  hidden: 'availability.hidden',
  asked: 'availability.asked',
};

export type ConfirmRequest = { sent: boolean; url?: string };

/**
 * Create a confirm link for a listing and send it to the owner. At most one open link a day per
 * listing, so reports and requests cannot flood an owner with messages. The last reminder also
 * has a once-per-cycle key (`dedupeKey`).
 */
export async function sendConfirmRequest(prisma: PrismaClient, listingId: string, now = new Date(), kind: ConfirmKind = 'reminder', dedupeKey?: string): Promise<ConfirmRequest> {
  const listing = await prisma.listing.findFirst({
    where: { id: listingId, deletedAt: null, status: { in: LIVE } },
    select: { id: true, title: true, ownerId: true },
  });
  if (!listing) return { sent: false };
  // One link a day per listing: an owner who just got one is not messaged again (this also
  // keeps the last reminder from following a first reminder within the same day).
  const open = await prisma.confirmToken.findFirst({
    where: { listingId, usedAt: null, expiresAt: { gt: now }, createdAt: { gt: new Date(now.getTime() - DAY_MS) } },
    select: { tokenHash: true },
  });
  if (open) return { sent: false };
  if (kind === 'last' && dedupeKey && (await prisma.notification.count({ where: { dedupeKey: { startsWith: `${dedupeKey}:` } } }))) {
    return { sent: false };
  }
  const { token, hash } = newConfirmToken();
  await prisma.confirmToken.create({
    data: { tokenHash: hash, listingId, expiresAt: new Date(now.getTime() + CONFIRM_TOKEN_HOURS * 3_600_000), createdAt: now },
  });
  const url = `${webOrigin()}/confirm/${token}`;
  await notify(prisma, {
    userId: listing.ownerId,
    template: TEMPLATE_FOR[kind],
    data: { title: listing.title, url },
    dedupeKey: dedupeKey ?? `confirm:${listing.id}:${kind}:${hash.slice(0, 16)}`,
    now,
  });
  return { sent: true, url };
}

// ---------- Owner answers ----------

/** The owner says it is still free: back to active with fresh dates; open requests answered. */
export async function markConfirmed(
  tx: Tx,
  listing: { id: string; status: ListingStatus; dealType: string | null; category: { confirmDays: number; hideDays: number; expireDays: number } },
  actor: { actorId: string | null; reasonCode: string; requestId: string },
  now = new Date(),
) {
  await tx.listing.update({
    where: { id: listing.id },
    data: { status: ListingStatus.active, ...confirmedDates(windowsFor(listing.category, listing.dealType), now), version: { increment: 1 } },
  });
  if (listing.status !== ListingStatus.active) {
    await recordStatus(tx, { listingId: listing.id, fromStatus: listing.status, toStatus: ListingStatus.active, ...actor });
  }
  await tx.availabilityRequest.updateMany({ where: { listingId: listing.id, answeredAt: null }, data: { answeredAt: now } });
}

/** The owner says it is taken: closed with the reason; open requests answered. */
export async function markClosed(
  tx: Tx,
  listing: { id: string; status: ListingStatus },
  reason: 'rented' | 'sold' | 'withdrawn',
  actor: { actorId: string | null; requestId: string },
  now = new Date(),
) {
  await tx.listing.update({ where: { id: listing.id }, data: { status: ListingStatus.closed, closedReason: reason, version: { increment: 1 } } });
  await recordStatus(tx, { listingId: listing.id, fromStatus: listing.status, toStatus: ListingStatus.closed, reasonCode: `closed.${reason}`, ...actor });
  await tx.availabilityRequest.updateMany({ where: { listingId: listing.id, answeredAt: null }, data: { answeredAt: now } });
}

// ---------- The hourly job ----------

export type FreshnessResult = { needsConfirmation: number; hidden: number; expired: number; requestsSent: number };

/**
 * Move listings between states by age since the last confirmation (spec status flow:
 * active → needs_confirmation → hidden → expired, per-category windows). A listing entering
 * needs_confirmation gets a confirm link.
 */
export async function runFreshness(prisma: PrismaClient, now = new Date()): Promise<FreshnessResult> {
  const result: FreshnessResult = { needsConfirmation: 0, hidden: 0, expired: 0, requestsSent: 0 };
  const categories = await prisma.category.findMany({ select: { confirmDays: true } });
  // Nothing can be due before the shortest confirm window, so only older listings are read.
  const shortest = Math.min(...categories.map((item) => item.confirmDays), 30);
  const candidates = await prisma.listing.findMany({
    where: { deletedAt: null, status: { in: FRESHNESS_STATUSES }, lastConfirmedAt: { lte: new Date(now.getTime() - shortest * DAY_MS) } },
    select: { id: true, status: true, dealType: true, lastConfirmedAt: true, category: { select: { confirmDays: true, hideDays: true, expireDays: true } } },
  });
  for (const listing of candidates) {
    const windows = windowsFor(listing.category, listing.dealType);
    const steps = freshnessSteps(listing.status, listing.lastConfirmedAt!, windows, now);
    if (!steps.length) {
      // REQ-NOT-001: the last reminder, two days before the listing leaves search, once per cycle.
      const hideAt = listing.lastConfirmedAt!.getTime() + windows.hideDays * DAY_MS;
      if (listing.status === ListingStatus.needs_confirmation && now.getTime() >= hideAt - LAST_REMINDER_MS && now.getTime() < hideAt) {
        const sent = await sendConfirmRequest(prisma, listing.id, now, 'last', `avl-last:${listing.id}:${listing.lastConfirmedAt!.getTime()}`);
        if (sent.sent) result.requestsSent += 1;
      }
      continue;
    }
    const final = steps[steps.length - 1].to;
    const moved = await prisma.$transaction(async (tx) => {
      // Guarded on the status read above: an owner confirming at the same moment wins.
      const changed = await tx.listing.updateMany({ where: { id: listing.id, status: listing.status }, data: { status: final, version: { increment: 1 } } });
      if (changed.count !== 1) return false;
      const requestId = randomUUID();
      for (const step of steps) {
        await recordStatus(tx, { listingId: listing.id, fromStatus: step.from, toStatus: step.to, actorId: null, reasonCode: step.reasonCode, requestId });
      }
      return true;
    });
    if (!moved) continue;
    if (final === ListingStatus.needs_confirmation) result.needsConfirmation += 1;
    if (final === ListingStatus.hidden) result.hidden += 1;
    if (final === ListingStatus.expired) result.expired += 1;
    if (final === ListingStatus.needs_confirmation || final === ListingStatus.hidden) {
      if ((await sendConfirmRequest(prisma, listing.id, now, final === ListingStatus.hidden ? 'hidden' : 'reminder')).sent) result.requestsSent += 1;
    }
  }
  return result;
}

export function startAvailabilityJobs(prisma: PrismaClient) {
  const run = () =>
    runFreshness(prisma)
      .then((result) => {
        if (result.needsConfirmation || result.hidden || result.expired) console.log('[jobs] freshness', result);
      })
      .catch((error) => console.error('[jobs] freshness failed', error));
  setTimeout(run, 10_000).unref();
  setInterval(run, 60 * 60 * 1000).unref();
}

// ---------- "Already rented" reports ----------

/**
 * Spec (Reporting): an "Already rented" report sends the owner an immediate confirm request, and
 * two of them from different people in 72 hours with no owner reply mark the listing "Not
 * recently confirmed". A reply is a confirmation after the reports were made.
 */
export async function onAlreadyRentedReport(prisma: PrismaClient, listingId: string, actorId: string, requestId: string, now = new Date()) {
  const request = await sendConfirmRequest(prisma, listingId, now, 'asked');
  const listing = await prisma.listing.findUnique({ where: { id: listingId }, select: { status: true, lastConfirmedAt: true } });
  if (!listing || listing.status !== ListingStatus.active) return { marked: false, ...request };
  const since = new Date(Math.max(now.getTime() - ALREADY_RENTED_WINDOW_MS, listing.lastConfirmedAt?.getTime() ?? 0));
  const reporters = await prisma.report.groupBy({ by: ['reporterId'], where: { listingId, reason: 'already_rented', createdAt: { gt: since } } });
  if (reporters.length < ALREADY_RENTED_REPORTS) return { marked: false, ...request };
  const marked = await prisma.$transaction(async (tx) => {
    const changed = await tx.listing.updateMany({ where: { id: listingId, status: ListingStatus.active }, data: { status: ListingStatus.needs_confirmation, version: { increment: 1 } } });
    if (changed.count !== 1) return false;
    await recordStatus(tx, { listingId, fromStatus: ListingStatus.active, toStatus: ListingStatus.needs_confirmation, actorId, reasonCode: 'report.already_rented', requestId });
    return true;
  });
  return { marked, ...request };
}

// ---------- Routes ----------

const answerSchema = z.object({ answer: z.enum(['available', 'rented', 'sold', 'withdrawn']) }).strict();

export function availabilityRoutes(prisma: PrismaClient) {
  const router = Router();
  const authed = requireUser(prisma);
  // Reports and users admin: a restricted account cannot do these.
  const restricted = refuseRestricted(prisma);
  const requestIdOf = (res: Response) => String(res.locals.requestId ?? randomUUID());

  /** A token that exists, is unused and has not expired; otherwise the problem to send. */
  type Problem = { status: number; code: string; detail: string };
  async function openToken(raw: string, now: Date) {
    const invalid: Problem = { status: 404, code: 'not_found', detail: 'This link is not valid.' };
    if (!isConfirmToken(raw)) return { problem: invalid };
    const row = await prisma.confirmToken.findUnique({ where: { tokenHash: hashConfirmToken(raw) } });
    if (!row) return { problem: invalid };
    if (row.usedAt) return { problem: { status: 410, code: 'confirm.used', detail: 'This link was already used. Open My listings to change your answer.' } };
    if (row.expiresAt <= now) return { problem: { status: 410, code: 'confirm.expired', detail: 'This link has expired. Open My listings to confirm your listing.' } };
    return { row };
  }
  const fail = (res: Response, problem: Problem) => sendProblem(res, problem.status, problem.code, problem.detail);

  const listingFor = (id: string) =>
    prisma.listing.findFirst({
      where: { id, deletedAt: null },
      select: {
        id: true,
        title: true,
        status: true,
        dealType: true,
        lastConfirmedAt: true,
        category: { select: { key: true, label: true, confirmDays: true, hideDays: true, expireDays: true } },
        community: { select: { name: true } },
        district: { select: { name: true } },
        county: { select: { name: true } },
      },
    });

  // Opening the link shows what it is about; nothing changes until the owner answers.
  router.get(
    '/confirm/:token',
    asyncRoute(async (req, res) => {
      const now = new Date();
      const token = await openToken(String(req.params.token), now);
      if (token.problem) return fail(res, token.problem);
      const listing = await listingFor(token.row!.listingId);
      if (!listing || !LIVE.includes(listing.status)) return sendProblem(res, 410, 'confirm.closed', 'This listing is no longer published.');
      res.json({
        listing: {
          id: listing.id,
          title: listing.title,
          status: listing.status,
          category: { key: listing.category.key, label: listing.category.label },
          dealType: listing.dealType,
          place: [listing.community?.name, listing.district?.name, listing.county.name].filter(Boolean).join(', '),
          lastConfirmedAt: listing.lastConfirmedAt?.toISOString() ?? null,
        },
        expiresAt: token.row!.expiresAt.toISOString(),
      });
    }),
  );

  // Answering uses the link once; a second answer gets 410.
  router.post(
    '/confirm/:token',
    asyncRoute(async (req, res) => {
      const now = new Date();
      const body = answerSchema.parse(req.body);
      const token = await openToken(String(req.params.token), now);
      if (token.problem) return fail(res, token.problem);
      const listing = await listingFor(token.row!.listingId);
      if (!listing || !LIVE.includes(listing.status)) return sendProblem(res, 410, 'confirm.closed', 'This listing is no longer published.');
      const requestId = requestIdOf(res);
      const done = await prisma.$transaction(async (tx) => {
        const used = await tx.confirmToken.updateMany({
          where: { tokenHash: token.row!.tokenHash, usedAt: null, expiresAt: { gt: now } },
          data: { usedAt: now, answer: body.answer },
        });
        if (used.count !== 1) return false;
        if (body.answer === 'available') await markConfirmed(tx, listing, { actorId: null, reasonCode: 'confirmed.link', requestId }, now);
        else await markClosed(tx, listing, body.answer, { actorId: null, requestId }, now);
        return true;
      });
      if (!done) return sendProblem(res, 410, 'confirm.used', 'This link was already used. Open My listings to change your answer.');
      res.json({ listing: { id: listing.id, status: body.answer === 'available' ? 'active' : 'closed' }, answer: body.answer });
    }),
  );

  // A seeker asks the owner whether it is still free.
  router.post(
    '/listings/:id/availability-requests',
    authed,
    restricted,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const id = String(req.params.id);
      if (!isUuid(id)) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      const listing = await prisma.listing.findFirst({ where: { id: id.toLowerCase(), deletedAt: null, status: { in: LIVE } }, select: { id: true, ownerId: true } });
      if (!listing) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      if (listing.ownerId === userId) return sendProblem(res, 422, 'availability.own_listing', 'This is your listing. Confirm it from My listings.');
      const now = new Date();
      const recent = await prisma.availabilityRequest.findFirst({
        where: { listingId: listing.id, requesterId: userId, createdAt: { gt: new Date(now.getTime() - REQUEST_WINDOW_MS) } },
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true },
      });
      if (recent) {
        const retry = Math.max(1, Math.ceil((recent.createdAt.getTime() + REQUEST_WINDOW_MS - now.getTime()) / 1000));
        return sendProblem(res, 429, 'rate_limited', 'You already asked about this listing today.', { headers: { 'Retry-After': String(retry) } });
      }
      await prisma.availabilityRequest.create({ data: { listingId: listing.id, requesterId: userId, createdAt: now } });
      await sendConfirmRequest(prisma, listing.id, now, 'asked');
      res.status(201).json({ requested: true });
    }),
  );

  // Staff can run the hourly job now, for example after changing the freshness windows.
  router.post(
    '/admin/jobs/freshness',
    ...requireRole(prisma, 'super_admin'),
    asyncRoute(async (_req, res) => {
      res.json(await runFreshness(prisma));
    }),
  );

  return router;
}
