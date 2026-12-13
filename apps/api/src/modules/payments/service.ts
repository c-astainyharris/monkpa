/**
 * Payments: start a charge, settle it from the provider's answer, refund, reconcile. Every
 * money movement also goes in LedgerEntry (append-only). Each purpose (pay-to-post, booking
 * deposits, promotions) registers what happens when its payment succeeds or is refunded.
 */
import type { Prisma, PrismaClient } from '@prisma/client';
import { getBooleanSetting, getNumberSetting, getStringSetting } from '../../settings.js';
import { notify } from '../notify/service.js';
import { PENDING_EXPIRE_MS, RECHECK_AFTER_MS, canMove, chargingNow, money, nextPeriod, quoteFor, type PaymentStatus } from './rules.js';
import { paymentProvider } from './providers.js';

type Tx = Prisma.TransactionClient;
export type PaymentRow = Awaited<ReturnType<PrismaClient['payment']['findUniqueOrThrow']>>;
export type PurposeHandler = {
  /** The feature switch the purpose needs. */
  feature: 'paid_listings' | 'payments' | 'promotions';
  onSucceeded?: (tx: Tx, payment: PaymentRow) => Promise<void>;
  onFailed?: (tx: Tx, payment: PaymentRow) => Promise<void>;
  onRefunded?: (tx: Tx, payment: PaymentRow) => Promise<void>;
  /** After a success is committed (to tell other people). */
  afterSucceeded?: (prisma: PrismaClient, payment: PaymentRow) => Promise<void>;
  /** Where the payer goes to see what they paid for. */
  url: (payment: PaymentRow) => string;
  describe: (payment: PaymentRow) => string;
};

const handlers = new Map<string, PurposeHandler>();
export const registerPurpose = (purpose: string, handler: PurposeHandler) => handlers.set(purpose, handler);
export const purposeHandler = (purpose: string) => handlers.get(purpose);

export const out = (row: PaymentRow) => ({
  id: row.id,
  purpose: row.purpose,
  refId: row.refId,
  amountMinor: String(row.amountMinor),
  currency: row.currency,
  amountLabel: money(Number(row.amountMinor), row.currency),
  provider: row.provider,
  payee: row.payee,
  status: row.status,
  failureReason: row.failureReason,
  createdAt: row.createdAt.toISOString(),
  completedAt: row.completedAt?.toISOString() ?? null,
});

/** Ask the provider to charge. The payment row exists before the provider is called. */
export async function startPayment(prisma: PrismaClient, input: { userId: string; purpose: string; refId: string; amountMinor: number; currency: 'USD' | 'LRD'; phoneE164: string; payee?: 'monkpa' | 'owner'; payeePhone?: string | null; description: string }) {
  const provider = paymentProvider();
  const created = await prisma.payment.create({
    data: {
      userId: input.userId,
      purpose: input.purpose,
      refId: input.refId,
      amountMinor: BigInt(input.amountMinor),
      currency: input.currency,
      provider: provider.key,
      phoneE164: input.phoneE164,
      payee: input.payee ?? 'monkpa',
      payeePhone: input.payeePhone ?? null,
    },
  });
  try {
    const result = await provider.charge({ paymentId: created.id, amountMinor: input.amountMinor, currency: input.currency, phoneE164: input.phoneE164, description: input.description, payeePhone: input.payeePhone });
    await prisma.payment.update({ where: { id: created.id }, data: { providerRef: result.providerRef, lastCheckedAt: new Date() } });
    if (result.status !== 'pending') await settle(prisma, created.id, result.status, result.failureReason);
  } catch (error) {
    await settle(prisma, created.id, 'failed', 'The payment service did not answer. Nothing was charged.');
    console.error('[payments] charge failed', error);
  }
  return prisma.payment.findUniqueOrThrow({ where: { id: created.id } });
}

/**
 * Move a payment to its outcome once. A guarded update makes a repeated callback or a callback
 * racing the reconciliation job harmless.
 */
