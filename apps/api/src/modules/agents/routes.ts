/**
 * Field agents: listing for owners with consent, the owner's SMS confirmation, site visits, and
 * the admin side (assign communities, see listings made on owners' behalf, grant staff roles).
 */
import { randomUUID } from 'node:crypto';
import { Router, type Response } from 'express';
import { ListingStatus, Prisma, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { sendProblem } from '../../middleware/problem.js';
import { actorOf, requireRole } from '../../middleware/auth.js';
import { asyncRoute, isUuid, num } from '../../lib/http.js';
import { authConfig } from '../auth/config.js';
import { normalizePhone } from '../auth/phone.js';
import { newToken, sha256 } from '../auth/crypto.js';
import { notify } from '../notify/service.js';
import { thumbUrl } from '../media/media.js';
import { metresBetween } from '../verification/rules.js';
import { ownerInclude, recordStatus, submitForReview } from '../listings/routes.js';
import { CONFIRM_LINK_DAYS, CONSENT_METHODS, GRANTABLE_ROLES, confirmationState, mayWorkIn, ownerConfirmText, resendCheck } from './rules.js';

const DAY_MS = 86_400_000;
const LIVE: ListingStatus[] = [ListingStatus.active, ListingStatus.needs_confirmation, ListingStatus.hidden];
const AGENT_ROLES = ['field_agent', 'super_admin', 'admin'];
const webOrigin = () => authConfig().webOrigins[0] ?? '';

const handoverSchema = z
  .object({
    ownerPhone: z.string().trim().min(6).max(25),
    ownerName: z.string().trim().min(2, 'Enter the owner’s name.').max(60),
    method: z.enum(['in_person', 'phone_call', 'written']),
    note: z.string().trim().max(500).optional(),
    consent: z.literal(true, { errorMap: () => ({ message: 'Confirm that the owner agreed.' }) }),
  })
  .strict();

const visitSchema = z
  .object({
    listingId: z.string().uuid(),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    accuracyM: z.number().int().min(0).max(5000).optional(),
    photosMatch: z.boolean(),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

const answerSchema = z.object({ answer: z.enum(['confirm', 'decline']) }).strict();

const placeOf = (row: { community?: { name: string } | null; district?: { name: string } | null; county?: { name: string } | null }) =>
  [row.community?.name, row.district?.name, row.county?.name].filter(Boolean).join(', ');

export function agentRoutes(prisma: PrismaClient) {
  const router = Router();
  const agents = requireRole(prisma, ...AGENT_ROLES);
  const admins = requireRole(prisma, 'super_admin', 'admin');
  const superAdmin = requireRole(prisma, 'super_admin');
  const requestIdOf = (res: Response) => String(res.locals.requestId ?? randomUUID());

  const rolesOf = async (userId: string) => (await prisma.userRole.findMany({ where: { userId }, select: { role: { select: { key: true } } } })).map((row) => row.role.key);
  const assignedTo = async (agentId: string) => (await prisma.agentCommunity.findMany({ where: { agentId }, select: { communityId: true } })).map((row) => row.communityId);
  const nameOf = async (userId: string) => (await prisma.profile.findUnique({ where: { userId }, select: { displayName: true } }))?.displayName ?? 'A MonKpa agent';

  /** Creates the owner's confirmation link, stores its hash, and sends it (SMS allowed). */
  async function sendOwnerLink(listingId: string, ownerId: string, agentId: string, title: string, sends: number, now: Date) {
    const token = newToken();
    await prisma.listingConsent.update({
      where: { listingId },
      data: { tokenHash: sha256(token), tokenExpiresAt: new Date(now.getTime() + CONFIRM_LINK_DAYS * DAY_MS), sends, lastSentAt: now },
    });
    const url = `${webOrigin()}/owner-confirm/${token}`;
    await notify(prisma, {
      userId: ownerId,
      template: 'agent.owner_confirm',
      data: { text: ownerConfirmText(await nameOf(agentId), title, url), url },
      dedupeKey: `agent.owner_confirm:${listingId}:${sends}`,
      now,
    });
    return token;
  }

  // ---------- The agent ----------

  // Hand a draft over to its owner and send it for review: consent recorded, the owner's account
  // found or made, and the SMS link sent. Same checks as a normal submit; the owner's cap counts.
  router.post(
    '/listings/:id/submit-for-owner',
    ...agents,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const body = handoverSchema.parse(req.body ?? {});
      const phone = normalizePhone(body.ownerPhone, true);
      if (!phone.ok) {
        return sendProblem(res, 422, 'validation_failed', 'Check the owner’s phone number.', { errors: [{ field: 'ownerPhone', code: phone.code, message: 'Enter a Liberian mobile number, for example 0770 123 456.' }] });
      }
      const id = String(req.params.id).toLowerCase();
      const listing = isUuid(id) ? await prisma.listing.findFirst({ where: { id, ownerId: userId, deletedAt: null }, include: ownerInclude }) : null;
      if (!listing) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      if (listing.status !== ListingStatus.draft) return sendProblem(res, 409, 'invalid_transition', 'Only a draft can be handed to an owner.');
      const [roles, assigned, agent] = await Promise.all([rolesOf(userId), assignedTo(userId), prisma.user.findUnique({ where: { id: userId }, select: { phoneE164: true } })]);
      if (!mayWorkIn(roles, assigned, listing.communityId)) {
        return sendProblem(res, 422, 'agent.community_not_assigned', assigned.length ? 'This community is not one of yours. Choose one of your communities, or ask the super admin to add it.' : 'No communities are assigned to you yet. Ask the super admin.', {
          errors: [{ field: 'communityId', code: 'agent.community_not_assigned', message: 'Not one of your communities.' }],
        });
      }
      if (agent?.phoneE164 === phone.e164) return sendProblem(res, 422, 'owner.self', 'That is your own number. Submit it as your own listing instead.');

      let owner = await prisma.user.findUnique({ where: { phoneE164: phone.e164 }, select: { id: true, status: true } });
      if (owner && owner.status !== 'active') return sendProblem(res, 422, 'owner.blocked', 'The account for this number cannot have listings right now.');
      let created = false;
      if (!owner) {
        try {
          owner = await prisma.user.create({ data: { phoneE164: phone.e164, profile: { create: { displayName: body.ownerName } } }, select: { id: true, status: true } });
          created = true;
        } catch (error) {
          if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
          owner = await prisma.user.findUniqueOrThrow({ where: { phoneE164: phone.e164 }, select: { id: true, status: true } });
        }
      }
      const ownerId = owner.id;
      const now = new Date();
      const requestId = requestIdOf(res);
      const toStatus = await submitForReview(prisma, res, listing, userId, {
        ownerId,
        inTransaction: async (tx) => {
          await tx.listingConsent.create({ data: { listingId: listing.id, agentId: userId, ownerId, method: body.method, note: body.note ?? null, consentAt: now } });
          await tx.auditLog.create({
            data: { actorId: userId, action: 'listing.for_owner', entityType: 'Listing', entityId: listing.id, before: { ownerId: userId }, after: { ownerId, method: body.method, newOwnerAccount: created }, note: body.note ?? null, requestId },
          });
        },
      });
      if (!toStatus) {
        // The submit failed its checks: do not leave an empty account behind.
        if (created) await prisma.user.delete({ where: { id: ownerId } }).catch(() => undefined);
        return;
      }
      await sendOwnerLink(listing.id, ownerId, userId, listing.title, 1, now);
      res.json({ id: listing.id, status: toStatus, owner: { name: body.ownerName, phone: phone.e164, newAccount: created }, confirmation: 'waiting' });
    }),
  );

  router.post(
    '/agent/listings/:id/resend',
    ...agents,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const id = String(req.params.id).toLowerCase();
      const row = isUuid(id) ? await prisma.listingConsent.findUnique({ where: { listingId: id } }) : null;
      const roles = await rolesOf(userId);
      if (!row || (row.agentId !== userId && !roles.includes('super_admin') && !roles.includes('admin'))) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      const now = new Date();
      const check = resendCheck(row, now);
      if (!check.ok) {
        if (check.code === 'too_soon') return sendProblem(res, 429, 'rate_limited', 'Wait an hour between messages to the owner.', { headers: { 'Retry-After': String(check.retryAfterSeconds) } });
        return sendProblem(res, 409, check.code === 'answered' ? 'already_answered' : 'too_many', check.code === 'answered' ? 'The owner has already answered.' : 'The link was sent 5 times. Call the owner instead.');
      }
      const listing = await prisma.listing.findUniqueOrThrow({ where: { id }, select: { title: true } });
      await sendOwnerLink(id, row.ownerId, row.agentId, listing.title, row.sends + 1, now);
      res.json({ id, sends: row.sends + 1 });
    }),
  );

  // Record a site visit: the phone's position, its distance from the pin, and whether the photos match.
  router.post(
    '/agent/visits',
    ...agents,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const body = visitSchema.parse(req.body ?? {});
      const listing = await prisma.listing.findFirst({ where: { id: body.listingId.toLowerCase(), deletedAt: null }, select: { id: true, status: true, lat: true, lng: true, communityId: true, ownerId: true } });
      if (!listing) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      if (!LIVE.includes(listing.status) && listing.status !== ListingStatus.pending) return sendProblem(res, 409, 'listing.not_live', 'Visits are recorded for listings in review or live.');
      if (listing.ownerId === userId) return sendProblem(res, 422, 'visit.own_listing', 'You cannot record a visit to your own listing.');
      const [roles, assigned] = await Promise.all([rolesOf(userId), assignedTo(userId)]);
      if (!mayWorkIn(roles, assigned, listing.communityId)) return sendProblem(res, 422, 'agent.community_not_assigned', 'This listing is not in one of your communities.');
      const pin = { lat: num(listing.lat), lng: num(listing.lng) };
      if (pin.lat === null || pin.lng === null) return sendProblem(res, 422, 'visit.no_pin', 'The listing has no map pin to compare with.');
      const distanceM = Math.round(metresBetween({ lat: pin.lat, lng: pin.lng }, { lat: body.lat, lng: body.lng }));
      const visit = await prisma.siteVisit.create({
        data: { listingId: listing.id, agentId: userId, lat: body.lat, lng: body.lng, accuracyM: body.accuracyM ?? null, distanceM, photosMatch: body.photosMatch, note: body.note ?? null },
      });
      await prisma.auditLog.create({ data: { actorId: userId, action: 'listing.site_visit', entityType: 'Listing', entityId: listing.id, after: { distanceM, photosMatch: body.photosMatch, accuracyM: body.accuracyM ?? null }, note: body.note ?? null, requestId: requestIdOf(res) } });
      res.status(201).json({ id: visit.id, distanceM, withinCertified: distanceM <= 50, visitedAt: visit.visitedAt.toISOString() });
    }),
  );

  // The agent's own page: communities, listings made for owners, live listings to visit, recent visits.
  router.get(
    '/agent/overview',
    ...agents,
    asyncRoute(async (_req, res) => {
      const { userId } = actorOf(res.locals);
      const now = new Date();
      const [roles, assigned, consents, visits] = await Promise.all([
        rolesOf(userId),
        prisma.agentCommunity.findMany({ where: { agentId: userId }, select: { communityId: true } }),
        prisma.listingConsent.findMany({ where: { agentId: userId }, orderBy: { createdAt: 'desc' }, take: 100 }),
        prisma.siteVisit.findMany({ where: { agentId: userId }, orderBy: { visitedAt: 'desc' }, take: 20 }),
      ]);
      const communityIds = assigned.map((row) => row.communityId);
      const [communities, listings, owners, toVisit, visited] = await Promise.all([
        prisma.community.findMany({ where: { id: { in: communityIds } }, select: { id: true, name: true, district: { select: { name: true, county: { select: { name: true } } } } }, orderBy: { name: 'asc' } }),
        prisma.listing.findMany({ where: { id: { in: consents.map((row) => row.listingId) } }, select: { id: true, title: true, status: true, community: { select: { name: true } }, county: { select: { name: true } } } }),
        prisma.user.findMany({ where: { id: { in: consents.map((row) => row.ownerId) } }, select: { id: true, phoneE164: true, profile: { select: { displayName: true } } } }),
        communityIds.length
          ? prisma.listing.findMany({
              where: { communityId: { in: communityIds }, deletedAt: null, status: { in: [...LIVE, ListingStatus.pending] }, ownerId: { not: userId } },
              orderBy: { updatedAt: 'desc' },
              take: 100,
              select: { id: true, title: true, status: true, verificationLevel: true, community: { select: { name: true } } },
            })
          : [],
        prisma.listing.findMany({ where: { id: { in: visits.map((row) => row.listingId) } }, select: { id: true, title: true } }),
      ]);
      res.json({
        unrestricted: roles.includes('super_admin') || roles.includes('admin'),
        communities: communities.map((row) => ({ id: row.id, name: row.name, district: row.district.name, county: row.district.county.name })),
        forOwners: consents.map((row) => {
          const listing = listings.find((item) => item.id === row.listingId);
          const owner = owners.find((item) => item.id === row.ownerId);
          const resend = resendCheck(row, now);
          return {
            id: row.listingId,
            title: listing?.title ?? '—',
            status: listing?.status ?? 'deleted',
            place: listing ? placeOf(listing) : '',
            owner: { name: owner?.profile?.displayName ?? null, phone: owner?.phoneE164 ?? '' },
            method: row.method,
            consentAt: row.consentAt.toISOString(),
            confirmation: confirmationState(row, now),
            answeredAt: row.answeredAt?.toISOString() ?? null,
            sends: row.sends,
            canResend: resend.ok,
          };
        }),
        toVisit: toVisit.map((row) => ({ id: row.id, title: row.title, status: row.status, badge: row.verificationLevel, community: row.community?.name ?? '' })),
        visits: visits.map((row) => ({ id: row.id, listingId: row.listingId, title: visited.find((item) => item.id === row.listingId)?.title ?? '—', distanceM: row.distanceM, photosMatch: row.photosMatch, visitedAt: row.visitedAt.toISOString() })),
      });
    }),
  );

  // ---------- The owner's link (no sign-in: the link came to their phone) ----------

  async function consentByToken(token: string) {
    if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
    return prisma.listingConsent.findUnique({ where: { tokenHash: sha256(token) } });
  }

  router.get(
    '/owner-confirm/:token',
    asyncRoute(async (req, res) => {
      const row = await consentByToken(String(req.params.token));
      if (!row) return sendProblem(res, 404, 'not_found', 'This link is not valid. Ask the agent to send it again.');
      const now = new Date();
      if (!row.answer && row.tokenExpiresAt && row.tokenExpiresAt < now) return sendProblem(res, 410, 'link_expired', 'This link has expired. Ask the agent to send a new one.');
      const listing = await prisma.listing.findUnique({
        where: { id: row.listingId },
        select: {
          title: true,
          description: true,
          status: true,
          priceAmountMinor: true,
          currency: true,
          pricePeriod: true,
          community: { select: { name: true } },
          district: { select: { name: true } },
          county: { select: { name: true } },
          media: { where: { kind: 'photo' }, orderBy: { sortOrder: 'asc' }, take: 3, select: { secureUrl: true } },
        },
      });
      if (!listing) return sendProblem(res, 404, 'not_found', 'This listing no longer exists.');
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        listing: {
          title: listing.title,
          description: listing.description,
          status: listing.status,
          priceAmountMinor: listing.priceAmountMinor.toString(),
          currency: listing.currency,
          pricePeriod: listing.pricePeriod,
          place: placeOf(listing),
          photos: listing.media.map((media) => thumbUrl(media.secureUrl)),
        },
        agentName: await nameOf(row.agentId),
        method: CONSENT_METHODS[row.method as keyof typeof CONSENT_METHODS] ?? row.method,
        consentAt: row.consentAt.toISOString(),
        answer: row.answer,
      });
    }),
  );

  router.post(
    '/owner-confirm/:token',
    asyncRoute(async (req, res) => {
      const body = answerSchema.parse(req.body ?? {});
      const row = await consentByToken(String(req.params.token));
      if (!row) return sendProblem(res, 404, 'not_found', 'This link is not valid. Ask the agent to send it again.');
      const now = new Date();
      if (row.answer) return sendProblem(res, 409, 'already_answered', `You already ${row.answer === 'confirmed' ? 'confirmed' : 'said no to'} this listing.`);
      if (row.tokenExpiresAt && row.tokenExpiresAt < now) return sendProblem(res, 410, 'link_expired', 'This link has expired. Ask the agent to send a new one.');
      const answer = body.answer === 'confirm' ? 'confirmed' : 'declined';
      const requestId = requestIdOf(res);
      const done = await prisma.$transaction(async (tx) => {
        const saved = await tx.listingConsent.updateMany({ where: { listingId: row.listingId, answer: null }, data: { answer, answeredAt: now } });
        if (saved.count !== 1) return false;
        if (answer === 'confirmed') {
          // The link reached this phone, so the number is confirmed.
          await tx.user.updateMany({ where: { id: row.ownerId, phoneVerifiedAt: null }, data: { phoneVerifiedAt: now } });
        } else {
          const listing = await tx.listing.findUnique({ where: { id: row.listingId }, select: { status: true } });
          if (listing && listing.status !== ListingStatus.closed) {
            await tx.listing.update({ where: { id: row.listingId }, data: { status: ListingStatus.closed, closedReason: 'withdrawn', version: { increment: 1 } } });
            await recordStatus(tx, { listingId: row.listingId, fromStatus: listing.status, toStatus: ListingStatus.closed, actorId: row.ownerId, reasonCode: 'owner.declined', requestId });
          }
        }
        await tx.auditLog.create({ data: { actorId: row.ownerId, action: `listing.owner_${answer}`, entityType: 'Listing', entityId: row.listingId, after: { answer }, requestId } });
        return true;
      });
      if (!done) return sendProblem(res, 409, 'already_answered', 'This listing was already answered.');
      const listing = await prisma.listing.findUnique({ where: { id: row.listingId }, select: { title: true } });
      await notify(prisma, {
        userId: row.agentId,
        template: 'agent.owner_answer',
        data: { text: `MonKpa: the owner ${answer === 'confirmed' ? 'confirmed' : 'said no to'} "${(listing?.title ?? '').slice(0, 40)}".${answer === 'declined' ? ' The listing was withdrawn.' : ''}`, url: '/admin' },
        dedupeKey: `agent.owner_answer:${row.listingId}`,
        now,
      });
      res.json({ answer });
    }),
  );

  // ---------- Admin: agents, their communities and listings ----------

  router.get(
    '/admin/agents',
    ...admins,
    asyncRoute(async (_req, res) => {
      const agentsList = await prisma.user.findMany({
        where: { roles: { some: { role: { key: 'field_agent' } } } },
        select: { id: true, phoneE164: true, status: true, createdAt: true, profile: { select: { displayName: true } } },
        orderBy: { createdAt: 'asc' },
      });
      const ids = agentsList.map((row) => row.id);
      const [assigned, consents, visits] = await Promise.all([
        prisma.agentCommunity.findMany({ where: { agentId: { in: ids } }, select: { agentId: true, communityId: true } }),
        prisma.listingConsent.findMany({ where: { agentId: { in: ids } }, select: { agentId: true, listingId: true, answer: true, tokenExpiresAt: true } }),
        prisma.siteVisit.groupBy({ by: ['agentId'], where: { agentId: { in: ids } }, _count: { _all: true }, _max: { visitedAt: true } }),
      ]);
      const [communities, listings] = await Promise.all([
        prisma.community.findMany({ where: { id: { in: [...new Set(assigned.map((row) => row.communityId))] } }, select: { id: true, name: true, district: { select: { name: true } } } }),
        prisma.listing.findMany({ where: { id: { in: consents.map((row) => row.listingId) } }, select: { id: true, status: true } }),
      ]);
      const now = new Date();
      res.json({
        items: agentsList.map((agent) => {
          const mine = consents.filter((row) => row.agentId === agent.id);
          const states = mine.map((row) => confirmationState(row, now));
          const visit = visits.find((row) => row.agentId === agent.id);
          return {
            id: agent.id,
            name: agent.profile?.displayName ?? null,
            phone: agent.phoneE164,
            status: agent.status,
            communities: assigned
              .filter((row) => row.agentId === agent.id)
              .map((row) => communities.find((item) => item.id === row.communityId))
              .filter((item): item is NonNullable<typeof item> => Boolean(item))
              .map((item) => ({ id: item.id, name: item.name, district: item.district.name })),
            stats: {
              forOwners: mine.length,
              waiting: states.filter((state) => state === 'waiting' || state === 'expired').length,
              confirmed: states.filter((state) => state === 'confirmed').length,
              declined: states.filter((state) => state === 'declined').length,
              live: mine.filter((row) => ['active', 'needs_confirmation'].includes(listings.find((item) => item.id === row.listingId)?.status ?? '')).length,
              visits: visit?._count._all ?? 0,
            },
            lastVisitAt: visit?._max.visitedAt?.toISOString() ?? null,
          };
        }),
      });
    }),
  );

  // Listings one agent made for owners, with the owner and their answer.
  router.get(
    '/admin/agents/:id/listings',
    ...admins,
    asyncRoute(async (req, res) => {
      const agentId = String(req.params.id).toLowerCase();
      if (!isUuid(agentId)) return sendProblem(res, 404, 'not_found', 'Agent not found.');
      const consents = await prisma.listingConsent.findMany({ where: { agentId }, orderBy: { createdAt: 'desc' }, take: 200 });
      const [listings, owners] = await Promise.all([
        prisma.listing.findMany({ where: { id: { in: consents.map((row) => row.listingId) } }, select: { id: true, title: true, status: true, community: { select: { name: true } }, county: { select: { name: true } } } }),
        prisma.user.findMany({ where: { id: { in: consents.map((row) => row.ownerId) } }, select: { id: true, phoneE164: true, profile: { select: { displayName: true } } } }),
      ]);
      const now = new Date();
      res.json({
        items: consents.map((row) => {
          const listing = listings.find((item) => item.id === row.listingId);
          const owner = owners.find((item) => item.id === row.ownerId);
          return {
            id: row.listingId,
            title: listing?.title ?? '—',
            status: listing?.status ?? 'deleted',
            place: listing ? placeOf(listing) : '',
            owner: { id: row.ownerId, name: owner?.profile?.displayName ?? null, phone: owner?.phoneE164 ?? '' },
            method: CONSENT_METHODS[row.method as keyof typeof CONSENT_METHODS] ?? row.method,
            note: row.note,
            consentAt: row.consentAt.toISOString(),
            confirmation: confirmationState(row, now),
            answeredAt: row.answeredAt?.toISOString() ?? null,
          };
        }),
      });
    }),
  );

  router.put(
    '/admin/agents/:id/communities/:communityId',
    ...admins,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const agentId = String(req.params.id).toLowerCase();
      const communityId = String(req.params.communityId).toLowerCase();
      if (!isUuid(agentId) || !isUuid(communityId)) return sendProblem(res, 404, 'not_found', 'Not found.');
      const [roles, community] = await Promise.all([rolesOf(agentId), prisma.community.findUnique({ where: { id: communityId }, select: { id: true, name: true } })]);
      if (!roles.includes('field_agent')) return sendProblem(res, 422, 'agent.not_agent', 'This person is not a field agent. Give them the field agent role first.');
      if (!community) return sendProblem(res, 404, 'not_found', 'Community not found.');
      const existing = await prisma.agentCommunity.findUnique({ where: { agentId_communityId: { agentId, communityId } } });
      if (!existing) {
        await prisma.agentCommunity.create({ data: { agentId, communityId, assignedBy: userId } });
        await prisma.auditLog.create({ data: { actorId: userId, action: 'agent.assign_community', entityType: 'User', entityId: agentId, after: { communityId, community: community.name }, requestId: requestIdOf(res) } });
      }
      res.status(204).end();
    }),
  );

  router.delete(
    '/admin/agents/:id/communities/:communityId',
    ...admins,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const agentId = String(req.params.id).toLowerCase();
      const communityId = String(req.params.communityId).toLowerCase();
      const removed = isUuid(agentId) && isUuid(communityId) ? await prisma.agentCommunity.deleteMany({ where: { agentId, communityId } }) : { count: 0 };
      if (removed.count) await prisma.auditLog.create({ data: { actorId: userId, action: 'agent.unassign_community', entityType: 'User', entityId: agentId, before: { communityId }, requestId: requestIdOf(res) } });
      res.status(204).end();
    }),
  );

  // ---------- Staff roles (super admin): "adding a team later means assigning a role" ----------

  router.put(
    '/admin/users/:id/roles/:role',
    ...superAdmin,
    asyncRoute(async (req, res) => roleChange(res, String(req.params.id), String(req.params.role), true)),
  );
  router.delete(
    '/admin/users/:id/roles/:role',
    ...superAdmin,
    asyncRoute(async (req, res) => roleChange(res, String(req.params.id), String(req.params.role), false)),
  );

  async function roleChange(res: Response, rawId: string, role: string, grant: boolean) {
    const { userId: actorId } = actorOf(res.locals);
    const id = rawId.toLowerCase();
    if (!(GRANTABLE_ROLES as readonly string[]).includes(role)) return sendProblem(res, 422, 'role.not_grantable', `Only ${GRANTABLE_ROLES.join(', ')} can be given here.`);
    if (!isUuid(id)) return sendProblem(res, 404, 'not_found', 'User not found.');
    if (id === actorId) return sendProblem(res, 422, 'user.self', 'You cannot change your own roles.');
    const [user, roleRow] = await Promise.all([prisma.user.findUnique({ where: { id }, select: { status: true, phoneVerifiedAt: true } }), prisma.role.findUnique({ where: { key: role } })]);
    if (!user || user.status === 'deleted') return sendProblem(res, 404, 'not_found', 'User not found.');
    if (!roleRow) return sendProblem(res, 500, 'server_error', 'Role is missing. Run the seed.');
    if (grant && user.status !== 'active') return sendProblem(res, 422, 'user.not_active', 'Only an active account can be given a staff role.');
    if (grant && !user.phoneVerifiedAt) return sendProblem(res, 422, 'user.unconfirmed', 'This person has not signed in yet. Ask them to sign in once first.');
    const requestId = requestIdOf(res);
    const changed = await prisma.$transaction(async (tx) => {
      const exists = await tx.userRole.findUnique({ where: { userId_roleId: { userId: id, roleId: roleRow.id } } });
      if (grant === Boolean(exists)) return false;
      if (grant) await tx.userRole.create({ data: { userId: id, roleId: roleRow.id } });
      else {
        await tx.userRole.delete({ where: { userId_roleId: { userId: id, roleId: roleRow.id } } });
        if (role === 'field_agent') await tx.agentCommunity.deleteMany({ where: { agentId: id } });
      }
      await tx.auditLog.create({ data: { actorId, action: grant ? 'user.role_grant' : 'user.role_revoke', entityType: 'User', entityId: id, after: { role }, requestId } });
      return true;
    });
    const roles = await rolesOf(id);
    res.json({ id, roles, changed });
  }

  return router;
}

/** For the review queue and review panel: who listed it for the owner, and the owner's answer. */
export async function onBehalfOf(prisma: PrismaClient, listingIds: string[]) {
  if (!listingIds.length) return new Map<string, { agentName: string | null; agentPhone: string; method: string; note: string | null; consentAt: string; confirmation: string; answeredAt: string | null }>();
  const rows = await prisma.listingConsent.findMany({ where: { listingId: { in: listingIds } } });
  const agentsList = await prisma.user.findMany({ where: { id: { in: rows.map((row) => row.agentId) } }, select: { id: true, phoneE164: true, profile: { select: { displayName: true } } } });
  const now = new Date();
  return new Map(
    rows.map((row) => {
      const agent = agentsList.find((item) => item.id === row.agentId);
      return [
        row.listingId,
        {
          agentName: agent?.profile?.displayName ?? null,
          agentPhone: agent?.phoneE164 ?? '',
          method: CONSENT_METHODS[row.method as keyof typeof CONSENT_METHODS] ?? row.method,
          note: row.note,
          consentAt: row.consentAt.toISOString(),
          confirmation: confirmationState(row, now),
          answeredAt: row.answeredAt?.toISOString() ?? null,
        },
      ];
    }),
  );
}
