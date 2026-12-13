/**
 * Bulk upload (feature.bulk_upload; off at launch; spec: NGOs, government, school proprietors;
 * gate: schools category enabled). People with the bulk_uploader role import a CSV; each good row
 * becomes a draft listing that still needs its photos and goes through the normal review. While
 * the switch is off every path here answers 404 (the feature gate runs first).
 */
import { Router } from 'express';
import type { PrismaClient, Prisma } from '@prisma/client';
import { z } from 'zod';
import { sendProblem } from '../../middleware/problem.js';
import { actorOf, requireRole } from '../../middleware/auth.js';
import { asyncRoute, text } from '../../lib/http.js';
import { parseFields } from '../listings/fields.js';
import { aliasList } from '../locations/names.js';
import { createDraftListing } from '../listings/routes.js';
import { MAX_ROWS, headerKey, parseCsv, rowToBody, templateHeader, type Gazetteer } from './csv.js';

const uploadSchema = z.object({ categoryKey: z.string().min(1).max(50), csv: z.string().min(1).max(512_000), fileName: z.string().max(200).optional() }).strict();

async function gazetteer(prisma: PrismaClient): Promise<Gazetteer> {
  const [counties, districts, communities] = await Promise.all([
    prisma.county.findMany({ select: { id: true, name: true } }),
    prisma.district.findMany({ select: { id: true, name: true, countyId: true } }),
    prisma.community.findMany({ select: { id: true, name: true, aliases: true, districtId: true, lat: true, lng: true } }),
  ]);
  return { counties, districts, communities: communities.map((c) => ({ ...c, aliases: aliasList(c.aliases), lat: c.lat == null ? null : Number(c.lat), lng: c.lng == null ? null : Number(c.lng) })) };
}

export function bulkRoutes(prisma: PrismaClient) {
  const router = Router();
  const uploaders = requireRole(prisma, 'bulk_uploader', 'super_admin', 'admin');

  async function readUpload(body: unknown) {
    const parsed = uploadSchema.safeParse(body);
    if (!parsed.success) return { problem: [422, 'validation_failed', 'Choose a category and a CSV file (up to 500 KB).'] as const };
    const category = await prisma.category.findFirst({ where: { key: parsed.data.categoryKey } });
    if (!category || !category.enabled) return { problem: [422, 'category.disabled', 'This category is not open for listings.'] as const };
    const table = parseCsv(parsed.data.csv);
    if (table.length < 2) return { problem: [422, 'bulk.empty', 'The file has no rows under the header.'] as const };
    if (table.length - 1 > MAX_ROWS) return { problem: [422, 'bulk.too_many', `Up to ${MAX_ROWS} rows at a time. Split the file.`] as const };
    const header = table[0].map(headerKey);
    const fields = parseFields(category.fields);
    const missing = ['title', 'description', 'price', 'county'].filter((key) => !header.includes(key));
    if (missing.length) return { problem: [422, 'bulk.columns', `Missing columns: ${missing.join(', ')}. Download the template.`] as const };
    const rows = table.slice(1).map((cells) => Object.fromEntries(header.map((key, index) => [key, cells[index] ?? ''])));
    const gaz = await gazetteer(prisma);
    const checked = rows.map((row, index) => ({ row: index + 2, title: (row.title ?? '').slice(0, 80), result: rowToBody(category.key, fields, row, gaz) }));
    return { category, fileName: parsed.data.fileName ?? null, checked };
  }

  // The CSV header for a category, with one example row.
  router.get(
    '/bulk/template',
    uploaders,
    asyncRoute(async (req, res) => {
      const category = await prisma.category.findFirst({ where: { key: text(req.query.categoryKey) } });
      if (!category) return sendProblem(res, 404, 'not_found', 'Category not found.');
      const fields = parseFields(category.fields);
      const header = templateHeader(fields);
      const example = header.map((key) =>
        ({ title: `Example ${category.label.toLowerCase()} in Sinkor`, description: 'Say what it has, what is nearby and how to find it. At least 30 characters.', price: '100', currency: 'USD', price_period: 'month', county: 'Montserrado', district: '', community: 'Sinkor', lat: '', lng: '' } as Record<string, string>)[key] ??
        (fields.find((f) => f.key === key)?.options?.[0]?.value ?? (fields.find((f) => f.key === key)?.type === 'boolean' ? 'yes' : '')),
      );
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="monkpa-${category.key}-template.csv"`);
      res.send(`${header.join(',')}\n${example.map((v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(',')}\n`);
    }),
  );

  // Check a file without saving anything.
  router.post(
    '/bulk/preview',
    uploaders,
    asyncRoute(async (req, res) => {
      const upload = await readUpload(req.body);
      if ('problem' in upload) return sendProblem(res, upload.problem![0], upload.problem![1], upload.problem![2]);
      res.json({
        category: upload.category.key,
        rows: upload.checked.map((item) => ({ row: item.row, title: item.title, ok: item.result.ok, errors: item.result.ok ? [] : item.result.errors })),
        good: upload.checked.filter((item) => item.result.ok).length,
        bad: upload.checked.filter((item) => !item.result.ok).length,
      });
    }),
  );

  // Make a draft listing from every good row; bad rows are reported, not saved.
  router.post(
    '/bulk/import',
    uploaders,
    asyncRoute(async (req, res) => {
      const upload = await readUpload(req.body);
      if ('problem' in upload) return sendProblem(res, upload.problem![0], upload.problem![1], upload.problem![2]);
      const { userId } = actorOf(res.locals);
      const requestId = String(res.locals.requestId ?? '');
      const report: Array<{ row: number; title: string; listingId?: string; errors?: Array<{ field: string; message: string }> }> = [];
      for (const item of upload.checked) {
        if (!item.result.ok) {
          report.push({ row: item.row, title: item.title, errors: item.result.errors });
          continue;
        }
        const made = await createDraftListing(prisma, userId, item.result.body, requestId);
        if (made.ok) report.push({ row: item.row, title: item.title, listingId: made.listing.id });
        else report.push({ row: item.row, title: item.title, errors: made.errors.map((e) => ({ field: e.field, message: e.message })) });
      }
      const created = report.filter((r) => r.listingId).length;
      const batch = await prisma.bulkBatch.create({ data: { userId, categoryKey: upload.category.key, fileName: upload.fileName, rows: report.length, created, failed: report.length - created, report: report as unknown as Prisma.InputJsonValue } });
      res.status(201).json({ batchId: batch.id, created, failed: report.length - created, report });
    }),
  );

  router.get(
    '/bulk/batches',
    uploaders,
    asyncRoute(async (_req, res) => {
      const { userId } = actorOf(res.locals);
      const rows = await prisma.bulkBatch.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 50 });
      res.json({ items: rows.map((row) => ({ id: row.id, categoryKey: row.categoryKey, fileName: row.fileName, rows: row.rows, created: row.created, failed: row.failed, createdAt: row.createdAt.toISOString(), report: row.report })) });
    }),
  );

  return router;
}
