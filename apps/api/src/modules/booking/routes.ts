/**
 * Hotel and guest-house booking (feature.booking; off at launch). While the switch is off every
 * path here answers 404 (the feature gate runs first). Deposits need feature.payments too; with
 * payments off an accepted request is confirmed at once and the guest pays at the place.
 */
import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { sendProblem } from '../../middleware/problem.js';
import { actorOf, requireRole, requireUser } from '../../middleware/auth.js';
import { asyncRoute, isUuid, text } from '../../lib/http.js';
import { getBooleanSetting, getNumberSetting } from '../../settings.js';
import { notify } from '../notify/service.js';
import { refuseRestricted } from '../cases/users.js';
import { normalizePhone } from '../auth/phone.js';
import { paymentProvider } from '../payments/providers.js';
import { out as paymentOut, refundPayment, registerPurpose, startPayment } from '../payments/service.js';
import { money } from '../payments/rules.js';
import { thumbUrl } from '../media/media.js';
import { BOOKABLE, HOLDING, canCancel, checkDates, depositFor, isoDate, refundOnCancel } from './rules.js';

const requestSchema = z.object({
  listingId: z.string().uuid(),
  checkIn: z.string(),
  checkOut: z.string(),
  guests: z.number().int().min(1).max(20),
  note: z.string().trim().max(500).optional(),
}).strict();
const noteSchema = z.object({ note: z.string().trim().max(500).optional() }).strict();
const paySchema = z.object({ phone: z.string().trim().min(7).max(20) }).strict();
const PAY_HOURS = 24;

type BookingRow = Awaited<ReturnType<PrismaClient['booking']['findUniqueOrThrow']>>;

registerPurpose('booking_deposit', {
  feature: 'payments',
  url: (payment) => `/bookings/${payment.refId}`,
  describe: () => 'your booking deposit',
  async onSucceeded(tx, payment) {
    await tx.booking.updateMany({ where: { id: payment.refId, status: 'accepted' }, data: { status: 'confirmed', paymentId: payment.id } });
  },
  async afterSucceeded(prisma, payment) {
    const row = await prisma.booking.findUnique({ where: { id: payment.refId } });
    if (row?.status === 'confirmed') await notify(prisma, { userId: row.ownerId, template: 'booking.confirmed', dedupeKey: `booking:${row.id}:confirmed:owner`, data: { text: `The guest paid the ${money(Number(row.depositMinor), row.currency)} deposit to your number. The booking for ${isoDate(row.checkIn)} is confirmed.`, url: `/bookings/${row.id}` } });
  },
});

