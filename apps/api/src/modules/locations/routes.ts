import { Router, type Response } from 'express';
import { ListingStatus, Prisma, type PrismaClient } from '@prisma/client';
import { refuseRestricted } from '../cases/users.js';
import { z } from 'zod';
import { sendProblem } from '../../middleware/problem.js';
import { actorOf, requireRole, requireUser } from '../../middleware/auth.js';
import { getNumberSetting, enabledFeatures, footerLinks } from '../../settings.js';
import { pilotCounty } from './service.js';
import { asyncRoute, num, text, uuidParam } from '../../lib/http.js';
import { aliasList, cleanAliases, foldName, matchPlace } from './names.js';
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

const listerCommunity = z.object({ districtId: z.string().uuid(), name: z.string().min(2).max(80) }).strict();
const reviewBody = z
  .object({ action: z.enum(['approve', 'merge', 'remove']), name: z.string().min(2).max(80).optional(), intoId: z.string().uuid().optional() })
  .strict()
  .refine((value) => value.action !== 'merge' || Boolean(value.intoId), { message: 'Choose the community to merge into.', path: ['intoId'] });

/**
 * A community name as a lister typed it, tidied: spaces collapsed, all-capitals or all-lower
 * text put in title case. Null when it looks like something other than a place name (a phone
 * number, a link, or symbols).
 */