export async function settle(prisma: PrismaClient, paymentId: string, to: Exclude<PaymentStatus, 'refunded'>, failureReason?: string, actorId?: string | null): Promise<boolean> {
  if (to === 'pending') {
    await prisma.payment.update({ where: { id: paymentId }, data: { lastCheckedAt: new Date() } });
    return false;
  }
  const now = new Date();
  const moved = await prisma.$transaction(async (tx) => {
    const row = await tx.payment.findUnique({ where: { id: paymentId } });
    if (!row || !canMove(row.status as PaymentStatus, to)) return null;
    const result = await tx.payment.updateMany({
      where: { id: paymentId, status: 'pending' },
      data: { status: to, failureReason: to === 'succeeded' ? null : (failureReason ?? 'The payment did not go through.'), completedAt: now, lastCheckedAt: now },
    });
    if (result.count !== 1) return null;
    const settled = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
    const handler = handlers.get(row.purpose);
    if (to === 'succeeded') {
      await tx.ledgerEntry.create({ data: { paymentId, kind: 'charge', amountMinor: row.amountMinor, currency: row.currency, payee: row.payee, note: row.payee === 'owner' ? `Paid to the owner's number ${row.payeePhone ?? ''}`.trim() : null, actorId: actorId ?? null } });
      await handler?.onSucceeded?.(tx, settled);
    } else {
      await handler?.onFailed?.(tx, settled);
    }
    return settled;
  });
  if (!moved) return false;
  const handler = handlers.get(moved.purpose);
  if (moved.status === 'succeeded') await handler?.afterSucceeded?.(prisma, moved).catch((error) => console.error('[payments] after', error));
  await notify(prisma, {
    userId: moved.userId,
    template: moved.status === 'succeeded' ? 'payment.succeeded' : 'payment.failed',
    dedupeKey: `payment:${moved.id}:${moved.status}`,
    data: {
      text: moved.status === 'succeeded'
        ? `${money(Number(moved.amountMinor), moved.currency)} paid for ${handler?.describe(moved) ?? 'your payment'}.`
        : `Your payment for ${handler?.describe(moved) ?? 'MonKpa'} did not go through: ${moved.failureReason ?? ''}`.trim(),
      url: handler?.url(moved) ?? '/account',
    },
  });
  return true;
}

/** Refund a succeeded payment (staff, or a purpose such as a declined booking). */
export async function refundPayment(prisma: PrismaClient, paymentId: string, actorId: string | null, note: string): Promise<{ ok: true } | { ok: false; code: string; detail: string }> {
  const row = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!row) return { ok: false, code: 'not_found', detail: 'Payment not found.' };
  if (row.status !== 'succeeded') return { ok: false, code: 'payments.not_refundable', detail: `A ${row.status} payment cannot be refunded.` };
  const provider = paymentProvider();
  if (row.provider !== provider.key || !row.providerRef) return { ok: false, code: 'payments.provider_unavailable', detail: 'The provider that took this payment is not connected now.' };
  const answer = await provider.refund(row.providerRef, Number(row.amountMinor)).catch((error: Error) => ({ ok: false, failureReason: error.message }));
  if (!answer.ok) return { ok: false, code: 'payments.refund_failed', detail: answer.failureReason ?? 'The provider refused the refund.' };
  const done = await prisma.$transaction(async (tx) => {
    const result = await tx.payment.updateMany({ where: { id: paymentId, status: 'succeeded' }, data: { status: 'refunded' } });
    if (result.count !== 1) return false;
    await tx.ledgerEntry.create({ data: { paymentId, kind: 'refund', amountMinor: -row.amountMinor, currency: row.currency, payee: row.payee, note: note.slice(0, 300), actorId } });
    await handlers.get(row.purpose)?.onRefunded?.(tx, await tx.payment.findUniqueOrThrow({ where: { id: paymentId } }));
    return true;
  });
  if (!done) return { ok: false, code: 'payments.not_refundable', detail: 'This payment changed. Reload.' };
  await notify(prisma, { userId: row.userId, template: 'payment.refunded', dedupeKey: `payment:${row.id}:refunded`, data: { text: `${money(Number(row.amountMinor), row.currency)} was refunded to ${row.phoneE164}.`, url: '/account/payments' } });
  return { ok: true };
}

