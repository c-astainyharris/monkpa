/**
 * Users admin and appeals.
 *
 * Spec admin console: "Users: search by phone, restrict or suspend with a reason, see listings
 * and reports." API: PATCH /admin/users/{id} (user:update) "Restrict or suspend with reason".
 * "No account is banned automatically; the super admin decides, gives a reason, and the decision
 * can be appealed within 14 days."
 *
 * Restricted: the person can sign in, browse, save and keep their own listings current, but
 * cannot post or edit listings, see owners' numbers, report, or request badges.
 * Suspended: signed out everywhere, cannot sign in, and their listings leave search (held with
 * reason account_suspended, and put back when the account is restored).
 */
import { randomUUID } from 'node:crypto';
import { Router, type RequestHandler, type Response } from 'express';
import { ListingStatus, Prisma, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { sendProblem } from '../../middleware/problem.js';
import { actorOf, optionalUser, requireRole, requireUser, viewerOf } from '../../middleware/auth.js';
import { asyncRoute, isUuid, text } from '../../lib/http.js';
import { authConfig } from '../auth/config.js';
import { notify } from '../notify/service.js';
import { recordStatus } from '../listings/routes.js';
import { confirmedDates, windowsFor } from '../availability/freshness.js';
import { ACCOUNT_REASONS, APPEAL_DAYS, appealDeadline, phoneSearch, readAppealToken, reasonLabel, type AccountStatus } from './rules.js';

export const USER_ADMINS = ['super_admin', 'admin'];
const STAFF_ROLES = ['super_admin', 'admin', 'moderator', 'field_agent'];
/** Listings a suspension takes out of search (and a restore puts back). */
const HELD_ON_SUSPEND: ListingStatus[] = [ListingStatus.active, ListingStatus.needs_confirmation, ListingStatus.hidden, ListingStatus.pending, ListingStatus.queued];
const ACCOUNT_HOLD = 'account_suspended';

type Tx = Prisma.TransactionClient;
const day = (date: Date) => date.toISOString().slice(0, 10);

/**
 * Blocks a restricted account from the actions the restriction covers. Put it after requireUser.
 */
export function refuseRestricted(prisma: PrismaClient): RequestHandler {
  return (_req, res, next) => {
    const userId = (res.locals.actor as { userId?: string } | undefined)?.userId;
    if (!userId) return next();
    prisma.user
      .findUnique({ where: { id: userId }, select: { status: true, appealUntil: true } })
      .then((user) => {
        if (user?.status !== 'restricted') return next();
        sendProblem(res, 403, 'account_restricted', 'Your account is restricted, so you cannot do this. You can still browse and keep your listings up to date. See Account for the reason and how to appeal.', {
          data: { appealUntil: user.appealUntil?.toISOString() ?? null },
        });
      })
      .catch(next);
  };
}

/**
 * Changes an account's status with its reason, and what goes with it: a suspension signs the
 * person out and holds their listings; restoring puts those listings back. Returns the listings moved.
 */
export async function applyAccountStatus(
  tx: Tx,
  input: { userId: string; from: string; to: AccountStatus; reasonCode: string; note: string | null; actorId: string; requestId: string; now: Date },
): Promise<number> {
  const { userId, to, now } = input;
  let moved = 0;
  if (to === 'suspended') {
    await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now, revokedReason: 'suspended' } });
    const listings = await tx.listing.findMany({ where: { ownerId: userId, deletedAt: null, status: { in: HELD_ON_SUSPEND } }, select: { id: true, status: true } });
    for (const listing of listings) {
      await tx.listing.update({ where: { id: listing.id }, data: { status: ListingStatus.suspended, version: { increment: 1 } } });
      await recordStatus(tx, { listingId: listing.id, fromStatus: listing.status, toStatus: ListingStatus.suspended, actorId: input.actorId, reasonCode: ACCOUNT_HOLD, requestId: input.requestId });
      moved += 1;
    }
  } else if (input.from === 'suspended') {
    // Restored or eased to a restriction: listings held for the account come back as they were.
    const held = await tx.listing.findMany({ where: { ownerId: userId, deletedAt: null, status: ListingStatus.suspended }, select: { id: true } });
    for (const listing of held) {
      const last = await tx.listingStatusHistory.findFirst({ where: { listingId: listing.id, toStatus: ListingStatus.suspended }, orderBy: { occurredAt: 'desc' }, select: { fromStatus: true, reasonCode: true } });
      if (last?.reasonCode !== ACCOUNT_HOLD || !last.fromStatus) continue;
      await tx.listing.update({ where: { id: listing.id }, data: { status: last.fromStatus, version: { increment: 1 } } });
      await recordStatus(tx, { listingId: listing.id, fromStatus: ListingStatus.suspended, toStatus: last.fromStatus, actorId: input.actorId, reasonCode: 'account_restored', requestId: input.requestId });
      moved += 1;
    }
  }
  await tx.user.update({
    where: { id: userId },
    data: {
      status: to,
      statusReason: input.reasonCode,
      statusNote: input.note,
      statusChangedAt: now,
      statusChangedBy: input.actorId,
      appealUntil: to === 'active' ? null : appealDeadline(now),
    },
  });
  if (to === 'active') {
    // An open appeal is settled by restoring the account.
    await tx.appeal.updateMany({ where: { openKey: `account:${userId}` }, data: { status: 'overturned', openKey: null, decidedAt: now, decidedBy: input.actorId, decisionNote: 'Account restored' } });
  }
  await tx.auditLog.create({
    data: {
      actorId: input.actorId,
      action: 'user.status',
      entityType: 'User',
      entityId: userId,
      before: { status: input.from },
      after: { status: to, listingsMoved: moved },
      reason: input.reasonCode,
      note: input.note,
      requestId: input.requestId,
    },
  });
  return moved;
}

