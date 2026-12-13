import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { sendProblem } from '../../middleware/problem.js';
import { actorOf, requireRole, requireUser } from '../../middleware/auth.js';
import { asyncRoute, isUuid, text } from '../../lib/http.js';
import { emailMode, pushPublicKey, smsMode } from './providers.js';
import { notify, runOutbox } from './service.js';

const subscriptionSchema = z
  .object({
    endpoint: z.string().url().max(500).refine((url) => url.startsWith('https://') || process.env.NODE_ENV !== 'production', 'Push endpoints use https.'),
    keys: z.object({ p256dh: z.string().min(20).max(200), auth: z.string().min(8).max(100) }).passthrough(),
    expirationTime: z.number().nullable().optional(),
  })
  .passthrough();

const settingsSchema = z
  .object({
    email: z.union([z.string().trim().toLowerCase().email('Enter a valid email address.').max(254), z.literal(''), z.null()]).optional(),
    notifyEmail: z.boolean().optional(),
    notifyPush: z.boolean().optional(),
  })
  .strict();

/** REQ-NOT-001 routes: push devices, notification choices, and the admin message log. */
export function notifyRoutes(prisma: PrismaClient) {
  const router = Router();
  const authed = requireUser(prisma);

  // The browser needs the server's public key to subscribe. null: push is not set up yet.
  router.get(
    '/notifications/push-key',
    asyncRoute(async (_req, res) => {
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.json({ publicKey: pushPublicKey() });
    }),
  );

  router.get(
    '/users/me/notifications',
    authed,
    asyncRoute(async (_req, res) => {
      const { userId } = actorOf(res.locals);
      const [profile, devices] = await Promise.all([
        prisma.profile.findUnique({ where: { userId }, select: { email: true, notifyEmail: true, notifyPush: true } }),
        prisma.pushSubscription.count({ where: { userId } }),
      ]);
      res.json({
        email: profile?.email ?? null,
        notifyEmail: profile?.notifyEmail ?? true,
        notifyPush: profile?.notifyPush ?? true,
        pushDevices: devices,
        pushAvailable: Boolean(pushPublicKey()),
      });
    }),
  );

  router.patch(
    '/users/me/notifications',
    authed,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const body = settingsSchema.parse(req.body ?? {});
      const profile = await prisma.profile.findUnique({ where: { userId }, select: { userId: true } });
      if (!profile) return sendProblem(res, 409, 'profile_required', 'Add your name first, then choose notifications.');
      const updated = await prisma.profile.update({
        where: { userId },
        data: {
          ...(body.email !== undefined ? { email: body.email || null } : {}),
          ...(body.notifyEmail !== undefined ? { notifyEmail: body.notifyEmail } : {}),
          ...(body.notifyPush !== undefined ? { notifyPush: body.notifyPush } : {}),
        },
        select: { email: true, notifyEmail: true, notifyPush: true },
      });
      res.json(updated);
    }),
  );

  // Save this browser for push messages (the same browser re-subscribing replaces its row).
  router.post(
    '/users/me/push-subscriptions',
    authed,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const body = subscriptionSchema.parse(req.body ?? {});
      const count = await prisma.pushSubscription.count({ where: { userId } });
      const existing = await prisma.pushSubscription.findUnique({ where: { endpoint: body.endpoint }, select: { id: true } });
      if (!existing && count >= 10) return sendProblem(res, 422, 'push.too_many', 'Turn notifications off on an old phone or browser first (10 at most).');
      const data = { userId, p256dh: body.keys.p256dh, auth: body.keys.auth, userAgent: req.get('user-agent')?.slice(0, 200) ?? null };
      const row = await prisma.pushSubscription.upsert({ where: { endpoint: body.endpoint }, update: data, create: { ...data, endpoint: body.endpoint } });
      res.status(existing ? 200 : 201).json({ id: row.id });
    }),
  );

  router.delete(
    '/users/me/push-subscriptions',
    authed,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const endpoint = z.object({ endpoint: z.string().max(500) }).parse(req.body ?? {}).endpoint;
      await prisma.pushSubscription.deleteMany({ where: { userId, endpoint } });
      res.status(204).end();
    }),
  );

  // "Send me a test": the person checks their push or email works.
  router.post(
    '/users/me/notifications/test',
    authed,
    asyncRoute(async (_req, res) => {
      const { userId } = actorOf(res.locals);
      const minute = Math.floor(Date.now() / 60_000);
      const result = await notify(prisma, { userId, template: 'test', data: {}, dedupeKey: `test:${userId}:${minute}` });
      if (!result.queued.length) return sendProblem(res, 422, 'notify.no_channel', 'Turn on notifications on this device or add an email first.');
      res.status(202).json({ channels: result.queued });
    }),
  );

  // ---------- Super admin: message log ----------
  const superAdmin = requireRole(prisma, 'super_admin');

  router.get(
    '/admin/notifications',
    ...superAdmin,
    asyncRoute(async (req, res) => {
      const status = ['queued', 'sent', 'failed', 'skipped'].includes(text(req.query.status)) ? text(req.query.status) : 'failed';
      const since = new Date(Date.now() - 7 * 86_400_000);
      const [rows, groups] = await Promise.all([
        prisma.notification.findMany({ where: { status }, orderBy: { createdAt: 'desc' }, take: 100 }),
        prisma.notification.groupBy({ by: ['status', 'channel'], where: { createdAt: { gt: since } }, _count: { _all: true } }),
      ]);
      res.json({
        status,
        providers: { sms: smsMode(), email: emailMode(), push: pushPublicKey() ? 'web-push' : 'off' },
        counts: groups.map((group) => ({ status: group.status, channel: group.channel, count: group._count._all })),
        items: rows.map((row) => ({
          id: row.id,
          channel: row.channel,
          template: row.template,
          status: row.status,
          // Phone and email shown partly: enough to recognise, not to copy.
          destination: row.channel === 'push' ? 'browser' : row.destination ? row.destination.replace(/^(.{4}).*(.{3})$/, '$1…$2') : null,
          subject: row.subject,
          attempts: row.attempts,
          lastError: row.lastError,
          createdAt: row.createdAt.toISOString(),
          sentAt: row.sentAt?.toISOString() ?? null,
        })),
      });
    }),
  );

  router.post(
    '/admin/notifications/:id/retry',
    ...superAdmin,
    asyncRoute(async (req, res) => {
      const id = String(req.params.id);
      if (!isUuid(id)) return sendProblem(res, 404, 'not_found', 'Message not found.');
      const moved = await prisma.notification.updateMany({ where: { id: id.toLowerCase(), status: 'failed' }, data: { status: 'queued', attempts: 0, sendAfter: new Date(), lastError: null } });
      if (moved.count !== 1) return sendProblem(res, 409, 'invalid_transition', 'Only failed messages can be retried.');
      res.json(await runOutbox(prisma));
    }),
  );

  router.post(
    '/admin/jobs/outbox',
    ...superAdmin,
    asyncRoute(async (_req, res) => {
      res.json(await runOutbox(prisma));
    }),
  );

  return router;
}