export function tidyName(raw: string): string | null {
  let name = raw.normalize('NFC').trim().replace(/\s+/g, ' ').replace(/[.,;:!]+$/, '');
  if (name.length < 2 || name.length > 60) return null;
  if (/https?:|www\.|@/i.test(name) || /\d{5,}/.test(name.replace(/[\s-]/g, ''))) return null;
  if (!/^[\p{L}\p{N}][\p{L}\p{N} .,'’&()/#-]*$/u.test(name)) return null;
  if (name === name.toLowerCase() || name === name.toUpperCase()) {
    name = name.toLowerCase().replace(/(^|[\s(/-])(\p{L})/gu, (_m, lead: string, letter: string) => lead + letter.toUpperCase());
  }
  return name;
}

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

/**
 * Merge one community into another in the same county: listings and field-agent assignments
 * move, and the old name becomes one of the target's spellings. Returns the updated target.
 */
async function mergeCommunity(tx: Prisma.TransactionClient, source: { id: string; name: string; aliases: unknown }, target: { id: string; name: string; aliases: unknown; districtId: string }) {
  await tx.listing.updateMany({ where: { communityId: source.id }, data: { communityId: target.id, districtId: target.districtId } });
  const assigned = await tx.agentCommunity.findMany({ where: { communityId: source.id } });
  for (const row of assigned) {
    const exists = await tx.agentCommunity.findUnique({ where: { agentId_communityId: { agentId: row.agentId, communityId: target.id } } });
    if (!exists) await tx.agentCommunity.create({ data: { agentId: row.agentId, communityId: target.id, assignedBy: row.assignedBy } });
  }
  await tx.agentCommunity.deleteMany({ where: { communityId: source.id } });
  const next = await tx.community.update({ where: { id: target.id }, data: { aliases: cleanAliases(target.name, [...aliasList(target.aliases), source.name, ...aliasList(source.aliases)]) } });
  await tx.community.delete({ where: { id: source.id } });
  return next;
}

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
        .map((c) => ({ ...placeOut(c), districtId: c.districtId, ...(c.source === 'lister' && !c.reviewedAt ? { addedByLister: true } : {}), match: q ? matchPlace(q, c.name, aliasList(c.aliases)) : null }))
        .filter((c) => !q || (c.match && c.match.score > 0))
        .sort((a, b) => (b.match?.score ?? 0) - (a.match?.score ?? 0) || a.name.localeCompare(b.name))
        .map(({ match, ...c }) => ({ ...c, ...(match?.via === 'alias' ? { matchedAlias: match.alias } : {}) }));
      // Shorter than the other lists, so communities added by listers reach others quickly.
      res.setHeader('Cache-Control', 'public, max-age=300');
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

  // Site settings the web app needs before anything else: the launch pilot county.
  router.get(
    '/config',
    asyncRoute(async (_req, res) => {
      const [pilot, features, links] = await Promise.all([pilotCounty(prisma), enabledFeatures(prisma), footerLinks(prisma)]);
      // Not cached: a switch turned on or off shows on the next page load.
      res.setHeader('Cache-Control', 'no-cache');
      // REQ-ADM-001: only switched-on features are named; the web app shows nothing for the rest.
      // Footer and social links set by the super admin (empty ones left out).
      res.json({ pilotCounty: pilot, features, links });
    }),
  );

  // A lister adds their community when it is not in the list. It shows at once (marked as added
  // by a lister) and waits for staff review; a name already in the district is returned instead.
  router.post(
    '/locations/communities',
    requireUser(prisma),
    refuseRestricted(prisma),
    asyncRoute(async (req, res) => {
      const body = listerCommunity.parse(req.body);
      const name = tidyName(body.name);
      if (!name) {
        return sendProblem(res, 422, 'validation_failed', 'Write the community name only, using letters.', {
          errors: [{ field: 'name', code: 'location.bad_name', message: 'Write the community name only, using letters.' }],
        });
      }
      const district = await prisma.district.findUnique({ where: { id: body.districtId.toLowerCase() }, include: { county: true } });
      if (!district) return sendProblem(res, 422, 'location.unknown_district', 'Choose a district from the list.');
      const pilot = await pilotCounty(prisma);
      if (pilot && pilot.id !== district.countyId) {
        return sendProblem(res, 422, 'location.outside_pilot', `MonKpa is starting in ${pilot.name} County. Listings in other counties open later.`);
      }
      const key = foldName(name);
      const existing = (await prisma.community.findMany({ where: { districtId: district.id } })).find(
        (c) => foldName(c.name) === key || aliasList(c.aliases).some((alias) => foldName(alias) === key),
      );
      if (existing) return res.json({ item: { ...placeOut(existing), districtId: existing.districtId }, existing: true });

      const { userId } = actorOf(res.locals);
      const [limit, today] = await Promise.all([
        getNumberSetting(prisma, 'community.adds_per_day'),
        prisma.community.count({ where: { addedById: userId, createdAt: { gt: new Date(Date.now() - 86_400_000) } } }),
      ]);
      if (today >= limit) return sendProblem(res, 429, 'rate_limited', 'You have added enough communities for today. Try again tomorrow.');

      const created = await prisma.$transaction(async (tx) => {
        const row = await tx.community.create({ data: { districtId: district.id, name, aliases: [], source: 'lister', addedById: userId } });
        await audit(tx, res, 'location.community.add_by_lister', 'Community', row.id, null, { ...placeOut(row), district: district.name, county: district.county.name });
        return row;
      });
      res.status(201).json({ item: { ...placeOut(created), districtId: created.districtId, addedByLister: true }, existing: false });
    }),
  );

  // ---------- Staff: review communities added by listers ----------

  const reviewers = requireRole(prisma, 'super_admin', 'admin');

  router.get(
    '/admin/locations/communities/added',
    ...reviewers,
    asyncRoute(async (_req, res) => {
      const rows = await prisma.community.findMany({
        where: { source: 'lister', reviewedAt: null },
        orderBy: { createdAt: 'desc' },
        include: { district: { include: { county: true } }, _count: { select: { listings: true } } },
        take: 200,
      });
      const users = await prisma.user.findMany({ where: { id: { in: rows.map((r) => r.addedById).filter((id): id is string => Boolean(id)) } }, select: { id: true, phoneE164: true, profile: { select: { displayName: true } } } });
      const byId = new Map(users.map((u) => [u.id, u]));
      // Names already in the district that look alike, to help spot spelling variants.
      const items = await Promise.all(
        rows.map(async (row) => {
          const others = await prisma.community.findMany({ where: { districtId: row.districtId, NOT: { id: row.id } }, select: { id: true, name: true, aliases: true } });
          const key = foldName(row.name);
          const similar = others
            .filter((o) => {
              const k = foldName(o.name);
              return k.includes(key.slice(0, 4)) || key.includes(k.slice(0, 4));
            })
            .slice(0, 5)
            .map((o) => ({ id: o.id, name: o.name }));
          const user = row.addedById ? byId.get(row.addedById) : undefined;
          return {
            id: row.id,
            name: row.name,
            district: { id: row.district.id, name: row.district.name },
            county: { id: row.district.county.id, name: row.district.county.name },
            addedBy: user ? { name: user.profile?.displayName ?? null, phone: user.phoneE164 } : null,
            listings: row._count.listings,
            createdAt: row.createdAt.toISOString(),
            similar,
          };
        }),
      );
      res.json({ items });
    }),
  );

  router.post(
    '/admin/locations/communities/:id/review',
    ...reviewers,
    asyncRoute(async (req, res) => {
      const id = uuidParam(req.params.id);
      if (!id) return sendProblem(res, 400, 'validation_failed', 'A valid community ID is required.');
      const body = reviewBody.parse(req.body);
      const row = await prisma.community.findUnique({ where: { id }, include: { _count: { select: { listings: true } } } });
      if (!row || row.source !== 'lister') return sendProblem(res, 404, 'not_found', 'Community not found.');
      if (body.action === 'approve') {
        const name = body.name ? tidyName(body.name) : row.name;
        if (!name) return sendProblem(res, 422, 'validation_failed', 'Write the community name only, using letters.');
        const updated = await prisma.$transaction(async (tx) => {
          const next = await tx.community.update({ where: { id }, data: { name, reviewedAt: new Date() } });
          await audit(tx, res, 'location.community.approve', 'Community', id, placeOut(row), placeOut(next));
          return next;
        });
        return res.json({ item: { ...placeOut(updated), districtId: updated.districtId } });
      }
      if (body.action === 'remove') {
        if (row._count.listings > 0) return sendProblem(res, 409, 'location.in_use', 'Listings use this community. Merge it into another one instead.');
        await prisma.$transaction(async (tx) => {
          await tx.community.delete({ where: { id } });
          await audit(tx, res, 'location.community.remove', 'Community', id, placeOut(row), { removed: true });
        });
        return res.status(204).end();
      }
      // Merge: listings move to the other community, and this name becomes one of its spellings.
      const target = await prisma.community.findUnique({ where: { id: body.intoId!.toLowerCase() } });
      if (!target || target.id === id) return sendProblem(res, 422, 'location.unknown_community', 'Choose the community to merge into.');
      const targetDistrict = await prisma.district.findUnique({ where: { id: target.districtId }, select: { countyId: true } });
      const sourceDistrict = await prisma.district.findUnique({ where: { id: row.districtId }, select: { countyId: true } });
      if (targetDistrict?.countyId !== sourceDistrict?.countyId) return sendProblem(res, 422, 'location.mismatch', 'Merge only within the same county.');
      const merged = await prisma.$transaction(async (tx) => {
        const next = await mergeCommunity(tx, row, target);
        await audit(tx, res, 'location.community.merge', 'Community', id, placeOut(row), { mergedInto: target.id });
        return next;
      });
      res.json({ item: { ...placeOut(merged), districtId: merged.districtId } });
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

  // ---------- Admin browser: counts for the Locations screen ----------

  const LIVE_STATUSES: ListingStatus[] = [ListingStatus.active, ListingStatus.needs_confirmation, ListingStatus.hidden];

  router.get(
    '/admin/locations/counties',
    ...reviewers,
    asyncRoute(async (_req, res) => {
      const [counties, live] = await Promise.all([
        prisma.county.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { districts: true } } } }),
        prisma.listing.groupBy({ by: ['countyId'], where: { deletedAt: null, status: { in: LIVE_STATUSES } }, _count: { _all: true } }),
      ]);
      const communities = await prisma.community.groupBy({ by: ['districtId'], _count: { _all: true } });
      const districts = await prisma.district.findMany({ select: { id: true, countyId: true } });
      res.json({
        items: counties.map((county) => ({
          ...placeOut(county),
          districts: county._count.districts,
          communities: communities.filter((row) => districts.find((d) => d.id === row.districtId)?.countyId === county.id).reduce((sum, row) => sum + row._count._all, 0),
          liveListings: live.find((row) => row.countyId === county.id)?._count._all ?? 0,
        })),
      });
    }),
  );

  router.get(
    '/admin/locations/counties/:id/districts',
    ...reviewers,
    asyncRoute(async (req, res) => {
      const countyId = uuidParam(req.params.id);
      if (!countyId) return sendProblem(res, 400, 'validation_failed', 'A valid county ID is required.');
      const [districts, live] = await Promise.all([
        prisma.district.findMany({ where: { countyId }, orderBy: { name: 'asc' }, include: { _count: { select: { communities: true } } } }),
        prisma.listing.groupBy({ by: ['districtId'], where: { countyId, deletedAt: null, status: { in: LIVE_STATUSES } }, _count: { _all: true } }),
      ]);
      res.json({
        items: districts.map((district) => ({
          ...placeOut(district),
          countyId: district.countyId,
          communities: district._count.communities,
          liveListings: live.find((row) => row.districtId === district.id)?._count._all ?? 0,
        })),
      });
    }),
  );

  router.get(
    '/admin/locations/districts/:id/communities',
    ...reviewers,
    asyncRoute(async (req, res) => {
      const districtId = uuidParam(req.params.id);
      if (!districtId) return sendProblem(res, 400, 'validation_failed', 'A valid district ID is required.');
      const [communities, live, all, agents] = await Promise.all([
        prisma.community.findMany({ where: { districtId }, orderBy: { name: 'asc' } }),
        prisma.listing.groupBy({ by: ['communityId'], where: { districtId, deletedAt: null, status: { in: LIVE_STATUSES } }, _count: { _all: true } }),
        prisma.listing.groupBy({ by: ['communityId'], where: { districtId }, _count: { _all: true } }),
        prisma.agentCommunity.groupBy({ by: ['communityId'], where: { communityId: { in: (await prisma.community.findMany({ where: { districtId }, select: { id: true } })).map((row) => row.id) } }, _count: { _all: true } }),
      ]);
      res.json({
        items: communities.map((community) => ({
          ...placeOut(community),
          districtId: community.districtId,
          source: community.source,
          waitingReview: community.source === 'lister' && !community.reviewedAt,
          liveListings: live.find((row) => row.communityId === community.id)?._count._all ?? 0,
          listings: all.find((row) => row.communityId === community.id)?._count._all ?? 0,
          agents: agents.find((row) => row.communityId === community.id)?._count._all ?? 0,
        })),
      });
    }),
  );

  // Merge a duplicate community into another in the same county (any source).
  router.post(
    '/admin/locations/communities/:id/merge',
    ...superAdmin,
    asyncRoute(async (req, res) => {
      const id = uuidParam(req.params.id);
      if (!id) return sendProblem(res, 400, 'validation_failed', 'A valid community ID is required.');
      const body = z.object({ intoId: z.string().uuid() }).strict().parse(req.body ?? {});
      const [row, target] = await Promise.all([
        prisma.community.findUnique({ where: { id }, include: { district: true } }),
        prisma.community.findUnique({ where: { id: body.intoId.toLowerCase() }, include: { district: true } }),
      ]);
      if (!row) return sendProblem(res, 404, 'not_found', 'Community not found.');
      if (!target || target.id === row.id) return sendProblem(res, 422, 'location.unknown_community', 'Choose another community to merge into.');
      if (target.district.countyId !== row.district.countyId) return sendProblem(res, 422, 'location.mismatch', 'Merge only within the same county.');
      const moved = await prisma.listing.count({ where: { communityId: row.id } });
      const merged = await prisma.$transaction(async (tx) => {
        const next = await mergeCommunity(tx, row, target);
        await audit(tx, res, 'location.community.merge', 'Community', row.id, placeOut(row), { mergedInto: target.id, listingsMoved: moved });
        return next;
      });
      res.json({ item: { ...placeOut(merged), districtId: merged.districtId }, listingsMoved: moved });
    }),
  );

  // Delete a community nobody uses (no listings, no field agent).
  router.delete(
    '/admin/locations/communities/:id',
    ...superAdmin,
    asyncRoute(async (req, res) => {
      const id = uuidParam(req.params.id);
      if (!id) return sendProblem(res, 400, 'validation_failed', 'A valid community ID is required.');
      const row = await prisma.community.findUnique({ where: { id }, include: { _count: { select: { listings: true } } } });
      if (!row) return sendProblem(res, 404, 'not_found', 'Community not found.');
      if (row._count.listings > 0) return sendProblem(res, 409, 'location.in_use', 'Listings use this community. Merge it into another one instead.');
      if (await prisma.agentCommunity.count({ where: { communityId: id } })) return sendProblem(res, 409, 'location.in_use', 'A field agent works in this community. Remove it from the agent first, or merge it.');
      await prisma.$transaction(async (tx) => {
        await tx.community.delete({ where: { id } });
        await audit(tx, res, 'location.community.remove', 'Community', id, placeOut(row), { removed: true });
      });
      res.status(204).end();
    }),
  );

  return router;
}