export function bookingRoutes(prisma: PrismaClient) {
  const router = Router();
  const authed = requireUser(prisma);
  const restricted = refuseRestricted(prisma);
  const staff = requireRole(prisma, 'super_admin', 'admin', 'moderator');

  async function view(row: BookingRow, viewerId: string) {
    const [listing, guest, owner, payment] = await Promise.all([
      prisma.listing.findUnique({ where: { id: row.listingId }, select: { id: true, title: true, priceAmountMinor: true, currency: true, pricePeriod: true, media: { where: { kind: 'photo' }, orderBy: { sortOrder: 'asc' }, take: 1, select: { secureUrl: true } } } }),
      prisma.user.findUnique({ where: { id: row.guestId }, select: { phoneE164: true, profile: { select: { displayName: true } } } }),
      prisma.user.findUnique({ where: { id: row.ownerId }, select: { phoneE164: true, profile: { select: { displayName: true } } } }),
      row.paymentId ? prisma.payment.findUnique({ where: { id: row.paymentId } }) : prisma.payment.findFirst({ where: { purpose: 'booking_deposit', refId: row.id }, orderBy: { createdAt: 'desc' } }),
    ]);
    const role = row.guestId === viewerId ? 'guest' : row.ownerId === viewerId ? 'owner' : 'staff';
    // Numbers are shared once the owner accepts, so the two can arrange arrival.
    const share = row.status === 'accepted' || row.status === 'confirmed';
    return {
      id: row.id,
      role,
      status: row.status,
      checkIn: isoDate(row.checkIn),
      checkOut: isoDate(row.checkOut),
      nights: Math.round((row.checkOut.getTime() - row.checkIn.getTime()) / 86_400_000),
      guests: row.guests,
      note: row.note,
      ownerNote: row.ownerNote,
      deposit: { amountMinor: String(row.depositMinor), currency: row.currency, label: money(Number(row.depositMinor), row.currency) },
      dueAt: row.dueAt.toISOString(),
      cancelledBy: row.cancelledBy,
      cancelReason: row.cancelReason,
      createdAt: row.createdAt.toISOString(),
      listing: listing ? { id: listing.id, title: listing.title, priceAmountMinor: String(listing.priceAmountMinor), currency: listing.currency, pricePeriod: listing.pricePeriod, coverUrl: thumbUrl(listing.media[0]?.secureUrl) } : null,
      guest: { name: guest?.profile?.displayName ?? 'Guest', phone: share || role === 'staff' ? guest?.phoneE164 ?? null : null },
      owner: { name: owner?.profile?.displayName ?? 'Owner', phone: share || role === 'staff' ? owner?.phoneE164 ?? null : null },
      payment: payment ? paymentOut(payment) : null,
    };
  }

  const load = async (id: string, userId: string) => {
    if (!isUuid(id)) return null;
    const row = await prisma.booking.findUnique({ where: { id: id.toLowerCase() } });
    return row && (row.guestId === userId || row.ownerId === userId) ? row : null;
  };

  const tell = (userId: string, template: string, row: BookingRow, text: string) =>
    notify(prisma, { userId, template, dedupeKey: `booking:${row.id}:${template}:${Date.now()}`, data: { text, url: `/bookings/${row.id}` } });

  // Ask for dates at a hotel or guest house.
  router.post(
    '/bookings',
    authed,
    restricted,
    asyncRoute(async (req, res) => {
      const parsed = requestSchema.safeParse(req.body);
      if (!parsed.success) return sendProblem(res, 422, 'validation_failed', 'Check the booking details.', { errors: parsed.error.issues.map((issue) => ({ field: issue.path.join('.'), code: issue.code, message: issue.message })) });
      const body = parsed.data;
      const { userId } = actorOf(res.locals);
      const listing = await prisma.listing.findFirst({ where: { id: body.listingId.toLowerCase(), deletedAt: null }, select: { id: true, ownerId: true, title: true, status: true, priceAmountMinor: true, currency: true, pricePeriod: true, category: { select: { key: true } } } });
      if (!listing || !['active', 'needs_confirmation'].includes(listing.status)) return sendProblem(res, 404, 'not_found', 'Listing not found.');
      if (!BOOKABLE.has(listing.category.key)) return sendProblem(res, 422, 'booking.not_bookable', 'Only hotels and guest houses take booking requests. Call the owner instead.');
      if (listing.ownerId === userId) return sendProblem(res, 422, 'booking.own_listing', 'You cannot book your own place.');
      const dates = checkDates(body.checkIn, body.checkOut, new Date());
      if (!dates.ok) return sendProblem(res, 422, 'validation_failed', dates.message, { errors: [{ field: dates.field, code: 'booking.dates', message: dates.message }] });
      const open = await prisma.booking.count({ where: { guestId: userId, status: { in: ['requested', 'accepted'] } } });
      if (open >= 5) return sendProblem(res, 429, 'booking.too_many_open', 'You have 5 booking requests waiting. Wait for an answer or cancel one.');
      const clash = await prisma.booking.findFirst({ where: { listingId: listing.id, guestId: userId, status: { in: HOLDING }, checkIn: { lt: dates.checkOut }, checkOut: { gt: dates.checkIn } } });
      if (clash) return sendProblem(res, 409, 'booking.duplicate', 'You already asked for these dates here.');
      const [percent, answerHours, paymentsOn] = await Promise.all([getNumberSetting(prisma, 'booking.deposit_percent'), getNumberSetting(prisma, 'booking.owner_answer_hours'), getBooleanSetting(prisma, 'feature.payments')]);
      const deposit = paymentsOn ? depositFor(Number(listing.priceAmountMinor), listing.pricePeriod, dates.nights, percent) : 0;
      const row = await prisma.booking.create({
        data: {
          listingId: listing.id,
          ownerId: listing.ownerId,
          guestId: userId,
          checkIn: dates.checkIn,
          checkOut: dates.checkOut,
          guests: body.guests,
          note: body.note?.replace(/https?:\/\/\S+/gi, '').slice(0, 500) || null,
          depositMinor: BigInt(deposit),
          currency: listing.currency,
          dueAt: new Date(Date.now() + answerHours * 3600_000),
        },
      });
      await tell(listing.ownerId, 'booking.requested', row, `Booking request for “${listing.title}”: ${body.checkIn} to ${body.checkOut}, ${body.guests} guest${body.guests > 1 ? 's' : ''}. Answer within ${answerHours} hours.`);
      res.status(201).json({ booking: await view(row, userId) });
    }),
  );

  // My bookings as a guest, or requests for my places.
  router.get(
    '/bookings',
    authed,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const as = text(req.query.as) === 'owner' ? 'owner' : 'guest';
      const rows = await prisma.booking.findMany({ where: as === 'owner' ? { ownerId: userId } : { guestId: userId }, orderBy: { createdAt: 'desc' }, take: 100 });
      res.json({ items: await Promise.all(rows.map((row) => view(row, userId))), waiting: as === 'owner' ? rows.filter((row) => row.status === 'requested').length : undefined });
    }),
  );

  router.get(
    '/bookings/:id',
    authed,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const row = await load(String(req.params.id), userId);
      if (!row) return sendProblem(res, 404, 'not_found', 'Booking not found.');
      res.json({ booking: await view(row, userId), provider: { key: paymentProvider().key, label: paymentProvider().label, available: paymentProvider().available() } });
    }),
  );

  // The owner answers.
  for (const action of ['accept', 'decline'] as const) {
    router.post(
      `/bookings/:id/${action}`,
      authed,
      restricted,
      asyncRoute(async (req, res) => {
        const parsed = noteSchema.safeParse(req.body ?? {});
        if (!parsed.success) return sendProblem(res, 422, 'validation_failed', 'The note is too long.');
        const { userId } = actorOf(res.locals);
        const row = await load(String(req.params.id), userId);
        if (!row || row.ownerId !== userId) return sendProblem(res, 404, 'not_found', 'Booking not found.');
        if (row.status !== 'requested') return sendProblem(res, 409, 'invalid_transition', `This request is already ${row.status}.`);
        const needsDeposit = action === 'accept' && row.depositMinor > 0n && (await getBooleanSetting(prisma, 'feature.payments'));
        const to = action === 'decline' ? 'declined' : needsDeposit ? 'accepted' : 'confirmed';
        const moved = await prisma.booking.updateMany({
          where: { id: row.id, status: 'requested' },
          data: { status: to, ownerNote: parsed.data.note || null, decidedAt: new Date(), ...(needsDeposit ? { dueAt: new Date(Date.now() + PAY_HOURS * 3600_000) } : {}) },
        });
        if (moved.count !== 1) return sendProblem(res, 409, 'invalid_transition', 'This request changed. Reload.');
        const fresh = await prisma.booking.findUniqueOrThrow({ where: { id: row.id } });
        await tell(
          row.guestId,
          `booking.${to}`,
          fresh,
          to === 'declined'
            ? `The owner could not take your booking for ${isoDate(row.checkIn)}.${parsed.data.note ? ` “${parsed.data.note}”` : ''}`
            : to === 'accepted'
              ? `The owner accepted your booking for ${isoDate(row.checkIn)}. Pay the ${money(Number(row.depositMinor), row.currency)} deposit within ${PAY_HOURS} hours to hold it.`
              : `Your booking for ${isoDate(row.checkIn)} is confirmed.`,
        );
        res.json({ booking: await view(fresh, userId) });
      }),
    );
  }

  // The guest pays the deposit; the provider pays it straight to the owner's number.
  router.post(
    '/bookings/:id/pay',
    authed,
    restricted,
    asyncRoute(async (req, res) => {
      const parsed = paySchema.safeParse(req.body);
      if (!parsed.success) return sendProblem(res, 422, 'validation_failed', 'Enter the number to pay from.');
      if (!(await getBooleanSetting(prisma, 'feature.payments'))) return sendProblem(res, 404, 'not_found', 'Not found.');
      const { userId } = actorOf(res.locals);
      const row = await load(String(req.params.id), userId);
      if (!row || row.guestId !== userId) return sendProblem(res, 404, 'not_found', 'Booking not found.');
      if (row.status !== 'accepted') return sendProblem(res, 409, 'invalid_transition', `A ${row.status} booking takes no deposit.`);
      const provider = paymentProvider();
      if (!provider.available()) return sendProblem(res, 503, 'payments.provider_unavailable', `${provider.label} is not connected yet.`);
      const phone = normalizePhone(parsed.data.phone, true);
      if (!phone.ok) return sendProblem(res, 422, 'validation_failed', 'Use a Liberian mobile-money number.', { errors: [{ field: 'phone', code: 'phone.invalid', message: 'Use a Liberian mobile-money number.' }] });
      const open = await prisma.payment.findFirst({ where: { purpose: 'booking_deposit', refId: row.id, status: 'pending' } });
      if (open) return sendProblem(res, 409, 'payments.already_pending', 'A payment is waiting for approval on the phone.', { data: { payment: paymentOut(open) } });
      const owner = await prisma.user.findUniqueOrThrow({ where: { id: row.ownerId }, select: { phoneE164: true } });
      const payment = await startPayment(prisma, {
        userId,
        purpose: 'booking_deposit',
        refId: row.id,
        amountMinor: Number(row.depositMinor),
        currency: row.currency,
        phoneE164: phone.e164,
        payee: 'owner',
        payeePhone: owner.phoneE164,
        description: `MonKpa booking deposit ${isoDate(row.checkIn)}`,
      });
      res.status(201).json({ payment: paymentOut(payment) });
    }),
  );

  // Either side cancels. Refunds follow the rules in ./rules.ts.
  router.post(
    '/bookings/:id/cancel',
    authed,
    asyncRoute(async (req, res) => {
      const parsed = noteSchema.safeParse(req.body ?? {});
      if (!parsed.success) return sendProblem(res, 422, 'validation_failed', 'The reason is too long.');
      const { userId } = actorOf(res.locals);
      const row = await load(String(req.params.id), userId);
      if (!row) return sendProblem(res, 404, 'not_found', 'Booking not found.');
      const by = row.guestId === userId ? 'guest' : 'owner';
      if (!canCancel(row.status, by)) return sendProblem(res, 409, 'invalid_transition', `A ${row.status} booking cannot be cancelled${by === 'owner' && row.status === 'requested' ? '; decline it instead' : ''}.`);
      if (by === 'owner' && !parsed.data.note) return sendProblem(res, 422, 'validation_failed', 'Tell the guest why you are cancelling.', { errors: [{ field: 'note', code: 'required', message: 'Say why.' }] });
      const moved = await prisma.booking.updateMany({ where: { id: row.id, status: row.status }, data: { status: 'cancelled', cancelledBy: by, cancelReason: parsed.data.note || null } });
      if (moved.count !== 1) return sendProblem(res, 409, 'invalid_transition', 'This booking changed. Reload.');
      let refunded = false;
      const paid = row.paymentId ? await prisma.payment.findUnique({ where: { id: row.paymentId } }) : null;
      if (paid?.status === 'succeeded' && refundOnCancel(by, row.checkIn, new Date(), await getNumberSetting(prisma, 'booking.free_cancel_hours'))) {
        const result = await refundPayment(prisma, paid.id, userId, `Booking cancelled by the ${by}`);
        refunded = result.ok;
      }
      const fresh = await prisma.booking.findUniqueOrThrow({ where: { id: row.id } });
      await tell(by === 'guest' ? row.ownerId : row.guestId, 'booking.cancelled', fresh, `The booking for ${isoDate(row.checkIn)} was cancelled by the ${by}.${refunded ? ' The deposit is refunded.' : ''}`);
      res.json({ booking: await view(fresh, userId), refunded });
    }),
  );

  // Staff view (support and disputes).
  router.get(
    '/admin/bookings',
    staff,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const status = text(req.query.status);
      const rows = await prisma.booking.findMany({ where: status ? { status } : {}, orderBy: { createdAt: 'desc' }, take: 200 });
      res.json({ items: await Promise.all(rows.map((row) => view(row, userId))) });
    }),
  );

  router.post(
    '/admin/bookings/jobs/expire',
    staff,
    asyncRoute(async (_req, res) => {
      res.json(await expireBookings(prisma));
    }),
  );

  return router;
}

