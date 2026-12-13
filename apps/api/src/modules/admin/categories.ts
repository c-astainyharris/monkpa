/**
 * Admin console: "Locations and categories: add communities and aliases, enable categories."
 * REQ-CAT-001: "categories are data, with is_enabled, a field list in JSON (type, required,
 * filterable), and freshness days; disabled categories cannot be chosen." Land, schools, parks
 * and event centres start disabled; "an admin turns each one on when its fields and
 * verification rules are ready".
 */
import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { ListingStatus, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { sendProblem } from '../../middleware/problem.js';
import { actorOf, requireRole } from '../../middleware/auth.js';
import { asyncRoute } from '../../lib/http.js';
import { parseFields } from '../listings/fields.js';

/** The main category is never switched off (spec: rooms are the first tile and the main focus). */
export const ALWAYS_ON = ['empty_single_room'];
export const MAX_EXPIRE_DAYS = 730;

/** Freshness days must run confirm < hide < expire (spec's freshness table), whole days. */
export function windowsProblem(days: { confirmDays: number; hideDays: number; expireDays: number }): string | null {
  const { confirmDays, hideDays, expireDays } = days;
  if (![confirmDays, hideDays, expireDays].every((value) => Number.isInteger(value) && value >= 1)) return 'Days must be whole numbers of 1 or more.';
  if (!(confirmDays < hideDays)) return 'The listing must be hidden after the confirmation is due: hide days must be more than confirm days.';
  if (!(hideDays < expireDays)) return 'The listing must expire after it is hidden: expire days must be more than hide days.';
  if (expireDays > MAX_EXPIRE_DAYS) return `Expire days can be at most ${MAX_EXPIRE_DAYS}.`;
  return null;
}

/** A category can be switched on only when it has a field list (its form is ready). */
export const readyToEnable = (fields: unknown) => parseFields(fields).length > 0;

const patchSchema = z
  .object({
    enabled: z.boolean().optional(),
    label: z.string().trim().min(2).max(80).optional(),
    sortOrder: z.number().int().min(0).max(999).optional(),
    confirmDays: z.number().int().min(1).max(MAX_EXPIRE_DAYS).optional(),
    hideDays: z.number().int().min(1).max(MAX_EXPIRE_DAYS).optional(),
    expireDays: z.number().int().min(1).max(MAX_EXPIRE_DAYS).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'Nothing to change.' });

const LIVE: ListingStatus[] = [ListingStatus.active, ListingStatus.needs_confirmation, ListingStatus.hidden];

export function categoryAdminRoutes(prisma: PrismaClient) {
  const router = Router();
  const staff = requireRole(prisma, 'super_admin', 'admin');
  const superAdmin = requireRole(prisma, 'super_admin');

  router.get(
    '/admin/categories',
    ...staff,
    asyncRoute(async (_req, res) => {
      const [rows, live, total] = await Promise.all([
        prisma.category.findMany({ orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] }),
        prisma.listing.groupBy({ by: ['categoryId'], where: { deletedAt: null, status: { in: LIVE } }, _count: { _all: true } }),
        prisma.listing.groupBy({ by: ['categoryId'], where: { deletedAt: null }, _count: { _all: true } }),
      ]);
      res.json({
        items: rows.map((row) => ({
          key: row.key,
          label: row.label,
          enabled: row.enabled,
          group: row.groupKey,
          sortOrder: row.sortOrder,
          confirmDays: row.confirmDays,
          hideDays: row.hideDays,
          expireDays: row.expireDays,
          fields: parseFields(row.fields).length,
          ready: readyToEnable(row.fields),
          alwaysOn: ALWAYS_ON.includes(row.key),
          listings: { live: live.find((item) => item.categoryId === row.id)?._count._all ?? 0, total: total.find((item) => item.categoryId === row.id)?._count._all ?? 0 },
        })),
      });
    }),
  );

  router.patch(
    '/admin/categories/:key',
    ...superAdmin,
    asyncRoute(async (req, res) => {
      const body = patchSchema.parse(req.body ?? {});
      const row = await prisma.category.findUnique({ where: { key: String(req.params.key) } });
      if (!row) return sendProblem(res, 404, 'not_found', 'Category not found.');
      if (body.enabled === false && ALWAYS_ON.includes(row.key)) {
        return sendProblem(res, 422, 'category.required', `${row.label} is the main category and stays on.`);
      }
      if (body.enabled === true && !row.enabled && !readyToEnable(row.fields)) {
        return sendProblem(res, 422, 'category.not_ready', `${row.label} has no form fields yet, so it cannot be switched on. Its fields and checks need to be added in the code first.`);
      }
      const days = { confirmDays: body.confirmDays ?? row.confirmDays, hideDays: body.hideDays ?? row.hideDays, expireDays: body.expireDays ?? row.expireDays };
      const problem = windowsProblem(days);
      if (problem) return sendProblem(res, 422, 'validation_failed', problem, { errors: [{ field: 'hideDays', code: 'category.windows', message: problem }] });

      const before = { enabled: row.enabled, label: row.label, sortOrder: row.sortOrder, confirmDays: row.confirmDays, hideDays: row.hideDays, expireDays: row.expireDays };
      const updated = await prisma.$transaction(async (tx) => {
        const next = await tx.category.update({ where: { id: row.id }, data: { ...body } });
        await tx.auditLog.create({
          data: {
            actorId: actorOf(res.locals).userId,
            action: body.enabled === undefined ? 'category.update' : body.enabled ? 'category.enable' : 'category.disable',
            entityType: 'Category',
            entityId: null,
            before: { key: row.key, ...before },
            after: { key: row.key, enabled: next.enabled, label: next.label, sortOrder: next.sortOrder, confirmDays: next.confirmDays, hideDays: next.hideDays, expireDays: next.expireDays },
            requestId: String(res.locals.requestId ?? randomUUID()),
          },
        });
        return next;
      });
      const live = await prisma.listing.count({ where: { categoryId: row.id, deletedAt: null, status: { in: LIVE } } });
      res.json({
        key: updated.key,
        enabled: updated.enabled,
        label: updated.label,
        sortOrder: updated.sortOrder,
        confirmDays: updated.confirmDays,
        hideDays: updated.hideDays,
        expireDays: updated.expireDays,
        notice:
          body.enabled === false && live
            ? `${live} live listing${live === 1 ? '' : 's'} stay up until they expire; no new ones can be posted.`
            : body.hideDays !== undefined || body.confirmDays !== undefined || body.expireDays !== undefined
              ? 'New days apply to the next confirmation of each listing; hiding uses the new hide days at once.'
              : null,
      });
    }),
  );

  return router;
}
