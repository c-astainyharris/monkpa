/**
 * Agent portal (feature.agent_portal; off at launch) for property agents who manage many
 * listings (spec: "50+ listings, lead dashboard"; gate: agent verification rules approved).
 * Agents apply with their business details; an admin approves after checking them. Approved
 * agents may hold more live listings and get a lead dashboard. These are not MonKpa's own field
 * agents. While the switch is off every path here answers 404 (the feature gate runs first).
 */
import { randomUUID } from 'node:crypto';
import { Router, type Response } from 'express';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { sendProblem } from '../../middleware/problem.js';
import { actorOf, requireRole, requireUser } from '../../middleware/auth.js';
import { asyncRoute, isUuid, text } from '../../lib/http.js';
import { getBooleanSetting, getNumberSetting } from '../../settings.js';
import { notify } from '../notify/service.js';
import { refuseRestricted } from '../cases/users.js';
import { LEAD_KINDS, csvCell, seekerLabel } from './rules.js';

const applySchema = z.object({
  businessName: z.string().trim().min(3).max(120),
  licenceNo: z.string().trim().max(60).optional(),
  officeAddress: z.string().trim().min(5).max(200),
}).strict();
const decisionSchema = z.object({ outcome: z.enum(['approve', 'reject', 'revoke']), note: z.string().trim().max(300).optional() }).strict();
const DAY = 86_400_000;

/** True when the user is an approved property agent and the portal is on. */
export async function isApprovedAgent(prisma: PrismaClient, userId: string): Promise<boolean> {
  if (!(await getBooleanSetting(prisma, 'feature.agent_portal'))) return false;
  const row = await prisma.propertyAgent.findUnique({ where: { userId }, select: { status: true } });
  return row?.status === 'approved';
}

type Lead = { at: Date; kind: string; listingId: string; seeker: string };