const statusSchema = z
  .object({
    status: z.enum(['active', 'restricted', 'suspended']),
    reasonCode: z.string().min(1).max(60),
    note: z.string().trim().max(1000).optional(),
  })
  .strict();

const appealSchema = z
  .object({
    kind: z.enum(['account', 'listing']),
    listingId: z.string().uuid().optional(),
    message: z.string().trim().min(10, 'Say in a few words why the decision should change.').max(1000),
    appealToken: z.string().max(200).optional(),
  })
  .strict();

const decisionSchema = z
  .object({
    outcome: z.enum(['upheld', 'overturned']),
    note: z.string().trim().min(3, 'Give the reason for the decision.').max(1000),
  })
  .strict();

/** Listings of a user removed after a report within the appeal window. */
async function removedListings(prisma: PrismaClient, userId: string, now: Date) {
  const rows = await prisma.listing.findMany({
    where: { ownerId: userId, deletedAt: null, status: ListingStatus.closed, closedReason: 'removed' },
    select: { id: true, title: true, statusHistory: { where: { toStatus: ListingStatus.closed }, orderBy: { occurredAt: 'desc' }, take: 1, select: { occurredAt: true, reasonCode: true } } },
  });
  return rows
    .map((row) => {
      const removedAt = row.statusHistory[0]?.occurredAt ?? null;
      const until = removedAt ? appealDeadline(removedAt) : null;
      return { id: row.id, title: row.title, removedAt, reasonCode: row.statusHistory[0]?.reasonCode ?? null, appealUntil: until };
    })
    .filter((row) => row.appealUntil && row.appealUntil > now);
}

