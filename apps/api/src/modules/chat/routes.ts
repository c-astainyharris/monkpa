/**
 * In-app chat (feature.messaging; off at launch). While the switch is off these paths answer 404
 * like unknown routes (the feature gate in modules/admin/routes.ts runs first).
 *
 * A seeker starts a chat from a live listing; the chat belongs to that listing and its owner.
 * Names are shown, phone numbers never. Scam wording is delivered with a warning to the reader
 * and goes to moderators; people can report any message, and moderators remove or keep it
 * (within 12 hours). Messages are deleted after 24 months.
 */
import { randomUUID } from 'node:crypto';
import { Router, type Response } from 'express';
import { ListingStatus, Prisma, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { sendProblem } from '../../middleware/problem.js';
import { actorOf, requireRole, requireUser } from '../../middleware/auth.js';
import { asyncRoute, isUuid, text } from '../../lib/http.js';
import { getNumberSetting } from '../../settings.js';
import { thumbUrl } from '../media/media.js';
import { notify } from '../notify/service.js';
import { refuseRestricted } from '../cases/users.js';
import { emitTo } from './realtime.js';
import { MESSAGE_MAX, MESSAGE_REPORT_REASONS, cleanBody, looksLikeScam, preview, retentionCutoff, reviewDueAt, sideOf } from './rules.js';

const CHAT_LISTING: ListingStatus[] = [ListingStatus.active, ListingStatus.needs_confirmation];
const PAGE = 50;

const startSchema = z.object({ listingId: z.string().uuid(), body: z.string().max(MESSAGE_MAX * 2) }).strict();
const sendSchema = z.object({ body: z.string().max(MESSAGE_MAX * 2) }).strict();
const reportSchema = z.object({ reason: z.enum(['scam', 'harassment', 'spam', 'other']), note: z.string().trim().max(500).optional() }).strict();
const decisionSchema = z.object({ outcome: z.enum(['remove', 'dismiss']), note: z.string().trim().max(500).optional() }).strict();

type MessageRow = { id: string; senderId: string; body: string; flagged: boolean; hiddenAt: Date | null; createdAt: Date };
const messageOut = (row: MessageRow, viewerId: string) => ({
  id: row.id,
  mine: row.senderId === viewerId,
  body: row.hiddenAt ? null : row.body,
  removed: Boolean(row.hiddenAt),
  warning: !row.hiddenAt && row.flagged && row.senderId !== viewerId ? 'MonKpa never asks you to pay before you see a place. Do not send money to someone you have not met.' : null,
  createdAt: row.createdAt.toISOString(),
});

export function chatRoutes(prisma: PrismaClient) {
  const router = Router();
  const authed = requireUser(prisma);
  const restricted = refuseRestricted(prisma);
  const moderators = requireRole(prisma, 'super_admin', 'admin', 'moderator');
  const requestIdOf = (res: Response) => String(res.locals.requestId ?? randomUUID());

  const nameOf = async (userId: string) => (await prisma.profile.findUnique({ where: { userId }, select: { displayName: true } }))?.displayName ?? 'MonKpa user';

  /** Limits on sending (per hour) and on starting chats (per day). Returns a problem message or null. */
  async function overLimit(userId: string, starting: boolean): Promise<{ detail: string; retry: number } | null> {
    const hourAgo = new Date(Date.now() - 3_600_000);
    const perHour = await getNumberSetting(prisma, 'chat.messages_per_hour');
    const sent = await prisma.message.count({ where: { senderId: userId, createdAt: { gt: hourAgo } } });
    if (sent >= perHour) return { detail: `You can send up to ${perHour} messages an hour. Try again later.`, retry: 3600 };
    if (starting) {
      const perDay = await getNumberSetting(prisma, 'chat.new_conversations_per_day');
      const started = await prisma.conversation.count({ where: { seekerId: userId, createdAt: { gt: new Date(Date.now() - 86_400_000) } } });
      if (started >= perDay) return { detail: `You can start up to ${perDay} new chats a day. Try again tomorrow.`, retry: 86_400 };
    }
    return null;
  }

  /** Saves one message (with the scam check) and tells the other side. */
  async function deliver(conversation: { id: string; seekerId: string; listerId: string; listingId: string }, senderId: string, body: string) {
    const flagged = looksLikeScam(body);
    const now = new Date();
    const message = await prisma.$transaction(async (tx) => {
      const created = await tx.message.create({ data: { conversationId: conversation.id, senderId, body, flagged } });
      const side = sideOf(conversation, senderId);
      await tx.conversation.update({
        where: { id: conversation.id },
        data: { lastMessageAt: now, ...(side === 'seeker' ? { seekerReadAt: now } : { listerReadAt: now }) },
      });
      // MonKpa's own check files a report so a moderator looks at it.
      if (flagged) await tx.messageReport.create({ data: { messageId: created.id, reporterId: null, reason: 'scam', note: 'Scam wording found by MonKpa' } });
      return created;
    });
    const recipient = senderId === conversation.seekerId ? conversation.listerId : conversation.seekerId;
    emitTo([recipient, senderId], 'chat:message', { conversationId: conversation.id, message: { id: message.id, senderId, createdAt: message.createdAt.toISOString() } });
    const listing = await prisma.listing.findUnique({ where: { id: conversation.listingId }, select: { title: true } });
    // One notification per chat every 15 minutes, so a busy chat does not flood the phone.
    await notify(prisma, {
      userId: recipient,
      template: 'chat.message',
      data: { text: `${await nameOf(senderId)} about "${preview(listing?.title ?? '', 40)}": ${preview(body)}`, url: `/messages/${conversation.id}` },
      dedupeKey: `chat:${conversation.id}:${recipient}:${Math.floor(now.getTime() / 900_000)}`,
      now,
    });
    return message;
  }

  async function loadMine(id: string, userId: string) {
    if (!isUuid(id)) return null;
    const row = await prisma.conversation.findUnique({ where: { id: id.toLowerCase() } });
    return row && sideOf(row, userId) ? row : null;
  }

  // The inbox: every chat of this person, newest first, with the listing, the other person's name and unread count.
  router.get(
    '/conversations',
    authed,
    asyncRoute(async (_req, res) => {
      const { userId } = actorOf(res.locals);
      const rows = await prisma.conversation.findMany({
        where: { OR: [{ seekerId: userId }, { listerId: userId }] },
        orderBy: { lastMessageAt: 'desc' },
        take: 100,
      });
      const [listings, people, lasts] = await Promise.all([
        prisma.listing.findMany({
          where: { id: { in: rows.map((row) => row.listingId) } },
          select: { id: true, title: true, status: true, media: { where: { kind: 'photo' }, orderBy: { sortOrder: 'asc' }, take: 1, select: { secureUrl: true } } },
        }),
        prisma.profile.findMany({ where: { userId: { in: rows.flatMap((row) => [row.seekerId, row.listerId]) } }, select: { userId: true, displayName: true } }),
        Promise.all(rows.map((row) => prisma.message.findFirst({ where: { conversationId: row.id }, orderBy: { createdAt: 'desc' } }))),
      ]);
      const unreadCounts = await Promise.all(
        rows.map((row) => {
          const side = sideOf(row, userId)!;
          const readAt = side === 'seeker' ? row.seekerReadAt : row.listerReadAt;
          return prisma.message.count({ where: { conversationId: row.id, senderId: { not: userId }, ...(readAt ? { createdAt: { gt: readAt } } : {}) } });
        }),
      );
      const items = rows.map((row, index) => {
        const side = sideOf(row, userId)!;
        const other = side === 'seeker' ? row.listerId : row.seekerId;
        const listing = listings.find((item) => item.id === row.listingId);
        const last = lasts[index];
        return {
          id: row.id,
          side,
          listing: listing ? { id: listing.id, title: listing.title, status: listing.status, coverUrl: thumbUrl(listing.media[0]?.secureUrl) } : null,
          otherName: people.find((item) => item.userId === other)?.displayName ?? 'MonKpa user',
          last: last ? { mine: last.senderId === userId, text: last.hiddenAt ? 'Removed by MonKpa' : preview(last.body), createdAt: last.createdAt.toISOString() } : null,
          unread: unreadCounts[index],
          blocked: Boolean(row.blockedBy),
          blockedByMe: row.blockedBy === userId,
        };
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json({ items, unread: unreadCounts.reduce((sum, count) => sum + count, 0) });
    }),
  );

  // Start a chat about a live listing (or add to the one already there).
  router.post(
    '/conversations',
    authed,
    restricted,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const body = startSchema.parse(req.body ?? {});
      const textBody = cleanBody(body.body);
      if (!textBody) return sendProblem(res, 422, 'validation_failed', 'Write a message.', { errors: [{ field: 'body', code: 'message.empty', message: 'Write a message.' }] });
      const listing = await prisma.listing.findFirst({ where: { id: body.listingId.toLowerCase(), deletedAt: null }, select: { id: true, status: true, ownerId: true } });
      if (!listing || !CHAT_LISTING.includes(listing.status)) return sendProblem(res, 404, 'not_found', 'This listing is not available for messages.');
      if (listing.ownerId === userId) return sendProblem(res, 422, 'chat.own_listing', 'This is your own listing.');
      const existing = await prisma.conversation.findUnique({ where: { listingId_seekerId: { listingId: listing.id, seekerId: userId } } });
      if (existing?.blockedBy) return sendProblem(res, 403, 'chat.blocked', 'You cannot send messages in this chat.');
      const limit = await overLimit(userId, !existing);
      if (limit) return sendProblem(res, 429, 'rate_limited', limit.detail, { headers: { 'Retry-After': String(limit.retry) } });
      let conversation = existing;
      if (!conversation) {
        try {
          conversation = await prisma.conversation.create({ data: { listingId: listing.id, seekerId: userId, listerId: listing.ownerId } });
          // The first message is a contact, like a revealed number (dashboard leads; reviews need one).
          await prisma.contactEvent.create({ data: { userId, listingId: listing.id, kind: 'message' } });
        } catch (error) {
          if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
          conversation = await prisma.conversation.findUniqueOrThrow({ where: { listingId_seekerId: { listingId: listing.id, seekerId: userId } } });
        }
      }
      await deliver(conversation, userId, textBody);
      res.status(existing ? 200 : 201).json({ id: conversation.id });
    }),
  );

  // One chat with its messages, oldest first. ?before=<message id> loads the page before it.
  router.get(
    '/conversations/:id',
    authed,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const row = await loadMine(String(req.params.id), userId);
      if (!row) return sendProblem(res, 404, 'not_found', 'Chat not found.');
      const beforeId = text(req.query.before);
      const before = beforeId && isUuid(beforeId) ? await prisma.message.findFirst({ where: { id: beforeId, conversationId: row.id }, select: { createdAt: true } }) : null;
      const page = await prisma.message.findMany({
        where: { conversationId: row.id, ...(before ? { createdAt: { lt: before.createdAt } } : {}) },
        orderBy: { createdAt: 'desc' },
        take: PAGE + 1,
      });
      const side = sideOf(row, userId)!;
      const other = side === 'seeker' ? row.listerId : row.seekerId;
      const listing = await prisma.listing.findUnique({
        where: { id: row.listingId },
        select: { id: true, title: true, status: true, priceAmountMinor: true, currency: true, pricePeriod: true, media: { where: { kind: 'photo' }, orderBy: { sortOrder: 'asc' }, take: 1, select: { secureUrl: true } } },
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        item: {
          id: row.id,
          side,
          otherName: await nameOf(other),
          listing: listing
            ? { id: listing.id, title: listing.title, status: listing.status, priceAmountMinor: listing.priceAmountMinor.toString(), currency: listing.currency, pricePeriod: listing.pricePeriod, coverUrl: thumbUrl(listing.media[0]?.secureUrl) }
            : null,
          blocked: Boolean(row.blockedBy),
          blockedByMe: row.blockedBy === userId,
          canSend: !row.blockedBy && Boolean(listing && (side === 'lister' || CHAT_LISTING.includes(listing.status))),
        },
        messages: page.slice(0, PAGE).reverse().map((message) => messageOut(message, userId)),
        hasMore: page.length > PAGE,
      });
    }),
  );

  router.post(
    '/conversations/:id/messages',
    authed,
    restricted,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const body = sendSchema.parse(req.body ?? {});
      const textBody = cleanBody(body.body);
      if (!textBody) return sendProblem(res, 422, 'validation_failed', 'Write a message.', { errors: [{ field: 'body', code: 'message.empty', message: 'Write a message.' }] });
      const row = await loadMine(String(req.params.id), userId);
      if (!row) return sendProblem(res, 404, 'not_found', 'Chat not found.');
      if (row.blockedBy) return sendProblem(res, 403, 'chat.blocked', 'You cannot send messages in this chat.');
      if (sideOf(row, userId) === 'seeker') {
        const listing = await prisma.listing.findUnique({ where: { id: row.listingId }, select: { status: true, deletedAt: true } });
        if (!listing || listing.deletedAt || !CHAT_LISTING.includes(listing.status)) return sendProblem(res, 409, 'chat.listing_closed', 'This listing is no longer available, so the chat is closed.');
      }
      const limit = await overLimit(userId, false);
      if (limit) return sendProblem(res, 429, 'rate_limited', limit.detail, { headers: { 'Retry-After': String(limit.retry) } });
      const message = await deliver(row, userId, textBody);
      res.status(201).json({ message: messageOut(message, userId) });
    }),
  );

  router.post(
    '/conversations/:id/read',
    authed,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const row = await loadMine(String(req.params.id), userId);
      if (!row) return sendProblem(res, 404, 'not_found', 'Chat not found.');
      await prisma.conversation.update({ where: { id: row.id }, data: sideOf(row, userId) === 'seeker' ? { seekerReadAt: new Date() } : { listerReadAt: new Date() } });
      res.status(204).end();
    }),
  );

  // Block: the other person can no longer write here. Only the one who blocked can unblock.
  router.post(
    '/conversations/:id/block',
    authed,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const row = await loadMine(String(req.params.id), userId);
      if (!row) return sendProblem(res, 404, 'not_found', 'Chat not found.');
      if (row.blockedBy && row.blockedBy !== userId) return sendProblem(res, 409, 'chat.blocked', 'This chat is already blocked.');
      await prisma.conversation.update({ where: { id: row.id }, data: { blockedBy: userId } });
      emitTo([row.seekerId, row.listerId], 'chat:changed', { conversationId: row.id });
      res.status(204).end();
    }),
  );
  router.post(
    '/conversations/:id/unblock',
    authed,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const row = await loadMine(String(req.params.id), userId);
      if (!row) return sendProblem(res, 404, 'not_found', 'Chat not found.');
      if (row.blockedBy !== userId) return sendProblem(res, 409, 'chat.not_blocked_by_you', 'Only the person who blocked this chat can unblock it.');
      await prisma.conversation.update({ where: { id: row.id }, data: { blockedBy: null } });
      emitTo([row.seekerId, row.listerId], 'chat:changed', { conversationId: row.id });
      res.status(204).end();
    }),
  );

  // Report a message from the other person.
  router.post(
    '/messages/:id/report',
    authed,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const body = reportSchema.parse(req.body ?? {});
      const id = String(req.params.id).toLowerCase();
      const message = isUuid(id) ? await prisma.message.findUnique({ where: { id }, include: { conversation: true } }) : null;
      if (!message || !sideOf(message.conversation, userId)) return sendProblem(res, 404, 'not_found', 'Message not found.');
      if (message.senderId === userId) return sendProblem(res, 422, 'chat.own_message', 'You cannot report your own message.');
      try {
        await prisma.messageReport.create({ data: { messageId: message.id, reporterId: userId, reason: body.reason, note: body.note ?? null } });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return sendProblem(res, 409, 'chat.already_reported', 'You already reported this message.');
        throw error;
      }
      res.status(201).json({ reported: true, reviewWithinHours: 12 });
    }),
  );

  // ---------- Moderators: reported messages (decided within 12 hours) ----------

  router.get(
    '/admin/chat/reports',
    ...moderators,
    asyncRoute(async (req, res) => {
      const decided = text(req.query.status) === 'decided';
      const reports = await prisma.messageReport.findMany({
        where: decided ? { status: { not: 'open' } } : { status: 'open' },
        orderBy: decided ? { decidedAt: 'desc' } : { createdAt: 'asc' },
        take: 200,
        include: { message: { include: { conversation: true } } },
      });
      // One row per reported message (several reports of one message are grouped).
      const byMessage = new Map<string, typeof reports>();
      for (const report of reports) byMessage.set(report.messageId, [...(byMessage.get(report.messageId) ?? []), report]);
      const groups = [...byMessage.values()];
      const people = await prisma.profile.findMany({
        where: { userId: { in: groups.flatMap((group) => [group[0].message.senderId, ...group.map((report) => report.reporterId).filter((value): value is string => Boolean(value))]) } },
        select: { userId: true, displayName: true },
      });
      const nameFor = (id: string | null) => (id ? (people.find((item) => item.userId === id)?.displayName ?? 'MonKpa user') : 'MonKpa scam check');
      const listings = await prisma.listing.findMany({ where: { id: { in: groups.map((group) => group[0].message.conversation.listingId) } }, select: { id: true, title: true } });
      const now = new Date();
      const items = await Promise.all(
        groups.map(async (group) => {
          const first = group[0];
          const message = first.message;
          const context = await prisma.message.findMany({ where: { conversationId: message.conversationId, createdAt: { lte: message.createdAt } }, orderBy: { createdAt: 'desc' }, take: 6 });
          const dueAt = reviewDueAt(first.createdAt);
          return {
            messageId: message.id,
            reportIds: group.map((report) => report.id),
            status: first.status,
            reasons: group.map((report) => ({ reason: report.reason, note: report.note, by: nameFor(report.reporterId) })),
            sender: { id: message.senderId, name: nameFor(message.senderId) },
            listing: listings.find((item) => item.id === message.conversation.listingId) ?? null,
            body: message.body,
            hidden: Boolean(message.hiddenAt),
            context: context.reverse().map((item) => ({ id: item.id, fromSender: item.senderId === message.senderId, body: item.hiddenAt ? 'Removed by MonKpa' : item.body, createdAt: item.createdAt.toISOString(), reported: item.id === message.id })),
            reportedAt: first.createdAt.toISOString(),
            dueAt: dueAt.toISOString(),
            overdue: !decided && dueAt < now,
            decidedAt: first.decidedAt?.toISOString() ?? null,
          };
        }),
      );
      res.json({ items, reasons: MESSAGE_REPORT_REASONS });
    }),
  );

  router.post(
    '/admin/chat/messages/:id/decision',
    ...moderators,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const body = decisionSchema.parse(req.body ?? {});
      const id = String(req.params.id).toLowerCase();
      const message = isUuid(id) ? await prisma.message.findUnique({ where: { id }, include: { conversation: true } }) : null;
      if (!message) return sendProblem(res, 404, 'not_found', 'Message not found.');
      const now = new Date();
      const decided = await prisma.$transaction(async (tx) => {
        const moved = await tx.messageReport.updateMany({
          where: { messageId: id, status: 'open' },
          data: { status: body.outcome === 'remove' ? 'removed' : 'dismissed', decidedBy: userId, decidedAt: now, reasonCode: body.outcome },
        });
        if (!moved.count) return false;
        if (body.outcome === 'remove') await tx.message.update({ where: { id }, data: { hiddenAt: now } });
        await tx.auditLog.create({
          data: { actorId: userId, action: `chat.message_${body.outcome === 'remove' ? 'removed' : 'kept'}`, entityType: 'Message', entityId: id, before: { hidden: Boolean(message.hiddenAt) }, after: { hidden: body.outcome === 'remove' || Boolean(message.hiddenAt), senderId: message.senderId }, note: body.note ?? null, requestId: requestIdOf(res) },
        });
        return true;
      });
      if (!decided) return sendProblem(res, 409, 'already_decided', 'This message has already been decided.');
      if (body.outcome === 'remove') emitTo([message.conversation.seekerId, message.conversation.listerId], 'chat:changed', { conversationId: message.conversationId });
      res.json({ messageId: id, outcome: body.outcome });
    }),
  );

  // The super admin can run the 24-month clean-up at once (it also runs daily).
  router.post(
    '/admin/chat/jobs/retention',
    ...requireRole(prisma, 'super_admin'),
    asyncRoute(async (_req, res) => {
      res.json(await runChatRetention(prisma));
    }),
  );

  return router;
}

/** Daily: delete messages older than 24 months, and chats left empty (spec: "kept 24 months"). */
export async function runChatRetention(prisma: PrismaClient, now = new Date()) {
  const cutoff = retentionCutoff(now);
  const messages = await prisma.message.deleteMany({ where: { createdAt: { lt: cutoff } } });
  const empty = await prisma.conversation.deleteMany({ where: { lastMessageAt: { lt: cutoff }, messages: { none: {} } } });
  return { messages: messages.count, conversations: empty.count };
}

export function startChatJobs(prisma: PrismaClient) {
  const run = () =>
    runChatRetention(prisma)
      .then((result) => result.messages && console.log(`[chat] retention removed ${result.messages} messages`))
      .catch((error) => console.error('[chat] retention failed', error));
  setTimeout(run, 60_000).unref();
  setInterval(run, 24 * 60 * 60 * 1000).unref();
}