export function portalRoutes(prisma: PrismaClient) {
  const router = Router();
  const authed = requireUser(prisma);
  const restricted = refuseRestricted(prisma);
  const admins = requireRole(prisma, 'super_admin', 'admin');
  const requestIdOf = (res: Response) => String(res.locals.requestId ?? randomUUID());

  const profileOut = (row: { businessName: string; licenceNo: string | null; officeAddress: string; status: string; note: string | null; createdAt: Date; decidedAt: Date | null }) => ({
    businessName: row.businessName,
    licenceNo: row.licenceNo,
    officeAddress: row.officeAddress,
    status: row.status,
    note: row.note,
    appliedAt: row.createdAt.toISOString(),
    decidedAt: row.decidedAt?.toISOString() ?? null,
  });

  router.get(
    '/agent-portal/me',
    authed,
    asyncRoute(async (_req, res) => {
      const { userId } = actorOf(res.locals);
      const [row, live, base, agentCap] = await Promise.all([
        prisma.propertyAgent.findUnique({ where: { userId } }),
        prisma.listing.count({ where: { ownerId: userId, deletedAt: null, status: { in: ['pending', 'queued', 'active', 'needs_confirmation'] } } }),
        getNumberSetting(prisma, 'listing.per_lister_cap'),
        getNumberSetting(prisma, 'agent.listing_cap'),
      ]);
      res.json({ agent: row ? profileOut(row) : null, liveListings: live, cap: row?.status === 'approved' ? Math.max(base, agentCap) : base, agentCap });
    }),
  );

  router.post(
    '/agent-portal/apply',
    authed,
    restricted,
    asyncRoute(async (req, res) => {
      const parsed = applySchema.safeParse(req.body);
      if (!parsed.success) return sendProblem(res, 422, 'validation_failed', 'Add your business name and office address.', { errors: parsed.error.issues.map((issue) => ({ field: issue.path.join('.'), code: issue.code, message: issue.message })) });
      const { userId } = actorOf(res.locals);
      const existing = await prisma.propertyAgent.findUnique({ where: { userId } });
      if (existing && ['pending', 'approved'].includes(existing.status)) return sendProblem(res, 409, 'portal.already_applied', existing.status === 'approved' ? 'You are already an approved agent.' : 'Your application is being checked.');
      if (existing?.status === 'revoked') return sendProblem(res, 403, 'portal.revoked', 'Your agent access was removed. Contact support.');
      const data = { businessName: parsed.data.businessName, licenceNo: parsed.data.licenceNo || null, officeAddress: parsed.data.officeAddress, status: 'pending', note: null, decidedBy: null, decidedAt: null };
      const row = existing ? await prisma.propertyAgent.update({ where: { userId }, data }) : await prisma.propertyAgent.create({ data: { userId, ...data } });
      res.status(201).json({ agent: profileOut(row) });
    }),
  );

  async function leadsFor(userId: string, days: number) {
    const since = new Date(Date.now() - days * DAY);
    const listings = await prisma.listing.findMany({ where: { ownerId: userId, deletedAt: null }, select: { id: true, title: true, status: true, community: { select: { name: true } } } });
    const ids = listings.map((item) => item.id);
    const [contacts, availability, bookings, views, saves] = await Promise.all([
      prisma.contactEvent.findMany({ where: { listingId: { in: ids }, createdAt: { gte: since } }, orderBy: { createdAt: 'desc' }, take: 5000 }),
      prisma.availabilityRequest.findMany({ where: { listingId: { in: ids }, createdAt: { gte: since } }, select: { listingId: true, requesterId: true, createdAt: true, answeredAt: true } }),
      prisma.booking.findMany({ where: { listingId: { in: ids }, createdAt: { gte: since } }, select: { listingId: true, guestId: true, createdAt: true } }),
      prisma.listingView.groupBy({ by: ['listingId'], where: { listingId: { in: ids }, day: { gte: since } }, _count: { _all: true } }),
      prisma.favorite.groupBy({ by: ['listingId'], where: { listingId: { in: ids }, createdAt: { gte: since } }, _count: { _all: true } }),
    ]);
    const leads: Lead[] = [
      ...contacts.map((row) => ({ at: row.createdAt, kind: row.kind, listingId: row.listingId, seeker: seekerLabel(userId, row.userId) })),
      ...availability.map((row) => ({ at: row.createdAt, kind: 'availability', listingId: row.listingId, seeker: seekerLabel(userId, row.requesterId) })),
      ...bookings.map((row) => ({ at: row.createdAt, kind: 'booking', listingId: row.listingId, seeker: seekerLabel(userId, row.guestId) })),
    ].sort((a, b) => b.at.getTime() - a.at.getTime());
    const viewsBy = new Map(views.map((row) => [row.listingId, row._count._all]));
    const savesBy = new Map(saves.map((row) => [row.listingId, row._count._all]));
    const perListing = listings.map((item) => {
      const mine = leads.filter((lead) => lead.listingId === item.id);
      const count = (kind: string) => mine.filter((lead) => lead.kind === kind).length;
      return {
        id: item.id,
        title: item.title,
        status: item.status,
        community: item.community?.name ?? null,
        views: viewsBy.get(item.id) ?? 0,
        saves: savesBy.get(item.id) ?? 0,
        reveals: count('reveal'),
        calls: count('call_tap'),
        whatsapp: count('whatsapp_tap'),
        messages: count('message'),
        availability: count('availability'),
        bookings: count('booking'),
        people: new Set(mine.map((lead) => lead.seeker)).size,
        unansweredAvailability: availability.filter((row) => row.listingId === item.id && !row.answeredAt).length,
      };
    }).sort((a, b) => b.people - a.people || b.views - a.views);
    const titles = new Map(listings.map((item) => [item.id, item.title]));
    return { since, leads, perListing, titles };
  }

  const approvedOnly = async (res: Response, userId: string) => {
    const row = await prisma.propertyAgent.findUnique({ where: { userId }, select: { status: true } });
    if (row?.status !== 'approved') {
      sendProblem(res, 403, 'portal.not_approved', 'The lead dashboard is for approved agents. Apply first.');
      return false;
    }
    return true;
  };

  // Lead dashboard: who showed interest in which listing, without the seekers' numbers.
  router.get(
    '/agent-portal/leads',
    authed,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      if (!(await approvedOnly(res, userId))) return;
      const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
      const { leads, perListing, titles } = await leadsFor(userId, days);
      res.json({
        days,
        totals: {
          listings: perListing.length,
          live: perListing.filter((item) => item.status === 'active' || item.status === 'needs_confirmation').length,
          people: new Set(leads.map((lead) => lead.seeker)).size,
          leads: leads.length,
          views: perListing.reduce((sum, item) => sum + item.views, 0),
          unansweredAvailability: perListing.reduce((sum, item) => sum + item.unansweredAvailability, 0),
        },
        listings: perListing,
        recent: leads.slice(0, 100).map((lead) => ({ at: lead.at.toISOString(), kind: lead.kind, label: LEAD_KINDS[lead.kind] ?? lead.kind, listingId: lead.listingId, listing: titles.get(lead.listingId) ?? '', seeker: lead.seeker })),
      });
    }),
  );

  router.get(
    '/agent-portal/leads.csv',
    authed,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      if (!(await approvedOnly(res, userId))) return;
      const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
      const { leads, titles } = await leadsFor(userId, days);
      const lines = [['When (UTC)', 'What', 'Listing', 'Listing id', 'Seeker'].join(',')];
      for (const lead of leads) lines.push([lead.at.toISOString(), LEAD_KINDS[lead.kind] ?? lead.kind, titles.get(lead.listingId) ?? '', lead.listingId, lead.seeker].map(csvCell).join(','));
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="monkpa-leads-${days}d.csv"`);
      res.send(`${lines.join('\n')}\n`);
    }),
  );

  // ---------- Admins ----------

  router.get(
    '/admin/agent-portal',
    admins,
    asyncRoute(async (req, res) => {
      const status = text(req.query.status) || 'pending';
      const rows = await prisma.propertyAgent.findMany({ where: status === 'all' ? {} : { status }, orderBy: { createdAt: 'asc' }, take: 200 });
      const users = await prisma.user.findMany({ where: { id: { in: rows.map((row) => row.userId) } }, select: { id: true, phoneE164: true, createdAt: true, profile: { select: { displayName: true } } } });
      const byId = new Map(users.map((user) => [user.id, user]));
      const counts = await prisma.listing.groupBy({ by: ['ownerId'], where: { ownerId: { in: rows.map((row) => row.userId) }, deletedAt: null }, _count: { _all: true } });
      const countBy = new Map(counts.map((row) => [row.ownerId, row._count._all]));
      const reports = await prisma.report.groupBy({ by: ['listingId'], where: { listing: { ownerId: { in: rows.map((row) => row.userId) } } }, _count: { _all: true } }).catch(() => []);
      res.json({
        items: rows.map((row) => ({
          userId: row.userId,
          name: byId.get(row.userId)?.profile?.displayName ?? null,
          phone: byId.get(row.userId)?.phoneE164 ?? null,
          memberSince: byId.get(row.userId)?.createdAt.toISOString() ?? null,
          listings: countBy.get(row.userId) ?? 0,
          ...profileOut(row),
        })),
        reportsOnListings: reports.length,
      });
    }),
  );

  router.post(
    '/admin/agent-portal/:userId/decision',
    admins,
    asyncRoute(async (req, res) => {
      const parsed = decisionSchema.safeParse(req.body);
      if (!parsed.success) return sendProblem(res, 422, 'validation_failed', 'Choose approve, reject or revoke.');
      const target = String(req.params.userId).toLowerCase();
      if (!isUuid(target)) return sendProblem(res, 404, 'not_found', 'Application not found.');
      const row = await prisma.propertyAgent.findUnique({ where: { userId: target } });
      if (!row) return sendProblem(res, 404, 'not_found', 'Application not found.');
      const { outcome, note } = parsed.data;
      const allowed = outcome === 'revoke' ? row.status === 'approved' : row.status === 'pending';
      if (!allowed) return sendProblem(res, 409, 'invalid_transition', `A ${row.status} application cannot be ${outcome}d.`);
      if (outcome !== 'approve' && !note) return sendProblem(res, 422, 'validation_failed', 'Say why.', { errors: [{ field: 'note', code: 'required', message: 'Say why.' }] });
      const { userId } = actorOf(res.locals);
      const to = outcome === 'approve' ? 'approved' : outcome === 'reject' ? 'rejected' : 'revoked';
      await prisma.propertyAgent.update({ where: { userId: target }, data: { status: to, note: note ?? null, decidedBy: userId, decidedAt: new Date() } });
      await prisma.auditLog.create({ data: { actorId: userId, action: `property_agent.${to}`, entityType: 'PropertyAgent', entityId: target, before: { status: row.status }, after: { status: to }, note: note ?? null, requestId: requestIdOf(res) } });
      await notify(prisma, {
        userId: target,
        template: 'portal.decision',
        dedupeKey: `portal:${target}:${to}:${Date.now()}`,
        data: { text: to === 'approved' ? 'You are an approved agent on MonKpa. Your lead dashboard is open.' : to === 'rejected' ? `Your agent application was not approved: ${note}` : `Your agent access was removed: ${note}`, url: '/agent-portal' },
      });
      res.json({ status: to });
    }),
  );

  return router;
}
