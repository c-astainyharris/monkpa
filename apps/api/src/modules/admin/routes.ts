import { randomUUID } from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import { Prisma, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { sendProblem } from '../../middleware/problem.js';
import { actorOf, requireRole } from '../../middleware/auth.js';
import { asyncRoute, isUuid, text } from '../../lib/http.js';
import { SETTING_DEFAULTS, SETTING_INFO, getSettingValue, settingType, validateSetting, type SettingKey } from '../../settings.js';
import { checkCode, mfaState, sendCodeProblem } from './mfa.js';

/**
 * REQ-ADM-001: System Settings and the audit log, for the super admin only. Every change
 * writes the old value, the new value, who and why; the audit log itself cannot be changed
 * or deleted (database triggers, and SELECT/INSERT-only grants in production).
 */

const changeSchema = z
  .object({
    value: z.union([z.boolean(), z.number(), z.string()]),
    reason: z.string().trim().min(5, 'Say why in a few words.').max(500),
    version: z.number().int().min(0),
    code: z.string().trim().regex(/^\d{6}$/).optional(),
  })
  .strict();

/** Features whose routes exist: when switched on, requests pass to them. */
export const BUILT = new Set<string>(['messaging', 'reviews', 'payments', 'paid_listings', 'booking', 'promotions', 'agent_portal', 'ai_search', 'offline_cache', 'disputes', 'bulk_upload']);

/** Feature switches with routes: while off, these paths answer 404 exactly like unknown routes. */
export const FEATURE_ROUTES: Record<string, string[]> = {
  messaging: ['/conversations', '/messages', '/admin/chat'],
  // /payments and /admin/payments are gated in the payments module: open while pay-to-post,
  // payments or promotions is on, and the provider callback always works.
  booking: ['/bookings', '/admin/bookings'],
  reviews: ['/reviews', '/admin/reviews'],
  disputes: ['/disputes', '/admin/disputes'],
  bulk_upload: ['/bulk'],
  promotions: ['/promotions', '/admin/promotions'],
  agent_portal: ['/agent-portal', '/admin/agent-portal'],
  ai_search: ['/search/ask'],
};

/**
 * Gate one feature's routes on its switch. Off: 404 not_found (nothing reveals the feature).
 * On: the request goes on to the feature's routes; a feature with no routes yet answers 501.
 */
export function featureGate(prisma: PrismaClient, feature: string): RequestHandler {
  return (_req, res, next) => {
    getSettingValue(prisma, `feature.${feature}` as SettingKey)
      .then((on) => {
        if (on !== true) return sendProblem(res, 404, 'not_found', 'Route not found.');
        if (BUILT.has(feature)) return next();
        return sendProblem(res, 501, 'not_built', 'This feature is switched on but not built yet.');
      })
      .catch(next);
  };
}

export function adminRoutes(prisma: PrismaClient) {
  const router = Router();
  const superAdmin = requireRole(prisma, 'super_admin');

  for (const [feature, paths] of Object.entries(FEATURE_ROUTES)) {
    for (const path of paths) router.all([path, `${path}/*`], featureGate(prisma, feature));
  }

  router.get(
    '/admin/settings',
    ...superAdmin,
    asyncRoute(async (_req, res) => {
      const keys = Object.keys(SETTING_DEFAULTS) as SettingKey[];
      const rows = await prisma.systemSetting.findMany({ where: { key: { in: keys } } });
      const byKey = new Map(rows.map((row) => [row.key, row]));
      const editors = await prisma.profile.findMany({
        where: { userId: { in: rows.map((row) => row.updatedBy).filter((id): id is string => Boolean(id)) } },
        select: { userId: true, displayName: true },
      });
      const items = await Promise.all(
        keys.map(async (key) => {
          const row = byKey.get(key);
          const info = SETTING_INFO[key];
          return {
            key,
            value: await getSettingValue(prisma, key),
            defaultValue: SETTING_DEFAULTS[key],
            type: settingType(key),
            group: info.group,
            label: info.label,
            help: info.help || null,
            min: info.min ?? null,
            max: info.max ?? null,
            locked: info.locked ?? null,
            format: info.format ?? null,
            version: row?.version ?? 0,
            updatedAt: row?.updatedBy ? row.updatedAt.toISOString() : null,
            updatedBy: row?.updatedBy ? (editors.find((editor) => editor.userId === row.updatedBy)?.displayName ?? 'Staff') : null,
          };
        }),
      );
      res.json({ items });
    }),
  );

  // Change one setting. Needs a reason and, as a fresh check (spec "re-auth for settings"),
  // the current code from the authenticator app.
  router.patch(
    '/admin/settings/:key',
    ...superAdmin,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const key = String(req.params.key) as SettingKey;
      if (!(key in SETTING_DEFAULTS)) return sendProblem(res, 404, 'not_found', 'Unknown setting.');
      const info = SETTING_INFO[key];
      if (info.locked) return sendProblem(res, 403, 'setting.locked', info.locked);
      const body = changeSchema.parse(req.body ?? {});
      const problem = validateSetting(key, body.value);
      if (problem) return sendProblem(res, 422, 'validation_failed', problem, { errors: [{ field: 'value', code: 'setting.invalid', message: problem }] });

      // Settings that must agree with each other.
      if (key === 'listing.photos.min' && (body.value as number) > Number(await getSettingValue(prisma, 'listing.photos.max'))) {
        return sendProblem(res, 422, 'validation_failed', 'The fewest photos cannot be more than the most photos.');
      }
      if (key === 'listing.photos.max' && (body.value as number) < Number(await getSettingValue(prisma, 'listing.photos.min'))) {
        return sendProblem(res, 422, 'validation_failed', 'The most photos cannot be fewer than the fewest photos.');
      }
      if (key === 'contact.reveal.per_hour' && (body.value as number) > Number(await getSettingValue(prisma, 'contact.reveal.per_day'))) {
        return sendProblem(res, 422, 'validation_failed', 'The hourly limit cannot be above the daily limit.');
      }
      if (key === 'launch.pilot_county' && body.value !== '') {
        const county = await prisma.county.findFirst({ where: { name: String(body.value) }, select: { name: true } });
        if (!county) return sendProblem(res, 422, 'validation_failed', 'Enter a county name exactly as listed (for example Montserrado), or leave it empty.');
      }

      // Fresh check with the authenticator app (development header requests without an app skip it).
      const state = await mfaState(prisma, userId, res.locals.sessionId as string | undefined);
      if (state.enrolled) {
        if (!body.code) return sendProblem(res, 403, 'mfa_step_up_required', 'Enter the current code from your authenticator app to change a setting.');
        const check = await checkCode(prisma, userId, { code: body.code });
        if (!check.ok) return sendCodeProblem(res, check);
      }

      const before = await prisma.systemSetting.findUnique({ where: { key } });
      const current = before?.version ?? 0;
      if (body.version !== current) return sendProblem(res, 409, 'conflict', 'Someone changed this setting since you opened the page. Reload and try again.');
      const oldValue = await getSettingValue(prisma, key);
      if (oldValue === body.value) return sendProblem(res, 422, 'validation_failed', 'That is already the value.');

      const saved = await prisma.$transaction(async (tx) => {
        const moved = before
          ? await tx.systemSetting.updateMany({ where: { key, version: current }, data: { value: body.value as Prisma.InputJsonValue, version: current + 1, updatedBy: userId } })
          : null;
        if (before && moved?.count !== 1) return null;
        if (!before) await tx.systemSetting.create({ data: { key, value: body.value as Prisma.InputJsonValue, version: 1, updatedBy: userId } });
        await tx.auditLog.create({
          data: {
            actorId: userId,
            action: 'setting.update',
            entityType: 'SystemSetting',
            entityId: key.slice(0, 36),
            before: { key, value: oldValue, version: current },
            after: { key, value: body.value, version: current + 1 },
            reason: 'settings_change',
            note: body.reason,
            ip: req.ip?.slice(0, 45) ?? null,
            requestId: String(res.locals.requestId ?? randomUUID()),
          },
        });
        return current + 1;
      });
      if (saved === null) return sendProblem(res, 409, 'conflict', 'Someone changed this setting since you opened the page. Reload and try again.');
      res.json({ key, value: body.value, version: saved });
    }),
  );

  // The audit log, newest first, with filters (spec: "filter by person, listing or date").
  router.get(
    '/admin/audit-logs',
    ...superAdmin,
    asyncRoute(async (req, res) => {
      const limit = Math.min(100, Math.max(1, Number(text(req.query.limit)) || 50));
      const where: Prisma.AuditLogWhereInput = {};
      const actor = text(req.query.actor);
      if (actor) {
        // A user id, a phone number (any format with its last digits) or a display name.
        // "0770 123 456", "770123456" and "+231 770 123 456" all match +231770123456.
        const digits = actor.replace(/\D/g, '').replace(/^231/, '').replace(/^0/, '');
        const people = await prisma.user.findMany({
          where: {
            OR: [
              ...(isUuid(actor) ? [{ id: actor.toLowerCase() }] : []),
              ...(digits.length >= 6 ? [{ phoneE164: { endsWith: digits } }] : []),
              { profile: { displayName: { contains: actor } } },
            ],
          },
          select: { id: true },
          take: 50,
        });
        where.actorId = { in: people.map((person) => person.id) };
      }
      const action = text(req.query.action);
      if (action) where.action = { startsWith: action.slice(0, 60) };
      const entityType = text(req.query.entityType);
      if (entityType) where.entityType = entityType.slice(0, 40);
      const entityId = text(req.query.entityId);
      if (entityId) where.entityId = entityId.slice(0, 36);
      const from = text(req.query.from);
      const to = text(req.query.to);
      const range: Prisma.DateTimeFilter = {};
      if (/^\d{4}-\d{2}-\d{2}$/.test(from)) range.gte = new Date(`${from}T00:00:00Z`);
      if (/^\d{4}-\d{2}-\d{2}$/.test(to)) range.lt = new Date(new Date(`${to}T00:00:00Z`).getTime() + 86_400_000);
      if (range.gte || range.lt) where.occurredAt = range;
      const cursor = text(req.query.cursor);
      if (/^\d{1,19}$/.test(cursor)) where.id = { lt: BigInt(cursor) };

      const rows = await prisma.auditLog.findMany({ where, orderBy: { id: 'desc' }, take: limit + 1 });
      const page = rows.slice(0, limit);
      const actors = await prisma.user.findMany({
        where: { id: { in: [...new Set(page.map((row) => row.actorId).filter((id): id is string => Boolean(id)))] } },
        select: { id: true, phoneE164: true, profile: { select: { displayName: true } } },
      });
      const byId = new Map(actors.map((person) => [person.id, person]));
      res.json({
        data: page.map((row) => ({
          id: row.id.toString(),
          at: row.occurredAt.toISOString(),
          action: row.action,
          entityType: row.entityType,
          entityId: row.entityId,
          actor: row.actorId ? { id: row.actorId, name: byId.get(row.actorId)?.profile?.displayName ?? null, phone: byId.get(row.actorId)?.phoneE164 ?? null } : null,
          before: row.before,
          after: row.after,
          reason: row.reason,
          note: row.note,
          ip: row.ip,
          requestId: row.requestId,
        })),
        nextCursor: rows.length > limit ? page[page.length - 1].id.toString() : null,
        hasMore: rows.length > limit,
      });
    }),
  );

  return router;
}