export function userAdminRoutes(prisma: PrismaClient) {
  const router = Router();
  const admins = requireRole(prisma, ...USER_ADMINS);
  const requestIdOf = (res: Response) => String(res.locals.requestId ?? randomUUID());

  router.get('/admin/users/reasons', ...admins, (_req, res) => {
    res.json(Object.fromEntries(Object.entries(ACCOUNT_REASONS).map(([status, reasons]) => [status, Object.entries(reasons).map(([code, label]) => ({ code, label }))])));
  });

  // Search by phone (any usual spelling) or name; with no search, the restricted and suspended accounts.
  router.get(
    '/admin/users',
    ...admins,
    asyncRoute(async (req, res) => {
      const q = text(req.query.q).slice(0, 60);
      const digits = q ? phoneSearch(q) : null;
      const where: Prisma.UserWhereInput = q
        ? digits
          ? { phoneE164: { endsWith: digits } }
          : { profile: { displayName: { contains: q } } }
        : { status: { in: ['restricted', 'suspended'] } };
      const users = await prisma.user.findMany({
        where,
        orderBy: q ? { createdAt: 'desc' } : { statusChangedAt: 'desc' },
        take: q ? 50 : 100,
        select: {
          id: true,
          phoneE164: true,
          status: true,
          statusReason: true,
          statusChangedAt: true,
          createdAt: true,
          profile: { select: { displayName: true } },
          roles: { select: { role: { select: { key: true } } } },
          _count: { select: { listings: true, reports: true } },
        },
      });
      const ids = users.map((user) => user.id);
      const against = ids.length
        ? await prisma.report.groupBy({ by: ['listingId'], where: { listing: { ownerId: { in: ids } } }, _count: { _all: true } })
        : [];
      const owners = against.length ? await prisma.listing.findMany({ where: { id: { in: against.map((row) => row.listingId) } }, select: { id: true, ownerId: true } }) : [];
      const reportsAgainst = (userId: string) =>
        against.filter((row) => owners.find((listing) => listing.id === row.listingId)?.ownerId === userId).reduce((sum, row) => sum + row._count._all, 0);
      res.json({
        q,
        items: users.map((user) => ({
          id: user.id,
          phone: user.phoneE164,
          name: user.profile?.displayName ?? null,
          status: user.status,
          statusReason: user.statusReason,
          statusChangedAt: user.statusChangedAt?.toISOString() ?? null,
          roles: user.roles.map((row) => row.role.key),
          memberSince: user.createdAt.toISOString(),
          listings: user._count.listings,
          reportsMade: user._count.reports,
          reportsAgainst: reportsAgainst(user.id),
        })),
      });
    }),
  );

  router.get(
    '/admin/users/:id',
    ...admins,
    asyncRoute(async (req, res) => {
      const id = String(req.params.id).toLowerCase();
      if (!isUuid(id)) return sendProblem(res, 404, 'not_found', 'User not found.');
      const user = await prisma.user.findUnique({
        where: { id },
        select: {
          id: true,
          phoneE164: true,
          phoneVerifiedAt: true,
          status: true,
          statusReason: true,
          statusNote: true,
          statusChangedAt: true,
          statusChangedBy: true,
          appealUntil: true,
          createdAt: true,
          profile: { select: { displayName: true, email: true } },
          roles: { select: { role: { select: { key: true } } } },
        },
      });
      if (!user) return sendProblem(res, 404, 'not_found', 'User not found.');
      const now = new Date();
      const [listings, against, made, appeals, sessions, changedBy] = await Promise.all([
        prisma.listing.findMany({
          where: { ownerId: id, deletedAt: null },
          orderBy: { createdAt: 'desc' },
          take: 50,
          select: { id: true, title: true, status: true, createdAt: true, _count: { select: { reports: true } } },
        }),
        prisma.report.findMany({
          where: { listing: { ownerId: id } },
          orderBy: { createdAt: 'desc' },
          take: 30,
          select: { id: true, reason: true, note: true, outcome: true, caseId: true, createdAt: true, listing: { select: { id: true, title: true } } },
        }),
        prisma.report.findMany({
          where: { reporterId: id },
          orderBy: { createdAt: 'desc' },
          take: 30,
          select: { id: true, reason: true, outcome: true, createdAt: true, listing: { select: { id: true, title: true } } },
        }),
        prisma.appeal.findMany({ where: { userId: id }, orderBy: { createdAt: 'desc' }, take: 20 }),
        prisma.session.count({ where: { userId: id, revokedAt: null, expiresAt: { gt: now } } }),
        user.statusChangedBy ? prisma.user.findUnique({ where: { id: user.statusChangedBy }, select: { profile: { select: { displayName: true } } } }) : null,
      ]);
      const roles = user.roles.map((row) => row.role.key);
      const group = ACCOUNT_REASONS[(user.status in ACCOUNT_REASONS ? user.status : 'active') as AccountStatus] as Record<string, string>;
      res.json({
        item: {
          id: user.id,
          phone: user.phoneE164,
          phoneConfirmed: Boolean(user.phoneVerifiedAt),
          name: user.profile?.displayName ?? null,
          email: user.profile?.email ?? null,
          roles,
          staff: roles.some((role) => STAFF_ROLES.includes(role)),
          status: user.status,
          statusReason: user.statusReason,
          statusReasonLabel: reasonLabel(group, user.statusReason),
          statusNote: user.statusNote,
          statusChangedAt: user.statusChangedAt?.toISOString() ?? null,
          statusChangedBy: changedBy?.profile?.displayName ?? null,
          appealUntil: user.appealUntil?.toISOString() ?? null,
          memberSince: user.createdAt.toISOString(),
          activeSessions: sessions,
          listings: listings.map((row) => ({ id: row.id, title: row.title, status: row.status, createdAt: row.createdAt.toISOString(), reports: row._count.reports })),
          reportsAgainst: against.map((row) => ({ id: row.id, reason: row.reason, note: row.note, outcome: row.outcome, caseId: row.caseId, createdAt: row.createdAt.toISOString(), listing: row.listing })),
          reportsMade: made.map((row) => ({ id: row.id, reason: row.reason, outcome: row.outcome, createdAt: row.createdAt.toISOString(), listing: row.listing })),
          appeals: appeals.map((row) => ({ id: row.id, kind: row.kind, listingId: row.listingId, message: row.message, status: row.status, createdAt: row.createdAt.toISOString(), decisionNote: row.decisionNote, decidedAt: row.decidedAt?.toISOString() ?? null })),
        },
      });
    }),
  );

  // Restrict, suspend or restore, with a reason (a note when the reason is "other").
  router.patch(
    '/admin/users/:id',
    ...admins,
    asyncRoute(async (req, res) => {
      const id = String(req.params.id).toLowerCase();
      const { userId: actorId } = actorOf(res.locals);
      const body = statusSchema.parse(req.body ?? {});
      const reasons = ACCOUNT_REASONS[body.status] as Record<string, string>;
      if (!(body.reasonCode in reasons)) {
        return sendProblem(res, 422, 'validation_failed', 'Choose a reason for this decision.', {
          errors: [{ field: 'reasonCode', code: 'reason.required', message: `Use one of: ${Object.keys(reasons).join(', ')}.` }],
        });
      }
      if (body.reasonCode === 'other' && !body.note) {
        return sendProblem(res, 422, 'validation_failed', 'Explain the reason in the note.', {
          errors: [{ field: 'note', code: 'note.required', message: 'A note is required when the reason is "other".' }],
        });
      }
      if (!isUuid(id)) return sendProblem(res, 404, 'not_found', 'User not found.');
      if (id === actorId) return sendProblem(res, 422, 'user.self', 'You cannot change your own account here.');
      const user = await prisma.user.findUnique({ where: { id }, select: { status: true, roles: { select: { role: { select: { key: true } } } } } });
      if (!user || user.status === 'deleted') return sendProblem(res, 404, 'not_found', 'User not found.');
      if (user.roles.some((row) => STAFF_ROLES.includes(row.role.key))) {
        return sendProblem(res, 422, 'user.staff', 'Staff accounts are not restricted or suspended here. Remove the staff role first.');
      }
      if (user.status === body.status) return sendProblem(res, 409, 'no_change', `This account is already ${body.status}.`);

      const now = new Date();
      const listingsMoved = await prisma.$transaction((tx) =>
        applyAccountStatus(tx, { userId: id, from: user.status, to: body.status, reasonCode: body.reasonCode, note: body.note ?? null, actorId, requestId: requestIdOf(res), now }),
      );
      // A suspended person is not messaged (they see the reason and can appeal at sign-in).
      if (body.status !== 'suspended') {
        const reason = reasons[body.reasonCode];
        await notify(prisma, {
          userId: id,
          template: 'account.status',
          data:
            body.status === 'restricted'
              ? {
                  subject: 'Your MonKpa account is restricted',
                  text: `MonKpa restricted your account: ${reason}.${body.note ? ` ${body.note}` : ''} You can still browse and keep your listings up to date, but not post, contact owners or report. You can appeal until ${day(appealDeadline(now))} from Account.`,
                  url: '/account',
                }
              : { subject: 'Your MonKpa account is back to normal', text: `MonKpa lifted the limits on your account: ${reason}.`, url: '/account' },
          dedupeKey: `account.status:${id}:${now.getTime()}`,
          now,
        });
      }
      res.json({ id, status: body.status, listingsMoved, appealUntil: body.status === 'active' ? null : appealDeadline(now).toISOString() });
    }),
  );

  // ---------- Appeals ----------

  // The appeal queue for the super admin and admins.
  router.get(
    '/admin/appeals',
    ...admins,
    asyncRoute(async (req, res) => {
      const decided = text(req.query.status) === 'decided';
      const rows = await prisma.appeal.findMany({ where: decided ? { status: { not: 'open' } } : { status: 'open' }, orderBy: decided ? { decidedAt: 'desc' } : { createdAt: 'asc' }, take: 100 });
      const [users, listings] = await Promise.all([
        prisma.user.findMany({ where: { id: { in: rows.map((row) => row.userId) } }, select: { id: true, phoneE164: true, status: true, statusReason: true, profile: { select: { displayName: true } } } }),
        prisma.listing.findMany({ where: { id: { in: rows.map((row) => row.listingId).filter((value): value is string => Boolean(value)) } }, select: { id: true, title: true, status: true } }),
      ]);
      res.json({
        items: rows.map((row) => {
          const user = users.find((item) => item.id === row.userId);
          return {
            id: row.id,
            kind: row.kind,
            message: row.message,
            status: row.status,
            createdAt: row.createdAt.toISOString(),
            decidedAt: row.decidedAt?.toISOString() ?? null,
            decisionNote: row.decisionNote,
            user: user ? { id: user.id, name: user.profile?.displayName ?? null, phone: user.phoneE164, status: user.status, statusReason: user.statusReason } : null,
            listing: listings.find((item) => item.id === row.listingId) ?? null,
          };
        }),
      });
    }),
  );

  // Decide an appeal: the decision stands (upheld) or is reversed (overturned).
  router.post(
    '/admin/appeals/:id/decision',
    ...admins,
    asyncRoute(async (req, res) => {
      const id = String(req.params.id).toLowerCase();
      const { userId: actorId } = actorOf(res.locals);
      const body = decisionSchema.parse(req.body ?? {});
      if (!isUuid(id)) return sendProblem(res, 404, 'not_found', 'Appeal not found.');
      const appeal = await prisma.appeal.findUnique({ where: { id } });
      if (!appeal) return sendProblem(res, 404, 'not_found', 'Appeal not found.');
      if (appeal.status !== 'open') return sendProblem(res, 409, 'appeal_decided', 'This appeal has already been decided.');
      const now = new Date();
      const requestId = requestIdOf(res);
      const user = await prisma.user.findUnique({ where: { id: appeal.userId }, select: { status: true } });
      const listing = appeal.listingId
        ? await prisma.listing.findUnique({ where: { id: appeal.listingId }, select: { id: true, title: true, status: true, version: true, dealType: true, category: { select: { confirmDays: true, hideDays: true, expireDays: true } } } })
        : null;

      const done = await prisma.$transaction(async (tx) => {
        const settled = await tx.appeal.updateMany({ where: { id, status: 'open' }, data: { status: body.outcome, openKey: null, decidedAt: now, decidedBy: actorId, decisionNote: body.note } });
        if (settled.count !== 1) return false;
        if (body.outcome === 'overturned') {
          if (appeal.kind === 'account' && user && user.status !== 'active') {
            await applyAccountStatus(tx, { userId: appeal.userId, from: user.status, to: 'active', reasonCode: 'appeal_accepted', note: body.note, actorId, requestId, now });
          }
          if (appeal.kind === 'listing' && listing?.status === ListingStatus.closed) {
            // Back in search as if just confirmed by the owner.
            await tx.listing.update({
              where: { id: listing.id },
              data: { status: ListingStatus.active, closedReason: null, version: { increment: 1 }, ...confirmedDates(windowsFor(listing.category, listing.dealType), now) },
            });
            await recordStatus(tx, { listingId: listing.id, fromStatus: ListingStatus.closed, toStatus: ListingStatus.active, actorId, reasonCode: 'appeal.overturned', note: body.note, requestId });
          }
        }
        await tx.auditLog.create({
          data: { actorId, action: `appeal.${body.outcome}`, entityType: 'Appeal', entityId: id, before: { status: 'open' }, after: { status: body.outcome, kind: appeal.kind, listingId: appeal.listingId }, note: body.note, requestId },
        });
        return true;
      });
      if (!done) return sendProblem(res, 409, 'appeal_decided', 'This appeal has already been decided.');

      const subject = appeal.kind === 'account' ? 'your account' : listing ? `"${listing.title.length > 40 ? `${listing.title.slice(0, 39)}…` : listing.title}"` : 'your listing';
      await notify(prisma, {
        userId: appeal.userId,
        template: 'appeal.decision',
        data: {
          text:
            body.outcome === 'overturned'
              ? `MonKpa accepted your appeal about ${subject}. ${appeal.kind === 'account' ? 'Your account is back to normal.' : 'The listing is back in search.'} ${body.note}`
              : `MonKpa reviewed your appeal about ${subject} and the decision stands: ${body.note}`,
          url: appeal.kind === 'account' ? '/account' : '/my-listings',
        },
        dedupeKey: `appeal.decision:${id}`,
        now,
      });
      res.json({ id, status: body.outcome });
    }),
  );

  return router;
}