/** Requests the owner did not answer, and accepted bookings whose deposit was not paid, expire. */
export async function expireBookings(prisma: PrismaClient, now = new Date()) {
  const due = await prisma.booking.findMany({ where: { status: { in: ['requested', 'accepted'] }, dueAt: { lt: now } }, take: 500 });
  let expired = 0;
  for (const row of due) {
    // A deposit still being approved on the phone gets its answer first.
    if (row.status === 'accepted' && (await prisma.payment.count({ where: { purpose: 'booking_deposit', refId: row.id, status: 'pending' } }))) continue;
    const moved = await prisma.booking.updateMany({ where: { id: row.id, status: row.status }, data: { status: 'expired' } });
    if (moved.count !== 1) continue;
    expired += 1;
    const text = row.status === 'requested' ? `The owner did not answer your booking request for ${isoDate(row.checkIn)} in time. Try another place.` : `The deposit for ${isoDate(row.checkIn)} was not paid in time, so the booking lapsed.`;
    await notify(prisma, { userId: row.guestId, template: 'booking.expired', dedupeKey: `booking:${row.id}:expired`, data: { text, url: `/bookings/${row.id}` } });
    if (row.status === 'accepted') await notify(prisma, { userId: row.ownerId, template: 'booking.expired', dedupeKey: `booking:${row.id}:expired:owner`, data: { text: `The guest did not pay the deposit for ${isoDate(row.checkIn)}. The dates are free again.`, url: `/bookings/${row.id}` } });
  }
  return { checked: due.length, expired };
}

export function startBookingJobs(prisma: PrismaClient) {
  setInterval(() => void expireBookings(prisma).catch((error) => console.error('[booking] expire', error)), 15 * 60_000).unref();
}
