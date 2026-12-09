import { Router, type Response } from 'express';
import { Prisma, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { sendProblem } from '../../middleware/problem.js';
import { actorOf, requireRole } from '../../middleware/auth.js';
import { asyncRoute, num, text, uuidParam } from '../../lib/http.js';
import { aliasList, cleanAliases, matchPlace } from './names.js';
import { checkPinInCounty } from './geo.js';

/**
 * Gazetteer routes (REQ-LOC-001).
 *
 * Public, cached for one hour (API contract: "GET /locations/* — Public — Cached 1 hour"):
 *   GET /locations/counties
 *   GET /locations/counties/:id/districts
 *   GET /locations/districts/:id/communities[?q=]
 *   GET /locations/communities?q=          search every community by name or alias
 *
 * Super admin only, each change written to AuditLog in the same transaction:
 *   PATCH /admin/locations/counties/:id      aliases, lat, lng (the 15 names are fixed)
 *   POST  /admin/locations/districts         PATCH /admin/locations/districts/:id
 *   POST  /admin/locations/communities       PATCH /admin/locations/communities/:id
 */

type Place = { id: string; name: string; aliases: unknown; lat: unknown; lng: unknown };

const placeOut = (p: Place) => ({ id: p.id, name: p.name, aliases: aliasList(p.aliases), lat: num(p.lat), lng: num(p.lng) });

const publicCache = (res: Response) => res.setHeader('Cache-Control', 'public, max-age=3600');

const latLng = {
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
};
const bothOrNeither = (v: { lat?: number | null; lng?: number | null }) =>
  (v.lat === undefined) === (v.lng === undefined) && (v.lat === null) === (v.lng === null);
const pairMessage = { message: 'Send lat and lng together.', path: ['lat'] };

const aliasesField = z.array(z.string().trim().min(1).max(80)).max(20);
const nameField = z.string().trim().min(2).max(100);

const countyPatch = z.object({ aliases: aliasesField.optional(), ...latLng }).strict().refine(bothOrNeither, pairMessage);
const districtCreate = z
  .object({ countyId: z.string().uuid(), name: nameField, aliases: aliasesField.default([]), ...latLng })
  .strict()
  .refine(bothOrNeither, pairMessage);
const districtPatch = z.object({ name: nameField.optional(), aliases: aliasesField.optional(), ...latLng }).strict().refine(bothOrNeither, pairMessage);
const communityCreate = z
  .object({ districtId: z.string().uuid(), name: nameField, aliases: aliasesField.default([]), ...latLng })
  .strict()
  .refine(bothOrNeither, pairMessage);
const communityPatch = districtPatch;

export function locationRoutes(prisma: PrismaClient): Router {
  const router = Router();
  const superAdmin = requireRole(prisma, 'super_admin');

  // ---------- Public ----------

  router.get(
    '/locations/counties',
    asyncRoute(async (_req, res) => {
      const counties = await prisma.county.findMany({
        orderBy: { name: 'asc' },
        include: { _count: { select: { districts: true } } },
      });
      publicCache(res);
      res.json({ items: counties.map((c) => ({ ...placeOut(c), districtCount: c._count.districts })) });
    }),
  );

  router.get(
    '/locations/counties/:id/districts',
    asyncRoute(async (req, res) => {
      const countyId = uuidParam(req.params.id);
      if (!countyId) return sendProblem(res, 400, 'validation_failed', 'A valid county ID is required.');
      const county = await prisma.county.findUnique({ where: { id: countyId }, select: { id: true } });
      if (!county) return sendProblem(res, 404, 'not_found', 'County not found.');
      const districts = await prisma.district.findMany({
        where: { countyId },
        orderBy: { name: 'asc' },
        include: { _count: { select: { communities: true } } },
      });
      publicCache(res);
      res.json({ items: districts.map((d) => ({ ...placeOut(d), countyId: d.countyId, communityCount: d._count.communities })) });
    }),
  );

  router.get(
    '/locations/districts/:id/communities',
    asyncRoute(async (req, res) => {
      const districtId = uuidParam(req.params.id);
      if (!districtId) return sendProblem(res, 400, 'validation_failed', 'A valid district ID is required.');
      const district = await prisma.district.findUnique({ where: { id: districtId }, select: { id: true } });
      if (!district) return sendProblem(res, 404, 'not_found', 'District not found.');
      const q = text(req.query.q).slice(0, 80);
      const communities = await prisma.community.findMany({ where: { districtId }, orderBy: { name: 'asc' } });
      const items = communities
        .map((c) => ({ ...placeOut(c), districtId: c.districtId, match: q ? matchPlace(q, c.name, aliasList(c.aliases)) : null }))
        .filter((c) => !q || (c.match && c.match.score > 0))
        .sort((a, b) => (b.match?.score ?? 0) - (a.match?.score ?? 0) || a.name.localeCompare(b.name))
        .map(({ match, ...c }) => ({ ...c, ...(match?.via === 'alias' ? { matchedAlias: match.alias } : {}) }));
      publicCache(res);
      res.json({ items });
    }),
  );

  // Search all communities by name or local spelling: "Redlight" → Red Light (Greater Monrovia).
  router.get(
    '/locations/communities',
    asyncRoute(async (req, res) => {
      const q = text(req.query.q).slice(0, 80);
      if (q.length < 2) {
        return sendProblem(res, 422, 'validation_failed', 'Type at least 2 letters.', {
          errors: [{ field: 'q', code: 'too_small', message: 'Type at least 2 letters.' }],
        });
      }
      const countyId = uuidParam(req.query.countyId);
      const limit = Math.min(50, Math.max(1, Number(text(req.query.limit)) || 20));
      const communities = await prisma.community.findMany({
        where: countyId ? { district: { countyId } } : undefined,
        include: { district: { include: { county: true } } },
      });
      const items = communities
        .map((c) => ({ c, match: matchPlace(q, c.name, aliasList(c.aliases)) }))
        .filter(({ match }) => match.score > 0)
        .sort((a, b) => b.match.score - a.match.score || a.c.name.localeCompare(b.c.name))
        .slice(0, limit)
        .map(({ c, match }) => ({
          ...placeOut(c),
          ...(match.via === 'alias' ? { matchedAlias: match.alias } : {}),
          district: { id: c.district.id, name: c.district.name },
          county: { id: c.district.county.id, name: c.district.county.name },
        }));
      publicCache(res);
      res.json({ items });
    }),
  );

  // ---------- Super admin ----------

  const audit = (
    tx: Prisma.TransactionClient,
    res: Response,
    action: string,
    entityType: string,
    entityId: string,
    before: unknown,
    after: unknown,
  ) =>
    tx.auditLog.create({
      data: {
        actorId: actorOf(res.locals).userId,
        action,
        entityType,
        entityId,
        before: before === null ? Prisma.JsonNull : (JSON.parse(JSON.stringify(before)) as Prisma.InputJsonValue),
        after: JSON.parse(JSON.stringify(after)) as Prisma.InputJsonValue,
        requestId: String(res.locals.requestId),
      },
    });

  /** Coordinates for a district or community must fall inside its county. */
  const coordsProblem = (res: Response, countyName: string, lat?: number | null, lng?: number | null) => {
    if (lat === undefined || lat === null || lng === undefined || lng === null) return false;
    const pin = checkPinInCounty(countyName, lat, lng);
    if (pin.ok) return false;
    sendProblem(res, 422, 'location.pin_outside_county', `These coordinates are not in ${countyName} County.`, {
      errors: [{ field: 'lat', code: 'location.pin_outside_county', message: `Coordinates must be inside ${countyName} County.` }],
    });
    return true;
  };

  router.patch(
    '/admin/locations/counties/:id',
    ...superAdmin,
    asyncRoute(async (req, res) => {
      const id = uuidParam(req.params.id);
      if (!id) return sendProblem(res, 400, 'validation_failed', 'A valid county ID is required.');
      const body = countyPatch.parse(req.body);
      const before = await prisma.county.findUnique({ where: { id } });
      if (!before) return sendProblem(res, 404, 'not_found', 'County not found.');
      if (coordsProblem(res, before.name, body.lat, body.lng)) return;
      const updated = await prisma.$transaction(async (tx) => {
        const row = await tx.county.update({
          where: { id },
          data: {
            ...(body.aliases ? { aliases: cleanAliases(before.name, body.aliases) } : {}),
            ...(body.lat !== undefined ? { lat: body.lat, lng: body.lng } : {}),
          },
        });
        await audit(tx, res, 'location.county.update', 'County', id, placeOut(before), placeOut(row));
        return row;
      });
      res.json({ item: placeOut(updated) });
    }),
  );

  router.post(
    '/admin/locations/districts',
    ...superAdmin,
    asyncRoute(async (req, res) => {
      const body = districtCreate.parse(req.body);
      const county = await prisma.county.findUnique({ where: { id: body.countyId } });
      if (!county) return sendProblem(res, 422, 'location.unknown_county', 'Choose a county from the list.');
      if (coordsProblem(res, county.name, body.lat, body.lng)) return;
      const created = await prisma.$transaction(async (tx) => {
        const row = await tx.district.create({
          data: { countyId: county.id, name: body.name, aliases: cleanAliases(body.name, body.aliases), lat: body.lat ?? null, lng: body.lng ?? null },
        });
        await audit(tx, res, 'location.district.create', 'District', row.id, null, placeOut(row));
        return row;
      });
      res.status(201).json({ item: { ...placeOut(created), countyId: created.countyId } });
    }),
  );

  router.patch(
    '/admin/locations/districts/:id',
    ...superAdmin,
    asyncRoute(async (req, res) => {
      const id = uuidParam(req.params.id);
      if (!id) return sendProblem(res, 400, 'validation_failed', 'A valid district ID is required.');
      const body = districtPatch.parse(req.body);
      const before = await prisma.district.findUnique({ where: { id }, include: { county: true } });
      if (!before) return sendProblem(res, 404, 'not_found', 'District not found.');
      if (coordsProblem(res, before.county.name, body.lat, body.lng)) return;
      const name = body.name ?? before.name;
      const updated = await prisma.$transaction(async (tx) => {
        const row = await tx.district.update({
          where: { id },
          data: {
            ...(body.name ? { name } : {}),
            ...(body.aliases ? { aliases: cleanAliases(name, body.aliases) } : {}),
            ...(body.lat !== undefined ? { lat: body.lat, lng: body.lng } : {}),
          },
        });
        await audit(tx, res, 'location.district.update', 'District', id, placeOut(before), placeOut(row));
        return row;
      });
      res.json({ item: { ...placeOut(updated), countyId: updated.countyId } });
    }),
  );

  router.post(
    '/admin/locations/communities',
    ...superAdmin,
    asyncRoute(async (req, res) => {
      const body = communityCreate.parse(req.body);
      const district = await prisma.district.findUnique({ where: { id: body.districtId }, include: { county: true } });
      if (!district) return sendProblem(res, 422, 'location.unknown_district', 'Choose a district from the list.');
      if (coordsProblem(res, district.county.name, body.lat, body.lng)) return;
      const created = await prisma.$transaction(async (tx) => {
        const row = await tx.community.create({
          data: { districtId: district.id, name: body.name, aliases: cleanAliases(body.name, body.aliases), lat: body.lat ?? null, lng: body.lng ?? null },
        });
        await audit(tx, res, 'location.community.create', 'Community', row.id, null, placeOut(row));
        return row;
      });
      res.status(201).json({ item: { ...placeOut(created), districtId: created.districtId } });
    }),
  );

  router.patch(
    '/admin/locations/communities/:id',
    ...superAdmin,
    asyncRoute(async (req, res) => {
      const id = uuidParam(req.params.id);
      if (!id) return sendProblem(res, 400, 'validation_failed', 'A valid community ID is required.');
      const body = communityPatch.parse(req.body);
      const before = await prisma.community.findUnique({ where: { id }, include: { district: { include: { county: true } } } });
      if (!before) return sendProblem(res, 404, 'not_found', 'Community not found.');
      if (coordsProblem(res, before.district.county.name, body.lat, body.lng)) return;
      const name = body.name ?? before.name;
      const updated = await prisma.$transaction(async (tx) => {
        const row = await tx.community.update({
          where: { id },
          data: {
            ...(body.name ? { name } : {}),
            ...(body.aliases ? { aliases: cleanAliases(name, body.aliases) } : {}),
            ...(body.lat !== undefined ? { lat: body.lat, lng: body.lng } : {}),
          },
        });
        await audit(tx, res, 'location.community.update', 'Community', id, placeOut(before), placeOut(row));
        return row;
      });
      res.json({ item: { ...placeOut(updated), districtId: updated.districtId } });
    }),
  );

  return router;
}