/** Reconciliation: ask the provider about payments still pending, and give up on old ones. */
export async function reconcilePayments(prisma: PrismaClient, now = new Date()) {
  const provider = paymentProvider();
  const pending = await prisma.payment.findMany({ where: { status: 'pending', createdAt: { lte: new Date(now.getTime() - RECHECK_AFTER_MS) } }, take: 200, orderBy: { createdAt: 'asc' } });
  let settled = 0;
  let expired = 0;
  for (const row of pending) {
    if (row.provider === provider.key && row.providerRef && provider.available()) {
      const answer = await provider.status(row.providerRef).catch(() => null);
      if (answer && answer.status !== 'pending') {
        if (await settle(prisma, row.id, answer.status, answer.failureReason)) settled += 1;
        continue;
      }
    }
    if (now.getTime() - row.createdAt.getTime() > PENDING_EXPIRE_MS) {
      if (await settle(prisma, row.id, 'cancelled', 'No answer from the phone within 24 hours. Nothing was charged.')) expired += 1;
    } else {
      await prisma.payment.update({ where: { id: row.id }, data: { lastCheckedAt: now } });
    }
  }
  return { checked: pending.length, settled, expired };
}

export function startPaymentJobs(prisma: PrismaClient) {
  const run = () => void reconcilePayments(prisma).catch((error) => console.error('[payments] reconcile', error));
  setInterval(run, 10 * 60_000).unref();
}

// ---------- Pay-to-post ----------

export async function prices(prisma: PrismaClient) {
  const [room, housing, sale, business] = await Promise.all([
    getNumberSetting(prisma, 'pricing.room_usd_cents'),
    getNumberSetting(prisma, 'pricing.housing_usd_cents'),
    getNumberSetting(prisma, 'pricing.sale_usd_cents'),
    getNumberSetting(prisma, 'pricing.business_usd_cents'),
  ]);
  return { room, housing, sale, business };
}

export async function payToPostCharging(prisma: PrismaClient, now = new Date()) {
  const [on, endsAt] = await Promise.all([getBooleanSetting(prisma, 'feature.paid_listings'), getStringSetting(prisma, 'free_period.ends_at')]);
  return chargingNow(on, endsAt, now);
}

export async function currentPeriodEnd(prisma: PrismaClient | Tx, listingId: string, now = new Date()): Promise<Date | null> {
  const row = await prisma.listingPaidPeriod.findFirst({ where: { listingId, endsAt: { gt: now } }, orderBy: { endsAt: 'desc' } });
  return row?.endsAt ?? null;
}

/**
 * The fee a listing must pay before it is submitted, or null when nothing is due: charging is
 * off, the price is 0, or a paid period already covers today.
 */
export async function listingFeeDue(prisma: PrismaClient, listing: { id: string; dealType: string | null; category: { key: string } }, now = new Date()) {
  if (!(await payToPostCharging(prisma, now))) return null;
  const quote = quoteFor(listing.category.key, listing.dealType, await prices(prisma));
  if (quote.amountMinor <= 0) return null;
  if (await currentPeriodEnd(prisma, listing.id, now)) return null;
  return quote;
}

/** Listings with a paid period covering now, for ranking (only while pay-to-post is on). */
export async function paidListingIds(prisma: PrismaClient, ids: string[], now = new Date()): Promise<Set<string>> {
  if (!ids.length || !(await getBooleanSetting(prisma, 'feature.paid_listings'))) return new Set();
  const rows = await prisma.listingPaidPeriod.findMany({ where: { listingId: { in: ids }, startsAt: { lte: now }, endsAt: { gt: now } }, select: { listingId: true } });
  return new Set(rows.map((row) => row.listingId));
}

registerPurpose('listing_fee', {
  feature: 'paid_listings',
  url: () => '/my-listings',
  describe: () => 'your listing',
  async onSucceeded(tx, payment) {
    const listing = await tx.listing.findUnique({ where: { id: payment.refId }, select: { dealType: true, category: { select: { key: true } } } });
    const days = listing ? quoteFor(listing.category.key, listing.dealType, { room: 0, housing: 0, sale: 0, business: 0 }).days : 30;
    const now = new Date();
    const period = nextPeriod(await currentPeriodEnd(tx, payment.refId, now), now, days);
    await tx.listingPaidPeriod.create({ data: { listingId: payment.refId, paymentId: payment.id, ...period } });
  },
  async onRefunded(tx, payment) {
    // A refunded fee ends its period now.
    await tx.listingPaidPeriod.updateMany({ where: { paymentId: payment.id, endsAt: { gt: new Date() } }, data: { endsAt: new Date() } });
  },
});
