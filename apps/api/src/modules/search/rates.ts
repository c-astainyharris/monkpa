import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { actorOf, requireRole } from '../../middleware/auth.js';
import { asyncRoute } from '../../lib/http.js';

/** REQ-CUR-001: the dated USD/LRD reference rate (Liberian dollars per US dollar). */
export const PAIR = 'USD/LRD';

export type Rate = { pair: string; rate: number; source: string; effectiveAt: string };

/** Spec: "Given no rate newer than 7 days, then the super admin dashboard shows a warning." */
export const RATE_STALE_DAYS = 7;

/** Is there no rate, or is the newest one older than 7 days? With its age in whole days. */
export function rateFreshness(rate: Pick<Rate, 'effectiveAt'> | null, now = new Date()): { stale: boolean; ageDays: number | null } {
  if (!rate) return { stale: true, ageDays: null };
  const ageDays = Math.floor((now.getTime() - new Date(rate.effectiveAt).getTime()) / 86_400_000);
  return { stale: ageDays >= RATE_STALE_DAYS, ageDays };
}

/** The newest rate already in effect, or null when none has been set. */
export async function latestRate(prisma: PrismaClient, now = new Date()): Promise<Rate | null> {
  const row = await prisma.exchangeRate.findFirst({ where: { pair: PAIR, effectiveAt: { lte: now } }, orderBy: [{ effectiveAt: 'desc' }, { id: 'desc' }] });
  return row ? { pair: row.pair, rate: Number(row.rate), source: row.source, effectiveAt: row.effectiveAt.toISOString() } : null;
}

const rateSchema = z
  .object({
    // A sanity range: the rate has been roughly 150–200 for years.
    rate: z.number().min(50).max(1000),
    source: z.string().trim().min(3).max(120),
    effectiveAt: z.string().datetime().optional(),
  })
  .strict();

export function rateRoutes(prisma: PrismaClient) {
  const router = Router();

  router.get(
    '/exchange-rates/latest',
    asyncRoute(async (_req, res) => {
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.json({ item: await latestRate(prisma) });
    }),
  );

  router.get(
    '/admin/exchange-rates',
    ...requireRole(prisma, 'super_admin'),
    asyncRoute(async (_req, res) => {
      const rows = await prisma.exchangeRate.findMany({ where: { pair: PAIR }, orderBy: [{ effectiveAt: 'desc' }, { id: 'desc' }], take: 20 });
      const current = await latestRate(prisma);
      res.json({
        current,
        ...rateFreshness(current),
        items: rows.map((row) => ({ id: row.id.toString(), rate: Number(row.rate), source: row.source, effectiveAt: row.effectiveAt.toISOString(), setBy: row.setBy })),
      });
    }),
  );

  // Spec: "PUT /admin/exchange-rates — rates:write — source and date required". The date
  // defaults to now; a new row is added so earlier rates stay on record.
  router.put(
    '/admin/exchange-rates',
    ...requireRole(prisma, 'super_admin'),
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const body = rateSchema.parse(req.body ?? {});
      const before = await latestRate(prisma);
      const effectiveAt = body.effectiveAt ? new Date(body.effectiveAt) : new Date();
      const row = await prisma.$transaction(async (tx) => {
        const created = await tx.exchangeRate.create({ data: { pair: PAIR, rate: body.rate, source: body.source, effectiveAt, setBy: userId } });
        await tx.auditLog.create({
          data: {
            actorId: userId,
            action: 'exchange_rate.set',
            entityType: 'ExchangeRate',
            entityId: created.id.toString(),
            before: before ?? undefined,
            after: { pair: PAIR, rate: body.rate, source: body.source, effectiveAt: effectiveAt.toISOString() },
            requestId: String(res.locals.requestId ?? randomUUID()),
          },
        });
        return created;
      });
      res.status(201).json({ item: { pair: row.pair, rate: Number(row.rate), source: row.source, effectiveAt: row.effectiveAt.toISOString() } });
    }),
  );

  return router;
}