/** What a person can appeal, and their appeals; and sending one (signed in, or with the token from sign-in). */
export function appealRoutes(prisma: PrismaClient) {
  const router = Router();
  const authed = requireUser(prisma);

  router.get(
    '/me/appeals',
    authed,
    asyncRoute(async (_req, res) => {
      const { userId } = actorOf(res.locals);
      const now = new Date();
      const [user, listings, appeals] = await Promise.all([
        prisma.user.findUnique({ where: { id: userId }, select: { status: true, statusReason: true, statusNote: true, statusChangedAt: true, appealUntil: true } }),
        removedListings(prisma, userId, now),
        prisma.appeal.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 20 }),
      ]);
      const openFor = (key: string) => appeals.some((row) => row.status === 'open' && (key === 'account' ? row.kind === 'account' : row.listingId === key));
      const group = user && user.status in ACCOUNT_REASONS ? (ACCOUNT_REASONS[user.status as AccountStatus] as Record<string, string>) : {};
      res.json({
        account:
          user && user.status !== 'active'
            ? {
                status: user.status,
                reason: reasonLabel(group, user.statusReason),
                note: user.statusNote,
                since: user.statusChangedAt?.toISOString() ?? null,
                appealUntil: user.appealUntil?.toISOString() ?? null,
                canAppeal: Boolean(user.appealUntil && user.appealUntil > now && !openFor('account')),
              }
            : null,
        listings: listings.map((row) => ({
          id: row.id,
          title: row.title,
          removedAt: row.removedAt?.toISOString() ?? null,
          appealUntil: row.appealUntil?.toISOString() ?? null,
          canAppeal: !openFor(row.id),
        })),
        appeals: appeals.map((row) => ({ id: row.id, kind: row.kind, listingId: row.listingId, status: row.status, createdAt: row.createdAt.toISOString(), decisionNote: row.decisionNote, decidedAt: row.decidedAt?.toISOString() ?? null })),
      });
    }),
  );

  router.post(
    '/appeals',
    optionalUser(prisma),
    asyncRoute(async (req, res) => {
      const body = appealSchema.parse(req.body ?? {});
      // A suspended person has no session: the token from their sign-in attempt proves the number.
      const userId = body.appealToken ? readAppealToken(authConfig().otpSecret, body.appealToken) : viewerOf(res.locals);
      if (!userId) {
        return body.appealToken
          ? sendProblem(res, 401, 'appeal_token_expired', 'This appeal link has expired. Sign in again to get a new one.')
          : sendProblem(res, 401, 'unauthenticated', 'Sign in with your phone number to continue.');
      }
      if (body.appealToken && body.kind !== 'account') return sendProblem(res, 422, 'validation_failed', 'Only the account decision can be appealed from sign-in.');
      const now = new Date();
      let openKey: string;
      let listingId: string | null = null;
      if (body.kind === 'account') {
        const user = await prisma.user.findUnique({ where: { id: userId }, select: { status: true, appealUntil: true } });
        if (!user || (user.status !== 'restricted' && user.status !== 'suspended')) return sendProblem(res, 422, 'appeal.nothing', 'There is no account decision to appeal.');
        if (!user.appealUntil || user.appealUntil < now) return sendProblem(res, 422, 'appeal.too_late', `Appeals are taken within ${APPEAL_DAYS} days of the decision.`);
        openKey = `account:${userId}`;
      } else {
        if (!body.listingId) return sendProblem(res, 422, 'validation_failed', 'Choose the listing to appeal.');
        const removable = await removedListings(prisma, userId, now);
        const listing = removable.find((row) => row.id === body.listingId!.toLowerCase());
        if (!listing) return sendProblem(res, 422, 'appeal.nothing', `Only your listings removed after a report in the last ${APPEAL_DAYS} days can be appealed.`);
        listingId = listing.id;
        openKey = `listing:${listing.id}`;
      }
      try {
        const appeal = await prisma.appeal.create({ data: { userId, kind: body.kind, listingId, message: body.message, openKey } });
        await prisma.auditLog.create({ data: { actorId: userId, action: 'appeal.create', entityType: 'Appeal', entityId: appeal.id, after: { kind: body.kind, listingId }, requestId: String(res.locals.requestId ?? randomUUID()) } });
        res.status(201).json({ id: appeal.id, status: appeal.status, createdAt: appeal.createdAt.toISOString() });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          return sendProblem(res, 409, 'appeal.open', 'You already have an appeal waiting for a decision.');
        }
        throw error;
      }
    }),
  );

  return router;
}
