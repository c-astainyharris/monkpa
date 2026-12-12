import { Router, type Request } from 'express';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { sendProblem } from '../../middleware/problem.js';
import { actorOf, optionalUser, requireRole, viewerOf } from '../../middleware/auth.js';
import { asyncRoute, text, uuidParam } from '../../lib/http.js';
import { authConfig } from '../auth/config.js';
import { hmac } from '../auth/crypto.js';
import { getNumberSetting } from '../../settings.js';

/**
 * Feedback and suggestions from anyone, signed in or not, to help improve MonKpa. Staff read
 * them in the admin page. Guests may leave a phone number or email if they want a reply.
 */

export const FEEDBACK_KINDS = ['idea', 'problem', 'praise', 'other'] as const;
export const FEEDBACK_STATUSES = ['new', 'read', 'done'] as const;

const feedbackBody = z
  .object({
    kind: z.enum(FEEDBACK_KINDS),
    message: z.string().trim().min(10, 'Write at least 10 characters.').max(2000),
    page: z.string().trim().max(200).optional(),
    contact: z.string().trim().max(100).optional(),
    // Hidden field: people never fill it in; simple bots do.
    website: z.string().max(200).optional(),
  })
  .strict();

const statusBody = z.object({ status: z.enum(FEEDBACK_STATUSES) }).strict();

const clientIp = (req: Request) => (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 45);

export function feedbackRoutes(prisma: PrismaClient) {
  const router = Router();
  const staff = requireRole(prisma, 'super_admin', 'admin', 'moderator');

  router.post(
    '/feedback',
    optionalUser(prisma),
    asyncRoute(async (req, res) => {
      const body = feedbackBody.parse(req.body);
      if (body.website) return res.status(201).json({ received: true });
      const userId = viewerOf(res.locals);
      // The IP is kept only as a keyed hash, to limit how often one address can send.
      const ipHash = hmac(authConfig().otpSecret, `feedback:${clientIp(req)}`);
      const hourAgo = new Date(Date.now() - 3_600_000);
      const [limit, recent] = await Promise.all([
        getNumberSetting(prisma, 'feedback.per_ip_per_hour'),
        prisma.feedback.count({ where: userId ? { userId, createdAt: { gt: hourAgo } } : { ipHash, createdAt: { gt: hourAgo } } }),
      ]);
      if (recent >= limit) return sendProblem(res, 429, 'rate_limited', 'Thank you. You have sent a lot of feedback this hour. Please try again later.');
      const page = body.page && body.page.startsWith('/') ? body.page : undefined;
      await prisma.feedback.create({
        data: { userId, kind: body.kind, message: body.message, page, contact: body.contact || null, ipHash },
      });
      res.status(201).json({ received: true });
    }),
  );

  router.get(
    '/admin/feedback',
    ...staff,
    asyncRoute(async (req, res) => {
      const status = text(req.query.status);
      const kind = text(req.query.kind);
      const where = {
        ...((FEEDBACK_STATUSES as readonly string[]).includes(status) ? { status } : {}),
        ...((FEEDBACK_KINDS as readonly string[]).includes(kind) ? { kind } : {}),
      };
      const [rows, counts] = await Promise.all([
        prisma.feedback.findMany({ where, orderBy: { createdAt: 'desc' }, take: 100 }),
        prisma.feedback.groupBy({ by: ['status'], _count: { _all: true } }),
      ]);
      const users = await prisma.user.findMany({
        where: { id: { in: rows.map((row) => row.userId).filter((id): id is string => Boolean(id)) } },
        select: { id: true, phoneE164: true, profile: { select: { displayName: true } } },
      });
      const byId = new Map(users.map((user) => [user.id, user]));
      res.json({
        items: rows.map((row) => {
          const user = row.userId ? byId.get(row.userId) : undefined;
          return {
            id: row.id,
            kind: row.kind,
            message: row.message,
            page: row.page,
            contact: row.contact,
            status: row.status,
            from: user ? { name: user.profile?.displayName ?? null, phone: user.phoneE164 } : null,
            createdAt: row.createdAt.toISOString(),
            handledAt: row.handledAt?.toISOString() ?? null,
          };
        }),
        counts: Object.fromEntries(FEEDBACK_STATUSES.map((name) => [name, counts.find((item) => item.status === name)?._count._all ?? 0])),
      });
    }),
  );

  router.patch(
    '/admin/feedback/:id',
    ...staff,
    asyncRoute(async (req, res) => {
      const id = uuidParam(req.params.id);
      if (!id) return sendProblem(res, 404, 'not_found', 'Feedback not found.');
      const body = statusBody.parse(req.body);
      const row = await prisma.feedback.findUnique({ where: { id } });
      if (!row) return sendProblem(res, 404, 'not_found', 'Feedback not found.');
      const updated = await prisma.feedback.update({
        where: { id },
        data: { status: body.status, handledById: actorOf(res.locals).userId, handledAt: new Date() },
      });
      res.json({ item: { id: updated.id, status: updated.status } });
    }),
  );

  return router;
}
